@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo === Long Video Factory (tanpa API, hanya Chromium) ===
set LANGSUNG=
set /p TOPIK=Judul/topik video: 
set /p MENIT=Durasi kira-kira (menit, contoh 15): 
set /p NASKAH=Punya naskah sendiri? isi nama file .txt (kosongkan = AI yang menulis lewat Gemini web): 
set /p UNGGAH=Unggah otomatis? ketik: tidak / semua / atau pilih (contoh: youtube,instagram,facebook): 
if /i not "%UNGGAH%"=="tidak" if not "%UNGGAH%"=="" set /p LANGSUNG=Langsung dipublikasikan tanpa konfirmasi manual? (ya/tidak): 
set /p PERIKSA=Jeda untuk memeriksa naskah sebelum lanjut? (ya/tidak): 
set OPSI=
if /i "%LANGSUNG%"=="ya" set OPSI=%OPSI% --kirim
if /i "%PERIKSA%"=="ya" set OPSI=%OPSI% --periksa
if not "%NASKAH%"=="" set OPSI=%OPSI% --naskah "%NASKAH%"
python run.py buat "%TOPIK%" --menit "%MENIT%" --jawab-unggah "%UNGGAH%" %OPSI%
pause
