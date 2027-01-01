@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo === Pasang Long Video Factory ===
where python >nul 2>nul || (echo Python belum terpasang. Unduh dari python.org lalu centang "Add to PATH". & pause & exit /b 1)
where ffmpeg >nul 2>nul || (echo FFmpeg belum ada. Jalankan: winget install Gyan.FFmpeg   lalu buka CMD baru. & pause & exit /b 1)
python -m pip install -r requirements.txt
python -m playwright install chromium
if not exist config.yaml copy config.example.yaml config.yaml
echo.
echo Selesai. Berikutnya: login_ai.bat (Gemini), login_sosmed.bat (akun media sosial), tes_web.bat (uji), lalu mulai.bat
pause
