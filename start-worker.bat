@echo off
title CampuShare Worker Launcher
color 0A
cls

:: Guarantee execution in the directory where this batch script lives
cd /d "%~dp0"

echo ==========================================================
echo            LAUNCHING CAMPUSHARE WORKER NODE
echo ==========================================================
echo.

:: 1. Find Python executable (supports 'python' and 'py')
set PYTHON_BIN=
where python >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    set PYTHON_BIN=python
) else (
    where py >nul 2>nul
    if %ERRORLEVEL% EQU 0 (
        set PYTHON_BIN=py
    )
)

if "%PYTHON_BIN%"=="" (
    echo [ERROR] Python was not found on this computer!
    echo.
    echo Please install Python 3.10+ from: https://www.python.org/downloads/
    echo IMPORTANT: Make sure to check the box "Add Python to PATH" during install.
    echo.
    pause
    exit /b 1
)

:: 2. Locate agent directory
if exist "gui_agent.py" (
    set AGENT_DIR=.
) else if exist "agent\gui_agent.py" (
    set AGENT_DIR=agent
) else (
    echo [ERROR] Could not find gui_agent.py in "%~dp0"!
    echo Please ensure the agent files are present.
    pause
    exit /b 1
)

cd /d "%AGENT_DIR%"

:: 3. Check / Install dependencies (--user prevents permission errors on non-admin PCs)
%PYTHON_BIN% -c "import customtkinter, requests, psutil, zeroconf, docker" >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
    echo [*] First-time setup on this computer: Installing required libraries...
    echo [*] Running: %PYTHON_BIN% -m pip install --user -r requirements.txt
    %PYTHON_BIN% -m pip install --user -r requirements.txt
    if %ERRORLEVEL% NEQ 0 (
        echo.
        echo [WARNING] Pip install encountered an issue. Attempting to start anyway...
    )
)

:: 4. Verify GUI agent can initialize
%PYTHON_BIN% -c "import gui_agent" >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] Failed to start CampuShare Worker. Diagnostic details:
    echo ----------------------------------------------------------
    %PYTHON_BIN% -c "import gui_agent"
    echo ----------------------------------------------------------
    echo.
    echo Press any key to close...
    pause >nul
    exit /b 1
)

:: 5. Launch Worker Desktop GUI
echo [*] Starting CampuShare Worker Desktop App...
start "" pythonw gui_agent.py 2>nul || start "" %PYTHON_BIN% gui_agent.py

echo.
echo Desktop app launched successfully! You can close this window.
timeout /t 2 >nul
exit
