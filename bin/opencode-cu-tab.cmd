@echo off
setlocal DisableDelayedExpansion
for %%N in (node.exe) do set "runtime=%%~$PATH:N"
if not defined runtime exit /b 1
"%runtime%" "%~dp0..\src\tab-host.js" "%~1"
