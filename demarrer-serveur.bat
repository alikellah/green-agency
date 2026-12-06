@echo off
title Green Agency - Serveur Backend
chcp 65001 >nul
cd /d "%~dp0backend"

echo ========================================================
echo   Green Agency - Démarrage du Serveur Backend (Port 4000)
echo ========================================================
echo.

node src/index.js
pause
