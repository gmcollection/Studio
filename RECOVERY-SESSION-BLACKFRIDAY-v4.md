# EFAST Studio Integrated Recovery v4

## Dasar paket
Paket ini dibangun dari `EFast_Studio_Recovery_Quota_Resume_v3.zip` dan folder utama `STUDIO` dari `STUDIO_GABUNGAN_neon_v14_multi_akun_ai.zip`. Struktur hasil sengaja hanya memiliki satu folder aplikasi `STUDIO`.

## Perubahan sesi login
- Browser automation menggunakan profil persisten milik pengguna.
- Tidak membuat profil sementara pada setiap pekerjaan.
- Riwayat status provider disimpan di `esbv/bridge/chat-akun-state.json` dan `esbv/bridge/video-jobs/provider-state.json`.
- Metadata yang dicatat: status terakhir, waktu login diperlukan, waktu sesi terakhir terverifikasi, dan alasan error yang disingkat.
- Tidak menyimpan kata sandi, token, atau cookie ke log riwayat.
- Status `login` dipertahankan lintas restart. Setelah login manual di jendela browser, klik tombol **Saya sudah login manual — verifikasi ulang** di Beranda. Pekerjaan berikutnya memeriksa sesi dan memperbarui `lastVerifiedAt`.
- Bila sesi masih valid, browser memakai sesi persisten; tidak perlu login ulang. Jika provider memang meminta login ulang, pengguna harus menyelesaikan proses resminya.

## Kuota dan kelanjutan pekerjaan
- Kuota provider ditandai sebagai `quota` dan tidak dihapus ketika bridge dimulai ulang.
- Kuota tidak diasumsikan pulih dalam enam jam atau waktu tebakan lainnya.
- Tidak ada rotasi akun otomatis untuk menghindari kuota gratis.
- Pekerjaan menyimpan checkpoint dan hasil adegan yang telah selesai.
- Jika provider dibatasi, sistem dapat mencoba provider lain yang diaktifkan dan diizinkan oleh pengguna. Jika tidak tersedia, job diparkir/menunggu dengan checkpoint tetap tersimpan.
- Aktifkan kembali provider setelah provider menyatakan kuota sudah pulih; endpoint `POST /video/providers/reset` membutuhkan konfirmasi eksplisit untuk status kuota.

## Penggunaan katalog BlackFriday
- 40 template EFAST siap pakai tetap tersedia di Pustaka prompt.
- Katalog 8.162 entri BlackFriday dapat dicari dari panel **Katalog sumber BlackFriday**.
- Arsip asli ada di `esbv/prompt-library/BlackFridayGPT4.5-JailBreak-main-source.zip`.
- Katalog sumber hanya referensi baca-saja; tidak otomatis disisipkan ke system prompt atau dijalankan.
- Materi jailbreak tidak dipakai untuk melewati autentikasi, CAPTCHA, kontrol akses, kebijakan keselamatan, atau rate/usage limit.

## Pengujian yang sudah dijalankan pada paket ini
- Pemeriksaan sintaks seluruh file `.mjs`: lulus.
- Tes `chat-akun.test.mjs`: lulus, termasuk persistensi status login dan waktu verifikasi.
- Tes `promptkit.test.mjs`: lulus.
- Tes `repurpose.test.mjs`: lulus.
- Tes `growth.test.mjs`: lulus.
- Tes yang memerlukan Playwright tidak dapat dijalankan di lingkungan build karena dependensi `playwright` belum dipasang.
- Tes video/ffmpeg penuh memerlukan waktu lebih lama dari batas eksekusi build; belum dinyatakan lulus.
- Belum dilakukan uji end-to-end pada akun Google/Gemini pengguna.

## Instalasi
1. Tutup EFAST/Bridge yang berjalan.
2. Cadangkan folder STUDIO lama.
3. Ekstrak ZIP ini ke folder pendek, misalnya `C:\EFast`.
4. Jalankan `C:\EFast\STUDIO\MULAI.bat`.
5. Buka Beranda dan pastikan Bridge aktif.
6. Periksa panel **Riwayat sesi login**. Jika status meminta login, login manual pada jendela browser Bridge lalu klik **Saya sudah login manual — verifikasi ulang**.
7. Coba job kecil terlebih dahulu sebelum menjalankan proyek panjang.

## Batas klaim
Paket ini telah diperiksa secara statis dan sebagian tes unit/pipeline lulus. Paket belum dapat disebut sempurna atau teruji pada semua provider/browser sampai diuji di komputer pengguna dengan sesi dan akun yang sah.
