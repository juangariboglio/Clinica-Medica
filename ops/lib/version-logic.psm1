function ConvertTo-VersionParts {
    param([string]$Version)

    if ([string]::IsNullOrWhiteSpace($Version)) { throw 'version vacia' }
    $v = $Version.Trim()
    if ($v -match '^[vV]') { $v = $v.Substring(1) }
    if ($v -notmatch '^\d+\.\d+\.\d+$') { throw "formato de version invalido: $Version" }

    $partes = @()
    foreach ($p in $v.Split('.')) { $partes += [int]$p }
    return $partes
}

function Compare-AppVersion {
    param([string]$Actual, [string]$Nueva)

    $a = @(ConvertTo-VersionParts $Actual)
    $n = @(ConvertTo-VersionParts $Nueva)
    for ($i = 0; $i -lt 3; $i++) {
        if ($a[$i] -lt $n[$i]) { return -1 }
        if ($a[$i] -gt $n[$i]) { return 1 }
    }
    return 0
}

function Get-RollbackTarget {
    param([string]$Anterior, [string]$Actual)

    if ([string]::IsNullOrWhiteSpace($Anterior)) { return $null }
    try {
        $normalizada = $Anterior.Trim()
        if ($normalizada -match '^[vV]') { $normalizada = $normalizada.Substring(1) }
        $null = ConvertTo-VersionParts $normalizada
    }
    catch {
        return $null
    }

    if (-not [string]::IsNullOrWhiteSpace($Actual)) {
        try {
            if ((Compare-AppVersion $Anterior $Actual) -eq 0) { return $null }
        }
        catch {
            # una version actual invalida no impide ofrecer el rollback
        }
    }
    return $normalizada
}

function Get-UpdateDecision {
    param(
        [string]$Actual,
        [string]$Nueva,
        [bool]$ApiImageExists,
        [bool]$WebImageExists
    )

    $a = @(ConvertTo-VersionParts $Actual)
    $n = @(ConvertTo-VersionParts $Nueva)
    $actual = ($a -join '.')
    $nueva = ($n -join '.')
    $cmp = Compare-AppVersion $actual $nueva

    if ($cmp -eq 0) {
        return @{ accion = 'noop'; version = $nueva; motivo = "ya esta en la version $nueva" }
    }
    if ($cmp -gt 0) {
        return @{ accion = 'abortar'; version = $nueva; motivo = "downgrade no soportado: $actual -> $nueva; usar restore" }
    }

    $faltan = @()
    if (-not $ApiImageExists) { $faltan += "vollmed/api:$nueva" }
    if (-not $WebImageExists) { $faltan += "vollmed/web:$nueva" }
    if ($faltan.Count -gt 0) {
        return @{ accion = 'abortar'; version = $nueva; motivo = ('faltan imagenes locales: ' + ($faltan -join ', ')) }
    }

    return @{ accion = 'actualizar'; version = $nueva; motivo = "actualizar $actual -> $nueva" }
}

function Get-UpdateOutcome {
    param(
        [string]$HealthNueva,
        [bool]$SmokeOk,
        [string]$HealthRollback
    )

    $sana = ($HealthNueva -eq 'UP')
    if ($sana -and $SmokeOk) {
        return @{
            resultado      = 'OK'
            alerta         = $false
            derivarRestore = $false
            motivo         = 'health UP y smoke correcto'
        }
    }

    $fallo = 'health no alcanzo UP'
    if ($sana) { $fallo = 'el smoke test fallo' }

    if ($HealthRollback -eq 'UP') {
        return @{
            resultado      = 'ROLLBACK'
            alerta         = $false
            derivarRestore = $false
            motivo         = "rollback completado: $fallo en la version nueva y la anterior volvio a UP"
        }
    }

    return @{
        resultado      = 'FALLIDO'
        alerta         = $true
        derivarRestore = $true
        motivo         = "rollback fallido: $fallo y la version anterior tampoco alcanzo UP; usar restore del runbook"
    }
}

function Add-VersionLogRow {
    param(
        [string]$Contenido,
        [string]$Anterior,
        [string]$Nueva,
        [string]$Resultado,
        [datetime]$Fecha,
        [string]$Responsable,
        [string]$Notas = ''
    )

    if (@('OK', 'ROLLBACK', 'FALLIDO') -notcontains $Resultado) {
        throw "resultado invalido: $Resultado"
    }

    $celdas = @(
        $Fecha.ToString('yyyy-MM-dd HH:mm'),
        $Anterior,
        $Nueva,
        $Resultado,
        $Fecha.ToString('HH:mm'),
        $Responsable,
        $Notas
    ) | ForEach-Object {
        $texto = ([string]$_).Replace("`r`n", ' ').Replace("`r", ' ').Replace("`n", ' ')
        ($texto -replace '\|', '/').Trim()
    }
    $fila = '| ' + ($celdas -join ' | ') + ' |'

    $cabecera = '| Fecha y hora | Versión anterior | Versión nueva | Resultado | Hora de cierre | Responsable | Notas |'
    $separador = '|---|---|---|---|---|---|---|'

    if ([string]::IsNullOrWhiteSpace($Contenido)) {
        return ($cabecera + "`n" + $separador + "`n" + $fila + "`n")
    }

    $salto = "`n"
    if ($Contenido -match "`r`n") { $salto = "`r`n" }
    $lineas = @($Contenido -split "`r?`n")

    $ultima = -1
    for ($i = 0; $i -lt $lineas.Count; $i++) {
        if ($lineas[$i].TrimStart().StartsWith('|')) { $ultima = $i }
    }

    if ($ultima -lt 0) {
        return ($Contenido.TrimEnd("`r", "`n") + $salto + $salto + $cabecera + $salto + $separador + $salto + $fila + $salto)
    }

    $antes = @($lineas[0..$ultima])
    $despues = @()
    if ($ultima + 1 -lt $lineas.Count) {
        $despues = @($lineas[($ultima + 1)..($lineas.Count - 1)])
    }
    return ((@($antes) + @($fila) + @($despues)) -join $salto)
}

function Set-DotEnvValue {
    param([string]$Contenido, [string]$Clave, [string]$Valor)

    if ($null -eq $Contenido) { $Contenido = '' }
    $patron = '(?m)^[ \t]*' + [regex]::Escape($Clave) + '[ \t]*=[^\r\n]*'
    if ([regex]::IsMatch($Contenido, $patron)) {
        return [regex]::Replace($Contenido, $patron, "$Clave=$Valor", 1)
    }

    $salto = "`n"
    if ($Contenido -match "`r`n") { $salto = "`r`n" }
    if ($Contenido.Length -gt 0 -and -not $Contenido.EndsWith("`n")) { $Contenido += $salto }
    return ($Contenido + "$Clave=$Valor$salto")
}

Export-ModuleMember -Function Compare-AppVersion, Get-RollbackTarget, Get-UpdateDecision, Get-UpdateOutcome, Set-DotEnvValue, Add-VersionLogRow
