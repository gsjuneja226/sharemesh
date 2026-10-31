@echo off
title CampuShare Master Node
color 0B
cls

echo ==========================================================
echo            STARTING CAMPUSHARE MASTER (LAN GRID)
echo ==========================================================
echo.

:: 1. Auto-configure Wi-Fi IP address in all configs (agent/.env, root .env)
echo [*] Auto-detecting Wi-Fi IP and syncing configurations...
python -c "import mdns_broadcaster; mdns_broadcaster.sync_configs()"

:: 2. Launch Docker Compose Stack (Postgres, Redis, Backend, Frontend)
echo [*] Starting database, Redis broker, backend API, and web dashboard...
docker compose up -d --build frontend

if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] Docker compose failed to start.
    echo Please make sure Docker Desktop is running and try again.
    pause
    exit /b %ERRORLEVEL%
)

:: 3. Launch Master Network Daemon (Auto-detects Wi-Fi changes + UDP Beacon + mDNS)
echo [*] Starting Master Network Monitor & Auto-Broadcaster...
start "CampuShare Network Daemon" /min python mdns_broadcaster.py

:: 4. Grab the active Wi-Fi IP address
for /f "tokens=*" %%a in ('python -c "import mdns_broadcaster; print(mdns_broadcaster.get_local_ip())"') do set HOST_IP=%%a

cls
echo ==========================================================
echo           CAMPUSHARE MASTER IS ONLINE & READY!
echo ==========================================================
echo.
echo   Master Wi-Fi IP:      %HOST_IP%
echo   Windows Hostname:     %COMPUTERNAME%.local
echo   mDNS Hostname:        campushare.local
echo.
echo   [ Web Dashboard ]
echo   - On this laptop:     http://localhost:3000
echo   - Other laptops:      http://%HOST_IP%:3000  (or http://campushare.local:3000)
echo.
echo   [ Contributor Worker Connection ]
echo   - Scheduler API:      http://%HOST_IP%:8000
echo   - Redis Broker:       redis://%HOST_IP%:6379/0
echo   - Auto-Discovery:     Active (Workers auto-detect this IP!)
echo.
echo ==========================================================
echo [*] Wi-Fi Monitor is ACTIVE:
echo     If you change Wi-Fi, the Master will automatically
echo     detect the new IP, re-sync configs, and re-broadcast!
echo ==========================================================
echo.

:: Open Dashboard in default browser
timeout /t 2 >nul
start http://localhost:3000

echo Press any key to stop CampuShare services and shutdown...
pause >nul

echo.
echo [*] Shutting down Docker containers...
docker compose down
taskkill /f /im python.exe /fi "WINDOWTITLE eq CampuShare Network Daemon*" >nul 2>&1
taskkill /f /im python.exe /fi "WINDOWTITLE eq CampuShare mDNS Broadcaster*" >nul 2>&1
echo Done! Goodbye.
timeout /t 2 >nul
