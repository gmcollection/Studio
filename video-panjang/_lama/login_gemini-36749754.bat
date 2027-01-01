@echo off
chcp 65001 >nul
cd /d "%~dp0.."
python -m pip install -q playwright
python -m playwright install chromium
python run.py web-gemini-akun
pause
