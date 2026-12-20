@echo off
title CampuShare Worker Launcher
color 0A
cls

:: ============================================================================
::  EASY WORKER CONFIGURATION (Edit these before copying to another laptop)
::  Leave MASTER_IP blank to enter it when prompted or auto-discover on Wi-Fi.
:: ============================================================================
set MASTER_IP=
set SCHEDULER_PORT=8000
set REDIS_PORT=6379
set DOCKER_REGISTRY_PORT=5000
set RESET_CREDENTIALS=0
set HEADLESS_CLI=0
:: ============================================================================

if /I "%~1"=="--reset" set RESET_CREDENTIALS=1
if /I "%~1"=="--cli" set HEADLESS_CLI=1
if /I "%~2"=="--reset" set RESET_CREDENTIALS=1
if /I "%~2"=="--cli" set HEADLESS_CLI=1

cd /d "%~dp0"

echo ==========================================================
echo            LAUNCHING CAMPUSHARE WORKER NODE
echo ==========================================================
echo.

:: 1. Find Python
set PYTHON_BIN=
where python >nul 2>nul
if %ERRORLEVEL% EQU 0 set PYTHON_BIN=python
if "%PYTHON_BIN%"=="" (
    where py >nul 2>nul
    if %ERRORLEVEL% EQU 0 set PYTHON_BIN=py
)
if "%PYTHON_BIN%"=="" (
    echo [ERROR] Python 3.10+ not found in PATH.
    echo Install from https://www.python.org/downloads/ and check "Add Python to PATH".
    pause
    exit /b 1
)

:: 2. Locate agent files
if not exist "gui_agent.py" (
    if exist "agent\gui_agent.py" (
        cd /d "agent"
    ) else (
        echo [ERROR] Could not find gui_agent.py in "%~dp0".
        pause
        exit /b 1
    )
)

:: 3. Prompt for Master IP if not set and .env does not exist yet (or is localhost)
if "%MASTER_IP%"=="" (
    if not exist ".env" (
        echo [*] First-time setup on this laptop.
        set /p MASTER_IP=Enter Master laptop Wi-Fi IP ^(or press Enter to auto-discover^): 
    )
)

:: 4. Update .env cleanly
set RESET_FLAG=
if "%RESET_CREDENTIALS%"=="1" set RESET_FLAG=--reset
%PYTHON_BIN% configure_env.py --env .env --master-ip "%MASTER_IP%" --scheduler-port "%SCHEDULER_PORT%" --redis-port "%REDIS_PORT%" --registry-port "%DOCKER_REGISTRY_PORT%" %RESET_FLAG%
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Failed to configure .env
    pause
    exit /b 1
)

if not "%MASTER_IP%"=="" echo [*] Master set to: http://%MASTER_IP%:%SCHEDULER_PORT%
if "%RESET_CREDENTIALS%"=="1" echo [*] Old NODE_ID/NODE_TOKEN cleared.

:: 5. Check Docker Desktop
docker info >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
    echo [WARNING] Docker Desktop is not running. Start Docker Desktop before running jobs!
    echo.
)

:: 6. Install Python dependencies if missing
%PYTHON_BIN% -c "import customtkinter, requests, psutil, zeroconf, docker, dotenv" >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
    echo [*] Installing required Python libraries...
    %PYTHON_BIN% -m pip install --user -r requirements.txt
)

:: 7. Launch Worker
if "%HEADLESS_CLI%"=="1" (
    echo [*] Starting Worker in Headless CLI mode...
    %PYTHON_BIN% agent.py
    pause
    exit /b %ERRORLEVEL%
)

echo [*] Starting CampuShare Worker GUI...
%PYTHON_BIN% gui_agent.py
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] Worker exited with an error. Check the output above.
    pause
)
