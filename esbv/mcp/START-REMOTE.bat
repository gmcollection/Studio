@echo off
title ESBV MCP Remote
cd /d "%~dp0"
echo === 1) Pastikan ESBV Bridge sudah jalan (cd ..\bridge ^& npm start) ===
echo === 2) Server MCP remote dimulai di jendela ini; cloudflared di jendela baru ===
start "cloudflared" cmd /k cloudflared tunnel --url http://127.0.0.1:8787
node remote.mjs
pause
