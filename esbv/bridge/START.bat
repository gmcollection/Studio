@echo off
cd /d "%~dp0"
if not exist node_modules (
  echo Menginstall dependensi bridge...
  call npm install
  call npx playwright install chromium
)
where ffmpeg >nul 2>nul
if errorlevel 1 (
  echo [PERINGATAN] ffmpeg belum terpasang - fitur video otomatis butuh ffmpeg. Install: winget install Gyan.FFmpeg
)
echo Menjalankan ESBV Automation Bridge di http://127.0.0.1:3921
echo Jendela browser akan terbuka - login sekali ke Gemini/ChatGPT/Claude/Grok.
node server.mjs
pause
