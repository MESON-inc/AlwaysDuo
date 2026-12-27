@echo off
setlocal
set "ELECTRON_RUN_AS_NODE=1"
"%~dp0AlwaysDuo.exe" "%~dp0resources\app\skill\alwaysduo-play-together\scripts\alwaysduo.mjs" %*
exit /b %errorlevel%
