@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo Kalibrasi Google Vids: Anda klik sendiri, skrip hanya merekam layar dan daftar tombol.
python _lama\vids_kalibrasi.py
pause
