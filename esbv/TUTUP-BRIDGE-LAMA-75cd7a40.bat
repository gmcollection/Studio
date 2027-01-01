@echo off
title Tutup bridge ESBV lama
echo Mencari proses yang memakai port 3921 (bridge ESBV)...
set FOUND=0
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3921" ^| findstr "LISTENING"') do (
  set FOUND=1
  echo Menutup proses PID %%a
  taskkill /F /PID %%a
)
if "%FOUND%"=="0" echo Tidak ada bridge yang berjalan di port 3921.
echo.
echo Selesai. Sekarang jalankan MULAI.bat (folder ESBV v4.1).

if "%1"=="" pause
