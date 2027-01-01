# ESBV v3.3 — AI Clip Studio

## Perubahan
- Menambahkan menu AI Clip Studio yang berdiri sendiri dan terhubung ke bridge lokal.
- Upload file video sumber melalui multipart; validasi stream dan durasi memakai FFprobe.
- Render potongan MP4 nyata menggunakan FFmpeg; output H.264/AAC, fast-start, 30 fps, rasio 9:16 / 16:9 / 1:1.
- Preview hasil dan tautan unduh untuk setiap klip.
- Penyimpanan job di `bridge/repurpose-jobs/`, metadata dipulihkan saat bridge restart.
- Tes integrasi membuat video contoh, upload melalui HTTP, render dua klip, lalu memastikan MP4 hasil dapat diunduh.

## Batas yang belum selesai
Pemilihan highlight otomatis, transkripsi, scoring viral, subtitle dinamis, face tracking, editor timeline, dan publikasi sosial belum termasuk di mode repurpose ini. Klip dibagi berdasarkan interval yang dipilih pengguna. Mesin episode AI sebelumnya tidak dihapus.

## Cara menjalankan
1. Install Node.js LTS dan FFmpeg (ffmpeg + ffprobe harus ada di PATH).
2. Jalankan `bridge/START.bat` (Windows) dan biarkan jendela bridge aktif.
3. Jalankan `www/JALANKAN.bat`.
4. Buka `http://localhost:3000`, lalu pilih **AI Clip Studio · Clipo**.
5. Upload video, tentukan jumlah/durasi/rasio, lalu render.

## Tes
Dari folder `bridge`: `node test/repurpose.test.mjs`.
