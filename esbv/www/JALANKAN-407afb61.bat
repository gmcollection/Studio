@echo off
cd /d "%~dp0"
set PORT=3000
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js belum terpasang. Install dari https://nodejs.org lalu jalankan lagi.
  pause
  exit /b 1
)
echo ESBV v2 - buka http://localhost:%PORT%
echo Tutup jendela ini untuk berhenti.
set PORT=%PORT%
node server.mjs
pause
