# v4.1 — Deteksi tombol follow diperbaiki

Hasil uji lapangan v4.0: hanya YouTube yang tombolnya terdeteksi (Instagram, TikTok, Facebook, X: "tombol tidak ditemukan").

## Yang diperbaiki
1. **Menunggu tombol muncul** (sampai 12 detik, cek tiap 0,6 detik). Sebelumnya hanya menunggu ±4 detik lalu menyerah. Ini penyebab TikTok kadang lolos kadang tidak.
2. **Belum login dikenali.** Bila halaman menampilkan form/tombol login, hasilnya `login_required` dengan pesan jelas, bukan `no_button`.
3. **Diagnosa saat tombol tak ditemukan.** Hasil memuat daftar tombol yang terlihat di halaman, judul halaman, dan path screenshot di `bridge/growth-data/debug/`. Kirim screenshot/daftar itu bila masih gagal, selector bisa diperbaiki tepat sasaran.
4. **Pencarian tombol dibatasi ke area profil** (header IG, kolom utama X, area profil TikTok/Facebook). Ini mencegah salah mengklik tombol Follow milik akun saran di sidebar. Sengaja tanpa fallback ke area luas.
5. Verifikasi setelah klik juga menunggu (maks 6 detik) sebelum menyimpulkan.

## Pengujian
`npm run test:driver` menjalankan browser Chromium sungguhan terhadap halaman tiruan: tombol muncul terlambat, tombol saran tidak diklik, belum-login terdeteksi, screenshot tersimpan. Lulus.
Catatan jujur: halaman tiruan memakai struktur yang saya perkirakan; situs asli tetap bisa berbeda.

## Yang perlu kamu lakukan
1. Pastikan login di jendela browser bridge (jendela Chromium yang dibuka bridge, bukan Chrome biasa): Instagram, TikTok, Facebook, X.
2. Ulangi uji coba (dryRun) per platform. Jika masih `no_button`, buka folder `bridge/growth-data/debug/` dan kirim screenshot-nya beserta pesan hasilnya.

## v4.1.1 — Bridge lama yang masih jalan (gejala: "404" untuk follow/growth)
Jika Claude menjawab 404 untuk `follow_account`/`growth_*`, yang berjalan di port 3921 adalah **bridge versi lama** (daftar endpoint hanya /chat /upload /video /repurpose /health). Menutup-buka versi yang sama tidak mengubah apa pun.
- `TUTUP-BRIDGE-LAMA.bat` menutup proses apa pun yang memakai port 3921. `MULAI.bat` kini menjalankannya otomatis bila port masih terpakai.
- Bridge menampilkan versinya saat start dan di `/health` (`"version": "4.1.1"`, `"follow": true`). Minta Claude menjalankan tool `bridge_health` untuk memeriksanya.
- Jika port bentrok, bridge berhenti dengan pesan yang jelas, bukan diam.
- Error 404 dari MCP kini menjelaskan bahwa bridge-nya versi lama.
Pastikan juga `PASANG-MCP.bat` dijalankan dari folder BARU (path server MCP di Claude Desktop harus menunjuk ke folder v4.1.x), lalu Quit dan buka ulang Claude Desktop.
