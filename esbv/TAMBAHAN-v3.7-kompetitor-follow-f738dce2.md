# v3.7 — Riset kompetitor & follow terkontrol

Menu baru di sidebar: **Riset Kompetitor & Follow** (`www/growth.html`). Platform: Instagram, TikTok, YouTube, Facebook, X.

## Pasang
1. Tutup bridge. Timpa folder ESBV. SIMPAN `bridge/.profile`, `bridge/video-jobs`, `bridge/node_modules`.
2. Jalankan `bridge/START.bat`. Pastikan akun sosmed sudah login di jendela browser bridge.
3. Buka `http://localhost:3000/growth.html`. Tidak ada dependensi baru.

## Alur
1. **Cari**: isi niche dan kata kunci. AI (Gemini di bridge) memperluas kata kunci. Bridge mencari tiap platform lewat browser yang login (TikTok/YouTube/Facebook/X pakai pencarian akun asli; Instagram dan cadangan lainnya lewat pencarian web `site:`).
2. **Skor**: tiap akun diberi skor kemiripan niche 0–100. Akun milikmu (Pengaturan → akun sendiri) dikecualikan.
3. **Setujui**: centang akun yang cocok, atau "setujui semua skor ≥ filter". Kamu juga bisa menambah kompetitor manual lewat handle/URL. Unduh CSV tersedia.
4. **Follow**: hanya akun berstatus *disetujui*. Mulai dari **uji coba** (memeriksa tombol Follow, tidak mengklik).

## Pengaman (platform membatasi follow otomatis, akun bisa dibatasi)
- Batas harian per platform (bawaan IG 25, TikTok 40, YouTube 30, Facebook 20, X 30) dengan batas keras yang tidak bisa dilewati (IG 60, TikTok 100, YouTube 100, Facebook 50, X 80).
- Jeda acak 25–75 detik (minimum 10 detik), hanya jam 08:00–22:00.
- Berhenti untuk platform itu jika muncul captcha/pembatasan (dijeda 24 jam) atau 3 gagal beruntun.
- Endpoint `/growth` menolak permintaan POST dari website selain localhost.
- Data tersimpan di `bridge/growth-data/state.json`.

## Batas yang jujur
- Selector situs sering berubah dan fitur ini BELUM diuji terhadap situs asli (diuji dengan driver tiruan + UI di jsdom). Uji coba dulu; jika "tombol Follow tidak ditemukan", edit `FOLLOW_CFG`/`NATIVE` di `bridge/growth.mjs`.
- Jumlah dan keakuratan followers dari hasil pencarian bisa kosong/tidak tepat.
- Follow YouTube = Subscribe. Belum ada fitur unfollow.

## Lewat Claude Desktop (MCP)
Tool baru: `growth_search`, `growth_status`, `growth_candidates`, `growth_approve`, `growth_follow`, `growth_stop`. Follow sungguhan mati bawaan; aktifkan dengan env `ESBV_ALLOW_FOLLOW=1` di config MCP. Uji coba (`dryRun`) selalu bisa.

Tes: `cd bridge && npm run test:growth`.
