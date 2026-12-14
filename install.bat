@echo off
setlocal
cd /d "%~dp0"
echo UKRAINE TERRITORY WAR LIVE - local setup
call :nodecheck
if not errorlevel 1 goto setup
echo Node.js 22 or newer is required.
where winget.exe >nul 2>&1
if errorlevel 1 goto manual
choice /C YN /M "Install Node.js LTS with Windows Package Manager"
if errorlevel 2 goto manual
winget install --id OpenJS.NodeJS.LTS --exact --source winget
set "PATH=%ProgramFiles%\nodejs;%PATH%"
call :nodecheck
if errorlevel 1 goto manual
:setup
node prepare.cjs
if errorlevel 1 (
  echo Extract the full ZIP into a writable folder and try again.
  pause
  exit /b 1
)
node src\check.js
if errorlevel 1 goto failed
echo Installing TikTok LIVE connector...
npm install --no-audit --no-fund
if errorlevel 1 goto offline
echo Ready. Open start.bat to play.
pause
exit /b 0
:manual
echo Install Node.js LTS from https://nodejs.org/ then reopen install.bat.
pause
exit /b 1
:offline
echo TikTok connector could not be downloaded. The local keyboard game will still work.
echo Reconnect to the internet and run npm install later to enable TikTok LIVE.
echo Ready. Open start.bat to play.
pause
exit /b 0
:failed
echo Check that the ZIP is fully extracted to a writable folder.
pause
exit /b 1
:nodecheck
node -e "process.exit(Number(process.versions.node.split('.')[0])>=22?0:1)" >nul 2>&1
exit /b %errorlevel%
