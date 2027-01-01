# Long Video Studio (LVS)

## Perbaikan ChatGPT composer (v11)
- Selector kotak prompt tidak lagi bergantung pada `#prompt-textarea` saja. Program mencoba beberapa struktur UI yang terlihat pada ChatGPT (textarea, ProseMirror, contenteditable, dan placeholder).
- Elemen tersembunyi/nonaktif dilewati. Area pencarian di luar `main` tidak dipilih sebagai kotak prompt.
- Jika composer tidak ditemukan, pesan error kini membedakan UI belum termuat, halaman login, dan pemeriksaan keamanan; tangkapan layar tetap disimpan di `projects\\_debug`.
- Prompt dikirim dengan tombol Kirim bila tombol aktif terdeteksi, lalu memakai Enter sebagai cadangan.
- Tes regresi lokal: `python tests/uji_chatgpt_composer.py` (memerlukan Playwright/Chromium).

**Catatan:** perubahan selector mengatasi ketidakcocokan DOM yang terlihat pada log. Bila ChatGPT menampilkan CAPTCHA, login, atau dialog keamanan, selesaikan secara manual; otomasi tidak melewati pemeriksaan akun.


**Cara pakai: klik dua kali `MULAI.bat`.** Itu satu-satunya file yang perlu Anda buka.

Pertama kali, program memeriksa dan memasang sendiri yang dibutuhkan (pustaka Python, Chromium).
Lalu pilih **3 (Login sekali)** dan login Gemini, Google Vids, dan YouTube di jendela yang terbuka. Setelah itu tidak perlu login lagi.

## Menu
| Pilihan | Fungsi |
|---|---|
| 1 | **Buat video baru**: hanya 4 pertanyaan (topik, durasi, naskah sendiri bila ada, mau diunggah atau tidak). Enter = nilai bawaan. |
| 2 | **Lanjutkan** video yang berhenti di tengah jalan. Meneruskan dari scene terakhir, di video Vids yang sama. |
| 3 | Login sekali (Gemini, Vids, YouTube). |
| 4 | Cek masalah: uji otomatis tiap situs, hasilnya `projects\_debug\laporan_tes.zip`. |
| 5 | Ganti akun Gemini bila akun dibatasi Google. |

## Alur otomatis (mode `vids`)
Topik -> naskah dan scene (Gemini/ChatGPT web) -> **Google Vids**: suara AI per scene + gambar Gemini per scene (dikerjakan bersamaan) -> transisi antar scene -> unduh **MP4** -> judul, deskripsi, tagar -> unggah **YouTube** (privat atau publik).

**Gambar pas dengan narasi.** Narasi yang panjang dipecah per kalimat menjadi beberapa *klip* (sekitar 210 huruf atau kurang, minimal 16 kata). Tiap klip menjadi satu scene Vids dengan voiceover dan gambarnya sendiri, dibuat bersamaan (suara dikerjakan Vids sementara Gemini membuat gambar), sehingga gambar berganti tepat di kalimat yang sedang diucapkan.

**Tanpa langkah manual.** Tiap langkah di Vids dicoba lewat beberapa jalur dan diulang otomatis. Klip yang gagal diulang di putaran kedua. Bila tetap gagal, program berhenti dengan pesan jelas dan menyimpan bukti (tangkapan layar + daftar tombol) di `projects\_debug`. Video setengah jadi tidak diunduh atau diunggah. Pilih Lanjutkan untuk mencoba lagi. Transisi bersifat kosmetik: bila gagal, video tetap jalan dan hanya dicatat. Ingin kembali ke mode jeda manual? Isi `bantuan_manual: true` di bagian `vids:` pada `config.yaml`.

## Video faktual (tokoh, merek, tempat): foto nyata + Gemini
Untuk topik seperti Bob Sadino atau Bata, AI menilai tiap klip: **foto** bila narasinya menyebut subjek nyata yang bisa difoto, **ilustrasi** bila konsepnya abstrak. Klip "foto" dicari di **Google Gambar**, Bing, DuckDuckGo, lalu Wikimedia Commons dan Openverse (urutan di `gambar.urutan`); klip "ilustrasi" dibuat Gemini. Hasilnya kuota Gemini terpakai jauh lebih sedikit dan wajah tokoh asli tidak dikarang AI.
- **Tidak ada gambar kosong.** Urutannya foto nyata, lalu Gemini, lalu foto umum bertopik sama, lalu kartu informasi dari narasinya. Foto potret atau berbeda rasio ditaruh utuh di tengah bingkai 16:9 dengan latar buram.
- **Kredit.** Penulis, sumber, dan lisensi foto otomatis masuk ke deskripsi YouTube dan `SOSIAL\kredit_gambar.txt`. Lisensi seperti CC BY mewajibkan kredit ini.
- **Hak cipta.** Bawaan sekarang `lisensi: semua`: memakai hasil pencarian apa pun yang tampil, sehingga hak cipta menjadi tanggung jawab Anda. `lisensi: bebas` hanya memakai yang berlisensi bebas (Commons + filter "bebas digunakan"); tingkat temunya lebih rendah, dan sisanya diisi Gemini. Cek tautan di `kredit_gambar.txt` sebelum publikasi publik.
- Pengaturan ada di bagian `gambar:` pada `config.yaml` (`sumber`, `faktual`, `lisensi`).

## Perbaikan v10: foto harus nyambung dengan narasi
**Masalah.** Foto pertama yang ukurannya cukup langsung dipakai tanpa dicek isinya. Keterangan foto dari Google/Bing/DuckDuckGo bahkan diisi kata kunci kita sendiri, jadi semua foto tampak "cocok". Saat Gemini habis, foto apa pun yang berlabel nama topik (mis. "BATA") dipakai untuk semua klip, dan klip yang gagal meminjam gambar dari scene lain.

**Sekarang.**
- **Penilaian per foto dari keterangan ASLI-nya** (judul/alt di Google, judul Bing, nama file, alamat halaman). Foto dipakai hanya bila memuat **nama subjek klip** (`wajib`, mis. "Bata", "Kemchick") **dan** menyentuh isi narasinya (objek/tempat/peristiwa). Kata dicocokkan utuh: "Batak" atau "batagor" bukan "Bata".
- **Ditolak otomatis:** foto tanpa keterangan, logo/ikon/vektor/clipart, stok berwatermark (Shutterstock, Alamy, dst.), dan foto yang hanya "sama topik" tetapi beda isi.
- **AI sebagai juri kedua.** Bila kandidat terbaik belum meyakinkan, AI teks memilih dari daftar judul foto dengan membaca narasi klip, dan boleh menolak semuanya (`gambar.periksa_ai`).
- **Rencana per klip lebih tajam.** AI kini memberi `cari` (subjek + objek yang disebut narasi) dan `wajib` untuk tiap klip, dengan judul bagian sebagai konteks. Proyek lama tanpa `wajib` direncanakan ulang otomatis.
- **Google jadi sumber pertama dan `lisensi: semua`.** Yang tampil di hasil Google sudah publik, jadi gambar diambil dari hasil pencarian tanpa membuka situs sumbernya. Bila gambar asli diblokir situs (403), pratinjau yang tampil di Google dipakai (`min_lebar_cadangan: 480`). Urutan baru: Google, Bing, DuckDuckGo, Commons, Openverse.
- **Tidak ada lagi foto asal.** Urutan per klip: foto yang lolos penilaian, lalu ilustrasi Gemini dari narasi klip itu, lalu pencarian kedua, lalu gambar klip tetangga di scene yang SAMA, lalu kartu informasi. Foto bertopik sama saja tidak lagi dipakai sebagai cadangan. Ingin lebih banyak foto walau kurang pas adegannya? Isi `gambar.syarat_cadangan: longgar` (nama subjek tetap wajib).
- **`projects\\NAMA\\laporan_gambar.txt`**: tiap klip menampilkan narasi berdampingan dengan judul foto yang terpasang, alasan lolos, dan halaman sumbernya. Klip bertanda `??` perlu dicek. Inilah cara tercepat menemukan foto yang tidak nyambung.

**Catatan.** Video yang sudah jadi tidak berubah sendiri: buat video baru (atau proyek baru) agar aturan ini dipakai. Penilaian memakai keterangan teks foto, bukan melihat isi gambarnya, jadi foto berketerangan benar tetapi isinya keliru masih mungkin lolos; periksa `laporan_gambar.txt` sebelum publikasi.

## Perbaikan v9
- **Masuk Vids -> Video AI -> Voiceover.** Jendela sambutan/promo di atas editor Vids ditutup otomatis, tombol **Video AI** diklik bila ada, lalu panel **Voiceover** dibuka lewat beberapa jalur (ikon rail, tombol bernama Voiceover, menu Lainnya) dan diulang setelah membuka Video AI. Tombol "Help me create"/Veo sengaja TIDAK diklik karena itu membuat video sendiri. Bila Vids mengganti nama tombol, tambahkan di `config.yaml -> vids: nama_video_ai / nama_suara` (regex), atau kirim bukti di `projects\\_debug`.
- **Pencarian foto tidak lagi buntu di SafeSearch.** Pesan "Hasil penelusuran disembunyikan oleh SafeSearch" (dikunci oleh jaringan/ISP/perangkat, tidak bisa dimatikan dari program) dikenali; Google dimatikan untuk sesi itu dan dipakai **Bing Gambar** lalu **DuckDuckGo Gambar** (SafeSearch longgar, filter lisensi bebas). Kata kunci dirapikan lebih dulu (Shoopee -> Shopee, menaikan -> menaikkan, kata "trik/cara/2027" dibuang) dan Google tidak lagi "mengoreksi" otomatis. Urutan: `gambar.urutan` di config.
- **Data marketplace dari DataPintar / Kalodata / sumber umum.** Untuk topik Shopee/Tokopedia/TikTok Shop/omset dst., data dicari dulu (`lv/riset.py`, atur di `riset:` pada config). Angka di naskah hanya boleh dari data itu; bila tidak ada, naskah memakai bahasa umum tanpa angka. Sumber data tercatat di `RENCANA_periksa_dulu.txt` dan di deskripsi video. Situs login (Kalodata) hanya dibaca bagian publiknya.
- **Deskripsi rapi dan profesional.** YouTube: pembuka, "DI VIDEO INI", "BAB VIDEO", ajakan, "SUMBER & KREDIT", catatan AI, tagar (tanpa tanda < >, markdown, emoji, tanda seru ganda). Kredit foto tidak lagi memuat tautan pencarian Google yang panjang: foto berlisensi (CC) tetap lengkap dengan penulis, lisensi, tautan; foto web umum diringkas jadi satu kalimat. TikTok, Instagram, dan Facebook kini punya caption masing-masing (hook, isi, ajakan ke kanal, jumlah tagar sesuai platform); lihat `SOSIAL\\tiktok.txt`.

## Perbaikan v8
- **ChatGPT menulis naskah, Gemini hanya membuat gambar** (`web.chat: chatgpt`).
- Label "Gemini berkata" tidak lagi ikut dibacakan voiceover.
- Transisi **Pudar** sekarang dikenali di Vids berbahasa Indonesia.
- Kuota gambar Gemini habis dikenali seketika, lalu langsung memakai foto. Pencarian foto cadangan memakai nama tokoh/merek, bukan judul utuh.

## Perbaikan v7
- **Jawaban Gemini terbaca lagi** walau tampilan Gemini berubah: program membaca teks yang muncul sesudah pertanyaan. Pengambilan gambar Gemini juga tidak lagi bergantung pada nama elemen lama.
- Jendela promo Gemini yang menghalangi kotak ketik ditutup otomatis.

## Perbaikan v6
- **Gemini habis, gambar tetap terisi.** Setelah 2 kali gagal berturut-turut, klip berikutnya langsung memakai foto dari Wikimedia Commons, Openverse, lalu Google Gambar (filter bebas digunakan), dicari sesuai narasi. Bila tetap tidak ada, dipakai gambar klip terdekat; kartu teks hanya bila belum ada gambar sama sekali.
- **Transisi berurutan.** Dipasang per sambungan, tepat setelah suara kedua scene selesai, dengan durasi paling pendek. Transisi Vids membuat scene tumpang tindih saat diputar, jadi tonton hasilnya; bila masih terdengar bertumpuk, isi `transisi_pudar: false`.
- **Urutan scene terkunci** saat dilanjutkan atau saat klip diulang.

## Pengaturan harian (paling atas `config.yaml`)
```
mode: vids              # vids = disusun di Google Vids | lokal = disusun di komputer (FFmpeg)
default_menit: 5
setelah_selesai: 2      # 1 simpan saja | 2 YouTube privat | 3 langsung publik
periksa_naskah: false   # true = berhenti sekali untuk membaca naskah (disarankan untuk tokoh/merek nyata)
```

## Yang perlu diketahui
- **Periksa fakta.** Naskah ditulis AI dan bisa keliru (angka, tahun, nama). Untuk video tentang tokoh atau merek nyata, pilih unggah **privat** (pilihan 2), tonton dulu, baru publikasikan di YouTube Studio.
- Bab (timestamp) di deskripsi YouTube pada mode `vids` adalah **perkiraan** (dibagi menurut panjang narasi). Cek sebelum publikasi.
- Potongan vertikal TikTok/Reels hanya tersedia di mode `lokal`.
- Akun Vids punya batas pembuatan. Bila kuota habis, program berhenti; lanjutkan lagi dengan pilihan 2 setelah kuota pulih.
- Folder sesi login ada di `%LOCALAPPDATA%\LongVideoFactory`. Jangan dibagikan.
- Berkas dan skrip versi lama dipindah ke folder `_lama` (masih bisa dijalankan dari sana).
