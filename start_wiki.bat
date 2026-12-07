@echo off
title VeryWiki
rem Work in the folder this file is in, wherever it was started from
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo VeryWiki needs Node.js 18 or newer.
  echo Install it from https://nodejs.org and then run this file again.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules\express" (
  echo Installing what VeryWiki needs. This happens only once and needs the internet.
  call npm install --omit=dev
  if errorlevel 1 (
    echo.
    echo The installation failed. Check your internet connection and try again.
    pause
    exit /b 1
  )
)

echo Starting VeryWiki. Open http://localhost:3000 in your browser.
echo Close this window to stop the wiki.
echo.
node server.js

rem Keeps the window open so that any error can be read
echo.
echo VeryWiki has stopped.
pause
