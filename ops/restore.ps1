[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$Backup,
    [switch]$Confirm,
    [datetime]$Ahora = (Get-Date)
)

$ErrorActionPreference = 'Stop'
$OpsRoot = $PSScriptRoot
$ProjectRoot = Split-Path -Parent $OpsRoot

Import-Module (Join-Path $OpsRoot 'lib\common.psm1') -Force
Import-Module (Join-Path $OpsRoot 'lib\backup-logic.psm1') -Force
Import-Module (Join-Path $OpsRoot 'lib\health-logic.psm1') -Force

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
    $linea = '{0} [restore] {1}' -f (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'), $Mensaje
    Add-Content -LiteralPath $logFile -Value $linea -Encoding UTF8
}

$utf8 = New-Object System.Text.UTF8Encoding($false)

function New-DockerStartInfo {
    param([string]$Arguments, [hashtable]$Environment = @{})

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
    return $psi
}

function Invoke-DockerCapture {
    param([string]$Arguments, [hashtable]$Environment = @{})

    $psi = New-DockerStartInfo -Arguments $Arguments -Environment $Environment
    $proc = New-Object System.Diagnostics.Process
    $proc.StartInfo = $psi
    try {
        [void]$proc.Start()
    }
    catch {
        return @{ codigo = -1; salida = ''; error = $_.Exception.Message }
    }

    $outTask = $proc.StandardOutput.ReadToEndAsync()
    $errTask = $proc.StandardError.ReadToEndAsync()
    $proc.WaitForExit()
    return @{ codigo = $proc.ExitCode; salida = $outTask.Result; error = $errTask.Result }
}

function Invoke-DockerWithFile {
    param([string]$Arguments, [string]$InFile, [hashtable]$Environment = @{})

    $psi = New-DockerStartInfo -Arguments $Arguments -Environment $Environment
    $psi.RedirectStandardInput = $true
    $proc = New-Object System.Diagnostics.Process
    $proc.StartInfo = $psi
    try {
        [void]$proc.Start()
    }
    catch {
        return @{ codigo = -1; salida = ''; error = $_.Exception.Message }
    }

    $outTask = $proc.StandardOutput.ReadToEndAsync()
    $errTask = $proc.StandardError.ReadToEndAsync()
    $fs = [System.IO.File]::OpenRead($InFile)
    try {
        $fs.CopyTo($proc.StandardInput.BaseStream)
    }
    finally {
        $fs.Dispose()
        $proc.StandardInput.Close()
    }
    $proc.WaitForExit()
    return @{ codigo = $proc.ExitCode; salida = $outTask.Result; error = $errTask.Result }
}

function Get-SevenZipPath {
    $comando = Get-Command 7z -ErrorAction SilentlyContinue
    if ($null -ne $comando) { return $comando.Source }
    if (Test-Path -LiteralPath 'C:\Program Files\7-Zip\7z.exe') { return 'C:\Program Files\7-Zip\7z.exe' }
    return $null
}

$compose = 'compose -f docker-compose.yml'
$composePath = Join-Path $ProjectRoot 'docker-compose.yml'
$envPath = Join-Path $ProjectRoot '.env'

if (-not (Test-Path -LiteralPath $composePath)) {
    Write-OpsLog "abortado: falta docker-compose.yml en $ProjectRoot"
    exit 1
}

# 0) Lock con vencimiento de 2 h: impide backup/restore/update simultaneos.
$lockPath = Join-Path $OpsRoot '.lock'
if (Test-Path -LiteralPath $lockPath) {
    $contenidoLock = Get-Content -LiteralPath $lockPath -Raw -ErrorAction SilentlyContinue
    if (-not (Test-LockStale $contenidoLock $Ahora 120)) {
        Write-OpsLog 'abortado: ya hay una operacion de backup, restore o update en curso (lock vigente)'
        exit 1
    }
    Write-OpsLog 'lock vencido: se reemplaza'
}
$lockInfo = @{ createdAt = $Ahora.ToString('o'); pid = $PID; motivo = 'restore' } | ConvertTo-Json -Compress
[System.IO.File]::WriteAllText($lockPath, $lockInfo, $utf8)

$temp = $null
try {
    if (-not [System.IO.Path]::IsPathRooted($Backup)) {
        $Backup = Join-Path (Get-Location).Path $Backup
    }
    $archivo7z = Get-RestoreArchivePath $Backup
    if ([string]::IsNullOrWhiteSpace($archivo7z) -or -not (Test-Path -LiteralPath $archivo7z)) {
        Write-OpsLog "abortado: no se encontro el backup $archivo7z"
        exit 1
    }
    $carpeta = [System.IO.Path]::GetDirectoryName($archivo7z)
    $stamp = [System.IO.Path]::GetFileNameWithoutExtension($archivo7z)

    $claveBackup = [string]$env:OPS_BACKUP_PASSWORD
    if ([string]::IsNullOrWhiteSpace($claveBackup)) {
        Write-OpsLog 'abortado: falta OPS_BACKUP_PASSWORD; no se puede descifrar el backup'
        exit 1
    }

    $sevenZipPath = Get-SevenZipPath
    if ([string]::IsNullOrWhiteSpace($sevenZipPath)) {
        Write-OpsLog 'abortado: 7-Zip no esta instalado'
        exit 1
    }

    # 1) Integridad del archivo antes de tocar la base.
    $prueba7z = & $sevenZipPath @('t', "-p$claveBackup", $archivo7z) 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0) {
        Write-OpsLog "abortado: 7z t fallo para $archivo7z; la base no se toco"
        exit 1
    }

    $temp = Join-Path ([System.IO.Path]::GetTempPath()) ('ops-restore-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Force -Path $temp | Out-Null
    $extraccion = & $sevenZipPath @('x', "-p$claveBackup", '-y', "-o$temp", $archivo7z) 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0) {
        Write-OpsLog "abortado: 7z x fallo para $archivo7z; la base no se toco"
        exit 1
    }

    $dbSql = Join-Path $temp 'db.sql'
    $verificacion = Test-DumpFile $dbSql
    if (-not $verificacion.valido) {
        Write-OpsLog "abortado: el dump extraido no es valido ($($verificacion.motivo)); la base no se toco"
        exit 1
    }

    # 2) Hash del dump contra el sidecar del backup local, si existe.
    $shaPath = Join-Path (Join-Path $carpeta $stamp) 'db.sql.sha256'
    if (Test-Path -LiteralPath $shaPath) {
        $esperado = (Get-Content -LiteralPath $shaPath -Raw).Trim().Split(' ')[0]
        $obtenido = Get-FileSha256 $dbSql
        if ($obtenido -ne $esperado) {
            Write-OpsLog "abortado: hash distinto para $stamp; la base no se toco"
            exit 1
        }
    }
    else {
        Write-OpsLog "aviso: sin db.sql.sha256 para $stamp; se valido con 7z t y Test-DumpFile"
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

    # 3) Si la base tiene datos, exigir -Confirm y crear backup de seguridad.
    $consulta = 'SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_rows > 0'
    $consultaArgs = "$compose exec -T -e MYSQL_PWD db mysql -u root -N -B -D $baseDatos -e `"$consulta`""
    $conteo = Invoke-DockerCapture -Arguments $consultaArgs -Environment @{ MYSQL_PWD = $claveRoot }
    if ($conteo.codigo -ne 0) {
        Write-OpsLog "abortado: no se pudo comprobar si la base tiene datos ($($conteo.error.Trim()))"
        exit 1
    }
    $tablasConDatos = ConvertFrom-TableCount $conteo.salida
    if (Test-RestoreConfirmRequired $tablasConDatos) {
        if (-not $Confirm) {
            Write-OpsLog "abortado: la base tiene $tablasConDatos tablas con datos; repetir con -Confirm"
            exit 1
        }

        Write-OpsLog "creando backup de seguridad pre-restore ($tablasConDatos tablas con datos)"
        & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $OpsRoot 'backup.ps1') -Motivo 'pre-restore' -LockHeld
        if ($LASTEXITCODE -ne 0) {
            Write-OpsLog 'abortado: fallo el backup de seguridad pre-restore; la base no se toco'
            exit 1
        }
    }

    # 4) Detener solo la aplicacion; la base sigue arriba para importar.
    $stop = Invoke-DockerCapture "$compose stop api web"
    if ($stop.codigo -ne 0) {
        Write-OpsLog "abortado: no se pudo detener api/web ($($stop.error.Trim()))"
        exit 1
    }

    # 5) Importar solo la base; .env y docker-compose.yml no se sobrescriben.
    $import = Invoke-DockerWithFile -Arguments "$compose exec -T -e MYSQL_PWD db mysql -u root" -InFile $dbSql -Environment @{ MYSQL_PWD = $claveRoot }
    if ($import.codigo -ne 0) {
        Write-OpsLog "restore FALLIDO ($stamp): la importacion de la base devolvio $($import.codigo): $($import.error.Trim())"
        exit 1
    }

    # 6) Arrancar y esperar health en UP hasta 5 minutos.
    $up = Invoke-DockerCapture "$compose up -d --no-build"
    if ($up.codigo -ne 0) {
        Write-OpsLog "restore FALLIDO ($stamp): docker compose up devolvio $($up.codigo): $($up.error.Trim())"
        exit 1
    }

    $apiPort = '8080'
    if (-not [string]::IsNullOrWhiteSpace([string]$vars['API_PORT'])) { $apiPort = [string]$vars['API_PORT'] }
    $limite = (Get-Date).AddMinutes(5)
    $estadoHealth = 'UNKNOWN'
    while ((Get-Date) -lt $limite) {
        $health = Invoke-DockerCapture "$compose exec -T api wget -qO- http://localhost:$apiPort/actuator/health"
        $estadoHealth = ConvertFrom-ContainerHealth $health.codigo $health.salida
        if ($estadoHealth -eq 'UP') { break }
        Start-Sleep -Seconds 10
    }
    if ($estadoHealth -ne 'UP') {
        Write-OpsLog "restore FALLIDO ($stamp): health quedo en $estadoHealth tras 5 minutos"
        exit 1
    }

    # 7) Verificar login con credenciales de smoke; nunca se registra la clave.
    $usuario = [string]$env:OPS_SMOKE_USER
    if ([string]::IsNullOrWhiteSpace($usuario) -and $null -ne $config) {
        $usuario = [string](Get-OpsProperty (Get-OpsProperty $config 'smoke' $null) 'usuario' '')
    }
    $claveSmoke = [string]$env:OPS_SMOKE_PASSWORD
    if ([string]::IsNullOrWhiteSpace($usuario) -or [string]::IsNullOrWhiteSpace($claveSmoke)) {
        Write-OpsLog 'restore FALLIDO: faltan OPS_SMOKE_USER u OPS_SMOKE_PASSWORD para verificar el login'
        exit 1
    }

    $baseUrl = 'http://127.0.0.1:8080'
    if ($null -ne $config) {
        $configurado = Get-OpsProperty (Get-OpsProperty $config 'smoke' $null) 'baseUrl' $null
        if (-not [string]::IsNullOrWhiteSpace([string]$configurado)) { $baseUrl = [string]$configurado }
    }
    $loginUrl = $baseUrl.TrimEnd('/') + '/api/login'
    $cuerpo = @{ login = $usuario; clave = $claveSmoke } | ConvertTo-Json -Compress

    try {
        $respuesta = Invoke-RestMethod -Uri $loginUrl -Method Post -ContentType 'application/json; charset=utf-8' -Body $cuerpo -TimeoutSec 30
    }
    catch {
        Write-OpsLog "restore FALLIDO ($stamp): login fallo en $loginUrl ($($_.Exception.Message))"
        exit 1
    }
    if (-not (Test-SmokeLoginResponse $respuesta)) {
        Write-OpsLog "restore FALLIDO ($stamp): login sin jwtToken"
        exit 1
    }

    Write-OpsLog "restore OK ($stamp): base=$baseDatos; health=UP; login verificado"
    exit 0
}
finally {
    if ($null -ne $temp -and (Test-Path -LiteralPath $temp)) {
        Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
    }
    if (Test-Path -LiteralPath $lockPath) {
        Remove-Item -LiteralPath $lockPath -Force -ErrorAction SilentlyContinue
    }
}
