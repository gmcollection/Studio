> **CATATAN VERSI TERBARU v4.6.2:** Instruksi lama tentang rotasi akun untuk melewati kuota gratis sudah tidak berlaku. Versi terintegrasi terbaru memakai satu profil terpilih per pekerjaan, mempertahankan sesi login persisten, menyimpan status kuota, dan hanya mencoba provider alternatif yang diizinkan.

# v4.4 — Satu perintah, sambungan benar-benar mulus (Video AI · Google Vids)

Alur dasar sama seperti v4.3 (foto → ChatGPT → Google Vids → unduh MP4). Yang baru:

## 1. Satu perintah (seperti Video Panjang)
ESBV Web > **Video AI · Google Vids**:
- **Foto 1** (acuan utama, menentukan rasio: tegak = Potret 9:16, lebar = Lanskap 16:9, kotak = 1:1) dan **Foto 2** opsional (produk/detail/orang kedua).
- **Perintah** satu kotak teks. Durasi boleh ditulis di perintah ("25 detik", "1,5 menit", "20s"). Prioritas durasi: kolom Durasi > durasi di perintah > 10 dtk.
- Klik **Buat video**; sisanya otomatis: ChatGPT menerima kedua foto + perintah dan menulis prompt tiap klip → Vids membuat klip → sambungan diperiksa → klip patah diulang → klip disambung.
- Foto 2 dipasang di Vids sebagai `@Gambar2`. Di klip lanjutan, @Gambar1 = frame terakhir klip sebelumnya, @Gambar2/@Gambar3 = foto asli sebagai jangkar identitas (wajah, pakaian, produk), dengan larangan kembali ke pose/latar foto asli.
- Satu foto saja? Centang "Kunci identitas" bila ingin foto asli ikut di tiap klip lanjutan (bawaan: mati, seperti v4.3).

## 2. Mengapa v4.4 lebih mulus
| Masalah | Perbaikan |
|---|---|
| Vids kadang menyisipkan potongan adegan, pindah latar/orang, atau teks/caption di tengah satu klip (contoh: video Blackhawk, potongan di detik 4,0 / 7,1 / 11,1) | Tiap prompt kini WAJIB berakhiran "satu take menerus tanpa potongan; orang, pakaian, latar tidak berganti; tanpa teks/caption/logo". Akhiran ini tidak ikut terpotong bila prompt panjang. |
| Klip yang sudah terlanjur berpotongan | **Detektor potongan** (skor perubahan adegan > 0,25). Klip satu-take Vids asli: tidak ada skor di atas 0,08; potongan nyata: 0,34–0,54. |
| Klip lanjutan dimulai dari orang/pakaian/latar lain | **Cek frame sambung**: frame pertama klip baru dibandingkan dengan frame terakhir klip sebelumnya (selisih warna+tata letak, batas 13%). Adegan yang sama walau pose berubah banyak <= 9%; adegan lain >= 18%. |
| Klip yang gagal dua cek di atas | Dibuat ulang otomatis hingga 2x dengan prompt lebih ketat ("DILARANG: transisi, potongan, adegan/lokasi baru…"). Bila tetap patah, klip terakhir dipakai dan muncul peringatan di halaman (tidak macet). |
| Frame penyambung | `@Gambar1` klip berikutnya kini frame terakhir PERSIS (dulu diambil 0,2 dtk sebelum akhir, sehingga gerakan sedikit mundur di sambungan). |
| Musik/suara AI naik-turun antar klip | Volume tiap klip disamakan (loudnorm) sebelum disambung. Untuk musik yang benar-benar tidak putus tetap pilih "Satu musik tanpa putus". |

Hasil pemeriksaan tampil per klip di halaman ("sambungan baik, selisih 0,7%" / "kurang mulus, sudah diulang 2x") dan di log job.

## 3. Biaya kuota
Setiap pengulangan klip memakai satu generasi Video AI di akun Vids Anda (maksimal 2 ulangan per klip, jadi klip terburuk = 3 generasi). Ubah batasnya di job: `seamRedoMax`; matikan pemeriksaan dengan `seamCheck: false`; ubah ambang selisih dengan `seamDiffMax` (bawaan 0,13).

## 4. Berkas
- `bridge/vidsai.mjs` — `parseDurationFromText`, `finalPrompt` (akhiran satu-take, jangkar foto), `exactLastFrame`, `detectCuts`, `frameDiff`, `seamCheck`, driver Vids multi-gambar.
- `bridge/video.mjs` — rute `POST /video/vids/start` menerima `photos` (maks. 2), `command`, `anchor`; pengulangan klip patah di `doScene`.
- `www/vidsai.js` — form Foto 1/Foto 2/Perintah + tampilan hasil sambungan.
- `bridge/test/vidsai.test.mjs` + `bridge/test/fixtures/` — tes memakai dua klip asli kecil milik pemilik (satu-take vs berpotongan). Jalankan: `npm run test:vids`.

## 5. Batas yang harus diketahui
- Kedua video yang dikirim adalah HASIL (bukan rekaman layar), jadi tidak ada langkah layar baru yang bisa dipelajari. Driver Vids tetap ditulis dari rekaman layar sebelumnya dan BELUM diuji pada akun Vids sungguhan.
- Pemasangan 2-3 gambar (`@Gambar2`, `@Gambar3`) di panel Vids adalah perluasan dari langkah satu foto yang sudah ada; bila Vids menampilkannya berbeda, job berhenti dengan pesan `selector: foto ke-2 …` dan menyimpan `fail-*.png/.txt` di `bridge/video-jobs/<id>/`. Kirim file itu (atau rekaman layar langkah upload foto kedua) untuk dikalibrasi.
- Cek frame sambung membaca warna dan tata letak, bukan identitas wajah. Wajah yang berganti dengan pakaian dan latar sama tidak terdeteksi; itulah gunanya jangkar foto asli (@Gambar2).
- Ambang (0,25 potongan / 13% selisih) dikalibrasi pada dua klip contoh. Bila klip bagus sering ditolak atau klip patah lolos, ubah `seamDiffMax`.

---

# v4.5 — Pindah otomatis antar akun Gmail saat kuota gratis habis (Google Vids)

- Daftar akun ada di **`bridge/akun-google.json`** (sudah berisi 6 Gmail Anda; tambah sendiri hingga 12). Kolom "Akun Google di Vids" di halaman boleh dikosongkan = pakai seluruh daftar itu, berurutan; atau isi alamat Gmail / nomor, dipisah koma.
- Klip dibuat memakai akun pertama yang masih tersedia. Bila Vids menjawab kuota habis, atau akun itu belum login, akun tersebut diistirahatkan (kuota: 6 jam) dan **klip yang sama langsung dilanjutkan di akun berikutnya**. Klip yang sudah jadi tidak diulang. Job berikutnya melewati akun yang masih istirahat. Status akun terlihat di halaman dan di `GET /video/vids/accounts`.
- Akun dipilih lewat alamat Gmail (`?authuser=<email>`), jadi urutan login di browser tidak penting. Sistem memeriksa bahwa halaman benar-benar memakai akun itu; bila tidak, akun dianggap belum login, tidak dipakai diam-diam.
- Bila SEMUA akun habis, perilaku lama berlaku: job menunggu/diparkir sampai ada yang pulih.

**Login:** tiap akun login SEKALI, manual, di jendela browser bridge (sesi tersimpan). Kata sandi sengaja tidak disimpan atau diketik otomatis: itu yang paling sering memicu verifikasi keamanan Google dan penguncian akun. Bila sesi suatu akun habis (verifikasi 2 langkah, CAPTCHA, "konfirmasi ini Anda"), akun itu dilewati dan sisanya tetap jalan; login ulang manual sekali lagi.

**Batas yang perlu diketahui:** ini baru diuji dengan Vids tiruan (tes 9–11), belum pada akun Google sungguhan. Penggantian akun hanya untuk Google Vids; ChatGPT/Gemini penulis prompt memakai mekanisme cadangan antar-AI yang sudah ada (gemini → chatgpt → claude → grok), belum berpindah akun Gmail. Memakai banyak akun untuk melewati kuota gratis bisa melanggar ketentuan layanan Google; risikonya ada pada akun Anda.

---

# v4.6 — Pindah akun juga untuk AI penulis prompt (Gemini / ChatGPT / Claude / Grok)

Aturan menunggu (berlaku untuk Vids v4.5 dan AI penulis prompt v4.6):
- Kuota gratis **satu** akun habis atau akun belum login → **langsung** pindah ke akun berikutnya, tanpa menunggu.
- Istirahat 6 jam hanya untuk akun yang habis, dan **hanya bila SEMUA akun** layanan itu habis, barulah bridge memakai AI lain (urutan lama: gemini → chatgpt → claude → grok). Job video yang menunggu diparkir seperti sebelumnya.

Pengaturan di **`bridge/akun-ai.json`** (6 Gmail Anda sudah terisi untuk Gemini):
- **gemini:** alamat Gmail. Semua akun berbagi satu profil browser; akun dipilih lewat `?authuser=<email>` dan diperiksa bahwa halaman benar-benar memakai akun itu.
- **chatgpt / claude / grok:** daftar LABEL (huruf kecil/angka/`-`/`_`). Satu sesi hanya bisa satu akun per profil browser, jadi akun pertama memakai profil utama dan tiap akun berikutnya membuka jendela browser sendiri (`bridge/.profile-akun/<label>`). Contoh: `"chatgpt": ["utama", "cadangan-1", "cadangan-2"]`. Kosong = satu akun seperti sebelumnya.
- Login tiap akun SEKALI, manual. Kata sandi tidak disimpan atau diketik otomatis. Setelah login, `POST /chat/accounts/retry` (atau jalankan ulang bridge) membuat akun yang istirahat karena "belum login" dicoba lagi. Status akun: `GET /chat/accounts`.
- Kuota terdeteksi dari penolakan kirim atau teks "batas pemakaian / usage limit / mencapai batas" di halaman. Galat lain (selector berubah, jawaban tak terbaca) TIDAK dianggap kuota, jadi akun tidak diistirahatkan salah.

Batas: logika pindah akun lolos 6 tes otomatis dan server menyala dengan rute barunya, tetapi pemanggilan Gemini/ChatGPT sungguhan lewat browser belum diuji. Jendela profil tambahan untuk ChatGPT/Claude/Grok dibuka dengan pengaturan Playwright standar; bila Google menolak "Lanjutkan dengan Google" di jendela itu, login dengan email/kata sandi layanan tersebut.
