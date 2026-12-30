#Requires -Version 5.1
<#
.SYNOPSIS
    为研舟准备隔离的 Windows x64 文档环境。无需系统 Python、pip 或管理员权限。
.EXAMPLE
    & .\tools\prepare-docs.ps1
.EXAMPLE
    & .\tools\prepare-docs.ps1 -Destination 'D:\PaperPilot\runtime\python'
.NOTES
    只在下载、SHA-256 校验、解压及读写自检全部成功后安装。已有安装不会被覆盖。
    直接调用脚本即可，失败时抛出终止错误，调用方可使用 try/catch。
#>
[CmdletBinding()]
param(
    [Parameter()]
    [ValidateNotNullOrEmpty()]
    [string] $Destination
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if (-not $PSBoundParameters.ContainsKey('Destination')) {
    $Destination = Join-Path (Split-Path -Parent $PSScriptRoot) 'runtime\python'
}

function Test-PilotDocEnvironment {
    param([string] $Folder, [string] $LockName)

    $python = Join-Path $Folder 'python.exe'
    $manifest = Join-Path $Folder $LockName
    # Read the versions in the local lock. Do not import from the working
    # directory, read PYTHONPATH, contact a package index, or write bytecode.
    $probe = @'
import io, json, pathlib, sys
from importlib.metadata import version
from docx import Document
from openpyxl import Workbook, load_workbook
from pypdf import PdfReader, PdfWriter
import defusedxml, et_xmlfile, lxml.etree, typing_extensions

locked = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding='utf-8-sig'))
assert sys.version.split()[0] == locked[0]['version'] and sys.maxsize > 2**32
for wheel in locked[1:]:
    assert version(wheel['pkg']) == wheel['version'], wheel['pkg']
word = Document()
word.add_paragraph('PaperPilot')
stream = io.BytesIO()
word.save(stream)
assert Document(stream).paragraphs[0].text == 'PaperPilot'
sheet = Workbook()
sheet.active['A1'] = 42
stream = io.BytesIO()
sheet.save(stream)
assert load_workbook(stream, data_only=True).active['A1'].value == 42
writer = PdfWriter()
writer.add_blank_page(width=100, height=100)
stream = io.BytesIO()
writer.write(stream)
assert len(PdfReader(stream).pages) == 1
'@
    & $python -I -B -c $probe $manifest
    if ($LASTEXITCODE -ne 0) {
        throw "文档读写自检失败（Python 退出码 $LASTEXITCODE）。请检查系统架构、运行库和文件权限。"
    }
}

function Get-PilotDocArchive {
    param($Package, [string] $File, $Client)

    # Each release is pinned to the publisher's direct HTTPS URL and digest.
    $uri = [Uri]$Package.url
    $hostName = if ($Package.pkg -ceq 'Python') { 'www.python.org' } else { 'files.pythonhosted.org' }
    if ($uri.Scheme -ne 'https' -or $uri.Host -ne $hostName -or -not $uri.IsDefaultPort -or
        $uri.UserInfo -or $Package.sha256 -notmatch '^[a-fA-F0-9]{64}$') {
        throw '下载地址或 SHA-256 格式不正确，请检查组件锁定清单。'
    }
    Write-Host "正在下载并校验 $($Package.pkg) $($Package.version) …"
    try {
        $bytes = $Client.GetByteArrayAsync($uri).GetAwaiter().GetResult()
    } catch {
        throw "无法从 $hostName 下载组件。请检查网络、代理与系统证书。$($_.Exception.Message)"
    }
    if ($bytes.Length -ne $Package.bytes) { throw '文件长度与发布清单不符，已停止安装。' }
    [IO.File]::WriteAllBytes($File, $bytes)
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $File).Hash -ne $Package.sha256) {
        throw 'SHA-256 校验失败，已停止安装。'
    }
}

$phase = '检查目标位置'
$stage = $null
$client = $null
try {
    if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT -or -not [Environment]::Is64BitOperatingSystem) {
        throw '此安装包适用于 Windows x64。'
    }
    if ($Destination -notmatch '^[a-zA-Z]:[\\/]') {
        throw '请用 -Destination 指定本机独立 Python 目录的绝对路径。'
    }
    $target = [IO.Path]::GetFullPath($Destination).TrimEnd('\', '/')
    if ($target.Length -le 3) { throw '不能将磁盘根目录用作安装目录。' }
    $parent = [IO.Path]::GetDirectoryName($target)
    $lockName = 'docs-windows-x64.lock.json'
    $lockPath = Join-Path $PSScriptRoot $lockName
    $lock = [IO.File]::ReadAllText($lockPath)
    $packages = ConvertFrom-Json -InputObject $lock
    if (-not ($packages -is [array]) -or $packages.Count -lt 2 -or $packages[0].pkg -cne 'Python') {
        throw '文档组件锁定清单缺失或不完整。'
    }
    if (Test-Path -LiteralPath $target) {
        $installedLock = Join-Path $target $lockName
        if ((Test-Path -LiteralPath $installedLock -PathType Leaf) -and
            ([IO.File]::ReadAllText($installedLock).Replace("`r", '') -ceq $lock.Replace("`r", '')) -and
            (Test-Path -LiteralPath (Join-Path $target 'python.exe') -PathType Leaf)) {
            $phase = '检查已有文档环境'
            Test-PilotDocEnvironment -Folder $target -LockName $lockName
            Write-Host '研舟文档环境已就绪。'
            return
        }
        throw '目标位置已存在。为保护原有文件，请指定另一个尚不存在的独立目录。'
    }

    $phase = '准备下载目录'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    Add-Type -AssemblyName System.Net.Http
    $handler = [System.Net.Http.HttpClientHandler]::new()
    $handler.AllowAutoRedirect = $false
    $client = [System.Net.Http.HttpClient]::new($handler)
    $client.Timeout = [TimeSpan]::FromSeconds(120)
    $client.MaxResponseContentBufferSize = 32MB
    $client.DefaultRequestHeaders.UserAgent.ParseAdd('PaperPilot-Document-Setup/1.0')

    # Keep the staging directory on the target volume for an atomic rename.
    [void][IO.Directory]::CreateDirectory($parent)
    # Leave room for the deepest lxml resource on Windows PowerShell 5.1.
    $stageName = '.pp-' + [Guid]::NewGuid().ToString('N').Substring(0, 12)
    $stagingPath = Join-Path $parent $stageName
    if (Test-Path -LiteralPath $stagingPath) { throw '临时目录已存在，请重试。' }
    $stage = [IO.Directory]::CreateDirectory($stagingPath).FullName
    $site = Join-Path $stage 'Lib\site-packages'
    $archive = Join-Path $stage 'download.zip'
    foreach ($package in $packages) {
        $phase = "下载与校验 $($package.pkg)"
        Get-PilotDocArchive -Package $package -File $archive -Client $client
        $phase = "解压 $($package.pkg)"
        $folder = if ($package.pkg -ceq 'Python') { $stage } else { $site }
        # All pinned wheels use the ordinary import layout without .data folders
        # or install scripts. Preserve complete dist-info and license directories.
        [IO.Compression.ZipFile]::ExtractToDirectory($archive, $folder)
        Remove-Item -LiteralPath $archive
    }
    $phase = '配置隔离环境'
    $pathFile = Join-Path $stage 'python314._pth'
    if (-not (Test-Path -LiteralPath $pathFile -PathType Leaf)) { throw '未找到嵌入式 Python 路径配置。' }
    [IO.File]::AppendAllText($pathFile, "`r`nLib\site-packages`r`n", [Text.Encoding]::ASCII)
    [IO.File]::Copy($lockPath, (Join-Path $stage $lockName))
    $notice = @'
PaperPilot portable document runtime for Windows x64

The official CPython embeddable distribution is bundled with its LICENSE.txt.
PaperPilot added Lib\site-packages to python314._pth. Its wheel dependencies
were unpacked without modification, including the licenses in each .dist-info
directory. See docs-windows-x64.lock.json for versions, sources and hashes.
'@
    [IO.File]::WriteAllText((Join-Path $stage 'NOTICE-PaperPilot.txt'), $notice, [Text.Encoding]::ASCII)
    $phase = '验证 Word、Excel 和 PDF 读写'
    Test-PilotDocEnvironment -Folder $stage -LockName $lockName
    $phase = '安装已验证的环境'
    if (Test-Path -LiteralPath $target) { throw '目标位置已被占用，已保留原有文件。' }
    [IO.Directory]::Move($stage, $target)
    $stage = $null
    Write-Host '研舟文档环境已就绪。'
} catch {
    throw "研舟文档环境准备失败（$phase）。$($_.Exception.Message)"
} finally {
    if ($null -ne $client) { $client.Dispose() }
    if ($stage -and (Test-Path -LiteralPath $stage -PathType Container)) {
        # Never clean up the destination or a pre-existing directory.
        $item = Get-Item -LiteralPath $stage -Force
        if ($item.Parent.FullName -eq $parent -and $item.Name -ceq $stageName -and
            $item.FullName -eq $stagingPath -and -not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            Remove-Item -LiteralPath $item.FullName -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}
