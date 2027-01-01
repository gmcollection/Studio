@echo off
chcp 65001 >nul
cd /d "%~dp0.."
python -m pip install -q playwright
echo Google Vids masuk otomatis memakai login Chromium (profil AI, sama dengan Gemini).
python run.py vids-check
pause
