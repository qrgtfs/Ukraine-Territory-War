@echo off
setlocal
cd /d "%~dp0"
title UKRAINE TERRITORY WAR LIVE
node -e "process.exit(Number(process.versions.node.split('.')[0])>=22?0:1)" >nul 2>&1
if errorlevel 1 (
  echo Run install.bat first.
  pause
  exit /b 1
)
node prepare.cjs
if errorlevel 1 (
  echo Extract the full ZIP into a writable folder and try again.
  pause
  exit /b 1
)
if not exist node_modules\tiktok-live-connector\package.json (
  echo Installing required TikTok LIVE connector...
  npm install --no-audit --no-fund
  if errorlevel 1 (
    echo TikTok connector is unavailable. Starting local keyboard mode only.
    echo Run npm install when internet is available to enable TikTok LIVE.
    timeout /t 3 >nul
  )
)
node src\server.js --open
if errorlevel 1 pause
