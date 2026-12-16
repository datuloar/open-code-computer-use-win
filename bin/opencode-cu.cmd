@echo off
setlocal DisableDelayedExpansion
for %%I in (node.exe) do set "runtime=%%~$PATH:I"
if not defined runtime if exist "%ProgramFiles%\nodejs\node.exe" set "runtime=%ProgramFiles%\nodejs\node.exe"
if not defined runtime (
    echo Node.js 18 or newer is required. Check node --version in PowerShell. 1>&2
    exit /b 1
)
for %%I in (powershell.exe) do set "shellPath=%%~$PATH:I"
if not defined shellPath set "PATH=%SystemRoot%\System32;%SystemRoot%\System32\WindowsPowerShell\v1.0;%SystemRoot%;%PATH%"
"%runtime%" "%~dp0..\src\cli.js" %*
