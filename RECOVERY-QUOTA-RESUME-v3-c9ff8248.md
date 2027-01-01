# EFAST Studio — Recovery & Quota Resume Patch v3

## Apa yang diperbaiki

1. **Checkpoint pekerjaan lebih aman.** `job.json` dan `provider-state.json` sekarang ditulis melalui file sementara lalu di-rename (atomic write), mengurangi risiko file status rusak jika proses berhenti saat menyimpan.
2. **Adegan yang sudah selesai dipertahankan.** Resume tetap melanjutkan adegan yang belum berstatus `ok`; adegan yang sudah lolos QC tidak dibuat ulang.
3. **Provider failover.** Bila provider yang dipakai gagal/kuota habis, engine mencoba provider lain yang sudah dikonfigurasi dan tersedia untuk job tersebut.
4. **Kuota harian/bulanan tidak ditebak.** Provider yang mendeteksi kuota habis diblokir sampai reset resmi. Tidak ada asumsi bahwa kuota pulih dalam enam jam.
5. **Tidak ada rotasi akun otomatis untuk melewati kuota.** Akun yang dipilih untuk pekerjaan tetap sama. Bila provider itu dibatasi, sistem hanya pindah ke provider lain yang memang tersedia dan penggunaannya diizinkan.
6. **Reset provider secara sadar.** Setelah dashboard/provider resmi menunjukkan kuota sudah pulih, operator dapat menjalankan `RESET-KUOTA-PROVIDER.ps1`. Job yang diparkir dan memakai provider itu akan dijadwalkan kembali.
7. **AI penulis prompt juga aman dari rotasi akun.** Gemini/ChatGPT/Claude/Grok memakai akun pertama yang dipilih pada konfigurasi per provider. Jika kuota habis, EFAST beralih ke provider AI lain yang tersedia, bukan akun kedua. Untuk mengganti akun yang dipilih, ubah urutan akun di `akun-ai.json` secara manual saat Bridge berhenti.

## Cara pasang

1. Matikan EFAST Studio/Bridge terlebih dahulu.
2. Buat salinan cadangan folder `STUDIO` yang lama.
3. Ekstrak ZIP ini ke folder pendek, misalnya `C:\EFast`.
4. Salin folder `STUDIO` hasil ekstrak sebagai folder aplikasi yang akan dijalankan.
5. Jalankan `STUDIO\esbv\bridge\START.bat` atau launcher utama yang biasa dipakai.
6. Cek menu Konsol dan status Bridge.

Paket ini sengaja hanya memiliki satu folder root bernama `STUDIO`; folder profil browser/cache pribadi dari arsip lama tidak disertakan. Jangan menggabungkan folder `STUDIO` dari dua ZIP yang berbeda.

## Mengaktifkan kembali provider setelah kuota pulih

Jalankan PowerShell di folder `STUDIO`, kemudian:

```powershell
.\RESET-KUOTA-PROVIDER.ps1
```

Skrip menampilkan provider yang dikenal. Masukkan ID provider yang kuotanya benar-benar sudah pulih. Skrip meminta konfirmasi sebelum menghapus status cooldown dan menjadwalkan job terkait untuk dilanjutkan.

Jangan reset sebelum batas resmi provider pulih. Reset hanya menghapus status lokal EFAST; reset ini tidak menambah kuota di layanan eksternal. Untuk kuota akun AI penulis prompt (Gemini/ChatGPT/Claude/Grok), gunakan `RESET-KUOTA-CHAT.ps1`.

## Diagnosis error voice-over pada screenshot

Log yang terlihat sebelumnya berisi `Locator.click: Timeout 15000ms exceeded` pada penyisipan voice-over klip 20–25. Itu adalah timeout otomasi UI/selector, bukan bukti kuota habis. Source bundle yang diaudit tidak memiliki modul dengan log literal tersebut, sehingga perbaikan selector voice-over tidak diklaim selesai dalam patch ini. Job video utama tetap memiliki checkpoint; untuk memperbaiki langkah voice-over yang spesifik dibutuhkan file modul/bridge yang benar-benar menghasilkan log tersebut beserta file bukti `fail-*.png` dan `fail-*.txt`.

## Batasan

- Tidak ada jaminan semua layanan AI selalu tersedia atau semua job pasti selesai tanpa intervensi. Penyedia dapat mengubah UI, selector, kuota, dan ketentuan sewaktu-waktu.
- Failover hanya berlaku ke provider yang sudah dikonfigurasi di job dan sah digunakan.
- Jika semua provider yang sah sedang dibatasi, job diparkir dengan progres dan file hasil yang sudah ada tetap disimpan.
- Wajib periksa hasil visual, audio, hak penggunaan materi, dan ketentuan provider sebelum publikasi.
