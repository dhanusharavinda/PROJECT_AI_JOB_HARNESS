param(
    [Parameter(Mandatory = $true, Position = 0)]
    [ValidateSet('install', 'start', 'stop', 'status', 'run', 'uninstall')]
    [string] $Action,
    [string] $Distribution = 'Ubuntu-24.04',
    [string] $User = 'root',
    [string] $HermesPath = '/root/.local/bin/hermes'
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$projectPath = $projectRoot.Replace('\', '/')
$request = @{ action = $Action; hermes = $HermesPath; kind = 'linkedin' }
if ($Action -eq 'install') {
    $node = Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1
    $request.node = $node.Source.Replace('\', '/')
}
$request | ConvertTo-Json -Compress | & wsl.exe -d $Distribution -u $User --cd $projectPath --exec python3 scripts/hermes-cron.py
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
