[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$Version,
    [Parameter(Mandatory = $true)]
    [string]$Responsable,
    [datetime]$Ahora = (Get-Date)
)

$ErrorActionPreference = 'Stop'
$OpsRoot = $PSScriptRoot
$ProjectRoot = Split-Path -Parent $OpsRoot

Import-Module (Join-Path $OpsRoot 'lib\common.psm1') -Force
Import-Module (Join-Path $OpsRoot 'lib\version-logic.psm1') -Force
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
    $linea = '{0} [update] {1}' -f (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'), $Mensaje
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
        $psi.EnvironmentVariables[[string]$clave] = [string]$Environment[$clave]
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

$compose = 'compose -f docker-compose.yml'
$composePath = Join-Path $ProjectRoot 'docker-compose.yml'
$envPath = Join-Path $ProjectRoot '.env'
$estadoPath = Join-Path $OpsRoot 'estado-deploy.json'
$lockPath = Join-Path $OpsRoot '.lock'
$registroPath = Join-Path $ProjectRoot 'docs\operacion\registro-versiones.md'

function Save-DeployState {
    param([string]$Resultado, [string]$Actual, [string]$Intentada, [string]$Health)

    $estado = Read-StateJson $estadoPath
    if ([string]::IsNullOrWhiteSpace([string](Get-OpsProperty $estado 'actual' ''))) {
        $estado['actual'] = $Actual
    }
    if ($Resultado -eq 'OK') { $estado['actual'] = $Intentada }
    $estado['anterior'] = $Actual
    $estado['intentada'] = $Intentada
    $estado['resultado'] = $Resultado
    $estado['health'] = $Health
    $estado['actualizado'] = $Ahora.ToString('o')
    $estado['responsable'] = $Responsable
    Write-StateJson $estadoPath $estado | Out-Null
}

function Add-VersionLog {
    param([string]$Resultado, [string]$Notas = '')

    if (-not (Test-Path -LiteralPath $registroPath)) {
        Write-OpsLog "no se pudo registrar el update: falta $registroPath"
        return
    }
    try {
        $contenido = Get-Content -LiteralPath $registroPath -Raw -Encoding UTF8
        $nuevo = Add-VersionLogRow $contenido $actual $nueva $Resultado (Get-Date) $Responsable $Notas
        [System.IO.File]::WriteAllText($registroPath, $nuevo, $utf8)
        Write-OpsLog "registro de versiones actualizado: $Resultado $actual -> $nueva"
    }
    catch {
        Write-OpsLog "no se pudo registrar el update: $($_.Exception.Message)"
    }
}

function Send-UpdateAlert {
    param([string]$Cuerpo)

    if ($null -eq $config) {
        Write-OpsLog 'alerta no enviada: falta ops/operacion.json'
        return $false
    }

    $mail = Get-OpsProperty $config 'mail' $null
    $smtpHost = [string](Get-OpsProperty $mail 'smtpHost' '')
    $smtpPort = [int](Get-OpsProperty $mail 'smtpPort' 587)
    $useStartTls = [bool](Get-OpsProperty $mail 'useStartTls' $true)
    $remitente = [string](Get-OpsProperty $mail 'from' '')
    $destinos = @(Get-OpsProperty $mail 'alertTo' @())
    $claveSmtp = [string]$env:OPS_SMTP_PASSWORD

    if ([string]::IsNullOrWhiteSpace($smtpHost) -or [string]::IsNullOrWhiteSpace($remitente) -or $destinos.Count -eq 0) {
        Write-OpsLog 'alerta no enviada: operacion.json sin smtpHost, from o alertTo'
        return $false
    }
    if ([string]::IsNullOrWhiteSpace($claveSmtp)) {
        Write-OpsLog 'alerta no enviada: falta OPS_SMTP_PASSWORD'
        return $false
    }

    try {
        $segura = ConvertTo-SecureString $claveSmtp -AsPlainText -Force
        $credencial = New-Object System.Management.Automation.PSCredential($remitente, $segura)
        Send-MailMessage -SmtpServer $smtpHost -Port $smtpPort -UseSsl:$useStartTls `
            -From $remitente -To $destinos -Subject 'ClinicaMedica: update fallido, restore necesario' `
            -Body $Cuerpo -Encoding UTF8 -Credential $credencial -ErrorAction Stop
        Write-OpsLog "alerta de update enviada a $($destinos -join ', ')"
        return $true
    }
    catch {
        Write-OpsLog "alerta de update no enviada: $($_.Exception.Message)"
        return $false
    }
}

function Wait-ApiHealth {
    param([string]$ApiPort)

    $limite = (Get-Date).AddMinutes(5)
    $estado = 'UNKNOWN'
    while ((Get-Date) -lt $limite) {
        $health = Invoke-DockerCapture "$compose exec -T api wget -qO- http://localhost:$ApiPort/actuator/health"
        $estado = ConvertFrom-ContainerHealth $health.codigo $health.salida
        if ($estado -eq 'UP') { break }
        Start-Sleep -Seconds 10
    }
    return $estado
}

function Invoke-Smoke {
    param([string]$BaseUrl, [string]$Usuario, [string]$Clave)

    $resultado = @{ health = 'UP'; login = $false; consultas = $false; detalle = '' }
    $loginUrl = $BaseUrl.TrimEnd('/') + '/api/login'
    $cuerpo = @{ login = $Usuario; clave = $Clave } | ConvertTo-Json -Compress

    try {
        $respuesta = Invoke-RestMethod -Uri $loginUrl -Method Post `
            -ContentType 'application/json; charset=utf-8' -Body $cuerpo -TimeoutSec 30
    }
    catch {
        $resultado.detalle = "login fallo: $($_.Exception.Message)"
        return $resultado
    }
    if (-not (Test-SmokeLoginResponse $respuesta)) {
        $resultado.detalle = 'login sin jwtToken'
        return $resultado
    }
    $resultado.login = $true

    $token = [string]$respuesta.jwtToken
    $consultasUrl = $BaseUrl.TrimEnd('/') + '/api/consultas'
    try {
        $consulta = Invoke-WebRequest -Uri $consultasUrl -Method Get -UseBasicParsing -TimeoutSec 30 `
            -Headers @{ Authorization = "Bearer $token" }
    }
    catch {
        $resultado.detalle = "consultas fallo: $($_.Exception.Message)"
        return $resultado
    }
    if ($consulta.StatusCode -eq 200) {
        $resultado.consultas = $true
    }
    else {
        $resultado.detalle = "consultas devolvio HTTP $($consulta.StatusCode)"
    }
    return $resultado
}

if (-not (Test-Path -LiteralPath $composePath)) {
    Write-OpsLog "abortado: falta docker-compose.yml en $ProjectRoot"
    exit 1
}
if (-not (Test-Path -LiteralPath $envPath)) {
    Write-OpsLog 'abortado: falta .env; no se puede leer la version desplegada'
    exit 1
}
if ([string]::IsNullOrWhiteSpace($Responsable)) {
    Write-OpsLog 'abortado: -Responsable no puede estar vacio'
    exit 1
}

$vars = ConvertFrom-DotEnv (Get-Content -LiteralPath $envPath -Raw)
$estadoDeploy = Read-StateJson $estadoPath
$actual = [string](Get-OpsProperty $estadoDeploy 'actual' '')
if ([string]::IsNullOrWhiteSpace($actual)) {
    $actual = [string]$vars['APP_VERSION']
}
if ([string]::IsNullOrWhiteSpace($actual)) {
    Write-OpsLog 'abortado: no hay version desplegada (estado-deploy.json ni APP_VERSION en .env)'
    exit 1
}
$actual = $actual.Trim()
if ($actual -match '^[vV]') { $actual = $actual.Substring(1) }

# 1) Validar formato, no-op y downgrade antes de tocar imagenes o contenedores.
try {
    $decision = Get-UpdateDecision $actual $Version $true $true
}
catch {
    Write-OpsLog "abortado: $($_.Exception.Message)"
    exit 1
}
if ($decision.accion -eq 'noop') {
    Write-OpsLog "sin cambios: $($decision.motivo)"
    exit 0
}
if ($decision.accion -eq 'abortar') {
    Write-OpsLog "abortado: $($decision.motivo)"
    exit 1
}
$nueva = [string]$decision.version

# 2) Las dos imagenes deben existir localmente antes del backup. El servidor no
#    construye imagenes: solo usa etiquetas ya cargadas (docker image inspect).
$apiImagen = Invoke-DockerCapture "image inspect vollmed/api:$nueva"
$webImagen = Invoke-DockerCapture "image inspect vollmed/web:$nueva"
$apiExiste = ($apiImagen.codigo -eq 0)
$webExiste = ($webImagen.codigo -eq 0)
$decision = Get-UpdateDecision $actual $nueva $apiExiste $webExiste
if ($decision.accion -eq 'abortar') {
    Write-OpsLog "abortado: $($decision.motivo)"
    exit 1
}

# Sin una etiqueta anterior valida no hay rollback posible: no se actualiza.
$etiquetaAnterior = Get-RollbackTarget $actual $nueva
if ($null -eq $etiquetaAnterior) {
    Write-OpsLog "abortado: no hay etiqueta anterior valida para volver desde $nueva"
    exit 1
}

# Credenciales del smoke (login y listado de consultas). Se validan antes del
# backup para no dejar el sistema a medio actualizar.
$smokeUsuario = [string]$env:OPS_SMOKE_USER
if ([string]::IsNullOrWhiteSpace($smokeUsuario) -and $null -ne $config) {
    $smokeUsuario = [string](Get-OpsProperty (Get-OpsProperty $config 'smoke' $null) 'usuario' '')
}
$smokeClave = [string]$env:OPS_SMOKE_PASSWORD
$smokeBaseUrl = 'http://127.0.0.1:8080'
if ($null -ne $config) {
    $configurado = Get-OpsProperty (Get-OpsProperty $config 'smoke' $null) 'baseUrl' $null
    if (-not [string]::IsNullOrWhiteSpace([string]$configurado)) { $smokeBaseUrl = [string]$configurado }
}
if ([string]::IsNullOrWhiteSpace($smokeUsuario) -or [string]::IsNullOrWhiteSpace($smokeClave)) {
    Write-OpsLog 'abortado: faltan OPS_SMOKE_USER u OPS_SMOKE_PASSWORD para el smoke test'
    exit 1
}

# 3) Lock compartido con backup/restore: la actualizacion no corre en paralelo.
if (Test-Path -LiteralPath $lockPath) {
    $contenidoLock = Get-Content -LiteralPath $lockPath -Raw -ErrorAction SilentlyContinue
    if (-not (Test-LockStale $contenidoLock $Ahora 120)) {
        Write-OpsLog 'abortado: ya hay una operacion de backup, restore o update en curso (lock vigente)'
        exit 1
    }
    Write-OpsLog 'lock vencido: se reemplaza'
}
$lockInfo = @{ createdAt = $Ahora.ToString('o'); pid = $PID; motivo = 'pre-update' } | ConvertTo-Json -Compress
[System.IO.File]::WriteAllText($lockPath, $lockInfo, $utf8)
$lockTomado = $true

try {
    # 4) Backup previo obligatorio; si falla, no se toca ningun contenedor.
    Write-OpsLog "creando backup previo al update $actual -> $nueva"
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $OpsRoot 'backup.ps1') -Motivo 'pre-update' -LockHeld
    if ($LASTEXITCODE -ne 0) {
        Save-DeployState -Resultado 'FALLIDO' -Actual $actual -Intentada $nueva -Health 'SIN CAMBIOS'
        Write-OpsLog 'abortado: fallo el backup previo; la version desplegada no se toco'
        exit 1
    }

    # 5) Levantar la etiqueta nueva sin construir en el servidor.
    $up = Invoke-DockerCapture "$compose up -d --no-build" @{ APP_VERSION = $nueva }
    if ($up.codigo -ne 0) {
        Save-DeployState -Resultado 'FALLIDO' -Actual $actual -Intentada $nueva -Health 'NO'
        Add-VersionLog 'FALLIDO' "docker compose up fallo; la version desplegada no se toco"
        Write-OpsLog "update FALLIDO ($actual -> $nueva): docker compose up devolvio $($up.codigo): $($up.error.Trim())"
        exit 1
    }

    # 6) Esperar health en UP durante 5 minutos y ejecutar el smoke test.
    $apiPort = '8080'
    if (-not [string]::IsNullOrWhiteSpace([string]$vars['API_PORT'])) {
        $apiPort = [string]$vars['API_PORT']
    }
    $estadoHealth = Wait-ApiHealth $apiPort
    $smokeOk = $false
    $smokeDetalle = 'no ejecutado: health no alcanzo UP'
    if ($estadoHealth -eq 'UP') {
        $smoke = Invoke-Smoke $smokeBaseUrl $smokeUsuario $smokeClave
        $smokeOk = ([bool]$smoke.login -and [bool]$smoke.consultas)
        $smokeDetalle = [string]$smoke.detalle
        if (-not $smokeOk -and [string]::IsNullOrWhiteSpace($smokeDetalle)) {
            $smokeDetalle = 'smoke incompleto'
        }
    }

    if ($estadoHealth -ne 'UP' -or -not $smokeOk) {
        # 7) Rollback automatico con la etiqueta anterior y su propia espera.
        Write-OpsLog "rollback ($actual -> $nueva): health=$estadoHealth smoke=$smokeOk $smokeDetalle"
        $rollback = Invoke-DockerCapture "$compose up -d --no-build" @{ APP_VERSION = $actual }
        $rollbackHealth = 'NO'
        if ($rollback.codigo -eq 0) {
            $rollbackHealth = Wait-ApiHealth $apiPort
        }
        else {
            Write-OpsLog "rollback: docker compose up devolvio $($rollback.codigo): $($rollback.error.Trim())"
        }

        $outcome = Get-UpdateOutcome $estadoHealth $smokeOk $rollbackHealth
        Save-DeployState -Resultado $outcome.resultado -Actual $actual -Intentada $nueva -Health $rollbackHealth

        if ($outcome.derivarRestore) {
            $cuerpo = @"
Update fallido en la clinica.

Version desplegada: $actual
Version intentada: $nueva
Health nueva: $estadoHealth
Smoke: $smokeOk ($smokeDetalle)
Health del rollback: $rollbackHealth

El rollback no recupero el servicio. Ejecutar el restore del runbook
(docs/operacion/runbook.md, seccion 8) con el backup previo al update.
"@
            Send-UpdateAlert $cuerpo | Out-Null
            Add-VersionLog 'FALLIDO' $outcome.motivo
            Write-OpsLog "update FALLIDO ($actual -> $nueva): $($outcome.motivo); restaurar desde el backup previo"
        }
        else {
            if ($outcome.resultado -eq 'ROLLBACK') {
                Add-VersionLog 'ROLLBACK' $outcome.motivo
                Write-OpsLog "update ROLLBACK ($actual -> $nueva): $($outcome.motivo); la etiqueta anterior quedo activa"
            }
            else {
                Add-VersionLog 'FALLIDO' $outcome.motivo
                Write-OpsLog "update sin resultado esperado ($actual -> $nueva): $($outcome.motivo)"
            }
        }
        exit 1
    }

    # 8) Persistir la etiqueta para los proximos arranques y el estado del deploy.
    $textoEnv = Get-Content -LiteralPath $envPath -Raw
    $textoNuevo = Set-DotEnvValue $textoEnv 'APP_VERSION' $nueva
    [System.IO.File]::WriteAllText($envPath, $textoNuevo, $utf8)
    Save-DeployState -Resultado 'OK' -Actual $actual -Intentada $nueva -Health 'UP'
    Add-VersionLog 'OK' 'health UP; smoke login y consultas OK'
    Write-OpsLog "update OK ($actual -> $nueva): responsable=$Responsable; health=UP; smoke login+consultas OK"
    exit 0
}
finally {
    if ($lockTomado -and (Test-Path -LiteralPath $lockPath)) {
        Remove-Item -LiteralPath $lockPath -Force -ErrorAction SilentlyContinue
    }
}
