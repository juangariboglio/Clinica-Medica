Import-Module (Join-Path $PSScriptRoot 'common.psm1')

function Get-BackupStamp {
    param(
        [datetime]$Ahora,
        [string]$Sufijo = '',
        [string[]]$Existentes = @()
    )

    $base = $Ahora.ToString('yyyy-MM-dd_HHmm', [System.Globalization.CultureInfo]::InvariantCulture)

    if (-not [string]::IsNullOrWhiteSpace($Sufijo)) {
        return "$base-$Sufijo"
    }
    if ($Existentes -contains $base) {
        $i = 2
        while ($Existentes -contains "$base-$i") { $i++ }
        return "$base-$i"
    }
    return $base
}

function Test-BackupName {
    param([string]$Nombre)

    if ([string]::IsNullOrWhiteSpace($Nombre)) { return $false }

    $m = [regex]::Match($Nombre, '^(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})(?:-(\d+))?$')
    if (-not $m.Success) { return $false }

    $anio = [int]$m.Groups[1].Value
    $mes = [int]$m.Groups[2].Value
    $dia = [int]$m.Groups[3].Value
    $hora = [int]$m.Groups[4].Value
    $minuto = [int]$m.Groups[5].Value

    if ($mes -lt 1 -or $mes -gt 12) { return $false }
    if ($hora -gt 23 -or $minuto -gt 59) { return $false }

    try {
        $fecha = New-Object System.DateTime($anio, $mes, $dia)
        if ($fecha.Year -ne $anio -or $fecha.Month -ne $mes -or $fecha.Day -ne $dia) { return $false }
    }
    catch {
        return $false
    }
    return $true
}

function ConvertFrom-BackupName {
    param([string]$Nombre)

    if (-not (Test-BackupName $Nombre)) { return $null }
    $base = $Nombre -replace '-\d+$', ''
    return [datetime]::ParseExact($base, 'yyyy-MM-dd_HHmm', [System.Globalization.CultureInfo]::InvariantCulture)
}

function Get-IsoWeekKey {
    param([datetime]$Fecha)

    $dia = [int]$Fecha.Date.DayOfWeek
    if ($dia -eq 0) { $dia = 7 }
    $jueves = $Fecha.Date.AddDays(4 - $dia)
    $anio = $jueves.Year
    $enero1 = New-Object System.DateTime($anio, 1, 1)
    $semana = [int][math]::Floor((($jueves - $enero1).Days) / 7) + 1
    return ('{0}-W{1:D2}' -f $anio, $semana)
}

function Get-RetentionPlan {
    param($Items, [datetime]$Ahora)

    $validos = New-Object System.Collections.ArrayList
    foreach ($item in @($Items)) {
        $nombre = $null
        if ($item -is [string]) { $nombre = $item }
        else { $nombre = Get-OpsProperty $item 'nombre' $null }

        if ([string]::IsNullOrWhiteSpace([string]$nombre)) { continue }
        $fecha = ConvertFrom-BackupName $nombre
        if ($null -ne $fecha) {
            [void]$validos.Add([pscustomobject]@{ nombre = $nombre; fecha = $fecha })
        }
    }

    $orden = @($validos | Sort-Object -Property fecha -Descending)
    if ($orden.Count -eq 0) { return @{ conservar = @(); borrar = @() } }

    $conservar = New-Object System.Collections.ArrayList
    $restantes = New-Object System.Collections.ArrayList

    $dias = New-Object 'System.Collections.Generic.HashSet[string]'
    foreach ($v in $orden) {
        $clave = $v.fecha.ToString('yyyy-MM-dd')
        if (-not $dias.Contains($clave) -and $dias.Count -lt 7) {
            [void]$dias.Add($clave)
            [void]$conservar.Add($v.nombre)
        }
        else {
            [void]$restantes.Add($v)
        }
    }

    $semanas = New-Object 'System.Collections.Generic.HashSet[string]'
    $pendientes = New-Object System.Collections.ArrayList
    foreach ($v in $restantes) {
        $clave = Get-IsoWeekKey $v.fecha
        if (-not $semanas.Contains($clave) -and $semanas.Count -lt 4) {
            [void]$semanas.Add($clave)
            [void]$conservar.Add($v.nombre)
        }
        else {
            [void]$pendientes.Add($v)
        }
    }

    $meses = New-Object 'System.Collections.Generic.HashSet[string]'
    foreach ($v in $pendientes) {
        $clave = $v.fecha.ToString('yyyy-MM')
        if (-not $meses.Contains($clave) -and $meses.Count -lt 12) {
            [void]$meses.Add($clave)
            [void]$conservar.Add($v.nombre)
        }
    }

    $conjunto = New-Object 'System.Collections.Generic.HashSet[string]'
    foreach ($n in $conservar) { [void]$conjunto.Add($n) }
    if ($conjunto.Count -eq 0) { [void]$conjunto.Add($orden[0].nombre) }

    $borrar = New-Object System.Collections.ArrayList
    foreach ($v in $orden) {
        if (-not $conjunto.Contains($v.nombre)) { [void]$borrar.Add($v.nombre) }
    }

    return @{ conservar = @($conjunto); borrar = @($borrar) }
}

function Test-BackupFresh {
    param($UltimoExito, [datetime]$Ahora, [int]$MaxHoras = 24)

    if ($null -eq $UltimoExito -or [string]::IsNullOrWhiteSpace([string]$UltimoExito)) {
        return $false
    }
    try {
        $fecha = [datetime]$UltimoExito
    }
    catch {
        return $false
    }
    $edad = ($Ahora - $fecha).TotalHours
    if ($edad -lt 0) { return $true }
    return ($edad -le $MaxHoras)
}

function ConvertFrom-DotEnv {
    param([string]$Contenido)

    $resultado = @{}
    if ([string]::IsNullOrWhiteSpace($Contenido)) { return $resultado }

    foreach ($linea in ($Contenido -split "\r?\n")) {
        $linea = $linea.Trim()
        if ([string]::IsNullOrWhiteSpace($linea)) { continue }
        if ($linea.StartsWith('#')) { continue }
        if ($linea -match '^export\s+') { $linea = $linea -replace '^export\s+', '' }

        $indice = $linea.IndexOf('=')
        if ($indice -lt 1) { continue }

        $clave = $linea.Substring(0, $indice).Trim()
        $valor = $linea.Substring($indice + 1).Trim()
        if ($clave -notmatch '^[A-Za-z_][A-Za-z0-9_]*$') { continue }

        if ($valor.Length -ge 2) {
            $comillaDoble = $valor.StartsWith('"') -and $valor.EndsWith('"')
            $comillaSimple = $valor.StartsWith("'") -and $valor.EndsWith("'")
            if ($comillaDoble -or $comillaSimple) {
                $valor = $valor.Substring(1, $valor.Length - 2)
            }
        }
        $resultado[$clave] = $valor
    }
    return $resultado
}

function Test-DumpFile {
    param([string]$Path)

    if ([string]::IsNullOrWhiteSpace($Path) -or -not (Test-Path -LiteralPath $Path)) {
        return @{ valido = $false; motivo = 'archivo ausente' }
    }
    $info = Get-Item -LiteralPath $Path
    if ($info.Length -le 0) {
        return @{ valido = $false; motivo = 'archivo vacio' }
    }

    $primera = $null
    try {
        $reader = New-Object System.IO.StreamReader($Path)
        try { $primera = $reader.ReadLine() } finally { $reader.Dispose() }
    }
    catch {
        return @{ valido = $false; motivo = 'no se pudo leer el dump' }
    }

    if ([string]::IsNullOrWhiteSpace($primera) -or -not $primera.StartsWith('-- MySQL dump')) {
        return @{ valido = $false; motivo = 'cabecera MySQL ausente' }
    }
    return @{ valido = $true; motivo = 'ok' }
}

function Get-FileSha256 {
    param([string]$Path)

    if ([string]::IsNullOrWhiteSpace($Path) -or -not (Test-Path -LiteralPath $Path)) {
        throw "archivo no encontrado: $Path"
    }
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        $stream = [System.IO.File]::OpenRead($Path)
        try { $hash = $sha.ComputeHash($stream) } finally { $stream.Dispose() }
    }
    finally {
        $sha.Dispose()
    }
    return ([System.BitConverter]::ToString($hash) -replace '-', '').ToLowerInvariant()
}

function Test-UsbAvailable {
    param([string]$Path)

    if ([string]::IsNullOrWhiteSpace($Path)) { return $false }
    if (-not (Test-Path -LiteralPath $Path -PathType Container)) { return $false }

    try {
        $prueba = Join-Path $Path ('.ops-write-{0}' -f [guid]::NewGuid().ToString('N'))
        [System.IO.File]::WriteAllText($prueba, 'ok')
        Remove-Item -LiteralPath $prueba -Force
        return $true
    }
    catch {
        return $false
    }
}

function Get-RestoreArchivePath {
    param([string]$Ruta)

    if ([string]::IsNullOrWhiteSpace($Ruta)) { return '' }
    $limpia = $Ruta.TrimEnd([System.IO.Path]::DirectorySeparatorChar, [System.IO.Path]::AltDirectorySeparatorChar)
    if ($limpia -match '\.7z$') { return $limpia }
    return "$limpia.7z"
}

function ConvertFrom-TableCount {
    param([string]$Salida)

    if ([string]::IsNullOrWhiteSpace($Salida)) { return 0 }
    foreach ($linea in ($Salida -split "\r?\n")) {
        $texto = $linea.Trim()
        if ($texto -match '^\d+$') { return [int]$texto }
    }
    return 0
}

function Test-RestoreConfirmRequired {
    param([int]$TablasConDatos)
    return ($TablasConDatos -gt 0)
}

function Test-SmokeLoginResponse {
    param($Respuesta)

    if ($null -eq $Respuesta) { return $false }
    $token = Get-OpsProperty $Respuesta 'jwtToken' $null
    if ($null -eq $token) { return $false }
    return (-not [string]::IsNullOrWhiteSpace([string]$token))
}

Export-ModuleMember -Function Get-BackupStamp, Test-BackupName, ConvertFrom-BackupName, Get-IsoWeekKey, Get-RetentionPlan, Test-BackupFresh, ConvertFrom-DotEnv, Test-DumpFile, Get-FileSha256, Test-UsbAvailable, Get-RestoreArchivePath, ConvertFrom-TableCount, Test-RestoreConfirmRequired, Test-SmokeLoginResponse
