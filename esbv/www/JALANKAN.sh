#!/usr/bin/env bash
# ESBV v2 — jalankan di browser lokal
cd "$(dirname "$0")"
PORT="${PORT:-3000}"
if command -v node >/dev/null 2>&1; then
  echo "ESBV v2 → http://localhost:$PORT"
  echo "Tekan Ctrl+C untuk berhenti."
  PORT=$PORT node server.mjs
else
  echo "Node.js belum terpasang. Install Node lalu jalankan lagi, atau buka index.html langsung di browser (beberapa fitur butuh http)."
  exit 1
fi
