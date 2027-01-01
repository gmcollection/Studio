# ESBV v2 — Multi AI Creator (Tanpa API Key)

Satu perintah bahasa natural → naskah, continuity bible, storyboard, prompt cover, prompt video.
**Default: tanpa API key.**

## Cara kerja tanpa API key

### 1. Ollama (otomatis penuh)
1. Install https://ollama.com
2. Terminal: `ollama run llama3.2` (atau model lain)
3. Buka ESBV → Jalankan perintah
4. Sistem deteksi Ollama dan pakai otomatis

### 2. Mode Bridge (tanpa install)
1. Pilih AI di dropdown: Gemini / ChatGPT / Claude / Grok / Perplexity
2. Klik Jalankan
3. ESBV menyalin prompt + membuka tab AI tersebut
4. Tempel prompt di tab AI (akun gratis kamu), kirim
5. Salin jawaban → tempel kembali ke panel ESBV → Lanjut
6. Kalau kuota web satu AI habis, ganti dropdown ke AI lain, ulangi

Ini cara resmi menyambung ke **semua AI gratis** tanpa API key dan tanpa melanggar CORS.

### 3. Key opsional
Kalau punya key gratis (Gemini AI Studio, Groq, OpenRouter, dll), tempel di panel bawah.
Sistem otomatis pakai & pindah key saat limit. Tidak wajib.

## Contoh perintah

```
buatkan 5 konten cerita rakyat dengan judul lutung kasarung
buatkan 3 video edukasi tips jualan online untuk UMKM
buatkan 4 konten affiliate skincare lokal, engine kling
```

## Menjalankan

```bash
cd www
./JALANKAN.sh          # Mac/Linux
JALANKAN.bat           # Windows
# atau: node server.mjs → http://localhost:3000
```

## Alur hasil
Setelah selesai: Salin semua / Unduh .md. Untuk produksi episode otomatis, gunakan menu Produksi episode.
Tempel prompt adegan ke Flow, Kling, Seedance, Luma, dll.

## File
- provider.js — Ollama + Bridge + key opsional
- orchestrator.js — pipeline satu perintah
- home.js — UI
- konten.js / video.js — studio lama


## Produksi episode otomatis

Buka menu **Produksi episode (otomatis)** untuk menyusun prompt episode lengkap, membuat klip 8 atau 10 detik secara berurutan, berpindah provider saat gagal, merakit MP4, lalu menunggu QC. Lihat `../README.md` untuk instalasi bridge, FFmpeg, daftar provider, dan batas layanan gratis.
