$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$release = Join-Path $root 'release'
$version = (Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
$zip = Join-Path $release "FastDownload-Extension-v$version.zip"
$folder = Join-Path $release "FastDownload-Extension-v$version"
New-Item -ItemType Directory -Force -Path $release | Out-Null
if (Test-Path -LiteralPath $folder) { Remove-Item -LiteralPath $folder -Recurse -Force }
New-Item -ItemType Directory -Force -Path $folder | Out-Null
Copy-Item -Path (Join-Path $root 'extension\*') -Destination $folder -Recurse -Force
if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
Compress-Archive -Path (Join-Path $root 'extension\*') -DestinationPath $zip -CompressionLevel Optimal
Write-Output $zip
Write-Output $folder
