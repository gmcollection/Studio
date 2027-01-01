#!/usr/bin/env bash
cd "$(dirname "$0")"
if [ ! -d node_modules ]; then
  echo "Menginstall dependensi bridge…"
  npm install
  npx playwright install chromium
fi
echo "Menjalankan ESBV Automation Bridge di http://127.0.0.1:3921"
echo "Jendela browser akan terbuka — login sekali ke Gemini/ChatGPT/Claude/Grok."
echo "Setelah login, semua perintah dari ESBV berjalan otomatis."
node server.mjs
