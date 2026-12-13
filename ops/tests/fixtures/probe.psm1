function Get-ProbeValue {
    param([int]$A, [int]$B)
    return $A + $B
}

function Throw-Probe {
    throw 'fallo a proposito'
}

Export-ModuleMember -Function Get-ProbeValue, Throw-Probe
