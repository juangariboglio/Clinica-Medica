[CmdletBinding()]
param(
    [string]$Motivo = 'diario',
    [datetime]$Ahora = (Get-Date),
    # El restore ya sostiene el lock mientras crea este backup de seguridad.
    [switch]$LockHeld
)

$ErrorActionPreference = 'Stop'
$OpsRoot = $PSScriptRoot
$ProjectRoot = Split-Path -Parent $OpsRoot

Import-Module (Join-Path $OpsRoot 'lib\common.psm1') -Force
Import-Module (Join-Path $OpsRoot 'lib\backup-logic.psm1') -Force

function Get-OpsConfig {
    $real = Join-Path $OpsRoot 'operacion.json'
    $ejemplo = Join-Path $OpsRoot 'operacion.example.json'
    $ruta = $null
    if (Test-Path -LiteralPath $real) { $ruta = $real }
    elseif (Test-Path -LiteralPath $ejemplo) { $ruta = $ejemplo }
    if ($null -eq $ruta) { return $null }
    return (Get-Content -LiteralPath $ruta -Raw | ConvertFrom-Json)
}

$config = Get-OpsConfig

$backupDir = 'backups'
if ($null -ne $config) {
    $configurado = Get-OpsProperty (Get-OpsProperty $config 'paths' $null) 'backupDir' $null
    if (-not [string]::IsNullOrWhiteSpace([string]$configurado)) { $backupDir = [string]$configurado }
}
if (-not [System.IO.Path]::IsPathRooted($backupDir)) { $backupDir = Join-Path $ProjectRoot $backupDir }

$logsDir = 'logs'
if ($null -ne $config) {
    $configurado = Get-OpsProperty (Get-OpsProperty $config 'paths' $null) 'logsDir' $null
    if (-not [string]::IsNullOrWhiteSpace([string]$configurado)) { $logsDir = [string]$configurado }
}
if (-not [System.IO.Path]::IsPathRooted($logsDir)) { $logsDir = Join-Path $ProjectRoot $logsDir }

$logFile = Join-Path $logsDir 'ops.log'
function Write-OpsLog {
    param([string]$Mensaje)
    if (-not (Test-Path -LiteralPath $logsDir)) {
        New-Item -ItemType Directory -Force -Path $logsDir | Out-Null
    }
    $linea = '{0} [backup] {1}' -f (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'), $Mensaje
    Add-Content -LiteralPath $logFile -Value $linea -Encoding UTF8
}

$utf8 = New-Object System.Text.UTF8Encoding($false)
$estadoPath = Join-Path $OpsRoot 'estado-backup.json'
function Save-BackupState {
    param([bool]$Ok, [string]$Resultado)

    $previo = Read-StateJson $estadoPath
    $previo['ultimoIntento'] = $Ahora.ToString('o')
    $previo['ultimoResultado'] = $Resultado
    if ($Ok) {
        $previo['ultimoExito'] = $Ahora.ToString('o')
        $previo['destino'] = $destino
        $previo['usb'] = $usbDestino
        $previo['hash'] = $hashArchivo
        $previo['bytes'] = $tamano
        $previo['motivo'] = $Motivo
    }
    Write-StateJson $estadoPath $previo | Out-Null
}

# Ejecuta docker con la salida estandar redirigida en crudo a un archivo.
function Invoke-DockerToFile {
    param(
        [string]$Arguments,
        [string]$OutFile,
        [hashtable]$Environment = @{}
    )

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = 'docker'
    $psi.Arguments = $Arguments
    $psi.WorkingDirectory = $ProjectRoot
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.CreateNoWindow = $true
    foreach ($clave in $Environment.Keys) {
        $psi.EnvironmentVariables[$clave] = [string]$Environment[$clave]
    }

    $proc = New-Object System.Diagnostics.Process
    $proc.StartInfo = $psi
    try {
        [void]$proc.Start()
    }
    catch {
        return @{ codigo = -1; error = $_.Exception.Message }
    }

    $errTask = $proc.StandardError.ReadToEndAsync()
    $fs = [System.IO.File]::Create($OutFile)
    try {
        $proc.StandardOutput.BaseStream.CopyTo($fs)
    }
    finally {
        $fs.Dispose()
    }
    $err = $errTask.Result
    $proc.WaitForExit()
    return @{ codigo = $proc.ExitCode; error = $err }
}

$compose = 'compose -f docker-compose.yml'
$envPath = Join-Path $ProjectRoot '.env'
$composePath = Join-Path $ProjectRoot 'docker-compose.yml'

if (-not (Test-Path -LiteralPath $composePath)) {
    Write-OpsLog "abortado: falta docker-compose.yml en $ProjectRoot"
    exit 1
}
if (-not (Test-Path -LiteralPath $envPath)) {
    Write-OpsLog 'abortado: falta .env; no se puede leer la configuracion de la base'
    exit 1
}

$vars = ConvertFrom-DotEnv (Get-Content -LiteralPath $envPath -Raw)
$baseDatos = [string]$vars['MYSQL_DATABASE']
$claveRoot = [string]$vars['MYSQL_ROOT_PASSWORD']

if ([string]::IsNullOrWhiteSpace($baseDatos) -or [string]::IsNullOrWhiteSpace($claveRoot)) {
    Write-OpsLog 'abortado: .env sin MYSQL_DATABASE o MYSQL_ROOT_PASSWORD'
    exit 1
}
if ($baseDatos -notmatch '^[A-Za-z0-9_]+$') {
    Write-OpsLog 'abortado: MYSQL_DATABASE contiene caracteres no permitidos'
    exit 1
}

# 0) Lock con vencimiento de 2 h: impide backup/restore/update simultaneos.
$lockPath = Join-Path $OpsRoot '.lock'
if (-not $LockHeld) {
    if (Test-Path -LiteralPath $lockPath) {
        $contenidoLock = Get-Content -LiteralPath $lockPath -Raw -ErrorAction SilentlyContinue
        if (-not (Test-LockStale $contenidoLock $Ahora 120)) {
            Write-OpsLog 'abortado: ya hay una operacion de backup, restore o update en curso (lock vigente)'
            exit 1
        }
        Write-OpsLog 'lock vencido: se reemplaza'
    }
    $lockInfo = @{ createdAt = $Ahora.ToString('o'); pid = $PID; motivo = $Motivo } | ConvertTo-Json -Compress
    [System.IO.File]::WriteAllText($lockPath, $lockInfo, $utf8)
}

$exito = $false
$resultado = 'FALLIDO'
try {
    if (-not (Test-Path -LiteralPath $backupDir)) {
        New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
    }
    $existentes = @(Get-ChildItem -LiteralPath $backupDir -Directory |
        Where-Object { Test-BackupName $_.Name } |
        ForEach-Object { $_.Name })

    $stamp = Get-BackupStamp $Ahora '' $existentes
    $destino = Join-Path $backupDir $stamp
    New-Item -ItemType Directory -Force -Path $destino | Out-Null

# 1) Configuracion del entorno, para poder reconstruirlo.
Copy-Item -LiteralPath $composePath -Destination (Join-Path $destino 'docker-compose.yml') -Force
Copy-Item -LiteralPath $envPath -Destination (Join-Path $destino '.env') -Force

# 2) Logs de las ultimas 24 h de los servicios de la aplicacion.
foreach ($servicio in @('api', 'db', 'web')) {
    $archivoLog = Join-Path $destino "$servicio.log"
    $resultado = Invoke-DockerToFile -Arguments "$compose logs --no-color --since 24h $servicio" -OutFile $archivoLog
    if ($resultado.codigo -ne 0) {
        Write-OpsLog "advertencia: no se pudieron capturar logs de $servicio ($($resultado.error.Trim()))"
    }
}

# 3) Dump consistente de la base; la clave viaja por entorno, nunca por argumentos.
$dumpPath = Join-Path $destino 'db.sql'
$argumentosDump = "$compose exec -T -e MYSQL_PWD db mysqldump -u root --single-transaction --databases $baseDatos"
$dump = Invoke-DockerToFile -Arguments $argumentosDump -OutFile $dumpPath -Environment @{ MYSQL_PWD = $claveRoot }

$verificacion = Test-DumpFile $dumpPath
if ($dump.codigo -ne 0 -or -not $verificacion.valido) {
    New-Item -ItemType File -Path (Join-Path $destino 'INVALIDO') -Force | Out-Null
    $resultado = 'INVALIDO'
    $detalle = $dump.error.Trim()
    Write-OpsLog "backup INVALIDO ($stamp): codigo=$($dump.codigo); motivo=$($verificacion.motivo); error=$detalle"
    exit 1
}

# 4) Hash del dump local.
$hashDump = Get-FileSha256 $dumpPath
[System.IO.File]::WriteAllText((Join-Path $destino 'db.sql.sha256'), "$hashDump  db.sql`n", $utf8)

# 5) Cifrado del directorio con 7-Zip (AES-256 y cabeceras cifradas).
$claveBackup = [string]$env:OPS_BACKUP_PASSWORD
if ([string]::IsNullOrWhiteSpace($claveBackup)) {
    Write-OpsLog "backup local OK ($stamp) pero falta OPS_BACKUP_PASSWORD; no se cifra ni se copia"
    exit 1
}

$sieteZip = Get-Command 7z -ErrorAction SilentlyContinue
$sevenZipPath = $null
if ($null -ne $sieteZip) { $sevenZipPath = $sieteZip.Source }
elseif (Test-Path -LiteralPath 'C:\Program Files\7-Zip\7z.exe') { $sevenZipPath = 'C:\Program Files\7-Zip\7z.exe' }
if ([string]::IsNullOrWhiteSpace($sevenZipPath)) {
    Write-OpsLog "backup local OK ($stamp) pero 7-Zip no esta instalado; no se cifra ni se copia"
    exit 1
}

$archivo7z = Join-Path $backupDir "$stamp.7z"
if (Test-Path -LiteralPath $archivo7z) { Remove-Item -LiteralPath $archivo7z -Force }
$salidaCifrado = & $sevenZipPath @('a', "-p$claveBackup", '-mhe=on', '-t7z', $archivo7z, (Join-Path $destino '*')) 2>&1 | Out-String
$codigoCifrado = $LASTEXITCODE
if ($codigoCifrado -ne 0 -or -not (Test-Path -LiteralPath $archivo7z)) {
    if (Test-Path -LiteralPath $archivo7z) { Remove-Item -LiteralPath $archivo7z -Force }
    Write-OpsLog "backup local OK ($stamp) pero fallo el cifrado 7-Zip (codigo=$codigoCifrado); se conserva el local"
    exit 1
}
$hashArchivo = Get-FileSha256 $archivo7z

# 6) Copia al USB y verificacion en destino.
$usbDir = 'E:/backups'
if ($null -ne $config) {
    $configurado = Get-OpsProperty (Get-OpsProperty $config 'paths' $null) 'usbBackupDir' $null
    if (-not [string]::IsNullOrWhiteSpace([string]$configurado)) { $usbDir = [string]$configurado }
}
if (-not [System.IO.Path]::IsPathRooted($usbDir)) { $usbDir = Join-Path $ProjectRoot $usbDir }

if (-not (Test-UsbAvailable $usbDir)) {
    Write-OpsLog "backup local OK ($stamp); USB no disponible en $usbDir; se conserva el local y las copias previas"
    exit 1
}

$usbDestino = Join-Path $usbDir "$stamp.7z"
try {
    Copy-Item -LiteralPath $archivo7z -Destination $usbDestino -Force -ErrorAction Stop
}
catch {
    if (Test-Path -LiteralPath $usbDestino) { Remove-Item -LiteralPath $usbDestino -Force }
    Write-OpsLog "copia al USB fallida ($stamp); se borro el parcial y se conserva el local: $($_.Exception.Message)"
    exit 1
}

$hashUsb = Get-FileSha256 $usbDestino
if ($hashUsb -ne $hashArchivo) {
    Remove-Item -LiteralPath $usbDestino -Force
    Write-OpsLog "hash distinto en el USB ($stamp); se borro el parcial y se conserva el local"
    exit 1
}

$prueba7z = & $sevenZipPath @('t', "-p$claveBackup", $usbDestino) 2>&1 | Out-String
if ($LASTEXITCODE -ne 0) {
    Remove-Item -LiteralPath $usbDestino -Force
    Write-OpsLog "7z t fallo en el USB ($stamp); se borro el parcial y se conserva el local"
    exit 1
}

# 7) Retención: misma política en local y USB, con inválidos solo tras 24 h.
$carpetas = @(Get-ChildItem -LiteralPath $backupDir -Directory)
$validas = @()
foreach ($carpeta in $carpetas) {
    if (-not (Test-BackupName $carpeta.Name)) { continue }
    if (Test-Path -LiteralPath (Join-Path $carpeta.FullName 'INVALIDO')) {
        $fecha = ConvertFrom-BackupName $carpeta.Name
        if ($null -ne $fecha -and ($Ahora - $fecha).TotalHours -gt 24) {
            Remove-Item -LiteralPath $carpeta.FullName -Recurse -Force
            $par = Join-Path $backupDir ($carpeta.Name + '.7z')
            if (Test-Path -LiteralPath $par) { Remove-Item -LiteralPath $par -Force }
        }
    }
    else {
        $validas += $carpeta.Name
    }
}
$planLocal = Get-RetentionPlan $validas $Ahora
foreach ($nombre in $planLocal.borrar) {
    $ruta = Join-Path $backupDir $nombre
    if (Test-Path -LiteralPath $ruta) { Remove-Item -LiteralPath $ruta -Recurse -Force }
    $par = Join-Path $backupDir ($nombre + '.7z')
    if (Test-Path -LiteralPath $par) { Remove-Item -LiteralPath $par -Force }
}

$mapaUsb = @{}
$nombresUsb = @()
foreach ($archivo in @(Get-ChildItem -LiteralPath $usbDir -File -Filter '*.7z')) {
    $nombre = $archivo.Name -replace '\.7z$', ''
    if (Test-BackupName $nombre) {
        $nombresUsb += $nombre
        $mapaUsb[$nombre] = $archivo.FullName
    }
}
$planUsb = Get-RetentionPlan $nombresUsb $Ahora
foreach ($nombre in $planUsb.borrar) {
    Remove-Item -LiteralPath $mapaUsb[$nombre] -Force
}

$tamano = (Get-Item -LiteralPath $archivo7z).Length
$exito = $true
$resultado = 'OK'
Write-OpsLog "backup OK ($stamp): motivo=$Motivo; base=$baseDatos; local=$destino; 7z=$archivo7z; usb=$usbDestino; bytes=$tamano; sha256=$hashArchivo"
exit 0
}
finally {
    try {
        Save-BackupState -Ok $exito -Resultado $resultado
    }
    catch {
        Write-OpsLog "advertencia: no se pudo guardar estado-backup.json: $($_.Exception.Message)"
    }
    if (Test-Path -LiteralPath $lockPath) {
        if (-not $LockHeld) {
            Remove-Item -LiteralPath $lockPath -Force -ErrorAction SilentlyContinue
        }
    }
}
