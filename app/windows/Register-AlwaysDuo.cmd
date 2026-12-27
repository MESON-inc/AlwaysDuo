@echo off
setlocal
chcp 65001 >nul
set "ELECTRON_RUN_AS_NODE=1"
"%~dp0AlwaysDuo.exe" "%~dp0resources\app\skill\register.mjs"
if errorlevel 1 (
  echo Registration failed. Existing files have not been overwritten.
  pause
  exit /b 1
)
echo Registration complete. Keep this folder in place.
pause
