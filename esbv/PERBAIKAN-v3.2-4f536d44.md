# ESBV v3.2 — Perbaikan "video ngaco"

## Gejala (dari `final.mp4` yang dikirim)
Video final 40 detik berisi: model fashion berjaket krem, kursi teater dengan pria berkaus Cookie Monster, konfeti di teater, iklan Oreo. **Tidak ada satu pun Raja Sumedang / pegunungan Sumedang**, padahal prompt di teks storyboard sudah benar.

## Akar masalah (terbukti, bukan dugaan)
1. **Adapter mengunduh video contoh milik situs, bukan hasil generate.** `genericWebGenerate` mengambil `page.locator('video').last()` lalu menekan tombol "Download" pertama di seluruh halaman. Halaman Dreamina dkk. penuh video galeri/template. Adapter menganggapnya hasil dan mengunduhnya ±8 detik setelah klik Generate, sebelum generator sempat bekerja. Video-video di `final.mp4` persis jenis video contoh itu.
2. **QC hanya memeriksa file, bukan isi.** Video contoh bukan layar hitam dan tidak beku, jadi lolos dan dirakit.
3. **Prompt mentah 3.700–4.700 karakter** (narasi, audio, MASTER CONTINUITY LOCK ulang di tiap adegan, negative prompt) lalu dipotong buta di karakter ke-3000. Kotak prompt generator video hanya menerima ±1.000–2.000 karakter dan tidak membaca narasi/musik.
4. **Durasi tidak dihormati.** Permintaan 10 detik → storyboard 4 adegan × 10 detik = 40 detik; naskah juga diminta "10–25 detik".

## Perbaikan
| Masalah | Perbaikan | File |
|---|---|---|
| Mengunduh video contoh | Baseline media sebelum Generate; hanya media BARU yang boleh dipilih; wajib cocok dengan teks prompt ("gema prompt"); ambigu = gagal, bukan menebak; unduh dari kartu yang benar; tunggu proses selesai (min. 20 dtk, indikator generating/antre/% hilang) | `bridge/capture.mjs` |
| Klip salah lolos QC | Hash klip: identik dengan adegan lain atau klip yang ditolak → ditolak. Klip tanpa gema prompt ditandai "belum terverifikasi" | `bridge/video.mjs` |
| Tidak ada pemeriksaan isi | **Gerbang review adegan**: video tidak dirakit sebelum kamu melihat tiap klip. Adegan salah bisa diulang satu per satu (`↻ Ulangi adegan`) | `www/scenereview.js`, endpoint baru |
| Prompt kepanjangan | Prompt dipadatkan jadi VISUAL-saja (tanpa narasi/audio/lock), disesuaikan batas tiap provider, diterjemahkan ke Inggris via chat bridge, dibaca ulang dari kotak prompt untuk memastikan masuk | `bridge/promptkit.mjs` |
| Durasi | `targetTotal` jadi kontrak: tiap klip dipotong ke durasi adegan; storyboard diminta TEPAT N adegan × S detik; naskah diminta tepat sesuai durasi | `video.mjs`, `orchestrator.js` |
| Rasio/durasi provider | Diatur di UI provider (best-effort) dan hasilnya dicatat di log | `capture.mjs` |
| Frame referensi | Jadi opsional (`useRefFrame`), karena unggah gambar dapat mengubah mode provider | `video.mjs` |

## Pemakaian
Alur biasa: jalankan perintah di Satu Perintah → pilih varian → **Buat video otomatis**. Setelah semua adegan selesai, status berhenti di **waiting_scene_review**: putar tiap klip, centang adegan yang berstatus "belum terverifikasi", lalu klik **Setujui semua & rakit**.

API baru:
- `POST /video/start` — kini menerima `board` / `boards` (teks storyboard mentah), `targetTotal` (detik), `english`, `reviewScenes`, `useRefFrame`.
- `GET /video/<id>/scene/<n>/clip` · `GET /video/<id>/scene/<n>/sheet` — lihat klip dan kontak-sheet per adegan.
- `POST /video/<id>/scene/<n>/redo` — ulangi satu adegan (boleh kirim `prompt` baru).
- `POST /video/<id>/scenes/approve` — rakit setelah review.

## Tes
```powershell
cd ESBV\bridge
npm install
npm run test:prompt     # parsing + pemadatan prompt
npm run test:capture    # membuktikan adapter mengambil hasil generate, bukan video galeri (butuh ffmpeg + chromium)
```

## Yang BELUM bisa dijamin
- Adapter diuji pada situs tiruan yang meniru perilaku galeri + hasil tertunda, **bukan** pada Dreamina asli (tidak ada akun/akses jaringan dari lingkungan ini). Selector tombol/opsi Dreamina bisa tetap meleset. Uji pertama: pilih **satu provider**, 1 adegan; bila gagal, lihat `bridge/video-jobs/<id>/fail-*.png` dan `.txt` (kini memuat prompt yang dikirim) dan kirim ke saya untuk kalibrasi.
- Kecocokan isi video dengan prompt tetap dinilai manusia (gerbang review). Tidak ada QC otomatis yang bisa tahu apakah itu "Raja Sumedang".
- Konsistensi wajah antar klip bergantung pada provider. Untuk karakter sama persis, gunakan fitur character/image reference provider dengan gambar cover terbaik.
- Klip provider gratis berdurasi 5–10 detik. Target 10 detik dengan 4 adegan berarti tiap klip dipakai hanya 2,5 detik pertamanya; sistem kini merencanakan 2 adegan × 5 detik dan memberi peringatan bila jumlah adegan terlalu banyak.
