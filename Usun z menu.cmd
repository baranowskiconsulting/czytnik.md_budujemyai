@echo off
rem Czytnik MD: usuwa pozycje z menu prawego przycisku
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0narzedzia\windows.ps1" -Akcja usun-menu
echo.
pause
