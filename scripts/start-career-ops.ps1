[CmdletBinding()]
param(
    [switch] $InstallShortcut,
    [switch] $NoBrowser
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$mutex = $null
$ownsMutex = $false
$launcher = $null

try {
    if ($InstallShortcut) {
        $desktop = [Environment]::GetFolderPath('Desktop')
        $shortcutPath = Join-Path $desktop 'Career Ops.lnk'
        $shell = New-Object -ComObject WScript.Shell
        $shortcut = $shell.CreateShortcut($shortcutPath)
        $shortcut.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
        $shortcut.Arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $PSCommandPath + '"'
        $shortcut.WorkingDirectory = $projectRoot
        $shortcut.IconLocation = Join-Path $env:SystemRoot 'System32\shell32.dll,14'
        $shortcut.Description = 'Start Career Ops and open the dashboard. Reuses a running server.'
        $shortcut.Save()
        Write-Output "Installed $shortcutPath"
        return
    }

    $node = Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1
    Push-Location $projectRoot
    try {
        $readConfiguration = @'
import { loadConfig } from './src/config.mjs';
const config = loadConfig();
process.stdout.write(JSON.stringify({port:config.dashboardPort, careerOps:config.careerOps}));
'@
        $configurationText = & $node.Source --input-type=module --eval $readConfiguration
        if ($LASTEXITCODE -ne 0) { throw 'Could not read the Career Ops configuration.' }
        $configuration = $configurationText | ConvertFrom-Json
    } finally {
        Pop-Location
    }
    $port = [int] $configuration.port
    $dashboardUrl = "http://127.0.0.1:$port"
    $expectedServer = Join-Path $configuration.careerOps 'web\node_modules\next\dist\bin\next'

    function Test-DashboardReady {
        $listeners = @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
            Where-Object { $_.LocalAddress -in @('127.0.0.1', '0.0.0.0', '::', '::1') })
        if ($listeners.Count -eq 0) { return $false }
        foreach ($listener in $listeners) {
            $server = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)" -ErrorAction Stop
            if (-not $server -or $server.Name -ne 'node.exe' -or
                -not $server.CommandLine.Replace('/', '\').Contains($expectedServer)) {
                throw "Port $port is occupied by another application. Review dashboardPort in private\harness.json."
            }
        }
        try {
            $response = Invoke-WebRequest -Uri ($dashboardUrl + '/pipeline') -UseBasicParsing -TimeoutSec 3
            return $response.StatusCode -eq 200
        } catch {
            return $false
        }
    }

    # Serialize desktop clicks while the dashboard is building or starting.
    $hasher = [Security.Cryptography.SHA256]::Create()
    try {
        $key = [BitConverter]::ToString($hasher.ComputeHash([Text.Encoding]::UTF8.GetBytes($projectRoot.ToLowerInvariant() + ':' + $port))).Replace('-', '')
    } finally {
        $hasher.Dispose()
    }
    $mutex = New-Object Threading.Mutex($false, ('Local\CareerOps-' + $key.Substring(0, 20)))
    $deadline = [DateTime]::UtcNow.AddMinutes(4)
    while (-not $ownsMutex) {
        try { $ownsMutex = $mutex.WaitOne(1000) }
        catch [Threading.AbandonedMutexException] { $ownsMutex = $true }
        if ($ownsMutex) { break }
        if ([DateTime]::UtcNow -ge $deadline) { throw 'Career Ops is still starting. Check private\launcher-logs.' }
    }
    if (-not (Test-DashboardReady)) {
        $listeners = @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
        $logDirectory = Join-Path $projectRoot 'private\launcher-logs'
        New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null
        $stamp = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssfffZ')
        $outputLog = Join-Path $logDirectory ($stamp + '.out.log')
        $errorLog = Join-Path $logDirectory ($stamp + '.err.log')
        if ($listeners.Count -eq 0) {
            $runner = Join-Path $projectRoot 'scripts\run.mjs'
            $launcher = Start-Process -FilePath $node.Source -ArgumentList @(('"' + $runner + '"'), 'ui') -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput $outputLog -RedirectStandardError $errorLog -PassThru
        }
        Write-Output 'Starting Career Ops...'
        while (-not (Test-DashboardReady)) {
            if ($launcher -and $launcher.HasExited) {
                throw "Career Ops exited during startup. Check $outputLog and $errorLog."
            }
            if ([DateTime]::UtcNow -ge $deadline) {
                throw "Career Ops did not become ready within four minutes. Check $logDirectory."
            }
            Start-Sleep -Milliseconds 750
        }
    }
    Write-Output ($dashboardUrl + '/pipeline')
    if (-not $NoBrowser) { Start-Process -FilePath ($dashboardUrl + '/pipeline') }
} catch {
    $message = $_.Exception.Message
    if (-not $NoBrowser) {
        Add-Type -AssemblyName System.Windows.Forms
        [Windows.Forms.MessageBox]::Show($message, 'Career Ops', 'OK', 'Error') | Out-Null
    }
    Write-Error $message -ErrorAction Continue
    exit 1
} finally {
    if ($ownsMutex) { $mutex.ReleaseMutex() }
    if ($mutex) { $mutex.Dispose() }
}
