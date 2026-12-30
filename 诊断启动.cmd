@echo off
setlocal
chcp 65001 >nul
title PaperPilot
if /I "%~1"=="-CheckOnly" goto check
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -File "%~dp0启动研舟.ps1" -Diagnostic
echo.
pause
exit /b
:check
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -File "%~dp0启动研舟.ps1" -CheckOnly
exit /b %errorlevel%
