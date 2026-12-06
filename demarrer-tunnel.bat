@echo off
title Green Agency - Tunnel Mobile
chcp 65001 >nul
cd /d "%~dp0"

echo ========================================================
echo   Green Agency - Tunnel Public Cloudflare pour Mobile
echo ========================================================
echo.
echo Lancement du tunnel HTTPS Cloudflare...
echo.

npx --yes cloudflared tunnel --url http://localhost:4000
pause
