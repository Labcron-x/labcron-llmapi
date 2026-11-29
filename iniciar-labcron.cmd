@echo off
rem Arranca Labcron LLM (panel y API en http://localhost:3001) con el Node 22 portatil.
rem La primera vez compila (npm install + build). Para trabajar en el codigo usa: npm run dev
set "PATH=%USERPROFILE%\.labcron-node\node-v22.23.5-win-x64;%PATH%"
cd /d "%~dp0"
if not exist "server\dist\index.js" (
  call npm install --no-audit --no-fund
  call npm run build
)
start "" http://localhost:3001
cd server
node dist\index.js
