# Jadwal harian ESBV

## Syarat
Bridge harus jalan:
```bash
cd bridge && npm start
```

## Jalankan scheduler
```bash
# sekali jalan sekarang
node schedule.mjs --once --command "buatkan 3 konten edukasi UMKM" --platform youtube

# daemon harian (baca jobs.json)
node schedule.mjs

# custom
node schedule.mjs --command "buatkan 5 konten ..." --platform tiktok --time 08:30
```

## jobs.json
Edit `bridge/jobs.json` — isi command, platform (youtube|tiktok|instagram|none), time (HH:MM).

## Windows Task Scheduler
1. Buka Task Scheduler → Create Basic Task
2. Daily, pilih jam
3. Action: Start a program
   - Program: `node`
   - Arguments: `schedule.mjs --once --config jobs.json`
   - Start in: path ke folder `bridge`

## Linux/macOS cron
```bash
# setiap hari jam 09:00
0 9 * * * cd /path/ke/bridge && /usr/bin/node schedule.mjs --once --config jobs.json >> daily.log 2>&1
```

Pastikan juga bridge `npm start` sudah berjalan di background (pm2 / service).
