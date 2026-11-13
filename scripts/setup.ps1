[CmdletBinding()]
param([switch]$SkipDashboard)

$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$CareerOps = Join-Path $ProjectRoot 'private/career-ops'
$DataRoot = Join-Path $ProjectRoot 'private/career-ops-data'
$Revision = '3c376d26af2fd5b89b73458b17af7321352b6e21'

function Assert-Exit([string]$Operation) {
    if ($LASTEXITCODE -ne 0) {
        throw "$Operation failed (exit $LASTEXITCODE)"
    }
}

Push-Location $ProjectRoot
try {
    New-Item -ItemType Directory -Force -Path $DataRoot, (Join-Path $DataRoot 'config'), (Join-Path $DataRoot 'data/linkedin-alerts') | Out-Null
    if (-not (Test-Path -LiteralPath (Join-Path $CareerOps '.git'))) {
        git clone https://github.com/career-ops-hq/career-ops.git $CareerOps
        Assert-Exit 'Career Ops clone'
        git -C $CareerOps checkout --detach $Revision
        Assert-Exit 'Career Ops pin'
    }
    $actual = git -C $CareerOps rev-parse HEAD
    Assert-Exit 'Career Ops revision check'
    if ($actual -ne $Revision) {
        throw "The existing Career Ops checkout is on $actual. This harness targets $Revision. Review the checkout before changing it."
    }
    npm.cmd --prefix $CareerOps install --package-lock=false --no-audit --no-fund
    Assert-Exit 'Career Ops dependency install'
    if (-not $SkipDashboard) {
        $Web = Join-Path $CareerOps 'web'
        npm.cmd --prefix $Web ci --no-audit --no-fund
        Assert-Exit 'Dashboard dependency install'
        node scripts/run.mjs ui --build
        Assert-Exit 'Dashboard build'
    }
    if (-not (Test-Path -LiteralPath (Join-Path $DataRoot 'config/profile.yml'))) {
        Copy-Item -LiteralPath (Join-Path $CareerOps 'config/profile.example.yml') -Destination (Join-Path $DataRoot 'config/profile.example.yml')
    }
    $LocalConfig = Join-Path $ProjectRoot 'private/harness.json'
    if (-not (Test-Path -LiteralPath $LocalConfig)) {
        $Codex = Get-Command codex.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($Codex) {
            $ConfigJson = @{ codex = $Codex.Source } | ConvertTo-Json
            [IO.File]::WriteAllText($LocalConfig, $ConfigJson, [Text.UTF8Encoding]::new($false))
        }
    }
    Write-Host 'Setup complete. Use README.md to add your CV and profile and run the doctor.'
} finally {
    Pop-Location
}
