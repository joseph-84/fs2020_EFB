@echo off
cd /d "%~dp0"
rem node_modules copied from another OS (e.g. the Linux dev server) has no Windows launchers: reinstall
if exist node_modules if not exist node_modules\.bin\tsc.cmd (
  echo [EFB] node_modules is not a Windows install. Reinstalling...
  rmdir /s /q node_modules
)
rem A package added in a newer version (e.g. leaflet for MAP) is missing: install it
if exist node_modules if not exist node_modules\leaflet\package.json call npm install || goto :error
if not exist node_modules (
  echo [EFB] Installing packages...
  call npm install || goto :error
)
rem Always rebuild so a newly copied version is never run from an old dist folder
echo [EFB] Building...
call npm run build || goto :error
node dist\server\index.js %*
goto :eof
:error
echo [EFB] Failed. Check the messages above.
pause
