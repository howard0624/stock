@echo off
title Market Terminal - Running (Close window to stop all services)
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start_platform.ps1" %*
if errorlevel 1 (
    echo.
    echo [Market Terminal] Startup failed. See error above.
    pause
)
