@echo off
rem Arranca Labcron (servidor en :3001 + panel) con el Node 22 portatil.
set "PATH=%USERPROFILE%\.labcron-node\node-v22.23.5-win-x64;%PATH%"
cd /d "%~dp0"
npm run dev
