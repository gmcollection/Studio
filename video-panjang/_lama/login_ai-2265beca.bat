@echo off
chcp 65001 >nul
cd /d "%~dp0.."
python -m pip install -q playwright
python -m playwright install chromium
echo Login Gemini di Chromium dengan akun Google MANA SAJA (untuk AI naskah + gambar).
python run.py web-login ai
pause
