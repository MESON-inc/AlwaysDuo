@echo off
setlocal
echo Testing AlwaysDuo with a synthetic picture. This takes about a minute.
set "AD_LONG_PAUSE_TEST=1"
set "ELECTRON_RUN_AS_NODE=1"
"%~dp0AlwaysDuo.exe" "%~dp0resources\app\app\test\packaged.mjs"
if errorlevel 1 (
  echo The test failed. Please share the message above.
  pause
  exit /b 1
)
echo The test passed.
pause
