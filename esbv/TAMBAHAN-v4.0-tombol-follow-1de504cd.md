# v4.0 — Tombol Follow untuk Claude

Sebelumnya Claude hanya bisa menjalankan antrean follow (cari → setujui → follow, dan harus `ESBV_ALLOW_FOLLOW=1` + konfirmasi). Kini ada **tombol follow langsung**, jadi Claude bisa mengerjakan semuanya untuk kamu.

## Tool MCP baru
- `follow_account` — follow SATU akun sekarang (platform + handle/url). Contoh: instagram, `@efast_buildingsystem`.
- `follow_accounts` — follow BANYAK akun: langsung disetujui + diantre di latar belakang (jeda acak, batas harian).
- `growth_follow` — antrean akun berstatus approved (tetap ada). Tidak lagi wajib `user_confirmed`.

Follow kini **aktif bawaan**. Matikan dengan env `ESBV_ALLOW_FOLLOW=0` di config MCP.

## Endpoint bridge
- `POST /growth/follow/now` `{platform, handle|url, dryRun?, force?}`
- `POST /growth/follow/accounts` `{accounts:[{platform, handle|url}], dryRun?}`

Halaman `growth.html` bagian 3 punya baris **Follow langsung** (tombol "▶ Follow sekarang").

## Hasil yang bisa muncul
`followed`, `already`, `unverified`, `no_button`, `blocked`, `login_required`, `failed`, dan penundaan pengaman:
`paused` (dijeda 24 jam setelah captcha), `outside_hours`, `daily_cap`, `too_soon` (ada `retryAfterSec`), `skipped_own`.

## Pengaman yang tetap ada
Tidak dihapus karena melindungi akunmu, dan semuanya bisa kamu atur di halaman Growth → Pengaturan pengaman:
batas harian, jeda minimum antar-follow (`too_soon`), jam aktif, jeda 24 jam saat captcha. `force=true` melewati jam aktif, batas harian biasa, jeda, dan jeda 24 jam. Batas keras per platform (IG 60/hari) tetap tidak bisa dilewati.

## Pasang
1. Tutup bridge. Timpa folder ESBV dengan isi zip ini (hanya file yang berubah; `.profile` aman).
2. Jalankan `PASANG-MCP.bat` lagi (menambah `ESBV_ALLOW_FOLLOW=1`), lalu Quit dan buka ulang Claude Desktop.
3. Jalankan `bridge/START.bat`.
4. Di Claude: "uji coba follow instagram @efast_buildingsystem" (dryRun), lalu "follow sekarang".

## Batas yang jujur
Selector tombol Follow belum diuji ke situs asli (hanya driver tiruan). Jika hasilnya `no_button`, edit `FOLLOW_CFG` di `bridge/growth.mjs`. Pengaman platform tetap bisa membatasi akun.

Tes: `cd bridge && npm test` (growth dan failover lulus).
