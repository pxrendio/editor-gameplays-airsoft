@echo off
rem Actualiza el Editor de Gameplays a la ultima version (GitHub).
rem No toca tus partidas, tu musica ni lo ya instalado (Python, ffmpeg, subtitulos).
cd /d "%~dp0"
title Actualizar el Editor de Gameplays
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0motor\actualizar.ps1"
pause
