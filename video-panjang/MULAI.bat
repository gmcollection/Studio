@echo off
chcp 65001 >nul
cd /d "%~dp0"
where python >nul 2>nul || (echo Python belum terpasang. Unduh dari python.org, centang "Add to PATH", lalu klik file ini lagi. & pause & exit /b 1)
python lvs.py %*
pause
