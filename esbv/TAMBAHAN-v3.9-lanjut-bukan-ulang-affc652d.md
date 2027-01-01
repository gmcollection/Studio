# v3.9 — Pindah provider = MELANJUTKAN, bukan mengulang

## Koreksi dari v3.8
Di v3.8 setiap percobaan gagal (provider error, login, kuota, QC) menambah hitungan, dan pada batas 6 job langsung diparkir
walaupun masih ada provider lain yang belum dicoba. Itu bukan yang dimaksud.

## Perilaku sekarang
Contoh: adegan 1 selesai di Gemini. Saat adegan 2 mau dibuat, kuota Gemini habis.
1. Job **langsung pindah** ke provider berikutnya (mis. Claude/lainnya di daftar `providers`) dan **mengerjakan adegan 2**,
   lalu adegan 3 dan seterusnya di provider yang sama selama masih bisa.
2. **Adegan yang sudah lolos QC tidak pernah dibuat ulang.** Storyboard/prompt yang dibuat di awal tetap dipakai apa adanya
   (terjemahan Inggris tiap adegan juga disimpan, tidak diterjemahkan ulang).
3. Kegagalan yang langsung dialihkan ke provider lain **tidak dihitung** ke batas gagal. Hitungan (`failLimit`) hanya bertambah
   bila untuk adegan itu **tidak ada lagi provider yang tersedia dan belum dicoba**. Satu klip lolos QC mengembalikan hitungan ke 0.
4. Satu adegan mencoba provider **bergantian** (yang belum dicoba lebih dulu), tidak menghantam provider yang sama berulang kali.
   Jumlah percobaan minimal sebanyak jumlah provider.
5. **Kontinuitas saat provider berganti:** frame terakhir adegan sebelumnya dikirim sebagai gambar referensi ke provider baru
   (bila situsnya punya kolom unggah gambar), ditambah blok karakter/kostum yang sudah ada di prompt.
6. **Perakitan aman:** klip digabung berurutan adegan 1..N. Bila ada klip yang hilang, hanya adegan itu yang dikerjakan ulang,
   lalu dirakit. Log mencatat asal tiap adegan (`1:gemini · 2:claude · 3:claude`) dan `job.timeline` menyimpannya untuk QC manual.
7. Parkir (v3.8) tetap ada sebagai jaring pengaman: semua provider istirahat, atau semua provider sudah dicoba dan gagal.
   Saat dilanjutkan, hanya adegan yang belum jadi yang dikerjakan.

## Semua dikerjakan AI, pemilik hanya QC final (koreksi alur)
- **Bawaan sekarang: tidak ada berhenti untuk review manual per adegan.** Job berjalan generate → review AI → rakit → review AI → `waiting_qc`.
  Pemilik hanya menonton `final.mp4` lalu memutuskan **lanjut upload atau tidak** (aturan awal). `reviewScenes: true` tetap bisa dinyalakan bila mau.
- **Review AI per adegan:** frame klip (+ frame adegan sebelumnya) dikirim lewat chat AI bridge (Gemini/ChatGPT/Claude/Grok, otomatis pindah bila satu habis kuota).
  Klip yang jelas salah (bukan sesuai prompt, tokoh berbeda, rusak) dibuat ulang otomatis, provider lain didahulukan, maksimal `aiRedoMax` (bawaan 2) per adegan.
- **Review AI atas video gabungan:** sambungan antar adegan/alur diperiksa; adegan bermasalah dibuat ulang SENDIRI (sekali), lalu dirakit ulang.
  Sinkron audio–video diperbaiki otomatis saat perakitan seperti sebelumnya.
- Bila AI tidak tersedia (belum login, timeout), klip tetap diterima dan job lanjut; catatan tertulis di log. Matikan dengan `aiReview: false`.

## Perbaikan dari bukti kegagalan nyata (bridge.zip, job b10f8de3 dan f07d6845)
- **Prompt tercemar:** prompt yang terkirim ke Dreamina berawalan `Claude merespons:` dan satu kalimat tampil dua kali. Label UI chat itu ikut terbaca
  saat jawaban Claude diambil dari halaman. Sekarang label (`Claude merespons`, `ChatGPT said`, `Gemini said`, dst.) dibuang di `server.mjs` dan
  `promptkit.mjs`, dan kalimat yang diulang persis dibuang dari terjemahan prompt.
- **Kling/Runway/Firefly:** layar "Continue with Google/Apple/email" sebelumnya tercatat sebagai `selector` (provider dikira rusak). Sekarang tercatat `login:`
  agar jelas penyebabnya adalah belum login.
- **Hailuo:** kotak prompt tertutup gambar banner sehingga klik timeout 15 detik. Sekarang: klik biasa, lalu klik paksa, lalu fokus lewat skrip.
- **Belum bisa saya perbaiki dari sini:** kuota Dreamina dan PixVerse habis (tunggu pulih atau tambah kredit), Runway/Firefly/Kling perlu login manual di jendela bridge,
  Vidu membuka halaman pemasaran (URL aplikasi perlu dikalibrasi), Leonardo tidak menemukan opsi rasio/durasi dan sempat macet tanpa hasil.
- Bridge yang terpasang di komputer Anda masih **v3.2** (belum ada failover, review AI, maupun perbaikan di atas): timpa dengan paket ini.

## Yang perlu diketahui
- Klip dari provider berbeda bisa sedikit berbeda gaya/wajah tokoh. Frame referensi, blok karakter, dan review AI membantu, tidak menjamin.
  Pemilik cukup menilai di QC final; bila ada adegan janggal, tombol **Ulangi** per adegan tetap ada dan tidak menyentuh adegan lain.
- Frame referensi hanya terpakai bila situs provider punya kolom unggah gambar. Tidak ada = diabaikan, bukan error.
- Perubahan ini diuji dengan provider tiruan + ffmpeg asli, belum dengan situs sungguhan.

## Pasang
Tutup bridge, timpa `bridge/video.mjs`, `bridge/capture.mjs`, `bridge/server.mjs`, `bridge/promptkit.mjs`, `bridge/package.json`, `www/home.js`, `www/production.js`, `bridge/test/failover.test.mjs`, `mcp/tools.mjs`, `www/growth.html`,
`README.md`. Tes: `cd bridge && npm run test:failover`.
