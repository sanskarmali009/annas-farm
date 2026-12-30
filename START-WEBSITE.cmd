@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
 echo Node.js 22 or newer is required. Install Node.js 24 LTS, then run this file again.
 pause
 exit /b 1
)
node -e "if(Number(process.versions.node.split('.')[0])<22)process.exit(1)"
if errorlevel 1 (
 echo Please upgrade to Node.js 22 or newer.
 pause
 exit /b 1
)
if not exist node_modules\better-sqlite3\package.json (
 echo Installing dependencies...
 call npm ci
 if errorlevel 1 (
  echo Dependency installation failed. Check your internet connection and Node.js version.
  pause
  exit /b 1
 )
)
if not exist local-data mkdir local-data
set "RAILWAY_VOLUME_MOUNT_PATH=%CD%\local-data"
if not defined PORT set PORT=3001
echo.
echo Shared Sign-in:   http://localhost:%PORT%/
echo Hotel / Customer: http://localhost:%PORT%/vendor/
echo Farmer:           http://localhost:%PORT%/farmer/
echo Admin:            http://localhost:%PORT%/admin/
echo Platform Owner:   http://localhost:%PORT%/owner.html
echo.
echo Keep this window open while using the website.
node server.js
pause


