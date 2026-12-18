@echo off
chcp 65001 >nul
title Eunsol Local Guide
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  [!] Node.js is not installed.
  echo      Please install the LTS version from https://nodejs.org and run this file again.
  echo.
  start "" "https://nodejs.org/ko"
  pause
  exit /b 1
)

echo.
echo  Starting Eunsol Local Guide... your browser will open automatically.
echo  Close this window to stop the server.
echo.
node server.mjs
pause
