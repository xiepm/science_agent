#Requires -Version 5.1
[CmdletBinding()]
param([string]$NodeArchive, [string]$CodexArchive)
$ErrorActionPreference = 'Stop'
$base = Split-Path -Parent $PSScriptRoot
$dist = [IO.Directory]::CreateDirectory((Join-Path $base 'dist')).FullName
$build = [IO.Directory]::CreateDirectory((Join-Path $base ('build\' + [Guid]::NewGuid().ToString('N')))).FullName
$root = [IO.Directory]::CreateDirectory((Join-Path $build 'PaperPilot')).FullName

# Never copy a whole checkout. Projects, credentials and developer tools stay outside.
$files = @('Start.cmd','Login.cmd','启动研舟.ps1','启动研舟.vbs','诊断启动.cmd','使用说明.md',
    'server.cjs','package.json','requirements.txt','README.md','THIRD-PARTY.md')
foreach ($file in $files) { Copy-Item -LiteralPath (Join-Path $base $file) -Destination $root }
foreach ($sub in 'lib','licenses','public','tools') {
    $folder = [IO.Directory]::CreateDirectory((Join-Path $root $sub)).FullName
    Get-ChildItem -LiteralPath (Join-Path $base $sub) -File |
        Where-Object { $_.Extension -in '.js','.cjs','.py','.ps1','.html','.css','.svg','.txt','.json' -and $_.Name -ne 'build-portable.ps1' } |
        ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $folder }
}
$runtime = [IO.Directory]::CreateDirectory((Join-Path $root 'runtime')).FullName
& (Join-Path $PSScriptRoot 'prepare-node.ps1') -Destination (Join-Path $runtime 'node') -Archive $NodeArchive
& (Join-Path $PSScriptRoot 'prepare-docs.ps1') -Destination (Join-Path $runtime 'python')
& (Join-Path $PSScriptRoot 'prepare-codex.ps1') -Destination (Join-Path $runtime 'codex') -Archive $CodexArchive
$node = Join-Path $runtime 'node\node.exe'
Push-Location $base
try {
    & $node --test 'tests/*.test.cjs'
    if ($LASTEXITCODE) { throw 'Local tests failed' }
    & (Join-Path $runtime 'codex\bin\codex.exe') --version
    if ($LASTEXITCODE) { throw 'Codex CLI failed to start' }
    & $node --check (Join-Path $root 'tools\launch.cjs')
    if ($LASTEXITCODE) { throw 'Launcher check failed' }
} finally { Pop-Location }

Add-Type -AssemblyName System.IO.Compression.FileSystem
$name = 'PaperPilot-Windows-x64.zip'
$zip = Join-Path $build $name
[IO.Compression.ZipFile]::CreateFromDirectory($root, $zip, [IO.Compression.CompressionLevel]::Optimal, $true)
$check = [IO.Compression.ZipFile]::OpenRead($zip)
try {
    $entries = $check.Entries | ForEach-Object { $_.FullName.Replace('\','/') }
    foreach ($f in 'Start.cmd','server.cjs','runtime/node/node.exe','runtime/codex/bin/codex.exe','runtime/python/python.exe') {
        if ("PaperPilot/$f" -notin $entries) { throw "Archive missing $f" }
    }
    if ($entries -match '^PaperPilot/(data|\.git|\.codex|\.env)(/|$)') { throw 'Unexpected private files in archive' }
} finally { $check.Dispose() }
$hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash.ToLowerInvariant()
Copy-Item -LiteralPath $zip -Destination (Join-Path $dist $name) -Force
[IO.File]::WriteAllText((Join-Path $dist 'SHA256.txt'), $hash + '  ' + $name + [Environment]::NewLine, [Text.Encoding]::ASCII)
Write-Host "已生成 $dist\$name"
