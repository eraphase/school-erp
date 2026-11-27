@echo off
setlocal

set "ERP_EXE=%~dp0Era Phase ERP Lifetime.exe"
if not exist "%ERP_EXE%" set "ERP_EXE=%LOCALAPPDATA%\Programs\Era Phase ERP Lifetime\Era Phase ERP Lifetime.exe"
if not exist "%ERP_EXE%" set "ERP_EXE=%ProgramFiles%\Era Phase ERP Lifetime\Era Phase ERP Lifetime.exe"

if not exist "%ERP_EXE%" (
  echo Era Phase ERP Lifetime is not installed. Run the Era Phase ERP Lifetime Setup installer first.
  pause
  exit /b 1
)

start "" "%ERP_EXE%"
