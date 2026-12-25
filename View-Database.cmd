@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 24 or newer first. & pause & exit /b 1)
powershell.exe -NoProfile -STA -WindowStyle Hidden -File "%~dp0database-window.ps1"
if errorlevel 1 (
  node --no-warnings view-database.mjs
  pause
)
