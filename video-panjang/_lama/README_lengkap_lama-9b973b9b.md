# Long Video Factory

Dari **topik atau naskah** menjadi **video panjang bernarasi**, otomatis, memakai AI gratis:

```
topik / naskah -> scene -> suara (Edge-TTS) -> gambar per scene -> kartu judul, overlay angka, slide ringkasan
                                                              -> FFmpeg -> MP4 + subtitle (.srt)
                                                              -> metadata YouTube/TikTok + potongan vertikal TikTok
```

Durasi tiap gambar mengikuti panjang suara, jadi narasi dan gambar **selalu sinkron** tanpa editor.

## 0. CARA TERCEPAT (tanpa API, hanya Chromium)
Semua AI (naskah, rencana, gambar, judul/deskripsi) memakai **Gemini web** di Chromium. Tidak ada kunci API.
Ada dua profil Chromium yang terpisah, login sekali saja:

| Profil | Dipakai untuk | Akun |
|---|---|---|
| **ai** (`login_ai.bat`) | Gemini: naskah + gambar | akun Google MANA SAJA yang Anda punya |
| **sosmed** (`login_sosmed.bat`) | YouTube, Instagram, Facebook | HANYA `info.kpbb2026@gmail.com` |

1. `install_windows.bat` (pasang Python lib + Chromium). Hapus `config.yaml` lama bila ada, lalu jalankan lagi agar memakai pengaturan baru.
2. `login_ai.bat`: login Gemini, tekan ENTER. Bila Google membatasi akun itu, pakai `login_gemini.bat` untuk memilih akun lain.
3. `login_sosmed.bat`: login akun media sosial (YouTube lewat Google, Instagram, Facebook), tekan ENTER.
4. `tes_web.bat`: uji tiap situs. Kirim `projects\_debug\laporan_tes.zip` bila ada yang `[GAGAL]`.
5. `mulai.bat`: isi topik, durasi, (opsional naskah sendiri), tujuan unggah.

Pengaman akun: sebelum mengunggah, program memeriksa profil sosmed memang login sebagai `info.kpbb2026@gmail.com`; bila bukan, berhenti.
Unggahan: YouTube = video utama; Instagram dan Facebook = Reels (potongan vertikal 9:16). Tanpa `--kirim`, program berhenti sebelum tombol akhir (YouTube privat) agar Anda memeriksa; dengan `--kirim` (pertanyaan "Langsung dipublikasikan?") langsung publik.
Bila Facebook Anda memposting sebagai Halaman (Page), ganti profil ke Halaman itu sekali di jendela login_sosmed.bat.

(Bagian 1-2 di bawah adalah mode API lama, hanya untuk `mulai_api.bat`.)

## 1. Pasang (Windows)
1. Pasang Python 3.10+ (python.org, centang *Add to PATH*).
2. Pasang FFmpeg: buka CMD, ketik `winget install Gyan.FFmpeg`, lalu tutup dan buka CMD baru.
3. Klik dua kali `install_windows.bat`. Ia membuat `config.yaml`.

## 2. (Mode API, opsional) Kunci AI gratis di `config.yaml`
Cukup satu untuk mulai, tambahan berfungsi sebagai cadangan otomatis saat kuota habis.

| Fungsi | Sumber gratis | Cara dapat kunci |
|---|---|---|
| Teks + gambar | Gemini | aistudio.google.com -> Get API key |
| Teks cadangan | Groq | console.groq.com -> API Keys |
| Teks cadangan | OpenRouter | openrouter.ai -> model berakhiran `:free` |
| Teks lokal | Ollama | tanpa kunci |
| Gambar cadangan | Cloudflare Workers AI | Account ID + API Token (izin Workers AI) |
| Gambar cadangan | Pollinations | tanpa kunci |
| Suara | Edge-TTS | tanpa kunci, bawaan |

Kuota dan model gratis bisa berubah. Kalau satu penyedia ditolak, ganti nama model di `config.yaml` atau urutkan ulang daftarnya.

## 3. Pakai
**Cara mudah:** klik dua kali `mulai.bat`, isi judul, durasi, dan (opsional) file naskah `.txt`.

**Per tahap (bisa diulang kapan saja, hasil lama dipakai ulang):**
```
python run.py new "Tumbangnya Raja Kain Sritex" --script naskah.txt     # atau --minutes 15 agar AI menulis naskah
python run.py plan tumbangnya-raja-kain-sritex       # pecah scene + rencana gambar
#  -> PERIKSA projects/<nama>/RENCANA_periksa_dulu.txt (angka, tanggal, nama). Edit project.json bila perlu.
python run.py voice  tumbangnya-raja-kain-sritex
python run.py images tumbangnya-raja-kain-sritex     # --redo 7,12 untuk ulang gambar tertentu
python run.py build  tumbangnya-raja-kain-sritex     # hasil: projects/<nama>/<nama>.mp4 + subtitle.srt
python run.py all    tumbangnya-raja-kain-sritex     # semua tahap, berhenti sekali untuk periksa naskah
```
Uji tanpa internet: tambahkan `--mock` (suara hening, gambar kartu pengganti).

## 4. Media sosial (YouTube + TikTok)
Dijalankan otomatis oleh `all` (matikan dengan `--no-social`), atau terpisah setelah `build`:
```
python run.py meta     <proyek>    # AI membuat judul, deskripsi + bab, tag, hashtag, pengaturan penonton -> projects/<proyek>/SOSIAL/youtube.txt & tiktok.txt
python run.py vertical <proyek>    # potong video jadi bagian vertikal 9:16 (+ subtitle besar) -> projects/<proyek>/SOSIAL/tiktok/part_01.mp4 ...
```
- **YouTube**: unggah file `.mp4` utama (rasio asli) + `subtitle.srt`; salin judul/deskripsi/tag dari `youtube.txt`. Bab (timestamp) dibuat dari bagian video.
- **TikTok**: unggah `part_XX.mp4` berurutan; caption + hashtag tiap bagian ada di `tiktok.txt`. Potongan selalu berhenti di batas scene, jadi kalimat tidak terpotong.
- Pengaturan penonton (bukan untuk anak, tanpa 18+, label konten AI) ikut tercantum di kedua file.
- Isi `social.base_hashtags` di `config.yaml` sesuai kanal. Periksa judul dan deskripsi sekali sebelum unggah: AI bisa keliru.

## 5. Login Google Vids (otomatis dari login Chromium)
Vids memakai **profil Chromium yang sama dengan Gemini** (`login_ai.bat`), jadi tidak ada login terpisah: `login_ai.bat` sekarang ikut membuka Vids dan memeriksanya.
Bila Google menampilkan "Pilih akun", akun dipilih otomatis; Anda hanya login manual bila sesi memang belum ada.
Alamat Vids mengikuti akun Gemini yang dipilih lewat `login_gemini.bat` (mis. `/u/1/`). Cek kapan saja: `login_vids.bat` atau `python run.py vids-check`.
Sandi tidak pernah disimpan atau dikirim program ini. Folder sesi (`%LOCALAPPDATA%\\LongVideoFactory`) berisi login Anda: jangan dibagikan.

## 6. Satu perintah, tanpa API (mode browser)
1. Sekali saja: `login_ai.bat` dan `login_sosmed.bat` (lihat bagian 0).
2. Lalu: klik `mulai.bat` atau `python run.py buat "kejatuhan bisnis merk BATA" --menit 15`.
Tahap otomatis: naskah+rencana (Gemini web) -> suara -> gambar (Gemini web) -> susun video (FFmpeg) -> judul/deskripsi/tagar (Gemini web) -> potongan vertikal -> unggah YouTube/Instagram/Facebook (`--unggah`, `--target youtube,instagram,facebook,tiktok`).
- Bila berhenti di tengah (login habis, tampilan situs berubah), jalankan perintah yang SAMA lagi: tahap selesai dilewati.
- Tangkapan layar saat gagal ada di `projects/_debug`. Alamat elemen tiap situs ada di `SITES` pada `lv/web.py` (bisa ditimpa di `config.yaml` -> `web.sites`).
- Unggah aman secara bawaan: YouTube privat, TikTok berhenti sebelum Posting. Tambahkan `--kirim` untuk publikasi otomatis.
- `--periksa` menjeda setelah naskah ditulis AI agar fakta bisa dicek (disarankan).

## 7. Uji mandiri bila ada tahap yang macet
Klik `tes_web.bat`: program mencoba satu langkah kecil di tiap situs dan melaporkan mana yang `[OK]` / `[GAGAL]` / `[LOGIN]`.
Untuk yang gagal, laporan memuat tangkapan layar dan daftar tombol/kolom yang terlihat, sehingga alamat elemen mudah dibetulkan.
Kirim `projects\_debug\laporan_tes.zip` (catatan: tangkapan layar bisa memuat judul obrolan Anda di sidebar; periksa dulu).

## 8. Ganti akun Gemini
Bila Google membatasi akun (halaman "Tinjau pembatasan layanan"), klik `login_gemini.bat`: login dengan akun Google lain, pastikan Gemini terbuka
dengan akun itu, tekan ENTER. Pilihan tersimpan; YouTube/Vids tetap memakai akun lama. Pakai akun yang bukan akun utama/kanal YouTube Anda.

## Yang dijaga agar akurat
- **Narasi dari naskah tidak diubah AI**: naskah hanya dipecah per kalimat.
- **Teks di layar dari kode, bukan dari gambar AI**: judul bagian dan angka kunci ditulis kode. Angka kunci dibuang otomatis bila tidak persis ada di narasi.
- **Pengucapan**: kamus `pronounce` memperbaiki ucapan (misal "Sritex"), serta `US$1,28 miliar` dibacakan "1,28 miliar dolar Amerika Serikat". Subtitle tetap memakai teks asli.
- **Gambar gagal**: kartu pengganti dibuat agar video tetap selesai. Setelah kuota pulih jalankan `images --retry-placeholders` lalu `build` lagi (hanya klip yang berubah yang dirender ulang).
- **Pemeriksa gambar (opsional)**: `vision_qc.enabled: true` meminta Gemini menilai kecocokan gambar dengan narasi.
- Naskah yang ditulis AI dari topik **wajib dibaca sekali** sebelum lanjut: AI bisa keliru soal fakta.

## Kecepatan & ukuran
- Render sekitar 0,5-1x durasi video di PC biasa (video 25 menit sekitar 15-25 menit). Untuk PC lemah: `motion: none` (gambar diam) atau turunkan `width/height` ke 1280x720.
- Jangan pakai `preset: ultrafast`: filenya bisa 10x lebih besar.
- Video 25 menit biasanya 100-200 MB pada pengaturan bawaan.

## Struktur
`run.py` perintah | `lv/planner.py` pecah scene & rencana | `lv/llm.py` rantai AI teks | `lv/tts.py` suara | `lv/imagegen.py` rantai AI gambar | `lv/cards.py` kartu/overlay | `lv/compose.py` penyusun video
