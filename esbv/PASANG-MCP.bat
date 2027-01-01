@echo off
title Pasang ESBV MCP ke Claude Desktop
cd /d "%~dp0mcp"
echo === 1/2 Menginstall dependensi MCP ===
call npm install
if errorlevel 1 ( echo GAGAL npm install & pause & exit /b 1 )
echo.
echo === 2/2 Mendaftarkan ke Claude Desktop ===
node pasang-mcp.mjs
echo.
echo Jika folder ESBV ini dipindah, jalankan PASANG-MCP.bat lagi.
pause
