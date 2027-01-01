> **CATATAN VERSI TERBARU v4.6.2:** Instruksi lama tentang rotasi akun untuk melewati kuota gratis sudah tidak berlaku. Versi terintegrasi terbaru memakai satu profil terpilih per pekerjaan, mempertahankan sesi login persisten, menyimpan status kuota, dan hanya mencoba provider alternatif yang diizinkan.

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
- `POST /video/start` — mulai job; body berisi `title`, `aspect`, `providers`, dan `scenes`
- `GET /video/<job-id>` — status job
- `GET /video/<job-id>/final` — MP4 final
- `POST /video/<job-id>/approve` — `{ "approved": true, "topic": "..." }` membuat cover dan metadata
- `POST /video/<job-id>/approve` — `{ "approved": false, "note": "..." }` menolak QC
- `POST /video/<job-id>/publish` — `{ "platforms": ["youtube","tiktok","instagram"], "autoPublish": true }`
- `POST /video/retry` — coba ulang adegan yang belum lolos
- `POST /video/clip` — masukkan klip lokal untuk adegan tertentu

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
- `needs_attention` — provider belum menghasilkan semua klip; retry otomatis dan manual tersedia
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
