# v4.2 — Deteksi tombol berdasarkan nama akun + pencarian cadangan

Gejala v4.1.1: bridge sudah jawab (bukan 404), tetapi tombol tidak ditemukan di akun usaha Instagram dan TikTok; pencarian gagal "error sertifikat" di DuckDuckGo.

## Perubahan
1. **Cara kedua mencari tombol:** tombol Follow/Ikuti yang berada satu wadah dengan NAMA AKUN target (handle). Hanya dipakai bila tepat satu tombol cocok di wadah itu. Jika ada beberapa (daftar saran akun) → tidak diklik. Aman dari salah akun.
2. **Hanya tombol yang terlihat** yang dihitung (tombol tersembunyi diabaikan).
3. **Popup ditutup otomatis** (Not now/Nanti saja, Tolak cookie opsional, Tutup). Tidak pernah menekan "Terima/Izinkan semua cookie".
4. Tab bridge dibawa ke depan sebelum mencari tombol (tab di belakang bisa telat memuat).
5. **Pencarian cadangan Bing** bila DuckDuckGo diblokir jaringan/ISP (penyebab umum "error sertifikat" di Indonesia). Pemeriksaan sertifikat sengaja TIDAK dimatikan karena browser bridge menyimpan loginmu.

Tip: `growth_search` tidak wajib. Claude bisa langsung memakai `follow_accounts` dengan daftar handle yang ia temukan sendiri.

## Jika masih "tombol tidak ditemukan"
Hasil `follow_account` kini memuat `labels` (tombol yang terlihat di halaman) dan `shot` (path screenshot, folder `bridge\growth-data\debug\`). Kirim JSON hasil lengkap + screenshot itu; tanpa itu selector hanya bisa ditebak.
