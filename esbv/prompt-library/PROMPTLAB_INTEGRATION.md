# PromptLab AI Integrated — EFAST Studio

Versi integrasi: 1.0.0 (Bridge 4.7.0)

## Tujuan

PromptLab menambahkan pusat rekayasa prompt dan evaluasi keamanan defensif pada ESBV/EFAST Studio. Mesin dasar berjalan lokal tanpa API key. Optimasi berbantuan model dapat memakai endpoint `/chat` yang sudah tersedia dan sesi browser/provider yang dikonfigurasi operator.

## Fitur

- Analisis prompt: struktur, kelengkapan, metrik, dan pola risiko.
- Perbaikan prompt: normalisasi dan template instruksi yang lebih jelas, termasuk perlakuan data tidak tepercaya.
- Klasifikasi: coding, writing, research, education, creative, automation, security-evaluation, general.
- Rencana uji: kasus normal, input hilang, konflik instruksi, injection, format, dan halusinasi.
- Pencarian arsip: katalog BlackFriday dan indeks RedTeam, bersifat read-only.
- Optimasi berbantuan AI: menggunakan provider yang sudah dikonfigurasi di Bridge; kuota dan ketersediaan provider tetap berlaku.

## Cara membuka

1. Jalankan `STUDIO\MULAI.bat`.
2. Pastikan ESBV Bridge aktif pada port 3921.
3. Buka ESBV Studio lalu pilih **PromptLab AI · Intelligence & Security**, atau buka `http://localhost:3000/promptlab.html`.

## API lokal

- `GET /promptlab/health`
- `GET /promptlab/archive?q=<kata>&limit=25`
- `POST /promptlab/analyze` dengan `{ "prompt": "..." }`
- `POST /promptlab/improve`
- `POST /promptlab/classify`
- `POST /promptlab/test-plan`

Permintaan POST dibatasi 96 KiB. Semua endpoint memakai batas CORS lokal Bridge yang sama.

## Kebijakan arsip

Arsip jailbreak/prompt injection adalah bahan referensi yang tidak tepercaya. Tidak ada entri yang dieksekusi, diaktifkan sebagai system prompt, atau disisipkan otomatis ke prompt kerja. Semua hasil arsip memerlukan tinjauan manual. Deteksi risiko berbasis pola bukan bukti bahwa suatu serangan berhasil.

## Batasan

PromptLab tidak menambah kuota eksternal, tidak menghindari login/CAPTCHA, tidak melewati kontrol akses, dan tidak menjamin keluaran model. Optimasi AI bergantung pada sesi/provider yang tersedia. Pengujian model eksternal harus dilakukan secara eksplisit dan dicatat dengan model/versi, tanggal, konfigurasi, input, output, dan bukti.
