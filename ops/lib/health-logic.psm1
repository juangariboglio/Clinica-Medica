Import-Module (Join-Path $PSScriptRoot 'common.psm1')

function Test-DiskSpace {
    param([double]$LibreBytes, [double]$TotalBytes, [double]$MinimoPorcentaje)

    if ($TotalBytes -le 0) { return $false }
    if ($LibreBytes -lt 0) { return $false }
    return (($LibreBytes * 100) -ge ($TotalBytes * $MinimoPorcentaje))
}

function ConvertFrom-Health {
    param([int]$Codigo, [string]$Cuerpo)

    $status = $null
    if (-not [string]::IsNullOrWhiteSpace($Cuerpo)) {
        try {
            $obj = $Cuerpo | ConvertFrom-Json
            $status = Get-OpsProperty $obj 'status' $null
        }
        catch {
            $status = $null
        }
    }

    if ($Codigo -eq 200 -and $status -eq 'UP') { return 'UP' }
    if ($Codigo -eq 503 -or $status -eq 'DOWN') { return 'DOWN' }
    return 'UNKNOWN'
}

function Format-AlertMail {
    param(
        [string]$Accion,
        [datetime]$Ahora,
        [string[]]$Fallos = @()
    )

    $hora = $Ahora.ToString('yyyy-MM-dd HH:mm', [System.Globalization.CultureInfo]::InvariantCulture)
    $lista = @($Fallos)

    switch ($Accion) {
        'alertar' {
            $asunto = '[Clinica] ALERTA S1: salud con ' + $lista.Count + ' componente(s) en fallo'
            $cuerpo = "Clinica Medica - alerta de salud`r`nFecha: $hora`r`n`r`nComponentes afectados y ultimo error:`r`n"
        }
        'reenviar' {
            $asunto = '[Clinica] RECORDATORIO: la alerta de salud sigue activa'
            $cuerpo = "Clinica Medica - recordatorio de alerta`r`nFecha: $hora`r`n`r`nLa alerta sigue activa. Componentes y ultimo error:`r`n"
        }
        'recuperar' {
            $asunto = '[Clinica] RECUPERADO: la clinica vuelve a estar sana'
            $cuerpo = "Clinica Medica - recuperacion`r`nFecha: $hora`r`n`r`nLa verificacion de salud volvio a estar OK.`r`n"
        }
        default {
            $asunto = '[Clinica] estado de salud'
            $cuerpo = "Clinica Medica - estado de salud`r`nFecha: $hora`r`n"
        }
    }

    if ($Accion -ne 'recuperar') {
        if ($lista.Count -eq 0) {
            $cuerpo += "- sin detalle`r`n"
        }
        foreach ($fallo in $lista) {
            $cuerpo += "- $fallo`r`n"
        }
        $cuerpo += "`r`nRevisar el runbook y docker compose ps."
    }

    return @{ asunto = $asunto; cuerpo = $cuerpo }
}

function Format-SummaryMail {
    param(
        [datetime]$Ahora,
        [string]$EstadoSalud,
        $Backup,
        $Disco,
        [int]$Cantidad5xx,
        $Pendientes
    )

    $hora = $Ahora.ToString('yyyy-MM-dd HH:mm', [System.Globalization.CultureInfo]::InvariantCulture)
    $asunto = '[Clinica] RESUMEN DIARIO: salud ' + $EstadoSalud

    $cuerpo = "Clinica Medica - resumen diario`r`nFecha: $hora`r`n`r`n"
    $cuerpo += "Salud: $EstadoSalud`r`n"

    $fechaBackup = [string](Get-OpsProperty $Backup 'fecha' '')
    if ([string]::IsNullOrWhiteSpace($fechaBackup)) {
        $cuerpo += "Backup: sin backup registrado`r`n"
    }
    else {
        try {
            $fb = ([datetime]$fechaBackup).ToString('yyyy-MM-dd HH:mm', [System.Globalization.CultureInfo]::InvariantCulture)
        }
        catch {
            $fb = $fechaBackup
        }
        $resultado = [string](Get-OpsProperty $Backup 'resultado' 'sin datos')
        $fresco = [bool](Get-OpsProperty $Backup 'fresco' $false)
        $textoFresco = 'no fresco (>24 h)'
        if ($fresco) { $textoFresco = 'fresco' }
        $cuerpo += "Backup: $fb, resultado: $resultado ($textoFresco)`r`n"
    }

    $porcentaje = [double](Get-OpsProperty $Disco 'porcentaje' 0)
    $ruta = [string](Get-OpsProperty $Disco 'ruta' '')
    $textoPorcentaje = ([math]::Round($porcentaje, 2)).ToString('0.00', [System.Globalization.CultureInfo]::InvariantCulture).Replace('.', ',')
    $cuerpo += "Disco: $textoPorcentaje% libre en $ruta`r`n"
    $cuerpo += "Respuestas 5xx de hoy: $Cantidad5xx`r`n"

    if ($null -eq $Pendientes -or [string]::IsNullOrWhiteSpace([string]$Pendientes)) {
        $cuerpo += "Correos pendientes: no disponible`r`n"
    }
    else {
        $cuerpo += "Correos pendientes: $Pendientes`r`n"
    }

    return @{ asunto = $asunto; cuerpo = $cuerpo }
}

function Count-Http5xx {
    param([string]$Texto)

    if ([string]::IsNullOrWhiteSpace($Texto)) { return 0 }

    $total = 0
    foreach ($linea in ($Texto -split "\r?\n")) {
        if ([string]::IsNullOrWhiteSpace($linea)) { continue }
        if ($linea -match '(?:^|[\s=:"])(5\d{2})(?:[\s",]|$)') {
            $total = $total + 1
        }
    }
    return $total
}

function Test-SummaryAlreadySent {
    param($UltimoResumen, [datetime]$Ahora)

    if ($null -eq $UltimoResumen -or [string]::IsNullOrWhiteSpace([string]$UltimoResumen)) {
        return $false
    }
    try {
        $fecha = [datetime]$UltimoResumen
    }
    catch {
        return $false
    }
    return ($fecha.Date -eq $Ahora.Date)
}

function Resolve-AlertState {
    param($EstadoActual, $Decision, [bool]$CorreoOk)

    if ($null -eq $Decision) { return $EstadoActual }
    $accion = [string](Get-OpsProperty $Decision 'accion' 'ninguna')
    if ($accion -ne 'ninguna' -and -not $CorreoOk) {
        # El correo fallo: se conserva el estado para reintentar en el proximo ciclo.
        return $EstadoActual
    }
    return (Get-OpsProperty $Decision 'nuevoEstado' $EstadoActual)
}

function ConvertFrom-ContainerHealth {
    param([int]$Codigo, [string]$Cuerpo)

    # wget devuelve 0 cuando el health responde 2xx, no el codigo HTTP.
    if ($Codigo -eq 0) { return (ConvertFrom-Health 200 $Cuerpo) }
    if (-not [string]::IsNullOrWhiteSpace($Cuerpo)) {
        if ((ConvertFrom-Health 0 $Cuerpo) -eq 'DOWN') { return 'DOWN' }
    }
    return 'UNKNOWN'
}

function ConvertFrom-ComposePs {
    param([string]$Salida)

    if ([string]::IsNullOrWhiteSpace($Salida)) { return @() }

    $items = New-Object System.Collections.ArrayList
    try {
        $texto = $Salida.Trim()
        if ($texto.StartsWith('[')) {
            $parsed = $texto | ConvertFrom-Json
            foreach ($p in $parsed) { [void]$items.Add($p) }
        }
        else {
            foreach ($linea in ($texto -split "\r?\n")) {
                if ([string]::IsNullOrWhiteSpace($linea)) { continue }
                [void]$items.Add(($linea | ConvertFrom-Json))
            }
        }
    }
    catch {
        return @()
    }

    $resultado = @()
    foreach ($item in $items) {
        if ($null -eq $item) { continue }
        $resultado += [pscustomobject]@{
            servicio = [string](Get-OpsProperty $item 'Service' '')
            estado   = [string](Get-OpsProperty $item 'State' '')
            salud    = [string](Get-OpsProperty $item 'Health' '')
            nombre   = [string](Get-OpsProperty $item 'Name' '')
        }
    }
    return $resultado
}

function Test-ComposeServices {
    param([string]$Salida, [string[]]$Requeridos = @('db', 'api', 'web'))

    $items = @(ConvertFrom-ComposePs $Salida)
    $encontrados = @{}
    $fallos = New-Object System.Collections.ArrayList

    foreach ($item in $items) {
        $servicio = [string]$item.servicio
        if ([string]::IsNullOrWhiteSpace($servicio)) { continue }
        $encontrados[$servicio] = $true

        $estado = [string]$item.estado
        $salud = [string]$item.salud
        $ok = ($estado -eq 'running')
        if ($ok -and -not [string]::IsNullOrWhiteSpace($salud) -and $salud -ne 'healthy') {
            $ok = $false
        }

        if (-not $ok) {
            if ([string]::IsNullOrWhiteSpace($salud)) {
                [void]$fallos.Add("${servicio}: $estado")
            }
            else {
                [void]$fallos.Add("${servicio}: $estado ($salud)")
            }
        }
    }

    foreach ($requerido in $Requeridos) {
        if (-not $encontrados.ContainsKey($requerido)) {
            [void]$fallos.Add("${requerido}: ausente")
        }
    }

    return @{ ok = ($fallos.Count -eq 0); fallos = @($fallos) }
}

function Get-NextAlertState {
    param($Estado, [bool]$TodoOk, [datetime]$Ahora)

    $fallos = [int](Get-OpsProperty $Estado 'fallos' 0)
    $activa = [bool](Get-OpsProperty $Estado 'alertaActiva' $false)
    $ultimoCorreo = Get-OpsProperty $Estado 'ultimoCorreo' $null

    $accion = 'ninguna'
    $nuevoUltimo = $ultimoCorreo

    if (-not $TodoOk) {
        $fallos = $fallos + 1
        if (-not $activa) {
            if ($fallos -ge 3) {
                $accion = 'alertar'
                $activa = $true
                $nuevoUltimo = $Ahora.ToString('o')
            }
        }
        else {
            $reenviar = $false
            if ($null -eq $ultimoCorreo -or [string]::IsNullOrWhiteSpace([string]$ultimoCorreo)) {
                $reenviar = $true
            }
            else {
                try {
                    $uc = [datetime]$ultimoCorreo
                    if (($Ahora - $uc).TotalHours -ge 6) { $reenviar = $true }
                }
                catch {
                    $reenviar = $true
                }
            }
            if ($reenviar) {
                $accion = 'reenviar'
                $nuevoUltimo = $Ahora.ToString('o')
            }
        }
    }
    else {
        if ($activa) {
            $accion = 'recuperar'
            $activa = $false
            $fallos = 0
            $nuevoUltimo = $null
        }
        else {
            $fallos = 0
        }
    }

    $nuevo = @{ fallos = $fallos; alertaActiva = $activa; ultimoCorreo = $nuevoUltimo }
    return @{ accion = $accion; nuevoEstado = $nuevo }
}

function Test-SummaryDue {
    param([datetime]$Ahora, [string]$HoraResumen, [bool]$YaEnviado)

    if ($YaEnviado) { return $false }

    $partes = $HoraResumen.Split(':')
    $hora = [int]$partes[0]
    $minuto = 0
    if ($partes.Count -gt 1) { $minuto = [int]$partes[1] }
    $objetivo = $Ahora.Date.AddHours($hora).AddMinutes($minuto)
    return ($Ahora -ge $objetivo)
}

Export-ModuleMember -Function Test-DiskSpace, ConvertFrom-Health, Get-NextAlertState, Test-SummaryDue, ConvertFrom-ComposePs, Test-ComposeServices, ConvertFrom-ContainerHealth, Format-AlertMail, Resolve-AlertState, Format-SummaryMail, Count-Http5xx, Test-SummaryAlreadySent
