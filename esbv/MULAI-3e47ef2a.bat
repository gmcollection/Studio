@echo off
netstat -ano | findstr ":3921" | findstr "LISTENING" >nul
if not errorlevel 1 (
  echo [PERINGATAN] Port 3921 masih dipakai bridge lain ^(kemungkinan versi lama^). Menutupnya dulu...
  call "%~dp0TUTUP-BRIDGE-LAMA.bat" nopause
)
cd /d "%~dp0bridge"
call START.bat
