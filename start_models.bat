@echo off
title QuantGlass 4-Model Engine Launcher
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start_models.ps1" -Hold %*
if errorlevel 1 (
    echo.
    echo [QuantGlass] Startup encountered an error. Check the message above.
    pause
)
