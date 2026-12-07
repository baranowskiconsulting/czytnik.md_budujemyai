@echo off
rem Czytnik MD: skrot na pulpicie i menu prawego przycisku
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0narzedzia\windows.ps1" -Akcja wszystko
echo.
pause
