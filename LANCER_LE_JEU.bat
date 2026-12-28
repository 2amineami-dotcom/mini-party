@echo off
title MimiParty - Serveur de jeu
cd /d "%~dp0"
echo Lancement de MimiParty sur http://localhost:3000 ...
start "" "http://localhost:3000"
node server/index.js
pause
