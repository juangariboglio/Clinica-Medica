[CmdletBinding()]
param(
    [datetime]$Ahora = (Get-Date)
)

$ErrorActionPreference = 'Stop'
$OpsRoot = $PSScriptRoot
$ProjectRoot = Split-Path -Parent $OpsRoot

Import-Module (Join-Path $OpsRoot 'lib\common.psm1') -Force
Import-Module (Join-Path $OpsRoot 'lib\health-logic.psm1') -Force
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
    $linea = '{0} [health] {1}' -f (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'), $Mensaje
    Add-Content -LiteralPath $logFile -Value $linea -Encoding UTF8
}

$estadoPath = Join-Path $OpsRoot 'estado-salud.json'

function Send-OpsMail {
    param([string]$Asunto, [string]$Cuerpo, [string[]]$Destinos)

    if ($null -eq $config) {
        Write-OpsLog 'correo no enviado: falta ops/operacion.json'
        return $false
    }

    $mail = Get-OpsProperty $config 'mail' $null
    $smtpHost = [string](Get-OpsProperty $mail 'smtpHost' '')
    $smtpPort = [int](Get-OpsProperty $mail 'smtpPort' 587)
    $useStartTls = [bool](Get-OpsProperty $mail 'useStartTls' $true)
    $remitente = [string](Get-OpsProperty $mail 'from' '')
    $lista = @($Destinos)
    $claveSmtp = [string]$env:OPS_SMTP_PASSWORD

    if ([string]::IsNullOrWhiteSpace($smtpHost) -or [string]::IsNullOrWhiteSpace($remitente) -or $lista.Count -eq 0) {
        Write-OpsLog 'correo no enviado: operacion.json sin smtpHost, from o destinatarios'
        return $false
    }
    if ([string]::IsNullOrWhiteSpace($claveSmtp)) {
        Write-OpsLog 'correo no enviado: falta OPS_SMTP_PASSWORD'
        return $false
    }

    try {
        $segura = ConvertTo-SecureString $claveSmtp -AsPlainText -Force
        $credencial = New-Object System.Management.Automation.PSCredential($remitente, $segura)
        Send-MailMessage -SmtpServer $smtpHost -Port $smtpPort -UseSsl:$useStartTls `
            -From $remitente -To $lista -Subject $Asunto -Body $Cuerpo `
            -Encoding UTF8 -Credential $credencial -ErrorAction Stop
        Write-OpsLog "correo enviado a $($lista -join ', '): $Asunto"
        return $true
    }
    catch {
        Write-OpsLog "fallo al enviar correo (se reintenta en el proximo ciclo): $($_.Exception.Message)"
        return $false
    }
}

function Send-OpsAlert {
    param([string]$Asunto, [string]$Cuerpo)

    $mail = Get-OpsProperty $config 'mail' $null
    return (Send-OpsMail $Asunto $Cuerpo @(Get-OpsProperty $mail 'alertTo' @()))
}

function New-DockerStartInfo {
    param([string]$Arguments)

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = 'docker'
    $psi.Arguments = $Arguments
    $psi.WorkingDirectory = $ProjectRoot
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.CreateNoWindow = $true
    return $psi
}

function Invoke-DockerCapture {
    param([string]$Arguments, [hashtable]$Environment = @{})

    $psi = New-DockerStartInfo -Arguments $Arguments
    foreach ($clave in $Environment.Keys) {
        $psi.EnvironmentVariables[[string]$clave] = [string]$Environment[$clave]
    }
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

function Get-DiskStatus {
    param([string]$Ruta)

    try {
        $raiz = [System.IO.Path]::GetPathRoot($Ruta)
        if ([string]::IsNullOrWhiteSpace($raiz)) { throw "ruta sin unidad: $Ruta" }
        $unidad = New-Object System.IO.DriveInfo($raiz)
        if (-not $unidad.IsReady) {
            return @{ ok = $false; porcentaje = 0; libre = 0; total = 0; ruta = $raiz; error = "unidad $raiz no disponible" }
        }

        $libre = [double]$unidad.AvailableFreeSpace
        $total = [double]$unidad.TotalSize
        $porcentaje = 0
        if ($total -gt 0) { $porcentaje = [math]::Round(($libre * 100) / $total, 2) }
        return @{
            ok         = (Test-DiskSpace $libre $total 15)
            porcentaje = $porcentaje
            libre      = $libre
            total      = $total
            ruta       = $raiz
            error      = ''
        }
    }
    catch {
        return @{ ok = $false; porcentaje = 0; libre = 0; total = 0; ruta = $Ruta; error = $_.Exception.Message }
    }
}

$compose = 'compose -f docker-compose.yml'
$composePath = Join-Path $ProjectRoot 'docker-compose.yml'

if (-not (Test-Path -LiteralPath $composePath)) {
    Write-OpsLog "abortado: falta docker-compose.yml en $ProjectRoot"
    exit 1
}

# Estado de db, api y web; se exige running y healthy cuando el health exista.
$serviciosEsperados = @('db', 'api', 'web')
$ps = Invoke-DockerCapture "$compose ps --format json"
if ($ps.codigo -ne 0) {
    $contenedores = @{ ok = $false; fallos = @("docker compose ps: $($ps.error.Trim())") }
}
else {
    $contenedores = Test-ComposeServices $ps.salida $serviciosEsperados
}

# Health dentro de la red de Compose, sin publicar el puerto de la API.
$apiPort = '8080'
$envPath = Join-Path $ProjectRoot '.env'
$vars = @{}
if (Test-Path -LiteralPath $envPath) {
    $vars = ConvertFrom-DotEnv (Get-Content -LiteralPath $envPath -Raw)
    if (-not [string]::IsNullOrWhiteSpace([string]$vars['API_PORT'])) {
        $apiPort = [string]$vars['API_PORT']
    }
}
$health = Invoke-DockerCapture "$compose exec -T api wget -qO- http://localhost:$apiPort/actuator/health"
$estadoHealth = ConvertFrom-ContainerHealth $health.codigo $health.salida

# Disco del host donde viven el proyecto, los volumenes y los backups.
$disco = Get-DiskStatus $backupDir

$fallos = New-Object System.Collections.ArrayList
if ($estadoHealth -ne 'UP') {
    $detalle = $health.error.Trim()
    if ([string]::IsNullOrWhiteSpace($detalle)) {
        [void]$fallos.Add("health: $estadoHealth")
    }
    else {
        [void]$fallos.Add("health: $estadoHealth ($detalle)")
    }
}
if (-not $contenedores.ok) {
    foreach ($fallo in @($contenedores.fallos)) {
        [void]$fallos.Add([string]$fallo)
    }
}
if (-not $disco.ok) {
    if (-not [string]::IsNullOrWhiteSpace($disco.error)) {
        [void]$fallos.Add("disco: $($disco.error)")
    }
    else {
        [void]$fallos.Add(("disco: {0}% libre (<15%) en {1}" -f $disco.porcentaje, $disco.ruta))
    }
}

# Maquina de alertas: 3 fallos, un correo por ciclo, reenvio a 6 h y recuperacion.
$todoOk = ($fallos.Count -eq 0)
$estadoActual = Read-StateJson $estadoPath
$decision = Get-NextAlertState $estadoActual $todoOk $Ahora
$correoOk = $true
if ($decision.accion -ne 'ninguna') {
    $mensaje = Format-AlertMail $decision.accion $Ahora @($fallos)
    $correoOk = Send-OpsAlert $mensaje.asunto $mensaje.cuerpo
    Write-OpsLog "decision=$($decision.accion); correo=$correoOk"
}

$paraGuardar = Resolve-AlertState $estadoActual $decision $correoOk
$paraGuardar = $paraGuardar.Clone()
if ($decision.accion -eq 'recuperar') {
    $paraGuardar['componentes'] = @()
}
else {
    $paraGuardar['componentes'] = @($fallos)
}
$paraGuardar['actualizado'] = $Ahora.ToString('o')

# Resumen diario: un unico correo a la hora configurada, aunque haya fallos.
$horaResumen = '08:00'
if ($null -ne $config) {
    $programado = [string](Get-OpsProperty (Get-OpsProperty $config 'schedule' $null) 'summaryTime' '')
    if (-not [string]::IsNullOrWhiteSpace($programado)) { $horaResumen = $programado }
}
$ultimoResumen = Get-OpsProperty $estadoActual 'ultimoResumen' $null
$paraGuardar['ultimoResumen'] = $ultimoResumen

$yaEnviado = Test-SummaryAlreadySent $ultimoResumen $Ahora
if (Test-SummaryDue $Ahora $horaResumen $yaEnviado) {
    # 5xx del dia desde el log del contenedor api.
    $cantidad5xx = 0
    $inicioDia = $Ahora.Date.ToString('yyyy-MM-ddTHH:mm:ss', [System.Globalization.CultureInfo]::InvariantCulture)
    $logsApi = Invoke-DockerCapture "$compose logs --no-color --since $inicioDia api"
    if ($logsApi.codigo -eq 0) {
        $cantidad5xx = Count-Http5xx $logsApi.salida
    }
    else {
        Write-OpsLog "resumen: no se pudo leer el log de api ($($logsApi.error.Trim()))"
    }

    # Correos pendientes en la cola; si la base no responde queda "no disponible".
    $pendientes = $null
    $baseDatos = [string]$vars['MYSQL_DATABASE']
    $claveRoot = [string]$vars['MYSQL_ROOT_PASSWORD']
    if (-not [string]::IsNullOrWhiteSpace($baseDatos) -and -not [string]::IsNullOrWhiteSpace($claveRoot) -and $baseDatos -match '^[A-Za-z0-9_]+$') {
        $consulta = "SELECT COUNT(*) FROM envios_email WHERE estado = 'PENDIENTE'"
        $consultaArgs = "$compose exec -T -e MYSQL_PWD db mysql -u root -N -B -D $baseDatos -e `"$consulta`""
        $cola = Invoke-DockerCapture $consultaArgs @{ MYSQL_PWD = $claveRoot }
        if ($cola.codigo -eq 0 -and $cola.salida.Trim() -match '^\d+$') {
            $pendientes = [int]$cola.salida.Trim()
        }
        else {
            Write-OpsLog "resumen: cola de correos no disponible ($($cola.error.Trim()))"
        }
    }
    else {
        Write-OpsLog 'resumen: .env sin MYSQL_DATABASE o MYSQL_ROOT_PASSWORD; cola no disponible'
    }

    $estadoBackup = Read-StateJson (Join-Path $OpsRoot 'estado-backup.json')
    $ultimoExito = Get-OpsProperty $estadoBackup 'ultimoExito' $null
    $backup = @{
        fecha     = $ultimoExito
        resultado = [string](Get-OpsProperty $estadoBackup 'ultimoResultado' 'SIN DATOS')
        fresco    = Test-BackupFresh $ultimoExito $Ahora 24
    }

    $saludTexto = 'OK'
    if (-not $todoOk) {
        $saludTexto = 'FALLO (' + (@($fallos) -join '; ') + ')'
    }

    $resumen = Format-SummaryMail $Ahora $saludTexto $backup $disco $cantidad5xx $pendientes
    $mailConfig = Get-OpsProperty $config 'mail' $null
    $destinosResumen = @(Get-OpsProperty $mailConfig 'to' @())
    $resumenOk = Send-OpsMail $resumen.asunto $resumen.cuerpo $destinosResumen
    Write-OpsLog "resumen diario: correo=$resumenOk; 5xx=$cantidad5xx; pendientes=$pendientes"
    if ($resumenOk) {
        $paraGuardar['ultimoResumen'] = $Ahora.ToString('o')
    }
}

Write-StateJson $estadoPath $paraGuardar | Out-Null

if ($fallos.Count -eq 0) {
    Write-OpsLog ("health OK: api=UP; contenedores=db,api,web; disco={0}% libre en {1}" -f $disco.porcentaje, $disco.ruta)
    exit 0
}

Write-OpsLog ("health FALLO: " + (@($fallos) -join '; '))
exit 1
