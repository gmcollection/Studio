# ESBV v3.3 + MCP (satu paket)

Semua ada di satu folder: bridge, web, server MCP, dan folder job.

## Pasang (sekali)
1. Ekstrak zip ini (misalnya ke `C:\ESBV`). Hindari nama folder yang mengandung tanda kurung.
2. (Opsional) Pindahkan login dan job dari bridge lama: jalankan `SALIN-LOGIN.bat`, lalu tarik folder
   `bridge` lama ke jendelanya. Tutup bridge dan browser lama lebih dulu.
3. Klik dua kali `PASANG-MCP.bat`. Ini menginstall dependensi dan mendaftarkan ESBV ke Claude Desktop
   (file konfigurasi dicadangkan sebagai `.bak`).
4. Tutup Claude Desktop sepenuhnya (tray → Quit), lalu buka lagi.

## Pakai
1. Klik dua kali `MULAI.bat` (menjalankan bridge; jangan ditutup).
2. Di Claude Desktop ketik: "Cek apakah bridge ESBV hidup."

## Lokasi hasil (semua di dalam folder ini)
- Job video AI : `bridge\video-jobs\<id>\`  (klip adegan, final.mp4, fail-*.png/.txt)
- Job Clip Studio: `bridge\repurpose-jobs\<id>\`  (source.mp4, clip-01.mp4, job.json)
- Login browser : `bridge\.profile\`

## Pengaman
- Upload ke sosmed (`video_publish`) MATI secara bawaan.
- Server MCP hanya bicara ke 127.0.0.1; tidak ada yang dibuka ke internet.

## Catatan perbaikan (v3.3.1)
- Memperbaiki crash di Windows saat bridge mulai: `ENOENT mkdir 'C:\C:\Users\...\repurpose-jobs'`.
  Penyebab: `repurpose.mjs` menyusun path dari `new URL(import.meta.url).pathname` (hanya benar di Linux/Mac).
  Kini memakai `fileURLToPath(import.meta.url)`.
