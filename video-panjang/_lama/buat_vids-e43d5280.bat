@echo off
chcp 65001 >nul
cd /d "%~dp0.."
cd /d "%~dp0"
set /p TOPIK=Topik video: 
set /p SCENE=Jumlah scene (kosong = 6): 
python _lama\buat_vids.py "%TOPIK%" --scene "%SCENE%"
pause
