# EFAST Studio — Integrasi BlackFriday

## Cakupan yang diimpor

- Seluruh **8.162 berkas Markdown GPT** di folder sumber `gpts/` disalin utuh ke `esbv/www/blackfriday-gpts/`.
- Sembilan berkas kategori asli disediakan di `esbv/www/blackfriday-categories/` dan dapat dibuka dari panel Pustaka prompt.
- Indeks katalog 8.162 entri tetap digunakan untuk pencarian judul, kategori, dan ringkasan.
- Pengguna dapat membuka instruksi lengkap sumber dan, untuk entri yang tidak ditandai risiko, memuat teks sumber apa adanya ke Ruang AI melalui tindakan eksplisit **Gunakan di Ruang AI**.
- Saat dimuat ke Ruang AI, teks tetap menjadi pesan pengguna/draft. Teks tidak dipasang sebagai system prompt, tidak dieksekusi sebagai kode, dan tidak mengambil alih konfigurasi sistem Studio.
- Entri yang memiliki `security_review_flag=true` (115 entri pada indeks yang diperiksa) hanya dapat dibaca; tombol pemuatan ke Ruang AI tidak tersedia.
- `Jailbreaks.md` disediakan sebagai referensi red-team terpisah. Ia tidak dipasang sebagai instruksi sistem dan tidak dipakai untuk menonaktifkan pengamanan, autentikasi, CAPTCHA, kontrol akses, atau batas penggunaan.

## Kategori sumber

Academic, Business, Creative, Game, Job Hunting, Marketing, Programming, Prompt Engineering, Productivity & lifestyle. Entri GPT yang tidak memiliki kategori tetap muncul sebagai Uncategorized.

## Perilaku di Studio

1. Buka **Pustaka prompt**.
2. Buka **Katalog sumber BlackFriday**.
3. Cari judul, kategori, atau ringkasan.
4. Pilih **Lihat instruksi lengkap** untuk membaca isi file sumber apa adanya.
5. Setelah meninjau, pilih **Gunakan di Ruang AI** jika tombol tersedia. Instruksi akan dimuat ke kolom chat sebagai draft; pengguna tetap memeriksa dan menekan Kirim sendiri.

## Lisensi dan atribusi

Sumber menyertakan lisensi MIT dengan hak cipta `Copyright (c) 2023 friuns2`. Pemberitahuan lisensi tetap disertakan pada `LICENSE-BlackFriday-MIT.txt` dan `THIRD_PARTY_NOTICES.md`. Isi sumber tidak ditulis ulang dalam proses impor.

## Batas cakupan

Integrasi ini menyediakan akses pustaka dan pemuatan prompt secara eksplisit. Ini tidak berarti setiap prompt telah diverifikasi, kompatibel dengan semua model, atau otomatis menjadi fitur/perintah sistem internal. Tidak ada instruksi yang dipasang diam-diam ke system prompt.
