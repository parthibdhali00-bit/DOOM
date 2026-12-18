@echo off
setlocal
cd /d "%~dp0"

echo ===============================================
echo DOOM - Evidence-assisted news verification
echo ===============================================

where node >nul 2>nul
if errorlevel 1 (
  echo ERROR: Node.js is not installed. Install Node.js 20 or newer, then reopen this terminal.
  pause
  exit /b 1
)
where npm >nul 2>nul
if errorlevel 1 (
  echo ERROR: npm was not found. Reinstall Node.js with npm included.
  pause
  exit /b 1
)

if not exist .env (
  copy .env.example .env >nul
  echo Created .env from .env.example.
  echo Edit .env and set DATABASE_URL and GEMINI_API_KEY before starting DOOM.
  start "Edit DOOM environment" notepad.exe "%CD%\.env"
  pause
  exit /b 1
)

if not exist node_modules (
  echo Installing Node.js dependencies...
  call npm install
  if errorlevel 1 (
    echo ERROR: npm install failed. Check your internet connection and npm output.
    pause
    exit /b 1
  )
)

echo Running syntax and unit tests...
call npm run check
if errorlevel 1 goto :failed
call npm test
if errorlevel 1 goto :failed

echo Starting DOOM. Keep this window open.
call npm start
goto :end

:failed
echo A check failed. Review the output above before starting the server.
pause
exit /b 1

:end
endlocal
