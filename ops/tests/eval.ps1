param(
    [Parameter(Mandatory = $true)]
    [string]$Payload
)

$ErrorActionPreference = 'Stop'
$WarningPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'

try {
    $json = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($Payload))
    $req = $json | ConvertFrom-Json

    $opsRoot = Split-Path -Parent $PSScriptRoot
    $modulePath = Join-Path $opsRoot $req.module
    if (-not (Test-Path -LiteralPath $modulePath)) {
        throw "modulo no encontrado: $($req.module)"
    }

    Import-Module $modulePath -Force

    $argumentos = @()
    if ($null -ne $req.args) {
        $argumentos = @($req.args)
    }

    $resultado = & $req.function @argumentos

    $salida = @{ ok = $true; result = $resultado } | ConvertTo-Json -Depth 20 -Compress
    [Console]::Out.Write($salida)
}
catch {
    $mensaje = $_.Exception.Message
    $salida = @{ ok = $false; error = $mensaje } | ConvertTo-Json -Depth 5 -Compress
    [Console]::Out.Write($salida)
    exit 1
}
