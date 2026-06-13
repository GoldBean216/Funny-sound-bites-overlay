@echo off
cd /d "%~dp0."
echo [%date% %time%] Starting Electron via start-window.bat... > debug.log
echo Path: %PATH% >> debug.log
if exist "%~dp0node_modules\electron\dist\electron.exe" (
    echo Launching local Electron... >> debug.log
    "%~dp0node_modules\electron\dist\electron.exe" . %* >> debug.log 2>&1
) else (
    echo Local Electron not found, falling back to npx... >> debug.log
    call npx.cmd -y electron . %* >> debug.log 2>&1
)
echo [%date% %time%] Electron exited with code %errorlevel% >> debug.log
exit
