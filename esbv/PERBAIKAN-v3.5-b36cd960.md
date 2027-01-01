# v3.6 — perbaikan job video b10f8de3 + Kling & Runway

Pasang: tutup bridge, timpa folder ESBV. SIMPAN bridge/.profile, bridge/video-jobs, bridge/node_modules.
Jalankan bridge/START.bat.

Job yang "needs_attention" dilanjutkan otomatis saat bridge dinyalakan. Jika sudah DIHENTIKAN
(satu putaran tanpa hasil), lanjutkan dari PowerShell:

    Invoke-RestMethod -Method Post http://127.0.0.1:3921/video/retry -Body '{"id":"b10f8de3"}'

Batas diam 2 menit dapat diubah dengan variabel lingkungan ESBV_IDLE_MS (milidetik).
