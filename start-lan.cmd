@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 24 or newer from nodejs.org first. & pause & exit /b 1)
node --env-file-if-exists=.env server.mjs --lan
pause
