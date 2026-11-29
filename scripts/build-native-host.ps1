$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$source = Join-Path $root 'native-host\FastDownloadNativeHost.cs'
$output = Join-Path $root 'native-host\FastDownloadNativeHost.exe'
$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $csc)) { $csc = 'C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe' }
if (-not (Test-Path -LiteralPath $csc)) { throw '未找到 .NET Framework C# 编译器' }
& $csc /nologo /target:exe /platform:anycpu /optimize+ /out:$output /reference:System.Web.Extensions.dll $source
if ($LASTEXITCODE -ne 0) { throw "原生主机编译失败：$LASTEXITCODE" }
Write-Output $output
