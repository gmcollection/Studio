# ESBV v3.1 — Perbaikan mesin produksi episode

## Perubahan utama

- Google Flow dihapus dari daftar provider video.
- Placeholder kartu teks lokal dihapus dari jalur produksi. File placeholder tidak bisa lagi lolos sebagai klip AI.
- Kandidat failover ditambah: Dreamina, Kling, Hailuo, PixVerse, Vidu, Runway, Leonardo, Adobe Firefly, Google Vids.
- Adapter generik memakai kontrol UI publik, mendeteksi login/prompt/generate/download, dan menyimpan bukti screenshot + teks halaman jika gagal.
- Prompt episode dibuat sebagai JSON berisi series bible, ringkasan, dan adegan berurutan.
- Setiap adegan diberi instruksi kontinuitas; frame akhir sebelumnya diunggah sebagai referensi jika provider mendukung input gambar.
- Provider yang gagal tidak dianggap berhasil. Kegagalan kuota mendapat cooldown lebih lama; kegagalan selector/login mendapat cooldown singkat.
- Job yang terputus dipulihkan dari `job.json` saat bridge restart.
- Hasil akhir berhenti pada status `waiting_qc`.
- Cover dan metadata baru dibuat setelah `POST /video/<id>/approve` dengan `approved: true`.
- Upload dibatasi untuk job berstatus `approved_ready_to_publish`.

## Kenapa sebelumnya tidak ada video

Implementasi sebelumnya memuat dua provider situs (Vids dan Flow) dengan selector yang sangat spesifik. UI provider dapat berubah, login dapat belum aktif, tombol unduh bisa tidak muncul, atau kuota akun bisa habis. Selain itu jalur lokal dapat menghasilkan kartu teks placeholder, bukan footage generatif. Perubahan ini menghapus placeholder dan memperluas daftar provider.

## Instalasi dan tes

```powershell
cd ESBV\bridge
npm install
npx playwright install chromium
npm start
```

Pastikan `ffmpeg -version` dan `ffprobe -version` berjalan dari PowerShell. Jalankan ESBV lalu buka menu **Produksi episode (otomatis)**.

## Batas yang belum dapat dijamin

Adapter generik bukan integrasi API resmi dan belum dapat dijamin kompatibel dengan setiap akun/varian UI. Percobaan pertama akan menunjukkan provider mana yang bekerja pada sesi browser aktual. Jika provider mengubah antarmuka, buka `bridge/video-jobs/<id>/fail-scene*.png` dan `.txt`; provider tersebut perlu adapter selector khusus. Free tier juga tidak berarti gratis tanpa batas atau otomatis memberi hak komersial.
