[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$OpsRoot = $PSScriptRoot
$ProjectRoot = Split-Path -Parent $OpsRoot

Import-Module (Join-Path $OpsRoot 'lib\common.psm1') -Force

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
    try {
        if (-not (Test-Path -LiteralPath $logsDir)) {
            New-Item -ItemType Directory -Force -Path $logsDir | Out-Null
        }
        $linea = '{0} [install-tasks] {1}' -f (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'), $Mensaje
        Add-Content -LiteralPath $logFile -Value $linea -Encoding UTF8
    }
    catch {
        Write-Warning "no se pudo escribir logs/ops.log: $($_.Exception.Message)"
    }
}

$backupTime = '20:00'
$summaryTime = '08:00'
if ($null -ne $config) {
    $programado = Get-OpsProperty $config 'schedule' $null
    $valor = [string](Get-OpsProperty $programado 'backupTime' '')
    if (-not [string]::IsNullOrWhiteSpace($valor)) { $backupTime = $valor }
    $valor = [string](Get-OpsProperty $programado 'summaryTime' '')
    if (-not [string]::IsNullOrWhiteSpace($valor)) { $summaryTime = $valor }
}

$plan = Get-OpsTaskPlan $OpsRoot $backupTime $summaryTime
$fallos = New-Object System.Collections.ArrayList

foreach ($tarea in $plan) {
    if (-not (Test-Path -LiteralPath $tarea.script)) {
        Write-OpsLog "advertencia: aun no existe $($tarea.script); la tarea queda registrada"
    }

    $linea = Get-SchTasksCommandLine $tarea
    try {
        $proceso = Start-Process -FilePath 'schtasks.exe' -ArgumentList $linea -Wait -PassThru -NoNewWindow
        $codigo = $proceso.ExitCode
    }
    catch {
        $codigo = -1
        Write-OpsLog "fallo al invocar schtasks para $($tarea.nombre): $($_.Exception.Message)"
    }

    if ($codigo -eq 0) {
        Write-OpsLog "tarea registrada: $($tarea.nombre) $($tarea.frecuencia) $($tarea.hora)"
    }
    else {
        [void]$fallos.Add($tarea.nombre)
        Write-OpsLog "tarea NO registrada: $($tarea.nombre) (codigo=$codigo)"
    }
}

if ($fallos.Count -eq 0) {
    Write-OpsLog "4 tareas registradas o actualizadas con /Create /F: $((@($plan | ForEach-Object { $_.nombre })) -join ', ')"
    exit 0
}

Write-OpsLog "install-tasks FALLO: $($fallos -join ', ')"
exit 1
