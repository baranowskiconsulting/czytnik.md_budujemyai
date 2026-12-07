@echo off
rem Czytnik MD: dodaje Otworz w Czytniku MD do menu plikow .md
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0narzedzia\windows.ps1" -Akcja menu
echo.
pause
