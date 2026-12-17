@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Library Management System

where node >nul 2>nul
if errorlevel 1 (
  if exist "C:\Program Files\nodejs\node.exe" (
    set "PATH=C:\Program Files\nodejs;%PATH%"
  ) else (
    echo.
    echo Node.js is not installed yet.
    echo Install it once with:
    echo     winget install -e --id OpenJS.NodeJS.LTS
    echo Then close this window, open a new one and run start.cmd again.
    echo.
    pause
    exit /b 1
  )
)

if not exist "node_modules" (
  echo Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo Dependency installation failed.
    pause
    exit /b 1
  )
)

echo Preparing the database...
call npm run db:setup
if errorlevel 1 (
  echo.
  echo Database setup failed. Make sure MONGODB_URI in backend\.env is correct
  echo and that the MongoDB server / Atlas cluster is reachable.
  echo.
  pause
  exit /b 1
)

echo.
echo Starting the server at http://localhost:3000
echo Keep this window open. Press Ctrl+C to stop.
echo.

start "" cmd /c "timeout /t 3 >nul & start http://localhost:3000"
call npm start

echo.
echo The server has stopped.
pause
