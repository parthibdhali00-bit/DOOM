@echo off
setlocal
cd /d "%~dp0ml"

where python >nul 2>nul
if errorlevel 1 (
  echo Python 3.10 or newer was not found. The main DOOM app does not require this optional service.
  pause
  exit /b 1
)

if not exist .venv (
  python -m venv .venv
  if errorlevel 1 goto :failed
)
call .venv\Scripts\activate.bat
python -m pip install --upgrade pip
if errorlevel 1 goto :failed
python -m pip install -r requirements.txt
if errorlevel 1 goto :failed

echo Starting optional ML service on http://127.0.0.1:8001
python -m uvicorn main:app --host 127.0.0.1 --port 8001
goto :end

:failed
echo Could not prepare or start the optional ML service.
pause
exit /b 1

:end
endlocal
