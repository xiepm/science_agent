#Requires -Version 5.1
[CmdletBinding()]
param(
    [string]$Destination,
    [string]$Archive = ''
)
$ErrorActionPreference = 'Stop'
if (!$Destination) { $Destination = Join-Path $PSScriptRoot '..\runtime\codex' }
$version = '0.180.0'
$uri = [uri]"https://registry.npmjs.org/@openai/codex/-/codex-$version-win32-x64.tgz"
$sha512 = '77696F2FCF4F1B622A50EA05EBA11E18E50FF6CC215DC5C3AE370452A7F4A04C1AEA35166C61A98BAA67656BA0AF852CAAC1CD70F80C940E499C720D447EA0D1'
$dest = [IO.Path]::GetFullPath($Destination)
$exe = Join-Path $dest 'bin\codex.exe'
if (Test-Path -LiteralPath $exe -PathType Leaf) { Write-Host 'Codex CLI 已准备好。'; return }
if (Test-Path -LiteralPath $dest) { throw "目录已存在但缺少 Codex CLI。请将该目录移到别处，再运行启动器。$dest" }
$parent = [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dest)).FullName
$work = [IO.Directory]::CreateDirectory((Join-Path $parent ('codex-staging-' + [guid]::NewGuid().ToString('N')))).FullName
$tmp = Join-Path $work 'codex.tgz'
if (!$Archive) {
    Write-Host "准备 Codex CLI $version (Windows x64) · 约 165 MB"
    $options = @('-fL','--proto','=https','--connect-timeout','20','--max-time','900','--retry','2')
    $proxy = [Net.WebRequest]::DefaultWebProxy.GetProxy($uri)
    if ($proxy -and $proxy.IsLoopback -and !$env:HTTPS_PROXY) { $options += @('--proxy',$proxy.AbsoluteUri) }
    & curl.exe @options -o $tmp $uri.AbsoluteUri
    if ($LASTEXITCODE -ne 0) { throw '下载 Codex 失败，请检查网络或使用完整便携版。' }
    $Archive = $tmp
}
if ((Get-FileHash -LiteralPath $Archive -Algorithm SHA512).Hash -ne $sha512) {
    throw "Codex 下载校验失败，未执行解包。$work"
}
Write-Host 'Codex 校验通过，正在解压。'
& tar.exe -xzf $Archive -C $work
if ($LASTEXITCODE -ne 0) { throw '解压 Codex 失败，请检查剩余磁盘空间。' }
$binary = [IO.Path]::GetFullPath((Join-Path $work 'package\vendor\x86_64-pc-windows-msvc'))
if (!(Test-Path -LiteralPath (Join-Path $binary 'bin\codex.exe') -PathType Leaf)) { throw 'Codex 包缺少入口文件。' }
$manifest = Get-Content -Raw -LiteralPath (Join-Path $binary 'codex-package.json') | ConvertFrom-Json
if ($manifest.version -ne $version) { throw 'Codex 包版本不匹配。' }
[IO.Directory]::Move($binary, $dest)
foreach ($part in @('package.json','README.md')) {
    Copy-Item -LiteralPath (Join-Path $work "package\$part") -Destination $dest
}
if ([IO.Path]::GetDirectoryName($work) -eq $parent -and [IO.Path]::GetFileName($work) -match '^codex-staging-[a-f0-9]{32}$') {
    Remove-Item -LiteralPath $work -Recurse -Force
}
Write-Host "Codex CLI 已安装到 $dest"
