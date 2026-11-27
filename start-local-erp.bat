@echo off
setlocal
for /f "delims=" %%i in ('wsl.exe -d Ubuntu --exec wslpath -a "%~dp0"') do set "WSL_REPO_DIR=%%i"
if not defined WSL_REPO_DIR (
  echo Could not resolve the ERP repository path in WSL.
  pause
  exit /b 1
)
wsl.exe -d Ubuntu -u root --exec bash "%WSL_REPO_DIR%/scripts/start-local-erp.sh"
if errorlevel 1 (
  echo ERA PHASE local server stopped with an error.
  pause
)
