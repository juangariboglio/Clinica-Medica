Import-Module (Join-Path $PSScriptRoot 'common.psm1')

function Get-RotationPlan {
    param($Archivos, [datetime]$Ahora, [double]$MaxBytes, [int]$DiasRetencion)

    $rotar = New-Object System.Collections.ArrayList
    $borrar = New-Object System.Collections.ArrayList

    foreach ($archivo in @($Archivos)) {
        $nombre = $null
        $bytes = 0.0
        $fechaRaw = $null
        $comprimido = $false

        if ($archivo -is [string]) {
            $nombre = $archivo
        }
        else {
            $nombre = Get-OpsProperty $archivo 'nombre' $null
            $bytes = [double](Get-OpsProperty $archivo 'bytes' 0)
            $fechaRaw = Get-OpsProperty $archivo 'fecha' $null
            $comprimido = [bool](Get-OpsProperty $archivo 'comprimido' $false)
        }

        if ([string]::IsNullOrWhiteSpace([string]$nombre)) { continue }
        if ($nombre -match '\.gz$') { $comprimido = $true }

        if (-not $comprimido -and $MaxBytes -gt 0 -and $bytes -ge $MaxBytes) {
            [void]$rotar.Add($nombre)
        }

        $fecha = $null
        if ($null -ne $fechaRaw -and -not [string]::IsNullOrWhiteSpace([string]$fechaRaw)) {
            try { $fecha = [datetime]$fechaRaw } catch { $fecha = $null }
        }
        if ($null -ne $fecha) {
            $esHoy = ($fecha.Date -eq $Ahora.Date)
            $edadDias = ($Ahora.Date - $fecha.Date).TotalDays
            if (-not $esHoy -and $edadDias -gt $DiasRetencion) {
                [void]$borrar.Add($nombre)
            }
        }
    }

    return @{ rotar = @($rotar); borrar = @($borrar) }
}

function Get-LogArchivePlan {
    param($Servicios, [string[]]$Archivos, [datetime]$Ahora, [int]$DiasRetencion = 90)

    # La tarea corre a las 00:15: archiva el dia que acaba de terminar.
    $fecha = $Ahora.Date.AddDays(-1).ToString('yyyy-MM-dd')
    $existentes = @($Archivos)
    $crear = New-Object System.Collections.ArrayList
    foreach ($servicio in @($Servicios)) {
        $nombre = '{0}-{1}.log.gz' -f $fecha, [string]$servicio
        if ($existentes -notcontains $nombre) {
            [void]$crear.Add(@{ servicio = [string]$servicio; fecha = $fecha; archivo = $nombre })
        }
    }

    $limite = $Ahora.Date.AddDays(-$DiasRetencion)
    $borrar = New-Object System.Collections.ArrayList
    foreach ($nombre in $existentes) {
        if ($nombre -notmatch '^(\d{4}-\d{2}-\d{2})-') { continue }
        $texto = $Matches[1]
        try {
            $fechaArchivo = [datetime]::ParseExact($texto, 'yyyy-MM-dd', [System.Globalization.CultureInfo]::InvariantCulture)
        }
        catch {
            continue
        }
        $esHoy = ($fechaArchivo.Date -eq $Ahora.Date)
        if (-not $esHoy -and $fechaArchivo.Date -lt $limite) {
            [void]$borrar.Add($nombre)
        }
    }

    return @{ fecha = $fecha; crear = @($crear); borrar = @($borrar) }
}

function Compress-LogText {
    param([string]$Texto)

    if ($null -eq $Texto) { $Texto = '' }
    $bytes = (New-Object System.Text.UTF8Encoding($false)).GetBytes($Texto)
    $memoria = New-Object System.IO.MemoryStream
    $gzip = New-Object -TypeName System.IO.Compression.GZipStream -ArgumentList $memoria, ([System.IO.Compression.CompressionMode]::Compress), $true
    try {
        $gzip.Write($bytes, 0, $bytes.Length)
    }
    finally {
        $gzip.Dispose()
    }
    $resultado = [Convert]::ToBase64String($memoria.ToArray())
    $memoria.Dispose()
    return $resultado
}

Export-ModuleMember -Function Get-RotationPlan, Get-LogArchivePlan, Compress-LogText
