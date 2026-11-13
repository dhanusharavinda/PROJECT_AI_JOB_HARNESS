param(
    [Parameter(Mandatory = $true, Position = 0)]
    [ValidateSet('install', 'start', 'stop', 'status', 'run', 'uninstall')]
    [string] $Action,
    [string] $Distribution = 'Ubuntu-24.04',
    [string] $User = 'root',
    [string] $HermesPath = '/root/.local/bin/hermes'
)

$ErrorActionPreference = 'Stop'
$projectRoot = (Split-Path -Parent $PSScriptRoot).Replace('\', '/')
$request = @{ action = $Action; hermes = $HermesPath }
$request | ConvertTo-Json -Compress | & wsl.exe -d $Distribution -u $User --cd $projectRoot --exec python3 scripts/hermes-events.py
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
