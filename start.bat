@echo off
title Scanova Launcher
color 0B

echo ===============================================
echo         SCANOVA - Starting Services
echo ===============================================
echo.

:: Kill anything on port 8002 (backend)
echo [1/4] Cleaning port 8002 (Backend)...
PowerShell -Command "Get-NetTCPConnection -LocalPort 8002 -EA SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -EA SilentlyContinue }"

:: Kill anything on port 5500 (frontend)
echo [2/4] Cleaning port 5500 (Frontend)...
PowerShell -Command "Get-NetTCPConnection -LocalPort 5500 -EA SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -EA SilentlyContinue }"

echo.
set "ROOT_DIR=%~dp0"
set "BACKEND_DIR=%~dp0backend"
if exist "%~dp0..\frontend\index.html" (
    set "ROOT_DIR=%~dp0.."
    set "BACKEND_DIR=%~dp0"
)

:: Find Python executable (PATH or default Windows Python 3.12 install)
set "PYTHON_EXE=python"
where python >nul 2>&1
if errorlevel 1 (
    if exist "%LocalAppData%\Programs\Python\Python312\python.exe" (
        set "PYTHON_EXE=%LocalAppData%\Programs\Python\Python312\python.exe"
    )
)

:: Start Backend
echo [3/4] Starting Backend on http://localhost:8002 ...
start "Scanova Backend" cmd /k "cd /d "%BACKEND_DIR%" && "%PYTHON_EXE%" -m uvicorn main:app --reload --host 0.0.0.0 --port 8002"

ping 127.0.0.1 -n 3 >nul

:: Start Frontend
echo [4/4] Starting Frontend on http://localhost:5500 ...
if exist "%ROOT_DIR%\dev_server.py" (
    start "Scanova Frontend" cmd /k "cd /d "%ROOT_DIR%" && "%PYTHON_EXE%" dev_server.py"
) else (
    start "Scanova Frontend" cmd /k "cd /d "%ROOT_DIR%\frontend" && "%PYTHON_EXE%" -m http.server 5500"
) 

ping 127.0.0.1 -n 2 >nul

:: Open Browser
echo.
echo ===============================================
echo   Backend  : http://localhost:8002
echo   Frontend : http://localhost:5500
echo   API Docs : http://localhost:8002/docs
echo ===============================================
echo.
start "" "http://localhost:5500"
pause
