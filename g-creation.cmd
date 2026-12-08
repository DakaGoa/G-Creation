@echo off
setlocal
cd /d "%~dp0"
if not exist "dist\index.html" (
  echo Building G-Creation for the first time...
  call npm run build || goto :error
)
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0"
exit /b 0
:error
echo.
echo Build failed. Run "npm run build" in this folder to see the error.
pause
exit /b 1
