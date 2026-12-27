@echo off
setlocal
set "ELECTRON_RUN_AS_NODE=1"
"%~dp0AsoboLink.exe" "%~dp0resources\app\skill\asobolink-play-together\scripts\asobolink.mjs" %*
exit /b %errorlevel%
