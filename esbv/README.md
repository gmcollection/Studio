> **CATATAN VERSI TERBARU v4.6.2:** Instruksi lama tentang rotasi akun untuk melewati kuota gratis sudah tidak berlaku. Versi terintegrasi terbaru memakai satu profil terpilih per pekerjaan, mempertahankan sesi login persisten, menyimpan status kuota, dan hanya mencoba provider alternatif yang diizinkan.

# ESBV v3.3 — Multi-Mode AI Video Studio

> v3.2: perbaikan video "ngaco" (adapter mengunduh video contoh situs). Lihat `PERBAIKAN-v3.2.md`.

ESBV mengubah brief menjadi satu episode panjang: prompt terstruktur → klip AI berurutan → failover antar-provider → QC teknis → perakitan → QC manual → cover dan metadata → upload.


## Mode baru: AI Clip Studio (video panjang → klip pendek)

Buka menu **AI Clip Studio · Clipo** di sidebar. Mode ini menerima MP4/MOV/WEBM/MKV, memeriksa durasi dan resolusi dengan FFprobe, lalu merender klip MP4 terpisah menggunakan FFmpeg dalam rasio 9:16, 16:9, atau 1:1. Hasil bisa diputar dan diunduh satu per satu. Job disimpan di `bridge/repurpose-jobs/` dan metadata dipulihkan saat bridge dimulai ulang.

**Batas versi 3.3:** pembagian klip masih berdasarkan interval waktu (bukan deteksi momen viral otomatis). Transkripsi Whisper, pemilihan highlight berbasis AI, subtitle kata-per-kata, speaker tracking/reframing wajah, template subtitle, dan editor timeline belum diaktifkan. Fitur generatif episode yang sudah ada tetap tersedia di menu Produksi episode.

Prasyarat: FFmpeg dan FFprobe di PATH. Jalankan bridge seperti biasa, lalu buka `http://localhost:3000/repurpose.html` atau menu AI Clip Studio. Endpoint baru: `POST /repurpose/upload` (multipart field `file`), `POST /repurpose/render` (JSON `id`, `count`, `clipSec`, `aspect`), `GET /repurpose/:id/clip-NN.mp4`.

## Riset kompetitor & follow (v3.7)

Menu **Riset Kompetitor & Follow**: cari akun satu niche di Instagram/TikTok/YouTube/Facebook/X, nilai kemiripan, setujui, lalu follow terkontrol. Lihat `TAMBAHAN-v3.7-kompetitor-follow.md`.

## Failover: jangan menunggu sia-sia (v3.8)

**v3.9 — lanjut, bukan ulang:** bila provider kehabisan kuota/gagal di tengah job, job pindah ke provider berikutnya dan melanjutkan dari adegan yang sedang dikerjakan; adegan yang sudah jadi tidak diulang dan hasil akhir dirakit berurutan (`TAMBAHAN-v3.9-lanjut-bukan-ulang.md`). Hanya bila semua provider sudah dicoba dan gagal (hitungan gagal bawaan **6x**), pekerjaan itu dihentikan (*diparkir*) dan bridge mengerjakan pekerjaan lain yang tidak butuh generate: posting video yang sudah disetujui QC, lalu follow akun kompetitor yang sudah disetujui. Job yang diparkir dicoba lagi otomatis. Lihat `TAMBAHAN-v3.8-failover.md`.

## Jalankan di Windows

1. Install Node.js LTS.
2. Install FFmpeg dan pastikan `ffmpeg` serta `ffprobe` ada di `PATH`.
   ```powershell
   winget install Gyan.FFmpeg
   ```
3. Jalankan bridge:
   ```powershell
   cd ESBV\bridge
   npm install
   npx playwright install chromium
   npm start
   ```
4. Login pada browser bridge ke akun AI video yang tersedia dan akun media sosial tujuan.
5. Jalankan aplikasi:
   ```powershell
   cd ..\www
   .\JALANKAN.bat
   ```
6. Buka menu **Produksi episode (otomatis)**.

## Alur episode

1. Masukkan judul seri/episode, brief, durasi target, durasi adegan 8 atau 10 detik, dan rasio video.
2. ESBV meminta AI penulis menyusun series bible, ringkasan episode, dan prompt untuk setiap adegan.
3. Bridge mengantrekan setiap adegan. Provider dicoba berurutan; kegagalan selector/login/timeout dicatat dan provider lain dicoba.
4. Prompt tiap adegan dipadatkan menjadi instruksi visual saja (≤ batas provider) dan diterjemahkan ke Inggris. Frame terakhir sebagai referensi gambar bersifat opsional (`useRefFrame`).
5. Klip harus berasal dari hasil generate BARU (bukan video contoh situs), lolos pemeriksaan FFprobe/FFmpeg, dan bukan duplikat. Klip gagal tidak dihitung sebagai selesai.
5b. Status `waiting_scene_review`: kamu memeriksa isi tiap klip dan dapat mengulang adegan yang salah sebelum perakitan.
6. Semua klip yang lolos dinormalisasi dan dirakit menjadi `final.mp4`.
7. Job berhenti pada `WAITING_QC`. Video disimpan di `bridge/video-jobs/<job-id>/final.mp4`.
8. Setelah tombol **Setujui QC**, sistem membuat cover dan metadata untuk YouTube, TikTok, dan Instagram.
9. Tombol **Upload & publikasikan** mengirim video dan metadata melalui sesi browser yang login. Ketersediaan upload cover/caption dan langkah final berbeda per platform.

## Provider video tanpa biaya berlangganan

Daftar provider yang terpasang sebagai kandidat failover:
- Dreamina / CapCut — https://dreamina.capcut.com/
- Kling AI — https://klingai.com/
- Hailuo — https://hailuoai.video/
- PixVerse — https://pixverse.ai/
- Vidu — https://www.vidu.com/
- Runway — https://runwayml.com/
- Leonardo AI — https://leonardo.ai/
- Adobe Firefly — https://firefly.adobe.com/
- Google Vids — https://docs.google.com/videos/

Google Flow sengaja dihapus dari daftar provider ESBV. Daftar provider bukan jaminan bahwa setiap akun memiliki kuota gratis. Kuota, akses negara, watermark, durasi, ekspor, dan lisensi komersial harus diperiksa pada akun sebelum produksi. Sistem tidak membuat video placeholder saat semua provider gagal.

## API bridge

- `GET /video/providers` — daftar provider dan cooldown
- `POST /video/start` — mulai job; body berisi `title`, `aspect`, `providers`, lalu `board`/`boards` (teks storyboard) atau `scenes`, plus `targetTotal` (detik)
- `POST /video/<job-id>/scenes/approve` · `POST /video/<job-id>/scene/<n>/redo` — review adegan
- `GET /video/<job-id>` — status job
- `GET /video/<job-id>/final` — MP4 final
- `POST /video/<job-id>/approve` — `{ "approved": true, "topic": "..." }` membuat cover dan metadata
- `POST /video/<job-id>/approve` — `{ "approved": false, "note": "..." }` menolak QC
- `POST /video/<job-id>/publish` — `{ "platforms": ["youtube","tiktok","instagram"], "autoPublish": true }`
- `POST /video/retry` — coba ulang adegan yang belum lolos
- `POST /video/clip` — masukkan klip lokal untuk adegan tertentu
- `GET /failover/status` · `POST /failover/settings` · `POST /failover/run` — failover (lihat v3.8)

Contoh mulai job:
```json
{
  "title": "Arsip Nusantara — Episode 1",
  "aspect": "9:16",
  "providers": ["dreamina", "kling", "hailuo", "pixverse", "vidu", "runway"],
  "maxTries": 24,
  "scenes": [
    {"sec": 8, "prompt": "Establishing shot ..."},
    {"sec": 8, "prompt": "Lanjutan langsung ..."}
  ]
}
```

## Status dan penyimpanan

- `queued` / `generating` / `assembling`
- `needs_attention` — job *diparkir* (gagal beruntun / semua provider istirahat); dicoba lagi otomatis sesuai jadwal di `job.parked.retryAt`, atau manual lewat `POST /video/retry`
- `waiting_scene_review` — semua klip selesai; menunggu kamu memeriksa isinya
- `waiting_qc` — MP4 final selesai; menunggu persetujuan
- `rejected_qc`
- `approved_ready_to_publish` — cover dan metadata selesai
- `upload_prepared` / `publish_command_sent`

Semua job dan log disimpan di `bridge/video-jobs/<job-id>/`. Job yang sedang berjalan dipulihkan saat bridge dimulai ulang.

## Batas teknis penting

- Adapter situs menggunakan browser UI publik, bukan API resmi. Selector situs dapat berubah kapan saja; bukti kegagalan tersimpan sebagai `fail-scene*.png/.txt`.
- Login akun harus dilakukan manual oleh pemilik akun. Jangan menyimpan password dalam file konfigurasi.
- Penggunaan otomatis UI harus sesuai ketentuan layanan setiap platform.
- QC otomatis memeriksa file, stream video, durasi, layar hitam, dan frame beku. QC otomatis tidak dapat menjamin narasi, hak cipta, akurasi fakta, atau konsistensi karakter; QC manusia tetap wajib.
- Penggabungan klip tidak dapat menjamin transisi sinematik sempurna. Frame referensi dan continuity prompt membantu, tetapi provider mungkin mengabaikan referensi tersebut.
- Upload/publish bergantung pada izin akun dan perubahan antarmuka platform. Periksa hasil publikasi di dashboard masing-masing platform.

### Alternatif lokal tanpa biaya layanan per klip

Untuk menghindari kuota situs, model open-weight dapat dijalankan sendiri melalui ComfyUI atau pipeline Python:
- Wan 2.2 — model text-to-video dan image-to-video; bobot/kode tersedia publik. Perlu GPU memadai dan pemeriksaan lisensi model.
- LTX-2.5 — open weights dan kode; lisensi bobot terpisah dari lisensi kode. Perlu GPU dan konfigurasi model.
- HunyuanVideo — model dan kode publik; gunakan sesuai Tencent Hunyuan Community License dan ketentuan wilayahnya.

Model lokal tidak memerlukan langganan per klip, tetapi listrik, perangkat keras, ruang disk, dan waktu render tetap menjadi biaya nyata. Ketiga model ini dicatat sebagai opsi arsitektur lokal, belum diaktifkan sebagai provider otomatis dalam adapter browser ESBV.


## PromptLab AI Integrated (Bridge 4.7.0)

Lihat [PROMPTLAB_INTEGRATION.md](prompt-library/PROMPTLAB_INTEGRATION.md). Buka `http://localhost:3000/promptlab.html` setelah Bridge aktif.
