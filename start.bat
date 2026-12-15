@echo off
title BORDER TRIGGER - Online PvP & Local Server
set PORT=8123
where node >nul 2>nul
if %ERRORLEVEL%==0 (
  if exist "%~dp0node_modules\ws" (
    echo Starting BORDER TRIGGER Node.js PvP Server on http://localhost:%PORT% ...
    start "" http://localhost:%PORT%
    node "%~dp0server.js"
    goto :eof
  )
)
echo Starting BORDER TRIGGER Local/LAN PvP Server on http://localhost:%PORT% ...
start "" http://localhost:%PORT%
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-server.ps1" -Port %PORT%
