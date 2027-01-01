/**
 * ESBV Daily Scheduler
 * --------------------
 * Menjalankan perintah konten + (opsional) upload setiap hari.
 * Butuh: bridge server (server.mjs) sudah jalan di :3921
 *        ATAU mode --standalone akan start browser sendiri.
 *
 * Contoh:
 *   node schedule.mjs --command "buatkan 3 konten cerita rakyat judul lutung kasarung" --platform youtube
 *   node schedule.mjs --config jobs.json
 *
 * jobs.json:
 * [
 *   {
 *     "command": "buatkan 3 konten edukasi tips UMKM",
 *     "platform": "youtube",
 *     "title": "Tips UMKM hari ini",
 *     "time": "09:00",
 *     "bridgeTarget": "gemini"
 *   }
 * ]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BRIDGE = process.env.BRIDGE_URL || 'http://127.0.0.1:3921';

function parseArgs(argv) {
  const out = { command: '', platform: 'youtube', title: '', description: '', filePath: '', config: '', once: false, daemon: true };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--command') out.command = argv[++i] || '';
    else if (a === '--platform') out.platform = argv[++i] || 'youtube';
    else if (a === '--title') out.title = argv[++i] || '';
    else if (a === '--description') out.description = argv[++i] || '';
    else if (a === '--file') out.filePath = argv[++i] || '';
    else if (a === '--config') out.config = argv[++i] || '';
    else if (a === '--once') out.once = true;
    else if (a === '--time') out.time = argv[++i] || '09:00';
  }
  return out;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function bridgeHealth() {
  try {
    const r = await fetch(BRIDGE + '/health', { signal: AbortSignal.timeout(2000) });
    return r.ok;
  } catch { return false; }
}

async function bridgeChat({ target = 'gemini', prompt }) {
  const r = await fetch(BRIDGE + '/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      target,
      messages: [
        { role: 'system', content: 'Kamu pembuat konten profesional. Jawab lengkap dalam bahasa Indonesia.' },
        { role: 'user', content: prompt },
      ],
    }),
  });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || 'chat gagal');
  return j.text;
}

async function bridgeUpload({ platform, title, description, filePath }) {
  const r = await fetch(BRIDGE + '/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ platform, title, description, filePath }),
  });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || 'upload gagal');
  return j;
}

function buildPrompt(command) {
  return `Perintah konten harian:\n${command}\n\nBuat paket siap posting:\n1) Judul pendek untuk YouTube Shorts / TikTok\n2) Caption lengkap + hashtag\n3) Naskah VO 30–45 detik\n4) Prompt video singkat untuk AI video\n\nFormat:\nJUDUL: ...\nCAPTION: ...\nNASKAH: ...\nPROMPT_VIDEO: ...`;
}

function parsePackage(text) {
  const judul = (text.match(/JUDUL:\s*(.+)/i) || [])[1]?.trim() || 'Konten harian ESBV';
  const caption = (text.match(/CAPTION:\s*([\s\S]*?)(?=\nNASKAH:|\nPROMPT_VIDEO:|$)/i) || [])[1]?.trim() || text.slice(0, 500);
  return { title: judul.slice(0, 100), description: caption.slice(0, 4800) };
}

async function runJob(job) {
  const ts = new Date().toISOString();
  console.log(`[${ts}] JOB start:`, job.command?.slice(0, 80));
  if (!(await bridgeHealth())) {
    throw new Error('Bridge tidak aktif di ' + BRIDGE + ' — jalankan: cd bridge && npm start');
  }
  const target = job.bridgeTarget || 'gemini';
  const raw = await bridgeChat({ target, prompt: buildPrompt(job.command) });
  const { title, description } = parsePackage(raw);
  const finalTitle = job.title || title;
  const finalDesc = job.description || description;

  // simpan hasil hari ini
  const outDir = path.join(__dirname, 'daily-out');
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10);
  fs.writeFileSync(path.join(outDir, `${stamp}.md`), raw, 'utf8');
  console.log(`[${ts}] konten disimpan daily-out/${stamp}.md`);

  if (job.platform && job.platform !== 'none') {
    const up = await bridgeUpload({
      platform: job.platform,
      title: finalTitle,
      description: finalDesc,
      filePath: job.filePath || undefined,
    });
    console.log(`[${ts}] upload:`, up.status, up.note || '');
  } else {
    console.log(`[${ts}] skip upload (platform=none)`);
  }
  console.log(`[${ts}] JOB done`);
}

function msUntilNext(hhmm = '09:00') {
  const [h, m] = hhmm.split(':').map(Number);
  const now = new Date();
  const next = new Date(now);
  next.setHours(h || 9, m || 0, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  return next - now;
}

async function main() {
  const args = parseArgs(process.argv);
  let jobs = [];

  if (args.config) {
    const confPath = path.isAbsolute(args.config) ? args.config : path.join(process.cwd(), args.config);
    jobs = JSON.parse(fs.readFileSync(confPath, 'utf8'));
  } else if (args.command) {
    jobs = [{
      command: args.command,
      platform: args.platform,
      title: args.title,
      description: args.description,
      filePath: args.filePath,
      time: args.time || '09:00',
      bridgeTarget: 'gemini',
    }];
  } else {
    // default config file
    const def = path.join(__dirname, 'jobs.json');
    if (fs.existsSync(def)) {
      jobs = JSON.parse(fs.readFileSync(def, 'utf8'));
    } else {
      console.log(`Usage:
  node schedule.mjs --command "buatkan 3 konten ..." --platform youtube --time 09:00
  node schedule.mjs --config jobs.json
  node schedule.mjs --once --command "..." 

Buat jobs.json di folder bridge untuk jadwal harian.`);
      process.exit(1);
    }
  }

  if (args.once) {
    for (const job of jobs) await runJob(job);
    return;
  }

  console.log('ESBV Daily Scheduler aktif');
  console.log('Bridge:', BRIDGE);
  console.log('Jobs:', jobs.length);

  // loop: tiap job punya jam sendiri
  for (;;) {
    let sleepMs = 60 * 1000; // cek tiap menit
    const now = new Date();
    const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    for (const job of jobs) {
      const t = job.time || '09:00';
      if (t === hm) {
        const flag = path.join(__dirname, 'daily-out', `.ran-${t.replace(':', '')}-${now.toISOString().slice(0, 10)}`);
        if (!fs.existsSync(flag)) {
          try {
            await runJob(job);
            fs.mkdirSync(path.dirname(flag), { recursive: true });
            fs.writeFileSync(flag, 'ok');
          } catch (e) {
            console.error('JOB error:', e.message);
          }
        }
      }
      const until = msUntilNext(t);
      if (until < sleepMs) sleepMs = Math.min(sleepMs, Math.max(5000, until));
    }
    await sleep(Math.min(sleepMs, 30000));
  }
}

main().catch(e => { console.error(e); process.exit(1); });
