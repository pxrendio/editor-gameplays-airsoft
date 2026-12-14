@echo off
rem Editor de Gameplays de Airsoft. Doble clic para abrir.
rem La primera vez se prepara solo (necesita internet una vez).
cd /d "%~dp0"
title Editor de Gameplays - NO CIERRES ESTA VENTANA MIENTRAS EDITAS
if exist "motor\python\python.exe" if exist "motor\ffmpeg\ffmpeg.exe" goto abrir
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0motor\preparar.ps1"
if not exist "motor\python\python.exe" goto fallo
if not exist "motor\ffmpeg\ffmpeg.exe" goto fallo
:abrir
cls
"motor\python\python.exe" "motor\app\server.py"
echo.
echo El editor se ha cerrado.
pause
exit /b
:fallo
echo.
echo No se ha podido preparar. Comprueba que tienes internet y vuelve a abrirlo.
echo Si sigue fallando, avisa en: https://github.com/pxrendio/editor-gameplays-airsoft/issues
pause
