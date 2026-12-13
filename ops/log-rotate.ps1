[CmdletBinding()]
param(
    [datetime]$Ahora = (Get-Date)
)

$ErrorActionPreference = 'Stop'
$OpsRoot = $PSScriptRoot
$ProjectRoot = Split-Path -Parent $OpsRoot

Import-Module (Join-Path $OpsRoot 'lib\common.psm1') -Force
Import-Module (Join-Path $OpsRoot 'lib\logs-logic.psm1') -Force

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
    $linea = '{0} [log-rotate] {1}' -f (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'), $Mensaje
    Add-Content -LiteralPath $logFile -Value $linea -Encoding UTF8
}

$utf8 = New-Object System.Text.UTF8Encoding($false)
$serviciosDir = Join-Path $logsDir 'servicios'
$servicios = @('api', 'db', 'redis', 'web')
$compose = 'compose -f docker-compose.yml'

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
    # Los logs se archivan en UTF-8 sin perder acentos.
    $psi.StandardOutputEncoding = $utf8
    $psi.StandardErrorEncoding = $utf8
    return $psi
}

function Invoke-DockerCapture {
    param([string]$Arguments)

    $psi = New-DockerStartInfo -Arguments $Arguments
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

if (-not (Test-Path -LiteralPath $serviciosDir)) {
    New-Item -ItemType Directory -Force -Path $serviciosDir | Out-Null
}

$existentes = @()
if (Test-Path -LiteralPath $serviciosDir) {
    $existentes = @(Get-ChildItem -LiteralPath $serviciosDir -File -Filter '*.log.gz' | ForEach-Object { $_.Name })
}

$plan = Get-LogArchivePlan $servicios $existentes $Ahora 90
$fallos = 0

foreach ($item in @($plan.crear)) {
    $ruta = Join-Path $serviciosDir $item.archivo
    if (Test-Path -LiteralPath $ruta) {
        Write-OpsLog "saltado: $($item.archivo) ya existe"
        continue
    }

    $logs = Invoke-DockerCapture "$compose logs --no-color --since 24h $($item.servicio)"
    if ($logs.codigo -ne 0) {
        $fallos++
        Write-OpsLog "fallo al leer logs de $($item.servicio) (codigo=$($logs.codigo)): $($logs.error.Trim())"
        continue
    }

    try {
        $base64 = Compress-LogText $logs.salida
        $bytes = [Convert]::FromBase64String($base64)
        $temporal = $ruta + '.tmp'
        [System.IO.File]::WriteAllBytes($temporal, $bytes)
        Move-Item -LiteralPath $temporal -Destination $ruta -Force
        Write-OpsLog "archivado: $($item.archivo) ($($bytes.Length) bytes)"
    }
    catch {
        $fallos++
        if (Test-Path -LiteralPath ($ruta + '.tmp')) {
            Remove-Item -LiteralPath ($ruta + '.tmp') -Force -ErrorAction SilentlyContinue
        }
        Write-OpsLog "fallo al comprimir $($item.servicio): $($_.Exception.Message)"
    }
}

foreach ($nombre in @($plan.borrar)) {
    $ruta = Join-Path $serviciosDir $nombre
    try {
        Remove-Item -LiteralPath $ruta -Force -ErrorAction Stop
        Write-OpsLog "borrado por retencion de 90 dias: $nombre"
    }
    catch {
        $fallos++
        Write-OpsLog "no se pudo borrar $($nombre): $($_.Exception.Message)"
    }
}

if ($fallos -gt 0) {
    Write-OpsLog "log-rotate FALLO: $fallos problema(s)"
    exit 1
}

Write-OpsLog "log-rotate OK: fecha=$($plan.fecha); creados=$(@($plan.crear).Count); borrados=$(@($plan.borrar).Count)"
exit 0
