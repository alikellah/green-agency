@echo off
title Green Agency - Launcher
chcp 65001 >nul
cd /d "%~dp0"

echo ========================================================
echo   Green Agency - Démarrage Backend + Tunnel Mobile Cloudflare
echo ========================================================
echo.
echo Lancement du serveur backend sur le port 4000...
start "Green Agency Backend" cmd /k "cd /d %~dp0backend && node src/index.js"

echo Lancement du tunnel HTTPS Cloudflare pour mobile...
start "Green Agency Tunnel" cmd /k "npx --yes cloudflared tunnel --url http://localhost:4000"

echo.
echo ========================================================
echo Tout est lancé !
echo Copiez l'adresse https://...trycloudflare.com affichée
echo dans la fenêtre du tunnel et collez-la dans l'application mobile.
echo ========================================================
pause
