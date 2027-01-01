@echo off
chcp 65001 >nul
title EFAST PromptLab MCP for ChatGPT
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js belum terpasang. & pause & exit /b 1)
where cloudflared >nul 2>nul || (echo cloudflared belum terpasang. Pasang Cloudflare Tunnel terlebih dahulu. & pause & exit /b 1)
echo.
echo PromptLab MCP khusus ChatGPT akan berjalan pada port 8788.
echo Endpoint yang dipakai di ChatGPT: URL HTTPS tunnel + /mcp
echo Token Bearer tersimpan lokal di .promptlab-token. Jangan bagikan token.
echo.
start "PromptLab HTTPS Tunnel" cmd /k cloudflared tunnel --url http://127.0.0.1:8788
node promptlab-remote.mjs
pause
