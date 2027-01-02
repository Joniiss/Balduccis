param(
    [ValidateRange(1, 65535)]
    [int]$Port = 8765
)

$ErrorActionPreference = "Stop"
$server = Join-Path $PSScriptRoot "server.ps1"
& $server -Port $Port
