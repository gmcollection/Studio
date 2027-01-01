@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo === MODE API (butuh kunci di config.yaml). Untuk mode tanpa API pakai mulai.bat ===
set /p JUDUL=Judul video: 
set /p MENIT=Durasi kira-kira (menit, contoh 15): 
set /p NASKAH=Punya naskah sendiri? isi nama file .txt (kosongkan = AI yang menulis): 
if "%NASKAH%"=="" (
  python run.py new "%JUDUL%" --minutes %MENIT%
) else (
  python run.py new "%JUDUL%" --script "%NASKAH%"
)
for /f "delims=" %%i in ('python -c "from lv.util import slugify;print(slugify(r'%JUDUL%'))"') do set SLUG=%%i
python run.py all %SLUG%
pause
