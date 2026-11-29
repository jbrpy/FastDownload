# Compiles the installer helper that gives the NSIS setup process
# Win32-level force-termination and old-version cleanup capabilities.
# NSIS itself can only load native plugin DLLs with a specific export table,
# so this helper is emitted as a self-contained executable module instead.

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$source = Join-Path $root 'scripts\installer-helper\FastDownloadSetupHelper.cs'
$outputDirectory = Join-Path $root 'build\helper'
$output = Join-Path $outputDirectory 'FastDownloadSetupHelper.exe'

if (-not (Test-Path -LiteralPath $source)) {
  throw "Installer helper source not found: $source"
}

$candidates = @(
  (Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'),
  (Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe'),
  (Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v3.5\csc.exe')
)
$compiler = $candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $compiler) {
  throw 'No .NET Framework C# compiler (csc.exe) was found.'
}

New-Item -ItemType Directory -Force -Path $outputDirectory | Out-Null
& $compiler /nologo /target:exe /optimize+ /platform:anycpu /out:$output $source
if ($LASTEXITCODE -ne 0) {
  throw "csc failed with exit code $LASTEXITCODE"
}

$file = Get-Item -LiteralPath $output
Write-Output ("Built {0} ({1:N0} bytes)" -f $file.Name, $file.Length)
