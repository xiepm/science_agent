@echo off
setlocal
title PaperPilot
set "MODE=Start"
if /I "%~1"=="-CheckOnly" set "MODE=CheckOnly"
if /I "%~1"=="-PrepareOnly" set "MODE=PrepareOnly"
if /I not "%MODE%"=="Start" goto source
if not exist "%~dp0runtime\node\node.exe" goto source
if not exist "%~dp0runtime\python\python.exe" goto source
if not exist "%~dp0runtime\codex\bin\codex.exe" goto source
pushd "%~dp0" || exit /b 1
"runtime\node\node.exe" "tools\launch.cjs"
set "STATUS=%ERRORLEVEL%"
popd
goto done

:source
echo PaperPilot - checking local components...
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -File "%~dp0tools\prepare-node.ps1" -LaunchMode %MODE%
set "STATUS=%ERRORLEVEL%"

:done
if not "%STATUS%"=="0" if /I "%MODE%"=="Start" (
    echo PaperPilot could not start. Check the message above or use the Windows x64 portable release.
    pause
)
exit /b %STATUS%
