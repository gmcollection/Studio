@echo off
chcp 65001 >nul
title STUDIO - Menu teks (cadangan)
:menu
cls
cd /d "%~dp0"
echo ================= STUDIO =================
echo   1. Buat video panjang
echo   2. Lanjutkan video
echo   3. Login akun (sekali saja)
echo   4. Video AI pendek dan sosmed (ESBV)
echo   0. Keluar
echo ==========================================
set "P="
set /p P=Pilih: 
if "%P%"=="1" goto baru
if "%P%"=="2" goto lanjut
if "%P%"=="3" goto login
if "%P%"=="4" goto esbv
if "%P%"=="0" exit /b
goto menu

:baru
set "C=baru"
goto panjang
:lanjut
set "C=lanjut"
goto panjang
:login
set "C=login"
goto panjang

:panjang
where python >nul 2>nul || (echo Python belum terpasang. Unduh dari python.org, centang Add to PATH. & pause & goto menu)
cd /d "%~dp0video-panjang"
python lvs.py %C%
pause
goto menu

:esbv
where node >nul 2>nul || (echo Node.js belum terpasang. Unduh dari nodejs.org & pause & goto menu)
netstat -ano | findstr ":3921" | findstr "LISTENING" >nul
if errorlevel 1 start "ESBV Bridge" /D "%~dp0esbv" cmd /c MULAI.bat
netstat -ano | findstr ":3000" | findstr "LISTENING" >nul
if errorlevel 1 start "ESBV Web" /D "%~dp0esbv\www" cmd /c JALANKAN.bat
timeout /t 5 >nul
start "" http://localhost:3000
goto menu
