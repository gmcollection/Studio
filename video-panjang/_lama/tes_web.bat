@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo Uji otomatis Gemini, akun sosmed, YouTube Studio, Instagram, Facebook (butuh 2-5 menit)...
python run.py web-tes
pause
