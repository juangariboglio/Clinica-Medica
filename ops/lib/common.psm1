function Get-OpsProperty {
    param($Object, [string]$Name, $Default = $null)
    if ($null -eq $Object) { return $Default }
    if ($Object -is [System.Collections.IDictionary]) {
        if ($Object.Contains($Name)) { return $Object[$Name] }
        return $Default
    }
    $propiedad = $Object.PSObject.Properties[$Name]
    if ($null -ne $propiedad) { return $propiedad.Value }
    return $Default
}

function Test-LockStale {
    param([string]$ContenidoLock, [datetime]$Ahora, [int]$MaxMinutos = 120)

    if ([string]::IsNullOrWhiteSpace($ContenidoLock)) { return $true }

    $creado = $null
    try {
        $obj = $ContenidoLock | ConvertFrom-Json
        $valor = Get-OpsProperty $obj 'createdAt' $null
        if (-not $valor) { $valor = Get-OpsProperty $obj 'startedAt' $null }
        if ($valor) { $creado = [datetime]$valor }
    }
    catch {
        $creado = $null
    }

    if ($null -eq $creado) {
        try { $creado = [datetime]$ContenidoLock } catch { return $true }
    }

    $edad = ($Ahora - $creado).TotalMinutes
    return ($edad -gt $MaxMinutos)
}

function Read-StateJson {
    param([string]$Path)

    if ([string]::IsNullOrWhiteSpace($Path) -or -not (Test-Path -LiteralPath $Path)) {
        return @{}
    }
    try {
        $raw = Get-Content -LiteralPath $Path -Raw -ErrorAction Stop
        if ([string]::IsNullOrWhiteSpace($raw)) { return @{} }
        $obj = $raw | ConvertFrom-Json
        if ($obj -is [System.Collections.IDictionary]) { return $obj }
        $hash = @{}
        foreach ($p in $obj.PSObject.Properties) { $hash[$p.Name] = $p.Value }
        return $hash
    }
    catch {
        return @{}
    }
}

function Write-StateJson {
    param([string]$Path, $Estado)

    $dir = Split-Path -Parent $Path
    if ($dir -and -not (Test-Path -LiteralPath $dir)) {
        New-Item -ItemType Directory -Force -Path $dir | Out-Null
    }
    $json = $Estado | ConvertTo-Json -Depth 10
    $tmp = "$Path.tmp"
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($tmp, $json, $utf8)
    Move-Item -LiteralPath $tmp -Destination $Path -Force
    return $Path
}

function Resolve-OpsPath {
    param([string]$Raiz, [string]$Relativa)
    return [System.IO.Path]::GetFullPath((Join-Path $Raiz $Relativa))
}

function Resolve-TaskTime {
    param([string]$Valor, [string]$Defecto)

    if ([string]::IsNullOrWhiteSpace($Valor) -or $Valor -notmatch '^\d{1,2}:\d{2}$') {
        return $Defecto
    }
    $partes = $Valor.Split(':')
    $hora = [int]$partes[0]
    $minuto = [int]$partes[1]
    if ($hora -lt 0 -or $hora -gt 23 -or $minuto -lt 0 -or $minuto -gt 59) {
        return $Defecto
    }
    return ('{0:00}:{1:00}' -f $hora, $minuto)
}

function Get-OpsTaskPlan {
    param(
        [string]$OpsRoot,
        [string]$BackupTime = '20:00',
        [string]$SummaryTime = '08:00'
    )

    $backup = Resolve-TaskTime $BackupTime '20:00'
    $summary = Resolve-TaskTime $SummaryTime '08:00'

    # Las rutas de schtasks son de Windows; se arman con backslash y no con
    # Join-Path, que en Linux intentaria resolver la unidad "C:".
    $base = $OpsRoot.TrimEnd('\', '/')
    $rutaBackup = "$base\backup.ps1"
    $rutaHealth = "$base\health-check.ps1"
    $rutaLogs = "$base\log-rotate.ps1"

    # Health arranca a las 00:02 para no coincidir con el resumen a las 08:00.
    # LogRotation cierra el dia anterior a las 00:15.
    return @(
        [pscustomobject]@{
            nombre           = 'ClinicaMedica\Backup'
            script           = $rutaBackup
            frecuencia       = 'daily'
            hora             = $backup
            intervaloMinutos = 0
        },
        [pscustomobject]@{
            nombre           = 'ClinicaMedica\Health'
            script           = $rutaHealth
            frecuencia       = 'minute'
            hora             = '00:02'
            intervaloMinutos = 5
        },
        [pscustomobject]@{
            nombre           = 'ClinicaMedica\LogRotation'
            script           = $rutaLogs
            frecuencia       = 'daily'
            hora             = '00:15'
            intervaloMinutos = 0
        },
        [pscustomobject]@{
            nombre           = 'ClinicaMedica\Summary'
            script           = $rutaHealth
            frecuencia       = 'daily'
            hora             = $summary
            intervaloMinutos = 0
        }
    )
}

function Get-SchTasksCommandLine {
    param($Task)

    $nombre = [string](Get-OpsProperty $Task 'nombre' '')
    $script = [string](Get-OpsProperty $Task 'script' '')
    $frecuencia = [string](Get-OpsProperty $Task 'frecuencia' 'daily')
    $hora = [string](Get-OpsProperty $Task 'hora' '00:00')
    $intervalo = [int](Get-OpsProperty $Task 'intervaloMinutos' 0)

    # /TR necesita las comillas internas escapadas para conservar la ruta con espacios.
    $tr = 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File \"' + $script + '\"'
    $linea = '/Create /F /TN "' + $nombre + '" /SC '
    if ($frecuencia -eq 'minute') {
        $linea += 'MINUTE /MO ' + $intervalo + ' /ST ' + $hora
    }
    else {
        $linea += 'DAILY /ST ' + $hora
    }
    $linea += ' /TR "' + $tr + '" /RU SYSTEM /RL HIGHEST'
    return $linea
}

Export-ModuleMember -Function Get-OpsProperty, Test-LockStale, Read-StateJson, Write-StateJson, Resolve-OpsPath, Get-OpsTaskPlan, Get-SchTasksCommandLine
