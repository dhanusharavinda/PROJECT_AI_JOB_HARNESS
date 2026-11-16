$ErrorActionPreference = 'Stop'
$extensionRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $extensionRoot '..'))
$releaseRoot = Join-Path $projectRoot 'work\releases'
New-Item -ItemType Directory -Path $releaseRoot -Force | Out-Null
$stamp = Get-Date -Format 'yyyyMMddTHHmmss'
$stage = Join-Path $releaseRoot "apply-companion-$stamp"
New-Item -ItemType Directory -Path $stage | Out-Null
foreach ($name in @('manifest.json', 'panel.html', 'panel.css', 'README.md', 'src', 'vendor')) {
  Copy-Item -LiteralPath (Join-Path $extensionRoot $name) -Destination $stage -Recurse
}
$zip = "$stage.zip"
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip
Get-Item -LiteralPath $zip | Select-Object FullName, Length
Get-FileHash -LiteralPath $zip -Algorithm SHA256 | Select-Object Hash
