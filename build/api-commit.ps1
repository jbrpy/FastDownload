$ErrorActionPreference = 'Stop'
$gh = 'C:\Program Files\GitHub CLI\gh.exe'
Set-Location 'D:\FastDownload'
$repo = 'repos/jbrpy/FastDownload'
$baseSha = (& $gh api "$repo/git/ref/heads/main" --jq '.object.sha').Trim()
$baseCommit = (& $gh api "$repo/git/commits/$baseSha" | ConvertFrom-Json)
$baseTree = $baseCommit.tree.sha
Write-Output "BASE $baseSha TREE $baseTree"

$paths = & 'C:\Program Files\Git\cmd\git.exe' diff --name-only HEAD~1 HEAD
Write-Output "FILES $($paths.Count)"
$entries = @()
foreach ($path in $paths) {
  $native = Join-Path 'D:\FastDownload' ($path -replace '/', '\')
  $bytes = [IO.File]::ReadAllBytes($native)
  $payload = @{ content = [Convert]::ToBase64String($bytes); encoding = 'base64' } | ConvertTo-Json -Compress
  $payloadPath = 'D:\FastDownload\build\blob.json'
  [IO.File]::WriteAllText($payloadPath, $payload, [Text.UTF8Encoding]::new($false))
  $blob = (& $gh api "$repo/git/blobs" --method POST --input $payloadPath | ConvertFrom-Json)
  if (-not $blob.sha) { throw "blob failed for $path" }
  $entries += @{ path = ($path -replace '\\', '/'); mode = '100644'; type = 'blob'; sha = $blob.sha }
  Write-Output "BLOB $path $($blob.sha)"
}

$treePayload = @{ base_tree = $baseTree; tree = $entries } | ConvertTo-Json -Depth 10 -Compress
$treePath = 'D:\FastDownload\build\tree.json'
[IO.File]::WriteAllText($treePath, $treePayload, [Text.UTF8Encoding]::new($false))
$newTree = (& $gh api "$repo/git/trees" --method POST --input $treePath | ConvertFrom-Json)
Write-Output "TREE $($newTree.sha)"

$commitPayload = @{ message = 'fix: 1.2.4 Lite 镜像标签、并发解耦与启动兜底'; tree = $newTree.sha; parents = @($baseSha) } | ConvertTo-Json -Depth 5 -Compress
$commitPath = 'D:\FastDownload\build\commit.json'
[IO.File]::WriteAllText($commitPath, $commitPayload, [Text.UTF8Encoding]::new($false))
$newCommit = (& $gh api "$repo/git/commits" --method POST --input $commitPath | ConvertFrom-Json)
Write-Output "COMMIT $($newCommit.sha)"

$refPayload = @{ sha = $newCommit.sha; force = $false } | ConvertTo-Json -Compress
$refPath = 'D:\FastDownload\build\ref.json'
[IO.File]::WriteAllText($refPath, $refPayload, [Text.UTF8Encoding]::new($false))
$updated = (& $gh api "$repo/git/refs/heads/main" --method PATCH --input $refPath | ConvertFrom-Json)
Write-Output "REF $($updated.object.sha)"

