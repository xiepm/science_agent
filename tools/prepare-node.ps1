#Requires -Version 5.1
[CmdletBinding(DefaultParameterSetName = 'Install')]
param(
    [Parameter(ParameterSetName = 'Install')]
    [string]$Destination,
    [Parameter(ParameterSetName = 'Install')]
    [string]$Archive,
    [Parameter(ParameterSetName = 'Launcher', Mandatory)]
    [ValidateSet('Start', 'CheckOnly', 'PrepareOnly')]
    [string]$LaunchMode
)
$ErrorActionPreference = 'Stop'

# Keep Start.cmd independent of the local console code page.
if ($LaunchMode) {
    $options = @{}
    if ($LaunchMode -ne 'Start') { $options[$LaunchMode] = $true }
    & (Join-Path $PSScriptRoot '..\启动研舟.ps1') @options
    exit $LASTEXITCODE
}

# Pinned from https://nodejs.org/dist/v24.24.0/SHASUMS256.txt
$release = 'node-v24.24.0-win-x64'
$uri = "https://nodejs.org/dist/v24.24.0/$release.zip"
$zipHash = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
$nodeHash = '48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e'
if (-not $Destination) { $Destination = Join-Path $PSScriptRoot '..\runtime\node' }
$dest = [IO.Path]::GetFullPath($Destination).TrimEnd('\')
$exe = Join-Path $dest 'node.exe'
if (Test-Path -LiteralPath $dest) {
    if ((Test-Path -LiteralPath $exe -PathType Leaf) -and
        ((Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash -eq $nodeHash)) {
        Write-Host 'Node.js 24.24.0 已准备好。'
        return
    }
    throw "已有目录没有匹配的 Node.js，未覆盖。请检查该目录或使用完整便携版。$dest"
}
$parent = [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dest)).FullName
$work = [IO.Directory]::CreateDirectory((Join-Path $parent ('node-staging-' + [guid]::NewGuid().ToString('N')))).FullName
$download = Join-Path $work "$release.zip"
$stage = [IO.Directory]::CreateDirectory((Join-Path $work 'bin')).FullName
try {
    if (-not $Archive) {
        Write-Host '从 nodejs.org 下载 Node.js 24.24.0 Windows x64，约 38 MB。'
        $ProgressPreference = 'SilentlyContinue'
        Invoke-WebRequest -UseBasicParsing -Uri $uri -OutFile $download -TimeoutSec 240
        $Archive = $download
    }
    if ((Get-FileHash -LiteralPath $Archive -Algorithm SHA256).Hash -ne $zipHash) {
        throw 'Node.js 压缩包校验不通过，已停止解包。'
    }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead([IO.Path]::GetFullPath($Archive))
    try {
        foreach ($name in @('node.exe', 'LICENSE')) {
            $entry = $zip.GetEntry("$release/$name")
            if (-not $entry) { throw "Node.js 压缩包中缺少 $name。" }
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $stage $name))
        }
    } finally {
        $zip.Dispose()
    }
    if ((Get-FileHash -LiteralPath (Join-Path $stage 'node.exe') -Algorithm SHA256).Hash -ne $nodeHash) {
        throw 'node.exe 校验不通过，已停止安装。'
    }
    [IO.Directory]::Move($stage, $dest)
    Write-Host "Node.js 已安装到 $dest"
} finally {
    # Only files created by this invocation can be removed. Never delete the user's archive.
    if ([IO.Directory]::Exists($stage)) {
        foreach ($name in @('node.exe', 'LICENSE')) {
            [IO.File]::Delete((Join-Path $stage $name))
        }
        [IO.Directory]::Delete($stage)
    }
    [IO.File]::Delete($download)
    [IO.Directory]::Delete($work)
}
