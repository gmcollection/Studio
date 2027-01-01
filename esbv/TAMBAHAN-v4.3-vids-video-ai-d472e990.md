# v4.3 — Video AI Google Vids dari foto (alur sesuai rekaman)

Menu baru di ESBV Web: **Video AI · Google Vids** (http://localhost:3000, bridge harus menyala).

## Alur otomatis
1. Pilih foto. Rasio dibaca dari foto: tegak = Potret 9:16, lebar = Lanskap 16:9, hampir kotak = Persegi 1:1.
2. Foto dikirim ke ChatGPT, yang menulis prompt tiap klip (diawali `@Gambar1`) dan "kunci kontinuitas" (orang, pakaian, latar, cahaya, musik).
3. Bridge membuka Google Vids: pilih rasio (klik di mana saja bila pilihan belum muncul) → Video kosong → Sisipkan > Upload foto yang SAMA → chip @Gambar1 → ketik prompt → panah kirim → tunggu 100% → File > Download > MP4.
4. Di atas 10 detik: total dibagi jadi klip <= 10 dtk (25 dtk = 10+10+5; 21 dtk = 10+6+5, tidak ada sisa 1 dtk). Frame terakhir klip N diunggah sebagai @Gambar1 klip N+1, prompt lanjutan berbunyi "frame terakhir klip sebelumnya, lanjutkan langsung, orang/pakaian/latar sama, musik berlanjut".
5. Perakitan: frame pertama klip lanjutan (sama dengan frame terakhir klip sebelumnya) dibuang, tiap klip dipotong ke durasinya, lalu disambung. Pilihan suara: dari tiap klip, atau SATU file musik tanpa putus.

## Berkas
- `bridge/vidsai.mjs` — driver Vids, perencana segmen, prompt, penyambung.
- `bridge/video.mjs` — provider `vids` memakai driver baru; rute `POST /video/vids/start`.
- `www/vidsai.js` — halaman web. Tes: `npm run test:vids` (tanpa browser, ffmpeg asli).

## Batas yang harus diketahui
- Driver Vids ditulis dari rekaman layar Anda dan BELUM diuji pada akun Vids sungguhan. Bila Vids mengubah tampilan, job berhenti dengan pesan `selector: ...` dan menyimpan `fail-*.png/.txt` di `bridge/video-jobs/<id>/`; kirim file itu untuk dikalibrasi.
- Tombol "Perpanjang" milik Vids belum dipakai (rekaman tidak memperlihatkannya); kesinambungan memakai frame terakhir.
- Musik buatan AI bisa berganti antar klip. Untuk musik yang benar-benar tidak putus, pilih "Satu musik tanpa putus".
