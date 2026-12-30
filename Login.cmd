@echo off
setlocal
pushd "%~dp0"
if exist "runtime\codex\bin\codex.exe" (
    "runtime\codex\bin\codex.exe" login
) else if defined PILOT_CODEX (
    "%PILOT_CODEX%" login
) else (
    codex login
)
popd
pause
