@echo off
rem Prepara de nuevo el editor si algo falla (vuelve a descargar lo que falte).
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0preparar.ps1"
pause
