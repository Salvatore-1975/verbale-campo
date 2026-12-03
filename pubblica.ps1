param([string]$Cartella, [string]$Repo, [string]$Messaggio)
$gh = "C:\Program Files\GitHub CLI\gh.exe"
Set-Location $Cartella
$file = git ls-files
foreach ($f in $file) {
    $b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $Cartella $f)))
    $sha = & $gh api "repos/$Repo/contents/$f" --jq '.sha' 2>$null
    $corpo = @{ message = "$Messaggio ($f)"; content = $b64; branch = 'main' }
    if ($sha) { $corpo.sha = $sha }
    $tmp = New-TemporaryFile
    $corpo | ConvertTo-Json -Compress | Set-Content -Path $tmp -Encoding ascii
    & $gh api -X PUT "repos/$Repo/contents/$f" --input $tmp --jq '.content.path'
    Remove-Item $tmp
}
