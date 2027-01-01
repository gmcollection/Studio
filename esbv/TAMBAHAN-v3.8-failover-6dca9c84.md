# v3.8 — Failover: berhenti menunggu, kerjakan hal lain

## Masalah yang diperbaiki
Sebelumnya satu job yang macet bisa menghabiskan waktu lama tanpa hasil: satu adegan mencoba 6x, lalu lanjut ke adegan berikutnya
(2 adegan gagal berturut-turut baru berhenti), menunggu provider pulih sampai 45 menit, lalu dicoba ulang otomatis tiap 5 menit
sampai 24 kali. Selama itu follow dan posting tidak dikerjakan.

## Perilaku baru
1. **Hitungan gagal beruntun per pekerjaan.** Setiap percobaan generate yang gagal (provider error, selector berubah, login, kuota,
   atau klip ditolak QC) menambah hitungan. Satu klip yang lolos QC mengembalikan hitungan ke 0.
2. **Mencapai batas (bawaan 6) → pekerjaan itu langsung dihentikan ("diparkir").** Status job `needs_attention`, alasannya ada di
   `job.parked.why`. Adegan berikutnya tidak disentuh sehingga kredit tidak terbuang.
3. **Semua provider sedang istirahat lebih dari 2 menit → langsung diparkir**, tidak lagi menunggu sampai 45 menit. Job dicoba lagi
   tepat saat provider pulih. Parkir jenis ini tidak menghabiskan jatah parkir.
4. **Saat ada job diparkir, bridge mencari pekerjaan lain yang tidak butuh generate**, berurutan:
   - **Posting**: video yang sudah kamu setujui di QC (`approved_ready_to_publish`) tetapi belum diunggah.
   - **Follow**: akun kompetitor berstatus *disetujui*. Semua pengaman growth tetap berlaku: batas harian, jeda acak, jam aktif,
     berhenti bila captcha/dibatasi, berhenti bila gagal beruntun.
5. **Job yang diparkir dicoba lagi otomatis** setelah 30 menit (bisa diubah), maksimal 3x diparkir karena gagal. Setelah itu job
   menunggu kamu (klik **Coba lagi**). Coba lagi manual mereset hitungan parkir.
6. Jadwal coba-lagi tersimpan di `job.json`, jadi tetap berlaku setelah bridge dimulai ulang.

## Yang TIDAK dilakukan failover
- Tidak membuat pekerjaan generate baru, tidak menyetujui QC, dan tidak menyetujui kandidat follow atas namamu.
- Video yang belum kamu setujui di QC tidak pernah diposting.
- Posting hanya **mengisi form** (status `upload_prepared`) kecuali kamu menyalakan "klik Publish/Post otomatis". Itu sengaja mati
  bawaan, sama seperti kotak centang di halaman Beranda. Posting yang gagal 2x dilewati (tombol manual tetap ada).

## Pengaturan
Halaman **Riset Kompetitor & Follow → 5 · Failover**, atau `POST /failover/settings`. Tersimpan di `bridge/failover-data/state.json`.

| Pengaturan | Bawaan | Arti |
|---|---|---|
| `enabled` | true | Matikan untuk kembali ke perilaku lama |
| `failLimit` | 6 | Gagal beruntun sebelum job diparkir (1–24). Bisa juga per job lewat `failLimit` di `/video/start` |
| `parkMinutes` | 30 | Coba lagi job parkir setelah sekian menit |
| `maxParks` | 3 | Setelah diparkir sekian kali, tunggu kamu |
| `shortWaitSec` | 120 | Provider istirahat lebih lama dari ini = parkir, bukan menunggu |
| `doPublish` / `autoPublish` | true / **false** | Posting video yang sudah disetujui / klik Post otomatis |
| `doFollow` / `followLimit` | true / 10 | Follow akun disetujui, jumlah per putaran |

## Endpoint
`GET /failover/status` (job diparkir, video siap-posting, rencana follow, log aktivitas) · `POST /failover/settings` ·
`POST /failover/run` (kerjakan pekerjaan cadangan sekarang). POST dari website selain localhost ditolak.

## Lewat Claude Desktop (MCP)
Tool baru: `failover_status`, `failover_settings` (hanya `enabled`, `failLimit`, `parkMinutes`, `maxParks`). Posting otomatis dan
follow hanya bisa diubah pemilik di halaman Growth. `video_status` kini menampilkan baris **DIPARKIR**.

## Pasang
Tutup bridge, timpa folder ESBV (simpan `bridge/.profile`, `bridge/video-jobs`, `bridge/growth-data`, `bridge/node_modules`),
jalankan `bridge/START.bat`. Tidak ada dependensi baru. Tes: `cd bridge && npm run test:failover`.

## Batas yang jujur
- Posting dan follow memakai selector situs yang sering berubah dan BELUM diuji terhadap situs asli (diuji dengan driver tiruan).
- Follow hanya berjalan di jam aktif growth (bawaan 08:00–22:00). Di luar jam itu pekerja cadangan menunggu, bukan memaksa.
- Follow dan posting memakai browser bridge yang sama dengan generate, jadi bisa sedikit memperlambat jendela browser.
