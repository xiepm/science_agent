[CmdletBinding()]
param(
    [switch]$Diagnostic,
    [switch]$CheckOnly,
    [switch]$PrepareOnly,
    [switch]$SkipOptional
)

$ErrorActionPreference = 'Stop'
$pilotPort = 43187

function Show-PilotNotice {
    param([string]$Message, [switch]$Failure)
    if ($Diagnostic -or $CheckOnly -or $PrepareOnly) {
        Write-Host $Message -ForegroundColor $(if ($Failure) { 'Red' } else { 'Yellow' })
        return
    }
    Add-Type -AssemblyName System.Windows.Forms
    $icon = if ($Failure) { 'Error' } else { 'Warning' }
    [void][System.Windows.Forms.MessageBox]::Show($Message, '研舟 · PaperPilot', 'OK', $icon)
}

function Test-PilotPython {
    param([string]$Path)
    # Skip app execution aliases that may open Microsoft Store on a clean PC.
    if ($Path -like '*\Microsoft\WindowsApps\python*.exe') { return $false }
    $test = [Diagnostics.Process]::new()
    try {
        $test.StartInfo.FileName = $Path
        $test.StartInfo.Arguments = '-B -c "import docx, pypdf, openpyxl"'
        $test.StartInfo.WorkingDirectory = [Environment]::SystemDirectory
        $test.StartInfo.UseShellExecute = $false
        $test.StartInfo.CreateNoWindow = $true
        $test.StartInfo.RedirectStandardError = $true
        $test.StartInfo.RedirectStandardOutput = $true
        [void]$test.Start()
        $test.BeginErrorReadLine()
        $test.BeginOutputReadLine()
        if (-not $test.WaitForExit(15000)) {
            $test.Kill()
            return $false
        }
        return $test.ExitCode -eq 0
    } catch { return $false }
    finally { $test.Dispose() }
}

function Find-PilotProgram {
    param([string]$Name)
    $binary = switch ($Name) {
        'node'   { 'node\node.exe' }
        'python' { 'python\python.exe' }
        'codex'  { 'codex\bin\codex.exe' }
    }
    $paths = @(Join-Path $PSScriptRoot "runtime\$binary")
    if ($Name -eq 'python') { $paths += $env:PILOT_PYTHON }
    if ($Name -eq 'codex') { $paths += $env:PILOT_CODEX }
    foreach ($found in (Get-Command -Name "$Name.exe" -CommandType Application -All -ErrorAction SilentlyContinue)) {
        $paths += $found.Source
    }
    $bundled = "$env:USERPROFILE\.cache\codex-runtimes\codex-primary-runtime\dependencies"
    switch ($Name) {
        'node' {
            $paths += @("$env:ProgramFiles\nodejs\node.exe", "$env:LOCALAPPDATA\Programs\nodejs\node.exe",
                "$bundled\node\bin\node.exe")
        }
        'codex' {
            $paths += "$env:LOCALAPPDATA\Programs\Codex\resources\codex.exe"
        }
        'python' {
            $paths += "$bundled\python\python.exe"
            foreach ($found in (Get-Command -Name python3.exe -CommandType Application -All -ErrorAction SilentlyContinue)) {
                $paths += $found.Source
            }
            foreach ($folder in @("$env:LOCALAPPDATA\Programs\Python", $env:ProgramFiles)) {
                foreach ($d in (Get-ChildItem -LiteralPath $folder -Directory -Filter 'Python3*' -ErrorAction SilentlyContinue)) {
                    $paths += Join-Path $d.FullName 'python.exe'
                }
            }
        }
    }
    foreach ($candidate in ($paths | Select-Object -Unique)) {
        if (-not $candidate -or -not [IO.File]::Exists($candidate)) { continue }
        if ($Name -eq 'node') {
            try {
                if ([Diagnostics.FileVersionInfo]::GetVersionInfo($candidate).ProductMajorPart -lt 24) { continue }
            } catch { continue }
        }
        if (($Name -eq 'python') -and -not (Test-PilotPython $candidate)) { continue }
        return $candidate
    }
    if ($Name -eq 'codex' -and (Get-Command -Name Get-AppxPackage -ErrorAction SilentlyContinue)) {
        try {
            $packages = Get-AppxPackage -Name OpenAI.Codex -ErrorAction Stop | Sort-Object -Property Version -Descending
            foreach ($package in $packages) {
                if ($package.InstallLocation) {
                    $candidate = Join-Path $package.InstallLocation 'app\resources\codex.exe'
                    if ([IO.File]::Exists($candidate)) { return $candidate }
                }
            }
        } catch {
            if ($Diagnostic -or $CheckOnly -or $PrepareOnly) { Write-Host "无法列出 Codex 应用包。$($_.Exception.Message)" }
        }
    }
}

function Install-PilotComponent {
    param([string]$ScriptName, [string]$Folder, [string]$Caption, [string]$Detail)
    $installer = Join-Path $PSScriptRoot "tools\$ScriptName"
    $dest = Join-Path $PSScriptRoot "runtime\$Folder"
    if (-not [IO.File]::Exists($installer)) { throw "缺少安装脚本 $ScriptName，请检查解压是否完整。" }
    Write-Host $Caption
    if ($PrepareOnly -or $Diagnostic) {
        & $installer -Destination $dest
        return
    }

    # Display a responsive native progress panel even when opened through the hidden VBS entry.
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    $form = [Windows.Forms.Form]::new()
    $worker = [PowerShell]::Create()
    try {
        $form.Text = '研舟 · 正在准备环境'
        $form.StartPosition = 'CenterScreen'
        $form.FormBorderStyle = 'FixedDialog'
        $form.ControlBox = $false
        $form.ClientSize = [Drawing.Size]::new(450, 130)
        $form.Font = [Drawing.Font]::new('Microsoft YaHei UI', 10)
        $label = [Windows.Forms.Label]::new()
        $label.SetBounds(20, 14, 410, 58)
        $label.Text = $Caption + [Environment]::NewLine + $Detail
        $bar = [Windows.Forms.ProgressBar]::new()
        $bar.SetBounds(20, 80, 410, 18)
        $bar.Style = 'Marquee'
        $form.Controls.Add($label)
        $form.Controls.Add($bar)
        $form.Show()
        $form.Refresh()
        [void]$worker.AddCommand($installer).AddParameter('Destination', $dest)
        $task = $worker.BeginInvoke()
        while (-not $task.IsCompleted) {
            [Windows.Forms.Application]::DoEvents()
            Start-Sleep -Milliseconds 100
        }
        [void]$worker.EndInvoke($task)
    } finally {
        $worker.Dispose()
        $form.Dispose()
    }
}

function Request-PilotComponent {
    param([string]$Description)
    if ($SkipOptional) { return $false }
    if ($PrepareOnly) { return $true }
    Add-Type -AssemblyName System.Windows.Forms
    $message = $Description + [Environment]::NewLine + [Environment]::NewLine +
        '下载到研舟的 runtime 目录吗？选择“否”可以先使用其他功能，之后再安装。'
    return [Windows.Forms.MessageBox]::Show($message, '研舟 · 可选组件', 'YesNo', 'Question') -eq 'Yes'
}

function Initialize-PilotRuntime {
    $entry = Join-Path $PSScriptRoot 'server.cjs'
    $hasServer = [IO.File]::Exists($entry)
    if (-not $CheckOnly -and -not $hasServer) { throw '没有找到 server.cjs。请把完整的研舟文件夹解压到本机后再启动。' }
    $nodePath = Find-PilotProgram 'node'
    if (-not $CheckOnly -and -not $nodePath) {
        Install-PilotComponent 'prepare-node.ps1' 'node' '正在下载 Node.js 24.24.0（约 38 MB）' '来源 nodejs.org，安装前将核对文件校验值。'
        $nodePath = Find-PilotProgram 'node'
        if (-not $nodePath) { throw '未检测到 Node.js 24 或更高版本。请检查网络，或改用 Windows x64 便携版。' }
    }

    $pythonPath = Find-PilotProgram 'python'
    if (-not $pythonPath -and -not $CheckOnly) {
        try {
            if (Request-PilotComponent '未检测到可用的 Python 文档环境。安装后可读取 PDF、Word 和 Excel 文件并导出 Word。') {
                Install-PilotComponent 'prepare-docs.ps1' 'python' '正在准备文档处理组件' '下载并核对 Python 与依赖包，然后测试文档读写。'
                $pythonPath = Find-PilotProgram 'python'
                if (-not $pythonPath) { throw '文档组件未能通过导入检查。' }
            }
        } catch {
            Show-PilotNotice "文档功能暂不可用。$($_.Exception.Message)"
        }
    }

    $codexPath = Find-PilotProgram 'codex'
    if (-not $codexPath -and -not $CheckOnly) {
        try {
            if (Request-PilotComponent '未检测到 Codex CLI。安装后可登录使用 AI 功能，下载量约 165 MB。') {
                Install-PilotComponent 'prepare-codex.ps1' 'codex' '正在准备 Codex CLI（约 165 MB）' '下载后会校验并解压，可能需要几分钟。'
                $codexPath = Find-PilotProgram 'codex'
                if (-not $codexPath) { throw '没有找到 Codex CLI 可执行文件。' }
            }
        } catch {
            Show-PilotNotice "Codex CLI 暂不可用。$($_.Exception.Message)"
        }
    }
    if ($Diagnostic -or $CheckOnly -or $PrepareOnly) {
        Write-Host "研舟目录  $PSScriptRoot"
        Write-Host "Node.js   $(if ($nodePath) { $nodePath } else { '未找到 24 或更高版本' })"
        Write-Host "文档环境  $(if ($pythonPath) { $pythonPath } else { '未安装或依赖不全' })"
        Write-Host "Codex     $(if ($codexPath) { $codexPath } else { '未安装' })"
        Write-Host "主程序    $entry  [$hasServer]"
    }
    if ($CheckOnly) { return }
    $env:PILOT_PYTHON = $pythonPath
    $env:PILOT_CODEX = $codexPath
    $script:nodeExecutable = $nodePath
}

function Get-PilotState {
    # Only trust this app's own loopback endpoint. Never follow a redirect.
    $request = [System.Net.HttpWebRequest]::Create("$baseAddress/api/health")
    $request.Proxy = $null
    $request.Timeout = 5000
    $request.ReadWriteTimeout = 5000
    $request.AllowAutoRedirect = $false
    $response = $null
    $reader = $null
    try {
        $response = $request.GetResponse()
        if ([int]$response.StatusCode -ne 200) { return 'Other' }
        $reader = [System.IO.StreamReader]::new($response.GetResponseStream())
        $health = $reader.ReadToEnd() | ConvertFrom-Json -ErrorAction Stop
        if ($health.app -ceq 'PaperPilot') { return 'Ready' }
        return 'Other'
    } catch [System.Net.WebException] {
        if ($_.Exception.Status -eq [System.Net.WebExceptionStatus]::ConnectFailure) { return 'Offline' }
        if ($_.Exception.Status -eq [System.Net.WebExceptionStatus]::Timeout) { return 'Waiting' }
        return 'Other'
    } catch {
        return 'Other'
    } finally {
        if ($reader) { $reader.Dispose() }
        if ($response) { $response.Dispose() }
    }
}

function Start-PilotService {
    Initialize-PilotRuntime
    $process = Start-Process -FilePath $script:nodeExecutable -WorkingDirectory $PSScriptRoot -ArgumentList 'server.cjs' -WindowStyle Hidden -PassThru
    $timer = [System.Diagnostics.Stopwatch]::StartNew()
    do {
        Start-Sleep -Milliseconds 250
        $state = Get-PilotState
        if ($state -eq 'Ready') { return }
        if ($state -eq 'Other') { throw "本机端口 $pilotPort 正由其他服务使用。请核实端口占用后重试。" }
        if ($process.HasExited) {
            throw "研舟服务启动后退出，退出码为 $($process.ExitCode)。请在研舟目录打开终端，执行 node server.cjs 查看原因。"
        }
    } while ($timer.Elapsed.TotalSeconds -lt 20)
    throw '研舟服务在 20 秒内没有响应。请稍后重新打开，或运行“诊断启动.cmd”查看环境。'
}

try {
    if ($CheckOnly -or $PrepareOnly) {
        Initialize-PilotRuntime
        if ($CheckOnly) { Write-Host '仅检查路径和依赖，没有启动服务或浏览器。' }
        else { Write-Host '环境检查与准备结束，没有启动服务或浏览器。' }
        exit 0
    }
    if ($env:PILOT_PORT) {
        if (-not [int]::TryParse($env:PILOT_PORT, [ref]$pilotPort) -or $pilotPort -lt 1 -or $pilotPort -gt 65535) {
            throw 'PILOT_PORT 需要填写 1 到 65535 之间的整数。'
        }
    }
    $baseAddress = "http://127.0.0.1:$pilotPort"
    # A second double-click waits for the first server to report that it is ready.
    $mutex = [System.Threading.Mutex]::new($false, "Local\PaperPilotLauncher$pilotPort")
    $ownsMutex = $false
    try {
        try { $ownsMutex = $mutex.WaitOne(30000) }
        catch [System.Threading.AbandonedMutexException] { $ownsMutex = $true }
        if (-not $ownsMutex) { throw '另一个启动窗口仍在等待。请检查是否有提示框，稍后再试。' }
        $state = Get-PilotState
        if ($state -eq 'Waiting') {
            Start-Sleep -Milliseconds 500
            $state = Get-PilotState
        }
        switch ($state) {
            'Ready' { if ($Diagnostic) { Write-Host '研舟已在运行，直接打开现有服务。' } }
            'Offline' { Start-PilotService }
            'Waiting' { throw "本机端口 $pilotPort 暂时无响应。为避免重复启动，请稍后重试。" }
            default { throw "本机端口 $pilotPort 的服务未通过研舟身份检查。请检查端口占用后重试。" }
        }
    } finally {
        if ($ownsMutex) { $mutex.ReleaseMutex() }
        $mutex.Dispose()
    }
    if ($Diagnostic) { Write-Host "研舟服务已就绪  $baseAddress" -ForegroundColor Green }
    if ($env:PILOT_NO_OPEN -eq '1') { exit 0 }
    try { Start-Process -FilePath $baseAddress }
    catch { throw "服务已就绪。请在浏览器打开 $baseAddress" }
    exit 0
} catch {
    Show-PilotNotice -Message $_.Exception.Message -Failure
    exit 2
}
