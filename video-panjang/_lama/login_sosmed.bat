@echo off
chcp 65001 >nul
cd /d "%~dp0.."
python -m pip install -q playwright
python -m playwright install chromium
echo Login HANYA akun media sosial: info.kpbb2026@gmail.com (YouTube, Instagram, Facebook).
python run.py web-login sosmed
pause
