@echo off
chcp 65001 >nul
title STUDIO - Pusat Kendali
cd /d "%~dp0dashboard"
where node >nul 2>nul || (echo Node.js belum terpasang. Unduh dari https://nodejs.org lalu klik file ini lagi. & pause & exit /b 1)
where python >nul 2>nul || echo [CATATAN] Python belum terpasang - Video Panjang butuh Python (python.org, centang Add to PATH). ESBV tetap jalan.
echo Membuka STUDIO di browser... (tutup jendela ini untuk menghentikan semuanya)
node server.mjs --open
pause
