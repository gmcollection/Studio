/* EFAST Lite — Studio Konten (dimuat setelah app.js)
   Foto produk + model + lokasi -> storyboard prompt video yang berkesinambungan untuk provider AI video.
   Prinsip kesinambungan:
   1) Satu "blok kontinuitas" (karakter, produk, latar, gaya, musik, suara) dipakai IDENTIK di setiap klip.
   2) Frame akhir klip N otomatis menjadi frame awal klip N+1.
   3) Musik satu trek (tempo sama) dan suara pengisi yang sama dari klip pertama sampai terakhir.
   Tanpa AI pun jalan (mesin template); Ollama/Gemini hanya menyempurnakan tulisan tiap klip. */
(() => {
'use strict';
const { $, $$, esc, uid, toast, normUrl, friendly, httpErr, store, S } = window.EF;
const cfg = () => window.EF.cfg;
const KEY = 'efast-lite-konten-v1';
const MIN_TOTAL = 12, MAX_TOTAL = 300, WPS = 2.3; // WPS = perkiraan kata per detik untuk suara Indonesia yang natural
const ROLES = ['produk', 'model', 'latar'];

/* ---------- Data jenis konten ---------- */
const TYPES = {
  produk: { label: 'Affiliate produk + model', desc: 'Model memperagakan produk: masalah → produk → detail → dipakai → ajakan beli.' },
  tempat: { label: 'Affiliate tempat & makanan/minuman', desc: 'Reviewer di kafe/restoran: sapaan → suasana → sajian → reaksi → lokasi & ajakan.' },
  fashion: { label: 'Fashion / OOTD UMKM', desc: 'Hook outfit → detail bahan → dipakai bergerak → promo dan ajakan beli.' },
  cerita: { label: 'Cerita rakyat', desc: 'Narator + tokoh berkostum, bab bersambung bergaya sinematik.' },
  edukasi: { label: 'Edukasi / tips usaha', desc: 'Masalah → tips praktis → contoh → ajakan mencoba atau menghubungi.' },
  umum: { label: 'Iklan / promo bebas', desc: 'Produk atau jasa apa pun: masalah → solusi → bukti → ajakan.' },
};
const ROLE_META = {
  produk: { produk: ['Foto produk', 4, 'Tampak depan, belakang, detail'], model: ['Foto model', 3, 'Wajah dan pakaian jelas'], latar: ['Foto lokasi / latar (opsional)', 2, 'Ruangan atau tempat syuting'] },
  tempat: { produk: ['Foto makanan & minuman', 4, 'Sajian di meja'], model: ['Foto reviewer', 3, 'Wajah dan pakaian jelas'], latar: ['Foto tempat (opsional)', 2, 'Interior / eksterior'] },
  fashion: { produk: ['Foto pakaian / aksesori', 4, 'Tampak penuh dan detail bahan'], model: ['Foto model', 3, 'Pose dan pakaian jelas'], latar: ['Foto lokasi (opsional)', 2, 'Studio, jalan, atau tempat aktivitas'] },
  cerita: { produk: ['Foto properti / benda penting (opsional)', 3, 'Peti, senjata, mahkota, dll.'], model: ['Foto tokoh / karakter', 4, 'Satu foto per tokoh'], latar: ['Foto latar / lokasi (opsional)', 3, 'Istana, hutan, sungai'] },
  edukasi: { produk: ['Foto produk / ilustrasi (opsional)', 4, 'Benda atau contoh yang dijelaskan'], model: ['Foto presenter (opsional)', 3, 'Wajah dan pakaian jelas'], latar: ['Foto lokasi (opsional)', 2, 'Tempat belajar atau bekerja'] },
  umum: { produk: ['Foto produk / jasa', 4, 'Tampak jelas'], model: ['Foto presenter (opsional)', 3, 'Wajah dan pakaian jelas'], latar: ['Foto lokasi (opsional)', 2, 'Tempat syuting'] },
};
// [kunci, label, contoh isi, 't' = satu baris / 'a' = beberapa baris]
const FIELDS = {
  produk: [
    ['nama', 'Nama produk (singkat)', 'Celana panjang pria navy blue', 't'],
    ['keunggulan', 'Keunggulan utama', 'Potongan rapi, bahan adem, nyaman dipakai seharian', 't'],
    ['masalah', 'Masalah / hook pembuka', 'Hampir terlambat kerja dan bingung pakai celana apa', 't'],
    ['aktivitas', 'Dipakai untuk aktivitas', 'Naik motor ke kantor lalu bekerja di meja', 't'],
    ['harga', 'Harga / promo', 'Harga spesial hari ini', 't'],
    ['cta', 'Ajakan bertindak (CTA)', 'Klik keranjang kuning sekarang', 't'],
    ['latar', 'Latar & suasana', 'Kamar tidur rapi pagi hari, jalan perumahan, lalu kantor kaca modern; cahaya pagi hangat', 'a'],
  ],
  tempat: [
    ['nama', 'Nama tempat', 'Kedai cupbap dan bubble tea', 't'],
    ['menu', 'Menu andalan', 'Aneka cupbap, bubble tea, jagung, saus pedas', 't'],
    ['harga', 'Harga / promo', 'Paket hemat dan promo hari ini', 't'],
    ['suasana', 'Suasana tempat', 'Bersih, ramai, meja kayu, cahaya hangat', 't'],
    ['lokasi', 'Lokasi / jam buka', 'Isi alamat atau area dan jam buka', 't'],
    ['cta', 'Ajakan bertindak (CTA)', 'Klik keranjang kuning untuk lihat promonya', 't'],
    ['latar', 'Latar tambahan (opsional)', 'Meja kayu panjang di dalam kedai, jendela besar', 'a'],
  ],
  fashion: [
    ['nama', 'Nama produk fashion', 'Kemeja linen oversized warna sage', 't'],
    ['keunggulan', 'Keunggulan bahan / model', 'Bahan adem, jatuh, tidak menerawang, mudah dipadukan', 't'],
    ['masalah', 'Hook pembuka', 'Bingung cari outfit yang rapi tetapi tetap nyaman', 't'],
    ['aktivitas', 'Dipakai untuk aktivitas', 'Ngantor, kuliah, jalan santai, dan membuat konten OOTD', 't'],
    ['harga', 'Harga / promo', 'Ada voucher dan gratis ongkir hari ini', 't'],
    ['cta', 'Ajakan bertindak (CTA)', 'Cek keranjang kuning sebelum ukuran favorit habis', 't'],
    ['latar', 'Latar & suasana', 'Kamar terang, kafe minimalis, dan trotoar kota saat sore', 'a'],
  ],
  cerita: [
    ['nama', 'Judul cerita & bab', 'Cing Wanara – Bab 1', 't'],
    ['tokoh', 'Tokoh, ciri fisik, dan pakaian', 'Prabu Barmawijaya (raja, mahkota emas, jubah kerajaan); Dewi Naginggrum (permaisuri, kebaya hitam, perhiasan emas); Aki Balangantrang (lelaki tua berjanggut putih, udeng)', 'a'],
    ['latar', 'Latar waktu & tempat', 'Kerajaan Galuh di tanah Sunda zaman dahulu: pendopo, hutan tropis, sungai saat purnama', 'a'],
    ['alur', 'Alur bab ini (urut, satu kalimat per kejadian)', 'Kerajaan Galuh makmur dipimpin Prabu Barmawijaya. Seorang bayi lahir dan keadaan menjadi genting. Sebuah peti hanyut di sungai pada malam purnama. Bayi itu diasuh dan tumbuh menjadi pemuda yang dilatih memanah di hutan.', 'a'],
    ['cta', 'Penutup / cliffhanger bab', 'Bersambung ke Bab 2', 't'],
  ],
  umum: [
    ['nama', 'Produk / jasa', 'Jasa pembuatan aplikasi toko online', 't'],
    ['keunggulan', 'Keunggulan utama', 'Cepat jadi, mudah dipakai, harga bersahabat', 't'],
    ['masalah', 'Masalah yang dipecahkan', 'Pencatatan manual yang memakan waktu', 't'],
    ['harga', 'Harga / promo', 'Konsultasi gratis', 't'],
    ['cta', 'Ajakan bertindak (CTA)', 'Hubungi kami hari ini', 't'],
    ['latar', 'Latar & suasana', 'Kantor modern, cahaya terang bersih', 'a'],
  ],
  edukasi: [
    ['nama', 'Topik / nama usaha', 'Cara membuat foto produk yang lebih menarik', 't'],
    ['keunggulan', 'Poin utama / manfaat', 'Pencahayaan sederhana, komposisi jelas, dan CTA yang mudah dipahami', 't'],
    ['masalah', 'Masalah audiens', 'Foto produk sudah ada tetapi konten tidak menarik perhatian', 't'],
    ['aktivitas', 'Contoh langkah atau demonstrasi', 'Menata produk dekat jendela lalu mengambil tiga sudut foto', 't'],
    ['harga', 'Penawaran (opsional)', 'Konsultasi atau produk pendukung tersedia di toko kami', 't'],
    ['cta', 'Ajakan bertindak (CTA)', 'Simpan tips ini dan hubungi kami jika butuh bantuan', 't'],
    ['latar', 'Latar & suasana', 'Meja kerja UMKM yang rapi, cahaya alami, nuansa hangat', 'a'],
  ],
};
// Kolom lanjutan (dipakai semua jenis, kecuali yang disebut)
const ADV = [
  ['model', 'Deskripsi model / presenter (otomatis dari foto bila ada)', 'Pria Indonesia sekitar 28 tahun, rambut hitam rapi, kemeja putih lengan panjang, jam tangan hitam', 'a'],
  ['gaya', 'Gaya visual & kamera', 'Kosong = bawaan sesuai jenis konten', 'a'],
  ['musik', 'Musik latar', 'Kosong = bawaan sesuai jenis konten', 'a'],
  ['suara', 'Suara pengisi', 'Kosong = bawaan sesuai jenis konten', 'a'],
  ['naskah', 'Naskah ucapan sendiri (opsional; otomatis dibagi ke tiap klip)', 'Tulis kalimat yang ingin diucapkan, urut dari awal sampai akhir', 'a'],
  ['alur', 'Alur adegan sendiri (opsional; satu kalimat per kejadian)', 'Kamar tidur. Jalan ke motor. Tiba di kantor. Bicara ke kamera.', 'a'],
];
const advFor = t => ADV.filter(([k]) => !(t === 'cerita' && (k === 'model' || k === 'alur')));

const DEF = {
  produk: { gaya: 'Sinematik komersial, cahaya alami hangat, warna realistis, kedalaman bidang dangkal, kamera stabil dengan gerak halus', musik: 'Instrumental pop akustik ringan, tempo 100 BPM, gitar akustik + synth lembut, mood percaya diri dan optimis, tanpa vokal', suara: 'Suara presenter Indonesia natural, hangat, percaya diri, kecepatan sedang, nada konsisten' },
  tempat: { gaya: 'Gaya konten review/vlog, kamera setinggi mata dan close-up makanan, cahaya interior terang hangat, warna makanan menggugah selera', musik: 'Instrumental ceria santai, tempo 108 BPM, ukulele + beat ringan, mood gembira, tanpa vokal', suara: 'Suara reviewer Indonesia antusias, ramah, natural seperti bercerita ke teman' },
  fashion: { gaya: 'Konten OOTD modern, cahaya lembut dan warna bersih, kamera stabil dengan close-up tekstur kain lalu full-body movement', musik: 'Instrumental pop fashion ceria, tempo 110 BPM, bass ringan + beat modern, tanpa vokal', suara: 'Suara presenter Indonesia ceria, percaya diri, seperti rekomendasi affiliate yang jujur' },
  cerita: { gaya: 'Sinematik epik bergaya film kolosal Nusantara, cahaya obor dan alami, warna hangat bernuansa tanah, dolly lambat, kostum tradisional detail', musik: 'Instrumental gamelan Sunda dengan suling bambu dan kendang pelan, tempo 72 BPM, sinematik epik-misterius, tanpa vokal', suara: 'Narator pria dewasa bersuara berat, bijak dan tenang, ritme bercerita pelan; suara tokoh sesuai karakter dan tetap sama di semua klip' },
  edukasi: { gaya: 'Video edukasi UMKM yang bersih dan ramah, presenter menghadap kamera, insert close-up contoh, teks poin singkat', musik: 'Instrumental lo-fi ringan, tempo 90 BPM, tanpa vokal, volume rendah di bawah narasi', suara: 'Presenter Indonesia jelas, praktis, bersahabat, seperti mentor UMKM' },
  umum: { gaya: 'Komersial modern bersih, cahaya studio lembut, warna cerah, kamera stabil', musik: 'Instrumental korporat optimis, tempo 105 BPM, piano + synth lembut, tanpa vokal', suara: 'Suara presenter Indonesia profesional, jelas, ramah, kecepatan sedang' },
};
const NEG = 'wajah berubah-ubah, pakaian berubah, tangan cacat, teks, watermark, blur, flicker, latar melompat';

/* ---------- Tahapan alur per jenis (drop = prioritas dibuang bila klip sedikit; 0 = wajib) ---------- */
const STAGES = {
  produk: [
    { t: 'Hook', drop: 0, awal: 'Frame pembuka: sang model dalam pose spontan di latar pertama, belum menyentuh produk.', aksi: 'Sang model menghadapi masalah: {masalah:l}. Ekspresi spontan dan relatable, gerakan tubuh natural.', kamera: 'close-up wajah lalu medium shot, handheld halus', dialog: 'Pernah nggak, {masalah:l}? Tenang, ada solusinya.', akhir: 'Sang model berdiri di tengah bingkai, ekspresi berpikir, tangan terangkat menuju {nama}.' },
    { t: 'Pilih produk', drop: 3, aksi: 'Sang model mengambil {nama} dan menunjukkannya ke kamera.', kamera: 'medium shot, fokus beralih ke produk', dialog: 'Hari ini aku pilih {nama}.', akhir: 'Sang model memegang {nama} di depan dada, tersenyum ke kamera.' },
    { t: 'Detail', drop: 1, aksi: 'Close-up detail {nama}: tekstur bahan, jahitan, dan fitur utama; tangan sang model menyentuh bagian detail.', kamera: 'extreme close-up bergeser pelan, fokus tajam pada detail', dialog: 'Lihat detailnya: {keunggulan:l}.', akhir: 'Kamera mundur perlahan memperlihatkan {nama} dipakai sang model, berdiri tegak.' },
    { t: 'Dipakai beraktivitas', drop: 2, aksi: 'Sang model memakai {nama} saat {aktivitas:l}; gerakan natural, produk terlihat jelas dari beberapa sudut.', kamera: 'tracking shot mengikuti gerak, lalu wide shot', dialog: 'Dipakai seharian untuk {aktivitas:l}, tetap nyaman.', akhir: 'Sang model berhenti dalam pose percaya diri, {nama} terlihat penuh dari depan.' },
    { t: 'Hasil', drop: 4, aksi: 'Sang model tampak nyaman dan percaya diri, memperlihatkan hasil akhir dari depan dan samping.', kamera: 'medium shot stabil, orbit pelan', dialog: 'Rapi, nyaman, dan percaya diri dari pagi sampai sore.', akhir: 'Sang model menghadap kamera setengah badan, siap berbicara langsung ke penonton.' },
    { t: 'Ajakan (CTA)', drop: 0, aksi: 'Sang model berbicara langsung ke kamera sambil memegang atau menunjuk {nama}, menyebutkan harga dan ajakan.', kamera: 'medium close-up frontal, stabil', dialog: '{nama}, {harga:l}. {cta}!', akhir: 'Sang model tersenyum menatap kamera sambil memegang {nama}; bingkai tenang sebagai penutup.' },
  ],
  tempat: [
    { t: 'Sapaan', drop: 0, awal: 'Frame pembuka: reviewer duduk di meja, menatap kamera, sajian belum terlihat penuh.', aksi: 'Reviewer menyapa kamera dengan antusias, ekspresi kaget senang melihat sajian di meja.', kamera: 'medium shot setinggi mata, handheld halus', dialog: 'Guys, aku nemu tempat makan yang wajib kalian coba: {nama}!', akhir: 'Reviewer menunjuk ke arah meja yang penuh sajian, senyum lebar.' },
    { t: 'Suasana', drop: 2, aksi: 'Sapuan kamera memperlihatkan {nama}: {suasana:l}. Reviewer tetap berada di tempat yang sama.', kamera: 'pan perlahan interior, lalu kembali ke meja', dialog: 'Suasananya {suasana:l}, enak buat nongkrong.', akhir: 'Kamera berhenti di meja; sajian tertata rapi di depan reviewer.' },
    { t: 'Sajian', drop: 1, aksi: 'Close-up satu per satu: {menu}. Tekstur, warna, dan uap tampak menggugah selera; tangan reviewer menunjuk tiap menu.', kamera: 'close-up makanan dari atas dan samping, fokus berpindah', dialog: 'Menunya: {menu}. {harga}.', akhir: 'Reviewer memegang salah satu sajian dan siap mencicipi.' },
    { t: 'Reaksi', drop: 3, aksi: 'Reviewer mencicipi sajian, mata berbinar, mengangguk puas, menunjukkan rasa lewat ekspresi.', kamera: 'close-up wajah lalu medium shot', dialog: 'Rasanya mantap, bikin nagih!', akhir: 'Reviewer menatap kamera sambil memegang sajian, puas.' },
    { t: 'Lokasi & ajakan', drop: 0, aksi: 'Reviewer menatap kamera dan menunjuk ke bawah (arah tautan produk), lalu melambai.', kamera: 'medium close-up frontal, stabil', dialog: 'Lokasinya di {lokasi}. {cta}!', akhir: 'Reviewer melambai ke kamera sebagai penutup; meja penuh sajian di belakang.' },
  ],
  cerita: [
    { t: 'Pembuka', drop: 0, awal: 'Frame pembuka: bentangan lanskap atau bangunan latar cerita, suasana zaman dahulu, tanpa tokoh dominan.', aksi: 'Bentangan latar cerita, suasana zaman dahulu; narator membuka kisah.', kamera: 'drone/establishing wide, lalu dolly perlahan masuk', dialog: 'Pada zaman dahulu kala, ada sebuah kisah yang dikenang sepanjang masa.', akhir: 'Bingkai berhenti pada latar utama, cahaya dan palet warna siap menerima tokoh.' },
    { t: 'Pengenalan tokoh', drop: 2, aksi: 'Perkenalkan {tokoh}; tampilkan mereka dalam aktivitas khas dengan ekspresi yang menunjukkan watak.', kamera: 'medium shot bergantian, push-in pelan pada wajah', dialog: 'Inilah para tokoh yang akan menentukan jalannya kisah.', akhir: 'Tokoh utama berdiri di tengah bingkai, menatap ke satu arah.' },
    { t: 'Konflik', drop: 1, aksi: 'Muncul masalah besar yang mengancam; ketegangan naik, pencahayaan lebih gelap, ekspresi tokoh cemas.', kamera: 'handheld pelan, close-up wajah, sudut miring ringan', dialog: 'Namun ketenangan itu tidak bertahan lama.', akhir: 'Wajah tokoh utama dalam close-up penuh ketegangan, latar tetap sama.' },
    { t: 'Klimaks', drop: 3, aksi: 'Puncak ketegangan: tokoh menghadapi pilihan sulit; aksi dramatis dan ekspresi kuat.', kamera: 'dolly cepat lalu close-up, cahaya kontras', dialog: 'Saat itulah, segalanya berubah.', akhir: 'Momen puncak ditahan: tokoh utama dalam pose menentukan.' },
    { t: 'Penutup', drop: 0, aksi: 'Adegan mereda; tokoh menatap ke kejauhan. Narator menutup bab.', kamera: 'wide shot perlahan menjauh', dialog: '{cta}.', akhir: 'Bingkai penutup: tokoh kecil di tengah latar luas, cahaya meredup perlahan.' },
  ],
  umum: [
    { t: 'Hook masalah', drop: 0, awal: 'Frame pembuka: presenter atau adegan masalah di latar pertama.', aksi: 'Perlihatkan masalah: {masalah:l}. Ekspresi relatable.', kamera: 'medium shot, handheld halus', dialog: 'Pernah mengalami ini? {masalah}.', akhir: 'Presenter menghela napas, lalu menoleh ke arah solusi.' },
    { t: 'Solusi', drop: 1, aksi: 'Perkenalkan {nama} sebagai solusi; tunjukkan cara kerjanya secara visual.', kamera: 'close-up produk/layar, push-in pelan', dialog: 'Kenalkan {nama}.', akhir: '{nama} tampil jelas di tengah bingkai.' },
    { t: 'Bukti', drop: 2, aksi: 'Tunjukkan keunggulan: {keunggulan:l}, lewat demonstrasi singkat.', kamera: 'close-up bergantian dengan medium shot', dialog: '{keunggulan}.', akhir: 'Presenter menunjukkan hasil dengan puas, menghadap kamera.' },
    { t: 'Ajakan (CTA)', drop: 0, aksi: 'Presenter berbicara langsung ke kamera menyebut promo dan ajakan.', kamera: 'medium close-up frontal, stabil', dialog: '{harga}. {cta}!', akhir: 'Presenter tersenyum menatap kamera; bingkai penutup yang tenang.' },
  ],
};
// Fashion memakai alur produk agar detail bahan, pemakaian, dan CTA otomatis tersedia.
STAGES.fashion = STAGES.produk;
// Edukasi memakai alur umum agar dapat menjelaskan masalah, langkah, bukti, dan CTA.
STAGES.edukasi = STAGES.umum;

const FALL = { nama: 'produk ini', keunggulan: 'kualitas yang terasa', masalah: 'bingung mencari yang pas', aktivitas: 'aktivitas sehari-hari', harga: 'harga terjangkau', cta: 'cek tautan di keranjang sekarang', menu: 'menu andalan', suasana: 'nyaman dan menarik', lokasi: 'lokasi yang mudah dijangkau', tokoh: 'tokoh utama' };

const EXAMPLES = {
  produk: { type: 'produk', total: 30, ratio: '9:16', f: { nama: 'Celana panjang pria navy blue', keunggulan: 'Potongan rapi, bahan adem, nyaman dipakai seharian', masalah: 'Hampir terlambat kerja dan bingung pakai celana apa', aktivitas: 'Naik motor ke kantor lalu bekerja di meja', harga: 'Harga spesial hari ini', cta: 'Klik keranjang kuning sekarang', latar: 'Kamar tidur rapi pagi hari, jalan perumahan, lalu kantor kaca modern; cahaya pagi hangat', model: 'Pria Indonesia sekitar 28 tahun, rambut hitam rapi, kaos putih di rumah lalu kemeja putih lengan panjang, jam tangan hitam' } },
  tempat: { type: 'tempat', total: 16, ratio: '9:16', f: { nama: 'Kedai cupbap dan bubble tea', menu: 'Aneka cupbap, bubble tea, jagung, saus pedas', harga: 'Paket hemat dan promo hari ini', suasana: 'Bersih, ramai, meja kayu, cahaya hangat', lokasi: 'Isi alamat atau area dan jam buka', cta: 'Klik keranjang kuning untuk lihat promonya', model: 'Reviewer wanita muda berhijab terakota, kaos grafis abu-abu, tas selempang hitam, ekspresi ceria' } },
  fashion: { type: 'fashion', total: 20, ratio: '9:16', f: { nama: 'Kemeja linen oversized warna sage', keunggulan: 'Bahan adem, jatuh, tidak menerawang, mudah dipadukan', masalah: 'Bingung cari outfit yang rapi tetapi tetap nyaman', aktivitas: 'Ngantor, kuliah, jalan santai, dan membuat konten OOTD', harga: 'Ada voucher dan gratis ongkir hari ini', cta: 'Cek keranjang kuning sebelum ukuran favorit habis', latar: 'Kamar terang, kafe minimalis, dan trotoar kota saat sore', model: 'Model wanita muda dengan gaya casual-trendy, rambut rapi, ekspresi ceria' } },
  cerita: { type: 'cerita', total: 120, ratio: '16:9', f: { nama: 'Cing Wanara – Bab 1', tokoh: 'Prabu Barmawijaya (raja, mahkota emas, jubah kerajaan); Dewi Naganingrum (permaisuri, kebaya hitam, perhiasan emas); Dewi Pangrenyep (antagonis licik, busana gelap); Aki Balangantrang (lelaki tua berjanggut putih, udeng); Cing Wanara (pemuda gagah, kain batik, ayam jago)', latar: 'Kerajaan Galuh di tanah Sunda zaman dahulu: pendopo, hutan tropis, sungai berkabut saat bulan purnama, dan gubuk bambu', alur: 'Kerajaan Galuh makmur. Seorang pangeran lahir. Konspirasi terjadi di istana. Bayi dihanyutkan di sungai. Aki Balangantrang menyelamatkan dan membesarkannya. Ciung Wanara tumbuh dan berlatih. Asal-usulnya terungkap.', cta: 'Bersambung ke Bab 2' } },
  edukasi: { type: 'edukasi', total: 30, ratio: '9:16', f: { nama: 'Cara membuat foto produk yang lebih menarik', keunggulan: 'Pencahayaan sederhana, komposisi jelas, dan CTA yang mudah dipahami', masalah: 'Foto produk sudah ada tetapi konten tidak menarik perhatian', aktivitas: 'Menata produk dekat jendela lalu mengambil tiga sudut foto', harga: 'Konsultasi atau produk pendukung tersedia di toko kami', cta: 'Simpan tips ini dan hubungi kami jika butuh bantuan', latar: 'Meja kerja UMKM yang rapi, cahaya alami, nuansa hangat', model: 'Pemilik UMKM ramah, berpakaian kasual rapi, menjelaskan langkah dengan jelas' } },
};

/* ---------- State ---------- */
const SAVE_KEYS = ['type', 'f', 'total', 'clipLen', 'ratio', 'lang', 'target', 'engine', 'model', 'full', 'compact', 'bible', 'bEdit', 'clips'];
const C = window.EF.KON = Object.assign({
  type: 'produk', f: {}, total: 16, clipLen: 8, ratio: '9:16', lang: 'Indonesia', target: 'vids', engine: 'template', model: '',
  full: true, compact: false, bible: {}, bEdit: {}, clips: [],
}, (() => { const s = store.get(KEY, {}); const o = {}; SAVE_KEYS.forEach(k => { if (s && k in s) o[k] = s[k]; }); return o; })(), { photos: [], busy: false, ac: null, stopped: false, text: '' });
let saveT;
function persist() { clearTimeout(saveT); saveT = setTimeout(() => { const o = {}; SAVE_KEYS.forEach(k => { o[k] = C[k]; }); store.set(KEY, o); }, 350); }
const visCache = {};

/* ---------- Util teks ---------- */
const wc = t => ((t || '').trim().match(/\S+/g) || []).length;
const sentences = t => (String(t).replace(/\s+/g, ' ').trim().match(/[^.!?;]+[.!?;]?/g) || []).map(s => s.trim()).filter(Boolean);
const trimEnd = s => s.replace(/[\s.!?,;:]+$/, '');
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const fmt = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
function fill(tpl) {
  return tpl.replace(/\{(\w+)(?::(l))?\}/g, (_, k, m) => {
    let v = trimEnd(String(C.f[k] || '').replace(/\s+/g, ' ').trim()) || FALL[k] || '';
    if (m === 'l' && v.length > 1 && !/[A-Z]/.test(v[1])) v = v[0].toLowerCase() + v.slice(1);
    return v;
  });
}
function fit(text, max) {
  const out = []; let u = 0;
  for (const x of sentences(text)) { const w = wc(x); if (out.length && u + w > max) break; out.push(x); u += w; }
  return out.join(' ');
}
function chunk(items, n) { return items.length < n ? null : Array.from({ length: n }, (_, i) => items.slice(Math.floor(i * items.length / n), Math.floor((i + 1) * items.length / n)).join(' ')); }
const roleLabel = r => ROLE_META[C.type][r][0];
const prodLabel = () => ({ tempat: 'Makanan & minuman', cerita: 'Properti penting' }[C.type] || 'Produk');
const fileNames = r => C.photos.filter(p => p.role === r).map(p => p.file.name);

/* ---------- Rencana durasi & tahapan ---------- */
function planDurs(total, clipLen) {
  const n = Math.min(40, Math.max(1, Math.ceil(total / clipLen))), base = Math.floor(total / n), rem = total - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < rem ? 1 : 0));
}
const planText = () => { const d = planDurs(C.total, C.clipLen); return `${d.length} klip: ${d.join(' + ')} detik`; };
function groupsFor(n) {
  const st = [...STAGES[C.type]];
  while (st.length > n * 2) { let bi = -1, bd = 0; st.forEach((s, i) => { if (s.drop > bd) { bd = s.drop; bi = i; } }); if (bi < 0) break; st.splice(bi, 1); }
  const L = st.length, idx = i => Math.min(L - 1, Math.floor(i * L / n));
  if (n >= L) return Array.from({ length: n }, (_, i) => ({ stages: [st[idx(i)]], repeat: i > 0 && idx(i - 1) === idx(i) }));
  return Array.from({ length: n }, (_, i) => ({ stages: st.slice(Math.floor(i * L / n), Math.floor((i + 1) * L / n)), repeat: false }));
}
function alurChunks(n) { // -> [{ text, repeat }] ; repeat = kalimat alur yang sama dipakai lagi (adegan berlanjut tanpa narasi baru)
  const t = (C.f.alur || '').trim(); if (!t) return null;
  let s = sentences(t); if (s.length < n) { const f = t.split(/[.!?;,\n]+/).map(x => x.trim()).filter(Boolean); if (f.length > s.length) s = f; }
  if (!s.length) return null;
  if (s.length >= n) return chunk(s, n).map(text => ({ text, repeat: false }));
  return Array.from({ length: n }, (_, i) => { const k = Math.floor(i * s.length / n); return { text: s[k], repeat: i > 0 && Math.floor((i - 1) * s.length / n) === k }; });
}
function scriptChunks(durs) {
  const t = (C.f.naskah || '').trim(); if (!t) return null;
  const s = sentences(t), out = durs.map(() => []); let k = 0;
  durs.forEach((d, i) => {
    const budget = Math.floor(d * WPS); let used = 0;
    while (k < s.length) { const w = wc(s[k]); if (out[i].length && used + w > budget * 1.15 && i < durs.length - 1) break; out[i].push(s[k]); used += w; k++; }
  });
  return out.map(a => a.join(' '));
}
function templateClips(durs) {
  const n = durs.length, groups = groupsFor(n), al = alurChunks(n), sc = scriptChunks(durs);
  return durs.map((d, i) => {
    const g = groups[i], st = g.stages, m = st.length, budget = Math.floor(d * WPS);
    let aksi;
    if (al && al[i]) aksi = (al[i].repeat ? 'Lanjutan adegan sebelumnya, tanpa pindah lokasi: ' : '') + al[i].text;
    else if (m === 1) aksi = (g.repeat ? 'Lanjutan adegan sebelumnya, tanpa pindah lokasi: ' : '') + fill(st[0].aksi);
    else aksi = st.map((s, k) => `${Math.round(d * k / m)}–${Math.round(d * (k + 1) / m)} dtk: ${fill(s.aksi)}`).join('\n');
    let dialog;
    if (sc) dialog = sc[i];
    else if (C.type === 'cerita' && al && al[i]) dialog = al[i].repeat ? '' : al[i].text;
    else if (g.repeat) dialog = '';
    else dialog = st.map(s => fill(s.dialog)).filter(Boolean).join(' ');
    const cams = [...new Set(st.map(s => s.kamera))].join('; then ');
    const clip = { id: uid(), dur: d, tahap: st.map(s => s.t).join(' + '), aksi, kamera: cams, dialog: fit(dialog, budget) || (dialog ? dialog : ''), akhir: fill(st[m - 1].akhir) };
    if (i === 0) clip.awal = fill(st[0].awal || 'Frame pembuka baru sesuai aksi di bawah.');
    return clip;
  });
}

/* ---------- Blok kontinuitas ---------- */
const BK = () => [['karakter', C.type === 'cerita' ? 'Tokoh' : 'Karakter'], ['produk', prodLabel()], ['latar', 'Latar & cahaya'], ['gaya', 'Gaya visual & kamera'], ['musik', 'Musik'], ['suara', 'Suara & dialog']];
function photoDesc(role) {
  return C.photos.filter(p => p.role === role).map(p => p.desc.trim() || `sesuai foto "${p.file.name}"`).join(' | ');
}
function composeBible() {
  const f = C.f, d = DEF[C.type], ph = r => { const x = photoDesc(r); return x ? `Referensi foto: ${x}` : ''; };
  const join = a => a.filter(Boolean).join('. ');
  const kar = C.type === 'cerita' ? f.tokoh : f.model;
  const out = {
    karakter: join([kar, ph('model')]) || 'Satu karakter yang sama di semua klip: wajah, rambut, postur, dan pakaian identik. (Isi deskripsi atau unggah foto model agar akurat.)',
    produk: join([f.nama, C.type === 'tempat' ? f.menu : f.keunggulan, ph('produk'), C.type === 'cerita' ? '' : 'Warna, bentuk, dan detail harus persis sama di semua klip']),
    latar: join([C.type === 'tempat' && f.nama ? `Tempat: ${f.nama}` : '', f.latar, C.type === 'tempat' ? f.suasana : '', ph('latar'), 'Cahaya, palet warna, dan suasana konsisten; pindah lokasi hanya bila tertulis di aksi']),
    gaya: join([f.gaya || d.gaya, `Rasio ${C.ratio}`]),
    musik: f.musik || d.musik,
    suara: join([f.suara || d.suara, `Bahasa ucapan: ${C.lang}`]),
  };
  BK().forEach(([k]) => { if (!C.bEdit[k]) C.bible[k] = out[k]; });
}
function bibleBlock() {
  const rows = BK().filter(([k]) => (C.bible[k] || '').trim());
  if (C.compact) return rows.map(([k, l]) => `${l}: ${cut(C.bible[k].replace(/\s+/g, ' ').trim(), 150)}`).join('; ');
  return rows.map(([k, l]) => `- ${l}: ${C.bible[k].trim()}`).join('\n');
}

/* ---------- Penyusun prompt klip ---------- */
const awalText = i => i === 0 ? (C.clips[0].awal || 'Klip pembuka: mulai dari frame baru sesuai aksi di bawah.') : `Lanjut tanpa jeda dari frame terakhir klip ${i}: ${C.clips[i - 1].akhir}`;
function buildPrompt(i) {
  const n = C.clips.length, c = C.clips[i], first = i === 0, last = i === n - 1, L = [];
  L.push(`KLIP ${i + 1} DARI ${n} · ${c.dur} detik · rasio ${C.ratio}${c.tahap ? ` · ${c.tahap}` : ''}`);
  L.push(C.full || first ? `KONTINUITAS (wajib identik di semua klip):${C.compact ? ' ' : '\n'}${bibleBlock()}` : 'KONTINUITAS: pertahankan karakter, produk, latar, gaya, musik, dan suara yang sama persis dengan klip sebelumnya.');
  const refs = ROLES.map(r => fileNames(r).length ? `${roleLabel(r).replace(/ \(.*\)/, '').toLowerCase()}: ${fileNames(r).join(', ')}` : '').filter(Boolean);
  if (refs.length || !first) L.push(`REFERENSI GAMBAR: ${[...refs, !first ? 'screenshot frame terakhir klip sebelumnya sebagai gambar awal (bila alat mendukung)' : ''].filter(Boolean).join(' | ')}`);
  L.push(`AWAL KLIP: ${awalText(i)}`);
  L.push(`AKSI:\n${c.aksi.trim()}`);
  L.push(`KAMERA: ${c.kamera.trim()}`);
  const w = wc(c.dialog);
  L.push(w ? `DIALOG/NARASI (${w} kata, harus muat dalam ${c.dur} detik, ucapkan natural, bahasa ${C.lang}): "${c.dialog.trim()}"` : 'DIALOG/NARASI: tidak ada ucapan di klip ini; hanya musik dan suara lingkungan.');
  L.push(`AUDIO: ${first ? 'mulai trek musik sesuai blok kontinuitas dengan intro lembut' : 'lanjutkan trek musik yang sama dari klip sebelumnya (tempo, instrumen, dan nada identik) tanpa intro baru'}${last ? ', lalu tutup dengan outro alami di detik terakhir' : ', dan akhiri tanpa penutup agar bisa disambung'}. Suara pengisi ${first ? 'sesuai blok kontinuitas' : 'sama persis (timbre, nada, kecepatan) dengan klip sebelumnya'}. Suara lingkungan sesuai latar.`);
  L.push(`AKHIR KLIP: ${c.akhir.trim()}${last ? ' Tahan bingkai ini ±0,5 detik sebagai penutup.' : ' (frame ini menjadi AWAL klip berikutnya, jangan beri fade atau cut).'}`);
  L.push(`LARANGAN: jangan ubah wajah, rambut, pakaian, atau warna produk${C.type === 'cerita' ? '; jangan tambah tokoh baru' : ''}; jangan ganti lokasi atau cahaya di luar yang tertulis; tanpa teks, subtitle, logo, atau watermark di dalam video; tanpa pemotongan ke adegan lain di tengah klip.`);
  if (C.target === 'comfy') L.push(`NEGATIVE PROMPT: ${NEG}`);
  return L.join('\n');
}
function musicPrompt() {
  const t = C.clips.reduce((a, c) => a + c.dur, 0); let acc = 0;
  const marks = C.clips.map((c, i) => { const s = acc; acc += c.dur; return `${fmt(s)} klip ${i + 1}`; }).join(', ');
  return `Buat SATU trek musik utuh berdurasi ${t} detik tanpa jeda atau potongan: ${C.bible.musik || DEF[C.type].musik}. Tempo dan tonalitas konstan dari awal sampai akhir. Intro lembut di awal, energi naik perlahan mengikuti alur, outro alami tepat di detik ${t}. Penanda bagian (tanpa jeda): ${marks}.\nCatatan: bila alat video Anda membuat musik berbeda di tiap klip, matikan musik pada klip dan pasang trek tunggal ini di editor.`;
}
function voiceScript() {
  let acc = 0;
  return C.clips.map((c, i) => { const s = acc; acc += c.dur; return `[${fmt(s)}–${fmt(acc)}] Klip ${i + 1}: ${c.dialog.trim() || '(tanpa ucapan)'}`; }).join('\n') + `\nSuara: ${C.bible.suara || DEF[C.type].suara}`;
}
function exportTxt() {
  const t = C.clips.reduce((a, c) => a + c.dur, 0), sep = '\n\n' + '='.repeat(60) + '\n';
  return [`${C.f.nama || 'Storyboard'} — ${TYPES[C.type].label}\n${C.clips.length} klip · ${t} detik · rasio ${C.ratio} · target: ${C.target === 'vids' ? 'AI video eksternal' : 'Ollama / generator lain'}`,
    `BLOK KONTINUITAS\n${BK().map(([k, l]) => `${l}: ${C.bible[k] || ''}`).join('\n')}`,
    ...C.clips.map((_, i) => buildPrompt(i)), `PROMPT MUSIK (SATU TREK)\n${musicPrompt()}`, `NASKAH SUARA\n${voiceScript()}`].join(sep);
}
function exportJson() {
  return JSON.stringify({ judul: C.f.nama || '', jenis: C.type, rasio: C.ratio, bahasa: C.lang, target: C.target, total_detik: C.clips.reduce((a, c) => a + c.dur, 0), kontinuitas: C.bible,
    klip: C.clips.map((c, i) => ({ no: i + 1, durasi: c.dur, tahap: c.tahap, awal: awalText(i), aksi: c.aksi, kamera: c.kamera, dialog: c.dialog, akhir: c.akhir, prompt: buildPrompt(i) })), prompt_musik: musicPrompt(), naskah_suara: voiceScript() }, null, 2);
}
function download(name, text, mime) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const slug = () => (C.f.nama || 'storyboard').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'storyboard';

/* ---------- AI (opsional) ---------- */
async function isVision(name) {
  if (name in visCache) return visCache[name];
  let v = /llava|moondream|vl\b|vision|minicpm-v|gemma3/i.test(name);
  try {
    const r = await fetch(normUrl(cfg().ollamaUrl, 'http://localhost:11434') + '/api/show', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: name }), signal: AbortSignal.timeout(5000) });
    if (r.ok) { const j = await r.json(); v = Array.isArray(j.capabilities) ? j.capabilities.includes('vision') : !!(j.projector_info || (j.details && (j.details.families || []).includes('clip'))); }
  } catch { /* pakai tebakan nama */ }
  return (visCache[name] = v);
}
async function smallB64(file, max = 768) {
  const bmp = await createImageBitmap(file), k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close && bmp.close();
  return c.toDataURL('image/jpeg', 0.85).split(',')[1];
}
function aiReady() {
  if (C.engine === 'gemini') return S.geminiKey ? '' : 'Masukkan API key Google AI Studio dulu.';
  if (C.engine === 'ollama') return C.model ? '' : 'Pilih model Ollama dulu (atau unduh di Studio → Koneksi).';
  return 'Pilih mesin Ollama atau Gemini untuk memakai AI.';
}
async function callAI(system, prompt, b64, { json = true, max = 500, ac }) {
  const t = setTimeout(() => ac.abort(new Error('timeout')), 300000);
  try {
    if (C.engine === 'gemini') {
      const parts = [{ text: prompt }]; if (b64) parts.push({ inlineData: { mimeType: 'image/jpeg', data: b64 } });
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg().geminiModel)}:generateContent`, { method: 'POST', signal: ac.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': S.geminiKey },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts }], generationConfig: { maxOutputTokens: max, ...(json ? { responseMimeType: 'application/json' } : {}) } }) });
      if (!r.ok) throw await httpErr(r, 'Gemini');
      const j = await r.json(); return (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
    }
    const options = { num_ctx: Math.max(cfg().ctx || 2048, 3072), num_predict: max, temperature: 0.7 }; if (cfg().numThread > 0) options.num_thread = cfg().numThread;
    const r = await fetch(normUrl(cfg().ollamaUrl, 'http://localhost:11434') + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ac.signal,
      body: JSON.stringify({ model: C.model, stream: false, ...(json ? { format: 'json' } : {}), keep_alive: cfg().keepAlive, options, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt, ...(b64 ? { images: [b64] } : {}) }] }) });
    if (!r.ok) throw await httpErr(r, 'Ollama');
    const j = await r.json(); if (j.error) throw new Error('Ollama: ' + j.error); return (j.message && j.message.content) || '';
  } finally { clearTimeout(t); }
}
const aiErr = e => (e && e.message === 'timeout') ? 'Waktu tunggu habis (model terlalu lambat; coba model lebih kecil atau mesin template).' : friendly(e, C.engine === 'gemini' ? 'Gemini' : 'Ollama');
function parseJson(txt) {
  let j = null; try { j = JSON.parse(txt); } catch { const m = String(txt).match(/\{[\s\S]*\}/); if (m) { try { j = JSON.parse(m[0]); } catch { /* abaikan */ } } }
  return j && typeof j === 'object' ? j : null;
}
const sv = v => (typeof v === 'string' ? v.replace(/[ \t]+/g, ' ').trim() : '');
async function aiClip(i, ac) {
  const c = C.clips[i], n = C.clips.length, g = groupsFor(n)[i], budget = Math.floor(c.dur * WPS), al = alurChunks(n), sc = scriptChunks(C.clips.map(x => x.dur));
  const prompt = `Jenis konten: ${TYPES[C.type].label}. Judul/produk: ${C.f.nama || '(belum diisi)'}.
Blok kontinuitas (patuhi, jangan diubah):
${bibleBlock()}
Ini klip ${i + 1} dari ${n}, durasi ${c.dur} detik. Tahap: ${g.stages.map(s => s.t).join(' + ')}${i === 0 ? ' (pembuka)' : ''}${i === n - 1 ? ' (penutup)' : ''}.
Frame awal (harus sama dengan frame akhir klip sebelumnya): ${i === 0 ? 'bebas, buka sesuai latar' : C.clips[i - 1].akhir}
Bahan dari pengguna: ${al && al[i] ? 'alur bagian ini = ' + al[i].text : 'tidak ada alur khusus'}${sc && sc[i] ? '; naskah ucapan = ' + sc[i] : ''}.
Hook/masalah: ${C.f.masalah || '-'}. Keunggulan: ${C.f.keunggulan || C.f.menu || '-'}. Harga/promo: ${C.f.harga || '-'}. CTA: ${C.f.cta || '-'}.
Aturan: "aksi" maksimal 70 kata, tulis per rentang detik bila perlu; "kamera" maksimal 20 kata; "dialog" bahasa ${C.lang}, maksimal ${budget} kata, kosongkan bila tidak perlu; "akhir" satu kalimat posisi tokoh, kamera, dan latar di detik terakhir ${i === n - 1 ? '(penutup video)' : '(akan menjadi frame awal klip berikutnya)'}.
Jangan mengubah wajah, pakaian, warna produk, lokasi, musik, atau suara.
Balas HANYA JSON valid: {"aksi":"...","kamera":"...","dialog":"...","akhir":"..."}`;
  const txt = await callAI('Anda sutradara yang menulis prompt klip video yang berkesinambungan. Balas hanya JSON valid tanpa markdown.', prompt, null, { max: 520, ac });
  const j = parseJson(txt); if (!j) throw new Error('Jawaban AI tidak terbaca (bukan JSON). Coba lagi atau pakai mesin template.');
  const r = { aksi: sv(j.aksi || j.action), kamera: sv(j.kamera || j.camera), dialog: sv(j.dialog || j.narasi), akhir: sv(j.akhir || j.end) };
  if (!r.aksi && !r.dialog) throw new Error('Jawaban AI kosong. Coba lagi.');
  if (r.aksi) c.aksi = r.aksi; if (r.kamera) c.kamera = r.kamera; c.dialog = r.dialog; if (r.akhir) c.akhir = r.akhir;
}
const ASK = {
  produk: { tempat: 'Deskripsikan sajian makanan/minuman pada foto: jenis, warna, tekstur, wadah/kemasan, topping.', cerita: 'Deskripsikan benda pada foto: jenis, bahan, warna, ukuran relatif, ciri khas.', _: 'Deskripsikan produk pada foto: jenis, warna persis, bahan/tekstur, detail khas (kancing, saku, logo, jahitan).' },
  model: { _: 'Deskripsikan orang pada foto untuk menjaga konsistensi karakter: perkiraan usia, rambut atau hijab, pakaian, aksesori, ekspresi. Tanpa menebak identitas.' },
  latar: { _: 'Deskripsikan tempat pada foto: jenis tempat, interior/eksterior, warna dominan, pencahayaan, benda khas.' },
};
async function readPhotos() {
  const e = aiReady(); if (e) return toast(e);
  if (!C.photos.length) return toast('Unggah foto dulu.');
  if (C.engine === 'ollama' && !(await isVision(C.model))) return toast('Model ini tidak bisa melihat gambar. Pilih model visi (mis. moondream, qwen2.5vl) atau Gemini.');
  C.busy = true; C.stopped = false; drawGen();
  let fail = 0;
  for (let i = 0; i < C.photos.length && !C.stopped; i++) {
    const p = C.photos[i], ac = new AbortController(); C.ac = ac;
    C.text = `AI membaca foto ${i + 1} dari ${C.photos.length}…`; drawGen();
    try {
      const q = (ASK[p.role][C.type] || ASK[p.role]._) + ' Jawab 1–2 kalimat Bahasa Indonesia, faktual, tanpa pembuka.';
      const txt = await callAI('Anda asisten deskripsi gambar untuk prompt video. Jawab ringkas dan faktual.', q, await smallB64(p.file, C.engine === 'gemini' ? 1024 : 640), { json: false, max: 160, ac });
      if (sv(txt)) p.desc = sv(txt).slice(0, 300);
    } catch (err) { if (!C.stopped) { fail++; toast(aiErr(err)); if (fail >= 2) break; } }
    drawPhotos();
  }
  C.busy = false; C.ac = null; C.text = ''; drawGen(); drawPhotos();
  if (!fail && !C.stopped) toast('Deskripsi foto terisi. Periksa dan sunting bila perlu.');
}

/* ---------- Buat storyboard ---------- */
async function generate() {
  if (C.busy) return;
  if (!(C.f.nama || '').trim() && !(C.f.alur || '').trim()) return toast('Isi dulu nama produk / tempat / judul cerita.');
  if (C.clips.length && !confirm('Storyboard yang ada akan ditimpa, termasuk suntingan manual. Lanjutkan?')) return;
  C.total = Math.min(MAX_TOTAL, Math.max(MIN_TOTAL, Math.round(C.total) || MIN_TOTAL));
  composeBible();
  C.clips = templateClips(planDurs(C.total, C.clipLen));
  let useAI = C.engine !== 'template';
  if (useAI) { const e = aiReady(); if (e) { toast(e + ' Memakai mesin template.'); useAI = false; } }
  drawResult(); persist();
  if (!useAI) { toast('Storyboard siap. Sunting bagian yang perlu, lalu salin prompt tiap klip.'); return; }
  C.busy = true; C.stopped = false; let fail = 0, consec = 0, lastErr = '';
  for (let i = 0; i < C.clips.length && !C.stopped; i++) {
    C.text = `AI menulis klip ${i + 1} dari ${C.clips.length}…${C.engine === 'ollama' ? ' (di komputer lambat bisa 1–3 menit per klip)' : ''}`; drawGen();
    const ac = new AbortController(); C.ac = ac;
    try { await aiClip(i, ac); consec = 0; }
    catch (e) { if (C.stopped) break; fail++; consec++; lastErr = aiErr(e); if (consec >= 2) break; }
    refreshAll();
  }
  const stopped = C.stopped; C.busy = false; C.ac = null; C.stopped = false; C.text = ''; drawGen(); drawResult(); persist();
  toast(stopped ? 'Dihentikan; klip yang belum ditulis AI memakai template.' : fail ? `${fail} klip gagal ditulis AI (${lastErr}) dan memakai template.` : 'Storyboard siap. Sunting bagian yang perlu, lalu salin prompt tiap klip.');
}
async function regenClip(i) {
  if (C.busy) return;
  const t = templateClips(C.clips.map(c => c.dur))[i], c = C.clips[i]; Object.assign(c, { tahap: t.tahap, aksi: t.aksi, kamera: t.kamera, dialog: t.dialog, akhir: t.akhir }); if (i === 0) c.awal = t.awal;
  if (C.engine !== 'template') {
    const e = aiReady();
    if (e) toast(e + ' Klip dikembalikan ke template.');
    else {
      C.busy = true; C.text = `AI menulis ulang klip ${i + 1}…`; drawGen(); const ac = new AbortController(); C.ac = ac;
      try { await aiClip(i, ac); } catch (err) { toast(aiErr(err) + ' Klip memakai template.'); }
      C.busy = false; C.ac = null; C.text = ''; drawGen();
    }
  }
  drawResult(); persist();
}

/* ---------- Tampilan ---------- */
window.EF.renderKonten = function () {
  const sel = (id, opts, cur) => `<select id="${id}">${opts.map(([v, l]) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  $('#view').innerHTML = `<div class="pad kon"><div class="eyebrow">STUDIO MULTIFUNGSI UMKM</div><h1>Produk, affiliate, cerita rakyat, dan edukasi → storyboard video</h1>
  <p class="lead">Unggah foto atau tulis ide, pilih jenis konten, lalu dapatkan naskah, storyboard, voice-over, subtitle, prompt per klip, dan CTA. Template bawaan berjalan gratis tanpa API; prompt dapat dikirim ke provider video eksternal.</p>
  <div class="split">
   <div class="kcol" id="k-form">
    <div class="card"><h2>1. Jenis konten</h2><div class="typegrid" id="k-types"></div>
     <div class="row" style="margin:8px 0 0"><span class="hint">Mulai dari contoh:</span><button type="button" class="b" data-ex="produk">Produk</button><button type="button" class="b" data-ex="tempat">Makanan</button><button type="button" class="b" data-ex="fashion">Fashion</button><button type="button" class="b" data-ex="cerita">Cerita rakyat</button><button type="button" class="b" data-ex="edukasi">Edukasi UMKM</button></div></div>
    <div class="card"><h2>2. Foto</h2><p class="hint" style="margin-top:0">Foto tidak diunggah ke mana pun. Dipakai untuk pratinjau, nama berkas referensi di prompt, dan (bila AI aktif) dibaca untuk deskripsi. Unggah foto yang sama ke alat video Anda sebagai referensi.</p>
     <input id="k-file" type="file" accept="image/png,image/jpeg,image/webp" multiple hidden><div id="k-photos"></div>
     <div class="row" style="margin-top:8px"><button type="button" class="b" id="k-readph">✦ Baca foto dengan AI</button><span class="hint">Opsional. Butuh Ollama model visi atau Gemini.</span></div></div>
    <div class="card"><h2>3. Detail konten</h2><div id="k-fields"></div></div>
    <div class="card"><h2>4. Durasi &amp; pengaturan</h2>
     <div class="grid3">
      <label class="f"><span>Total durasi (detik, minimal ${MIN_TOTAL})</span><input id="k-total" type="number" min="${MIN_TOTAL}" max="${MAX_TOTAL}" step="1" value="${C.total}" list="k-presets"><datalist id="k-presets">${[12, 16, 24, 30, 48, 60, 90, 120].map(x => `<option value="${x}">`).join('')}</datalist></label>
      <label class="f"><span>Maks. durasi per klip (sesuaikan batas alat)</span>${sel('k-clip', [[4, '4 detik'], [5, '5 detik'], [6, '6 detik'], [8, '8 detik'], [10, '10 detik']], C.clipLen)}</label>
      <label class="f"><span>Rasio bingkai</span>${sel('k-ratio', [['9:16', '9:16 · TikTok / Reels'], ['16:9', '16:9 · YouTube'], ['1:1', '1:1 · Feed']], C.ratio)}</label>
      <label class="f"><span>Bahasa ucapan</span>${sel('k-lang', ['Indonesia', 'English', 'Jawa', 'Sunda'].map(x => [x, x]), C.lang)}</label>
      <label class="f"><span>Target alat</span>${sel('k-target', [['vids', 'AI video eksternal (manual)'], ['comfy', 'Ollama + generator lain (ComfyUI dll.)']], C.target)}</label>
      <label class="f"><span>Mesin penulis klip</span>${sel('k-eng', [['template', 'Template bawaan (instan, tanpa AI)'], ['ollama', window.EF.IS_APP ? 'Ollama di komputer (Wi-Fi)' : 'Ollama lokal (AI menulis tiap klip)'], ['gemini', 'Gemini online (API key)' + (window.EF.IS_APP ? ' — disarankan di HP' : '')]], C.engine)}</label>
     </div>
     <div class="hint" id="k-plan"></div>
     <div class="grid3"><label class="f" id="k-modelbox" hidden><span>Model Ollama</span><select id="k-model"></select></label><label class="f" id="k-keybox" hidden><span>API key Google AI Studio (${window.EF.KEYNOTE})</span><input id="k-gkey" type="password" autocomplete="off" spellcheck="false"></label></div>
     <label class="chk"><input type="checkbox" id="k-full"><span>Sertakan blok kontinuitas lengkap di setiap klip (disarankan untuk alat tanpa memori)</span></label>
     <label class="chk"><input type="checkbox" id="k-compact"><span>Mode ringkas (untuk batas panjang prompt)</span></label>
     <div class="row"><button type="button" class="b p" id="k-gen">✦ Buat storyboard prompt</button><button type="button" class="b d" id="k-stop" hidden>■ Berhenti</button><span id="k-gentxt" class="hint"></span></div></div>
   </div>
   <div class="kcol" id="k-out"></div>
  </div></div>`;
  $('#k-full').checked = C.full; $('#k-compact').checked = C.compact; $('#k-gkey').value = S.geminiKey || '';
  drawTypes(); drawPhotos(); drawFields(); bindForm(); drawEngine(); drawPlan(); drawResult(); drawGen();
};
function drawTypes() {
  $('#k-types').innerHTML = Object.entries(TYPES).map(([k, t]) => `<button type="button" class="type ${C.type === k ? 'on' : ''}" data-type="${k}"><strong>${esc(t.label)}</strong><span>${esc(t.desc)}</span></button>`).join('');
}
function drawPhotos() {
  const el = $('#k-photos'); if (!el) return;
  el.innerHTML = ROLES.map(r => {
    const m = ROLE_META[C.type][r], ps = C.photos.filter(p => p.role === r);
    return `<div class="pbox" data-drop="${r}"><div class="row between" style="margin:0"><strong>${esc(m[0])}</strong><span class="hint">${ps.length}/${m[1]} · ${esc(m[2])}</span></div>
     <div class="pthumbs">${ps.map(p => `<div class="pt"><img src="${p.url}" alt=""><button type="button" class="x" data-rm="${p.id}" aria-label="Hapus foto">✕</button><textarea rows="2" maxlength="300" data-pd="${p.id}" placeholder="Deskripsi singkat (opsional, bisa diisi AI)">${esc(p.desc)}</textarea></div>`).join('')}
     ${ps.length < m[1] ? `<button type="button" class="padd" data-add="${r}">＋ Foto<small>atau seret ke sini</small></button>` : ''}</div></div>`;
  }).join('');
}
function drawFields() {
  const el = $('#k-fields'); if (!el) return;
  const one = ([k, l, ph, kind]) => `<label class="f"><span>${esc(l)}</span>${kind === 'a' ? `<textarea rows="2" maxlength="900" data-fk="${k}" placeholder="${esc(ph)}">${esc(C.f[k] || '')}</textarea>` : `<input type="text" maxlength="200" data-fk="${k}" placeholder="${esc(ph)}" value="${esc(C.f[k] || '')}">`}</label>`;
  el.innerHTML = `<div class="grid3k">${FIELDS[C.type].map(one).join('')}</div><details class="adv"><summary>Atur suara, musik, gaya, dan naskah sendiri</summary><div class="grid3k">${advFor(C.type).map(one).join('')}</div></details>`;
  $$('[data-fk]', el).forEach(i => { i.oninput = () => { C.f[i.dataset.fk] = i.value; persist(); }; });
}
function drawPlan() { const el = $('#k-plan'); if (el) el.textContent = `Rencana: ${planText()}. ${C.total < MIN_TOTAL ? '' : planDurs(C.total, C.clipLen).length < STAGES[C.type].length && !(C.f.alur || '').trim() ? 'Durasi pendek: tahap alur diringkas.' : ''}`; }
function drawEngine() {
  $('#k-modelbox').hidden = C.engine !== 'ollama'; $('#k-keybox').hidden = C.engine !== 'gemini';
  if (C.engine === 'ollama') prepareModels();
}
async function prepareModels() {
  const sel = $('#k-model'); if (!sel) return;
  sel.innerHTML = '<option>Memeriksa…</option>';
  await window.EF.refreshModels(); const s2 = $('#k-model'); if (!s2) return;
  const names = S.models.map(m => m.name);
  if (!names.length) { s2.innerHTML = '<option value="">(belum ada model)</option>'; C.model = ''; return; }
  await Promise.all(names.map(isVision)); if (!$('#k-model')) return;
  if (!names.includes(C.model)) C.model = names.find(n => !visCache[n]) || (names.includes(cfg().model) ? cfg().model : names[0]);
  s2.innerHTML = names.map(n => `<option value="${esc(n)}" ${n === C.model ? 'selected' : ''}>${esc(n)}${visCache[n] ? '  (bisa lihat gambar)' : ''}</option>`).join('');
}
function drawGen() {
  const g = $('#k-gen'); if (!g) return;
  g.disabled = C.busy; $('#k-readph').disabled = C.busy; $('#k-stop').hidden = !C.busy; $('#k-gentxt').textContent = C.text;
}
function chainHtml() {
  return `<div class="chain" aria-label="Rantai klip">${C.clips.map((c, i) => `<div class="lk" style="flex:${c.dur}"><b>Klip ${i + 1}</b><span>${c.dur} dtk</span></div>${i < C.clips.length - 1 ? '<i class="ar" title="Frame akhir menjadi frame awal klip berikutnya">→</i>' : ''}`).join('')}</div><p class="hint" style="margin:4px 0 8px">Panah = frame akhir klip itu menjadi frame awal klip berikutnya.</p>`;
}
function warnings() {
  const w = [], t = C.clips.reduce((a, c) => a + c.dur, 0);
  const cur = planDurs(C.total, C.clipLen).join('+');
  if (cur !== C.clips.map(c => c.dur).join('+')) w.push('Pengaturan durasi berubah sejak storyboard dibuat. Klik <strong>Buat storyboard prompt</strong> lagi untuk menerapkannya.');
  if (C.lang !== 'Indonesia' && !(C.f.naskah || '').trim() && C.engine === 'template') w.push(`Dialog bawaan template berbahasa Indonesia. Untuk bahasa ${esc(C.lang)}, isi <em>Naskah ucapan sendiri</em> atau pakai mesin AI.`);
  if (C.clips.length > STAGES[C.type].length && !(C.f.alur || '').trim() && !(C.f.naskah || '').trim()) w.push('Durasi panjang tanpa alur atau naskah sendiri membuat klip lanjutan minim dialog. Isi <em>Alur</em> atau <em>Naskah</em> agar tiap klip punya isi.');
  if (t < MIN_TOTAL) w.push('Total durasi di bawah 12 detik.');
  return w.map(x => `<div class="note warn" style="margin:6px 0">${x}</div>`).join('');
}
function clipCard(i) {
  const c = C.clips[i];
  return `<article class="card kclip" data-i="${i}"><div class="row between" style="margin:0"><strong>Klip ${i + 1} · ${c.dur} detik${c.tahap ? ` · ${esc(c.tahap)}` : ''}</strong><span class="pill" data-wc="${i}"></span></div>
   <div class="hint" style="margin:4px 0"><b>Awal:</b> <span data-awal="${i}"></span></div>
   <textarea class="kprompt" readonly rows="14" data-kp="${i}" aria-label="Prompt klip ${i + 1}"></textarea>
   <div class="row" style="margin:6px 0 0"><button type="button" class="b p" data-k="copy" data-i="${i}">Salin prompt klip ${i + 1}</button><button type="button" class="b vids" data-k="vidsclip" data-i="${i}">🎬 Salin prompt klip</button><button type="button" class="b" data-k="regen" data-i="${i}">✦ Tulis ulang klip</button></div>
   <details class="adv"><summary>Sunting aksi, kamera, dialog, dan frame akhir</summary>
    <label class="f"><span>Aksi</span><textarea rows="4" data-ck="aksi" data-i="${i}">${esc(c.aksi)}</textarea></label>
    <div class="two"><label class="f"><span>Kamera</span><textarea rows="2" data-ck="kamera" data-i="${i}">${esc(c.kamera)}</textarea></label>
    <label class="f"><span>Dialog / narasi</span><textarea rows="2" data-ck="dialog" data-i="${i}">${esc(c.dialog)}</textarea></label></div>
    <label class="f"><span>Frame akhir (otomatis menjadi awal klip berikutnya)</span><textarea rows="2" data-ck="akhir" data-i="${i}">${esc(c.akhir)}</textarea></label></details></article>`;
}
function drawResult() {
  const el = $('#k-out'); if (!el) return;
  if (!C.clips.length) {
    el.innerHTML = `<div class="card kempty"><h2>Hasil muncul di sini</h2><p>Setelah Anda menekan <strong>Buat storyboard prompt</strong>, Anda mendapat:</p>
     <ul><li>Satu blok kontinuitas (karakter, produk, latar, gaya, musik, suara) yang disalin identik ke setiap klip.</li><li>Prompt per klip dengan aksi per detik, kamera, dialog yang muat di durasi, dan frame akhir yang menyambung ke klip berikutnya.</li><li>Prompt musik satu trek penuh dan naskah suara berpenanda waktu.</li><li>Unduhan .txt dan .json.</li></ul>
     <p class="hint">Tidak ada foto atau teks yang dikirim ke server mana pun, kecuali Anda memilih mesin Gemini.</p></div>`;
    return;
  }
  const t = C.clips.reduce((a, c) => a + c.dur, 0);
  el.innerHTML = `<div class="card"><div class="row between" style="margin:0"><h2 style="margin:0">${esc(C.f.nama || 'Storyboard')}</h2><span class="hint">${C.clips.length} klip · ${t} detik · ${C.ratio}</span></div>${chainHtml()}
   <div class="vidsbox"><div><strong>Storyboard &amp; prompt sudah jadi</strong><span class="hint">Salin prompt untuk ditempel pada provider video pilihan.</span></div><button type="button" class="b vids" data-k="vids">🎬 Salin semua prompt</button></div>
   <div class="row"><button type="button" class="b p" data-k="copyall">Salin semua prompt</button><button type="button" class="b" data-k="dltxt">Unduh .txt</button><button type="button" class="b" data-k="dljson">Unduh .json</button></div><div id="k-warn">${warnings()}</div></div>
   <details class="card" open><summary><strong>Blok kontinuitas</strong> <span class="hint">· disalin identik ke semua klip; sunting di sini bila perlu</span></summary>
    ${BK().map(([k, l]) => `<label class="f"><span>${esc(l)}</span><textarea rows="2" data-bk="${k}">${esc(C.bible[k] || '')}</textarea></label>`).join('')}</details>
   ${C.clips.map((_, i) => clipCard(i)).join('')}
   <div class="card"><h3>Musik: satu trek penuh</h3><textarea class="kprompt" readonly rows="5" id="k-music"></textarea><div class="row" style="margin:6px 0 0"><button type="button" class="b" data-k="copymusic">Salin prompt musik</button></div></div>
   <div class="card"><h3>Naskah suara berpenanda waktu</h3><textarea class="kprompt" readonly rows="${Math.min(12, C.clips.length + 2)}" id="k-voice"></textarea><div class="row" style="margin:6px 0 0"><button type="button" class="b" data-k="copyvoice">Salin naskah suara</button></div></div>
   <details class="card"><summary><strong>Cara memakai provider video</strong></summary><ol class="steps"><li>Salin prompt klip dan tempel pada provider video yang Anda gunakan.</li><li>Unggah foto referensi jika diperlukan.</li><li>Untuk klip berikutnya, gunakan frame terakhir klip sebelumnya sebagai gambar awal agar kontinuitas terjaga.</li><li>Gabungkan klip berurutan di editor video.</li></ol></details>`;
  bindResult(); refreshAll();
}
function refreshAll() {
  $$('[data-kp]').forEach(t => { t.value = buildPrompt(+t.dataset.kp); });
  $$('[data-awal]').forEach(s => { s.textContent = awalText(+s.dataset.awal); });
  $$('[data-wc]').forEach(p => { const c = C.clips[+p.dataset.wc]; if (!c) return; const w = wc(c.dialog), b = Math.floor(c.dur * WPS); p.textContent = `dialog ${w}/${b} kata`; p.className = 'pill ' + (w > b ? 'bad' : 'ok'); p.title = w > b ? 'Terlalu panjang untuk durasi klip; persingkat agar tidak terpotong.' : 'Muat dalam durasi klip.'; });
  const m = $('#k-music'); if (m && C.clips.length) m.value = musicPrompt();
  const v = $('#k-voice'); if (v && C.clips.length) v.value = voiceScript();
  const w = $('#k-warn'); if (w) w.innerHTML = warnings();
}
function bindResult() {
  const el = $('#k-out');
  $$('[data-ck]', el).forEach(t => { t.oninput = () => { const c = C.clips[+t.dataset.i]; if (c) { c[t.dataset.ck] = t.value; refreshAll(); persist(); } }; });
  $$('[data-bk]', el).forEach(t => { t.oninput = () => { C.bible[t.dataset.bk] = t.value; C.bEdit[t.dataset.bk] = true; refreshAll(); persist(); }; });
}

/* ---------- Event ---------- */
let pendingRole = 'produk';
function addPhotos(role, files) {
  const m = ROLE_META[C.type][role], imgs = files.filter(f => /^image\//.test(f.type) || /\.(png|jpe?g|webp)$/i.test(f.name));
  if (imgs.length !== files.length) toast('Hanya foto PNG, JPG, atau WEBP.');
  for (const f of imgs) {
    if (C.photos.filter(p => p.role === role).length >= m[1]) { toast(`Maksimal ${m[1]} foto untuk kolom ini.`); break; }
    if (f.size > 15 * 1024 * 1024) { toast(`${f.name} melebihi 15 MB.`); continue; }
    C.photos.push({ id: uid(), role, file: f, url: URL.createObjectURL(f), desc: '' });
  }
  drawPhotos();
}
function applyExample(k) {
  const ex = EXAMPLES[k]; if (!ex) return;
  if ((Object.values(C.f).some(v => String(v || '').trim()) || C.clips.length) && !confirm('Isian dan storyboard saat ini akan diganti contoh. Lanjutkan?')) return;
  C.type = ex.type; C.f = { ...ex.f }; C.total = ex.total; C.ratio = ex.ratio; C.bible = {}; C.bEdit = {}; C.clips = [];
  $('#k-total').value = C.total; $('#k-ratio').value = C.ratio; drawTypes(); drawPhotos(); drawFields(); drawPlan(); drawResult(); persist();
  toast('Contoh dimuat. Unggah foto Anda, ganti isiannya, lalu buat storyboard.');
}
function bindForm() {
  const form = $('#k-form');
  form.addEventListener('click', e => {
    const t = e.target.closest('[data-type],[data-ex],[data-add],[data-rm]'); if (!t) return;
    const d = t.dataset;
    if (d.type) { if (d.type === C.type) return; C.type = d.type; C.bible = {}; C.bEdit = {}; drawTypes(); drawPhotos(); drawFields(); drawPlan(); persist(); toast('Jenis konten diganti. Blok kontinuitas akan disusun ulang saat storyboard dibuat.'); }
    else if (d.ex) applyExample(d.ex);
    else if (d.add) { pendingRole = d.add; $('#k-file').click(); }
    else if (d.rm) { const i = C.photos.findIndex(p => p.id === d.rm); if (i >= 0) { URL.revokeObjectURL(C.photos[i].url); C.photos.splice(i, 1); drawPhotos(); } }
  });
  form.addEventListener('input', e => { const t = e.target; if (t.dataset && t.dataset.pd) { const p = C.photos.find(x => x.id === t.dataset.pd); if (p) p.desc = t.value; } });
  $('#k-file').onchange = e => { addPhotos(pendingRole, [...e.target.files]); e.target.value = ''; };
  const ph = $('#k-photos');
  ['dragenter', 'dragover'].forEach(ev => ph.addEventListener(ev, e => { const b = e.target.closest('[data-drop]'); if (b) { e.preventDefault(); b.classList.add('over'); } }));
  ['dragleave', 'drop'].forEach(ev => ph.addEventListener(ev, e => { const b = e.target.closest('[data-drop]'); if (b) { e.preventDefault(); b.classList.remove('over'); if (ev === 'drop') addPhotos(b.dataset.drop, [...e.dataTransfer.files]); } }));
  $('#k-total').onchange = e => { let v = Math.round(+e.target.value) || MIN_TOTAL; if (v < MIN_TOTAL) { v = MIN_TOTAL; toast(`Durasi minimal ${MIN_TOTAL} detik.`); } if (v > MAX_TOTAL) v = MAX_TOTAL; C.total = v; e.target.value = v; drawPlan(); const w = $('#k-warn'); if (w) w.innerHTML = warnings(); persist(); };
  $('#k-clip').onchange = e => { C.clipLen = +e.target.value; drawPlan(); const w = $('#k-warn'); if (w) w.innerHTML = warnings(); persist(); };
  $('#k-ratio').onchange = e => { C.ratio = e.target.value; persist(); const w = $('#k-warn'); if (w) w.innerHTML = warnings(); };
  $('#k-lang').onchange = e => { C.lang = e.target.value; persist(); const w = $('#k-warn'); if (w) w.innerHTML = warnings(); };
  $('#k-target').onchange = e => { C.target = e.target.value; refreshAll(); persist(); };
  $('#k-eng').onchange = e => { C.engine = e.target.value; drawEngine(); persist(); };
  $('#k-model').onchange = e => { C.model = e.target.value; persist(); };
  $('#k-gkey').oninput = e => { S.geminiKey = e.target.value.trim(); };
  $('#k-full').onchange = e => { C.full = e.target.checked; refreshAll(); persist(); };
  $('#k-compact').onchange = e => { C.compact = e.target.checked; refreshAll(); persist(); };
  $('#k-gen').onclick = generate;
  $('#k-readph').onclick = readPhotos;
  $('#k-stop').onclick = () => { C.stopped = true; C.ac && C.ac.abort(); };
  $('#k-out').addEventListener('click', e => {
    const t = e.target.closest('[data-k]'); if (!t) return; const k = t.dataset.k, i = +t.dataset.i;
    if (k === 'copy') window.EF.copy(buildPrompt(i));
    else if (k === 'vids') window.EF.copy(exportTxt());
    else if (k === 'vidsclip') window.EF.copy(buildPrompt(i));
    else if (k === 'regen') regenClip(i);
    else if (k === 'copyall') window.EF.copy(exportTxt());
    else if (k === 'dltxt') download(`storyboard-${slug()}.txt`, exportTxt(), 'text/plain;charset=utf-8');
    else if (k === 'dljson') download(`storyboard-${slug()}.json`, exportJson(), 'application/json');
    else if (k === 'copymusic') window.EF.copy(musicPrompt());
    else if (k === 'copyvoice') window.EF.copy(voiceScript());
  });
}
})();
