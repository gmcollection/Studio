// STUDIO Dashboard - satu pintu untuk Video Panjang (Python) dan ESBV (Node).
// Tanpa dependensi (Node 18+). Hanya melayani 127.0.0.1.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const PUB = path.join(HERE, 'public');
const VP = path.join(ROOT, 'video-panjang');
const ESBV = path.join(ROOT, 'esbv');
const PORT = Number(process.env.DASH_PORT || 3800);
const BRIDGE_PORT = Number(process.env.BRIDGE_PORT || 3921);
const WEB_PORT = Number(process.env.ESBV_PORT || 3000);
const WIN = process.platform === 'win32';
const PY = process.env.STUDIO_PYTHON || (WIN ? 'python' : 'python3');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.mp4': 'video/mp4', '.mp3': 'audio/mpeg', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json' };

// ------------------------------------------------------------------ util
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
const readBody = async (req) => { let b = ''; for await (const c of req) { b += c; if (b.length > 2e6) throw new Error('terlalu besar'); } return b; };
const readJson = async (req) => { const b = await readBody(req); try { return JSON.parse(b || '{}'); } catch { throw new Error('JSON tidak valid'); } };
const readJsonFile = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const safeName = (n) => typeof n === 'string' && /^[\w\-. ]+$/.test(n) && !n.startsWith('.') && !n.includes('..');

async function fetchJson(url, opt = {}, ms = 1500) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
  try { const r = await fetch(url, { ...opt, signal: ac.signal }); return { ok: r.ok, status: r.status, data: await r.json().catch(() => null) }; }
  catch { return { ok: false, status: 0, data: null }; } finally { clearTimeout(t); }
}
async function portUp(port, p = '/') {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 1200);
  try { await fetch(`http://127.0.0.1:${port}${p}`, { signal: ac.signal }); return true; } catch { return false; } finally { clearTimeout(t); }
}

// ------------------------------------------------------------------ alat sistem (di-cache)
let toolCache = { at: 0, v: null };
function tools() {
  if (toolCache.v && Date.now() - toolCache.at < 30000) return toolCache.v;
  const has = (cmd, args = ['--version']) => { try { const r = spawnSync(cmd, args, { encoding: 'utf8', shell: WIN, timeout: 4000 }); return r.status === 0 ? String(r.stdout || r.stderr).split('\n')[0].trim().slice(0, 60) : null; } catch { return null; } };
  const v = {
    node: process.version,
    python: has(PY),
    ffmpeg: has('ffmpeg', ['-version']),
    npm: has('npm'),
    bridgeDeps: fs.existsSync(path.join(ESBV, 'bridge', 'node_modules')),
    vpReady: fs.existsSync(path.join(VP, '.siap')),
    loginAI: fs.existsSync(path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'LongVideoFactory')),
  };
  toolCache = { at: Date.now(), v };
  return v;
}

// ------------------------------------------------------------------ job runner (proses anak + log + SSE)
const jobs = new Map();
let seq = 0;
const MAXLOG = 4000;

function addLog(j, text, stream = 'out') {
  for (const line of String(text).replace(/\r/g, '').split('\n')) {
    if (line === '' ) continue;
    const e = { t: Date.now(), s: stream, l: line };
    j.log.push(e); if (j.log.length > MAXLOG) j.log.shift();
    for (const sub of j.subs) sub.write(`data: ${JSON.stringify(e)}\n\n`);
  }
}
function pubJob(j, withLog = false) {
  const o = { id: j.id, kind: j.kind, title: j.title, cmd: j.cmd, status: j.status, start: j.start, end: j.end || null, code: j.code ?? null, service: j.service || null, project: j.project || null, lines: j.log.length };
  if (withLog) o.log = j.log.slice(-600);
  return o;
}
function startJob({ kind, title, cmd, args = [], cwd, env = {}, shell = false, service = null, project = null }) {
  const id = String(++seq).padStart(3, '0');
  const j = { id, kind, title, cmd: [cmd, ...args].join(' '), status: 'running', start: Date.now(), log: [], subs: new Set(), service, project };
  const child = spawn(cmd, args, { cwd, shell, windowsHide: true, detached: !WIN, env: { ...process.env, PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', FORCE_COLOR: '0', ...env } });
  j.child = child;
  addLog(j, `$ ${j.cmd}   (${cwd})`, 'sys');
  child.stdout.on('data', (d) => addLog(j, d.toString('utf8')));
  child.stderr.on('data', (d) => addLog(j, d.toString('utf8'), 'err'));
  child.on('error', (e) => { addLog(j, `Gagal menjalankan: ${e.message}`, 'err'); finish(j, -1); });
  child.on('close', (code) => finish(j, code));
  jobs.set(id, j);
  return j;
}
function finish(j, code) {
  if (j.status !== 'running') return;
  j.code = code; j.end = Date.now();
  j.status = j.stopping ? 'stopped' : code === 0 ? 'done' : 'failed';
  addLog(j, `--- selesai (${j.status}, kode ${code})`, 'sys');
  for (const s of j.subs) { s.write(`event: end\ndata: ${JSON.stringify(pubJob(j))}\n\n`); }
}
function stopJob(j) {
  if (j.status !== 'running') return;
  j.stopping = true;
  const pid = j.child.pid;
  try {
    if (WIN) spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
    else { try { process.kill(-pid, 'SIGTERM'); } catch { j.child.kill('SIGTERM'); } setTimeout(() => { if (j.status === 'running') try { process.kill(-pid, 'SIGKILL'); } catch { /* sudah mati */ } }, 4000); }
  } catch (e) { addLog(j, 'Gagal menghentikan: ' + e.message, 'err'); }
}
const runningJob = (pred) => [...jobs.values()].find((j) => j.status === 'running' && pred(j));

// ------------------------------------------------------------------ Video Panjang
function readCfg() {
  const f = path.join(VP, 'config.yaml'); let t = '';
  try { t = fs.readFileSync(f, 'utf8'); } catch { return {}; }
  const top = (k) => { const m = t.match(new RegExp('^' + k + ':\\s*([^#\\n]*)', 'm')); return m ? m[1].trim().replace(/^["']|["']$/g, '') : ''; };
  return { mode: top('mode'), default_menit: Number(top('default_menit')) || 5, setelah_selesai: Number(top('setelah_selesai')) || 2, periksa_naskah: top('periksa_naskah') === 'true',
    channel_name: top('channel_name'), projects_dir: top('projects_dir') || 'projects' };
}
const EDITABLE = { mode: (v) => ['vids', 'lokal'].includes(v) ? v : null, default_menit: (v) => (Number.isInteger(+v) && +v >= 1 && +v <= 120) ? String(+v) : null,
  setelah_selesai: (v) => ['1', '2', '3'].includes(String(v)) ? String(v) : null, periksa_naskah: (v) => (v === true || v === 'true') ? 'true' : 'false' };
function writeCfg(patch) {
  const f = path.join(VP, 'config.yaml'); let t = fs.readFileSync(f, 'utf8'); const done = [];
  for (const [k, v] of Object.entries(patch)) {
    if (!EDITABLE[k]) continue; const val = EDITABLE[k](v); if (val === null) throw new Error('Nilai tidak valid untuk ' + k);
    const re = new RegExp('^(' + k + ':\\s*)([^#\\n]*?)(\\s*)(#.*)?$', 'm');
    if (!re.test(t)) throw new Error(k + ' tidak ditemukan di config.yaml');
    t = t.replace(re, (_m, a, b, pad, c) => a + val + (c ? ' '.repeat(Math.max(1, (b.length + pad.length) - val.length)) + c : '')); done.push(k);
  }
  fs.writeFileSync(f, t); return done;
}
function projectsDir() { const d = readCfg().projects_dir || 'projects'; return path.resolve(VP, d); }
function projStatus(d) {
  const done = d.done || [], sc = d.scenes || [], v = d.vids || {};
  const klip = (v.klip || []).length;
  const siap = new Set((v.suara || []).filter((x) => (v.gambar || []).includes(x))).size;
  const steps = [
    { k: 'rencana', label: 'Naskah', ok: done.includes('rencana') || sc.length > 0 },
    { k: 'vids', label: 'Vids', ok: done.includes('vids') || done.includes('video'), part: klip ? siap / klip : 0 },
    { k: 'metadata', label: 'Metadata', ok: done.includes('metadata') },
    { k: 'unggah_youtube', label: 'YouTube', ok: done.includes('unggah_youtube') },
  ];
  let label = 'baru dimulai', pct = 0;
  if (steps[3].ok) { label = 'selesai + diunggah'; pct = 100; }
  else if (steps[2].ok) { label = 'video jadi'; pct = 85; }
  else if (steps[1].ok) { label = 'tinggal metadata'; pct = 70; }
  else if (klip && siap) { label = `Vids ${siap}/${klip} klip`; pct = 20 + Math.round(50 * siap / klip); }
  else if (sc.length) { label = `naskah siap (${sc.length} scene)`; pct = 15; }
  return { steps, label, pct };
}
function listProjects() {
  const base = projectsDir(); const out = [];
  let names = []; try { names = fs.readdirSync(base); } catch { return out; }
  for (const n of names) {
    if (n.startsWith('_')) continue;
    const f = path.join(base, n, 'project.json'); if (!fs.existsSync(f)) continue;
    const d = readJsonFile(f, {}); const st = projStatus(d);
    let mp4 = null; try { mp4 = fs.readdirSync(path.join(base, n)).find((x) => x.toLowerCase().endsWith('.mp4')) || null; } catch { /* kosong */ }
    out.push({ name: n, title: d.title || n, topic: d.topic || '', minutes: d.minutes || null, scenes: (d.scenes || []).length, klip: ((d.vids || {}).klip || []).length,
      mtime: fs.statSync(f).mtimeMs, mp4, ...st, unggah: (d.opsi || {}).unggah || null, running: !!runningJob((j) => j.project === n) });
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}
function projectDetail(n) {
  if (!safeName(n)) return null;
  const root = path.join(projectsDir(), n); const d = readJsonFile(path.join(root, 'project.json')); if (!d) return null;
  const files = []; const walk = (dir, rel = '') => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { if (e.name === 'project.json') continue;
    if (e.isDirectory()) { if (rel.split('/').length < 2) walk(path.join(dir, e.name), rel + e.name + '/'); } else { files.push({ path: rel + e.name, size: fs.statSync(path.join(dir, e.name)).size }); } } };
  try { walk(root); } catch { /* abaikan */ }
  let plan = ''; try { plan = fs.readFileSync(path.join(root, 'RENCANA_periksa_dulu.txt'), 'utf8').slice(0, 6000); } catch { /* tidak ada */ }
  let social = readJsonFile(path.join(root, 'SOSIAL', 'social.json'));
  return { name: n, title: d.title, topic: d.topic, minutes: d.minutes, opsi: d.opsi || null, status: projStatus(d),
    scenes: (d.scenes || []).map((s) => ({ id: s.id, title: s.title || '', section: s.section || '', narration: s.narration || '' })),
    files: files.slice(0, 400), plan, social };
}

function pythonJob(title, args, project = null) {
  if (runningJob((j) => j.kind === 'vp')) throw new Error('Masih ada proses Video Panjang yang berjalan. Hentikan atau tunggu selesai dulu.');
  return startJob({ kind: 'vp', title, cmd: PY, args: ['-u', 'lvs.py', ...args], cwd: VP, project });
}

// ------------------------------------------------------------------ layanan ESBV
function startService(name) {
  if (runningJob((j) => j.service === name)) throw new Error('Layanan sudah dijalankan dari dashboard.');
  if (name === 'bridge') {
    const dir = path.join(ESBV, 'bridge');
    const pre = fs.existsSync(path.join(dir, 'node_modules')) ? '' : 'npm install && npx playwright install chromium && ';
    return startJob({ kind: 'svc', title: 'ESBV Bridge', cmd: pre + 'node server.mjs', cwd: dir, shell: true, service: 'bridge', env: { BRIDGE_PORT: String(BRIDGE_PORT) } });
  }
  if (name === 'web') throw new Error('ESBV Web sudah disajikan oleh dashboard ini; tidak perlu dinyalakan terpisah.');
  throw new Error('Layanan tidak dikenal');
}

// ------------------------------------------------------------------ ringkasan ESBV
function bridgeVideoJobs() {
  const dir = path.join(ESBV, 'bridge', 'video-jobs'); const out = [];
  let names = []; try { names = fs.readdirSync(dir); } catch { return out; }
  for (const n of names) { const j = readJsonFile(path.join(dir, n, 'job.json')); if (!j) continue;
    const sc = j.scenes || []; out.push({ id: j.id, title: j.title || n, status: j.status, created: j.created || 0, scenes: sc.length, done: sc.filter((s) => s.status === 'done' || s.status === 'ok').length, parked: !!j.parked }); }
  return out.sort((a, b) => b.created - a.created).slice(0, 12);
}
async function overview() {
  const bh = await fetchJson(`http://127.0.0.1:${BRIDGE_PORT}/health`);
  const bridgeUp = bh.ok;
  let providers = [], growth = null, failover = null, clips = [];
  if (bridgeUp) {
    const [p, g, f, r] = await Promise.all([fetchJson(`http://127.0.0.1:${BRIDGE_PORT}/video/providers`), fetchJson(`http://127.0.0.1:${BRIDGE_PORT}/growth/state`), fetchJson(`http://127.0.0.1:${BRIDGE_PORT}/failover/status`), fetchJson(`http://127.0.0.1:${BRIDGE_PORT}/repurpose/jobs`)]);
    providers = p.data?.providers || []; growth = g.data || null; failover = f.data || null; clips = r.data?.jobs || [];
  }
  const projects = listProjects();
  return {
    now: Date.now(), tools: tools(), cfg: readCfg(),
    services: { bridge: { up: bridgeUp, port: BRIDGE_PORT, version: bh.data?.version || null, targets: bh.data?.targets || [], managed: !!runningJob((j) => j.service === 'bridge'), headless: bh.data?.headless ?? null, legacy: !!(bh.ok && bh.data && !bh.data.failover) },
                web: { up: true, port: WEB_PORT, shared: sharedUp, managed: true } },
    esbv: { providers, growth, failover, clips, videoJobs: bridgeVideoJobs() },
    vp: { total: projects.length, done: projects.filter((p) => p.pct === 100).length, active: projects.filter((p) => p.pct > 0 && p.pct < 100).length, recent: projects.slice(0, 5) },
    jobs: [...jobs.values()].map((j) => pubJob(j)).reverse().slice(0, 30),
  };
}

// ------------------------------------------------------------------ HTTP
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
function serveFile(req, res, file, cache = 'no-cache') {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Tidak ditemukan'); return; }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const rg = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (rg) {
      const a = rg[1] ? Number(rg[1]) : 0, b = rg[2] ? Math.min(Number(rg[2]), st.size - 1) : st.size - 1;
      if (a > b || a >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }).end(); return; }
      res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${a}-${b}/${st.size}`, 'Content-Length': b - a + 1, 'Accept-Ranges': 'bytes' });
      fs.createReadStream(file, { start: a, end: b }).pipe(res); return;
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Accept-Ranges': 'bytes', 'Cache-Control': cache });
    fs.createReadStream(file).pipe(res);
  });
}

// ESBV Web disajikan langsung dari esbv/www (tanpa server terpisah). Tema neon disuntikkan ke setiap halaman HTML.
const WWW = path.join(ESBV, 'www');
const NEON_TAG = '<meta name="color-scheme" content="dark"><link rel="stylesheet" href="/__neon.css">';
function serveEsbv(req, res, rel) {
  if (rel === '' || rel === '/') rel = '/index.html';
  if (rel === '/__neon.css') return serveFile(req, res, path.join(PUB, 'esbv-neon.css'));
  const file = path.resolve(WWW, '.' + rel);
  if (!file.startsWith(WWW + path.sep) || path.basename(file).startsWith('.') || /\.(mjs|bat|sh|md)$/i.test(file)) { res.writeHead(403).end('Forbidden'); return; }
  if (path.extname(file).toLowerCase() === '.html') {
    fs.readFile(file, 'utf8', (err, t) => {
      if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Tidak ditemukan'); return; }
      t = t.includes('</head>') ? t.replace('</head>', NEON_TAG + '</head>') : NEON_TAG + t;
      res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' }).end(t);
    }); return;
  }
  serveFile(req, res, file);
}
let sharedUp = false;

const server = http.createServer(async (req, res) => {
  try {
    if (!LOCAL_HOST.test(req.headers.host || '')) { res.writeHead(403).end('Forbidden'); return; }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const o = req.headers.origin; if (o) { let h = ''; try { h = new URL(o).host; } catch { /* kosong */ } if (h !== req.headers.host) { res.writeHead(403).end('Forbidden'); return; } }
    }
    const u = new URL(req.url, 'http://x'); const p = decodeURIComponent(u.pathname);

    // ---- API
    if (p.startsWith('/api/')) {
      const m = (re) => p.match(re);
      if (req.method === 'GET' && p === '/api/overview') return json(res, 200, await overview());
      if (req.method === 'GET' && p === '/api/projects') return json(res, 200, { ok: true, projects: listProjects() });
      let mm;
      if (req.method === 'GET' && (mm = m(/^\/api\/projects\/([^/]+)$/))) { const d = projectDetail(mm[1]); return d ? json(res, 200, { ok: true, project: d }) : json(res, 404, { ok: false, error: 'proyek tidak ada' }); }
      if (req.method === 'POST' && p === '/api/vp/new') {
        const d = await readJson(req); const topik = String(d.topik || '').trim(); if (!topik) return json(res, 400, { ok: false, error: 'Topik wajib diisi' });
        const args = ['buat', topik]; const menit = parseInt(d.menit, 10); if (menit > 0 && menit <= 120) args.push('--menit', String(menit));
        if (['simpan', 'privat', 'publik'].includes(d.unggah)) args.push('--unggah', d.unggah);
        if (d.naskah) { const f = path.join(os.tmpdir(), `studio-naskah-${Date.now()}.txt`); fs.writeFileSync(f, String(d.naskah), 'utf8'); args.push('--naskah', f); }
        const j = pythonJob('Video baru: ' + topik.slice(0, 50), args, null); return json(res, 200, { ok: true, job: pubJob(j) });
      }
      if (req.method === 'POST' && p === '/api/vp/resume') {
        const d = await readJson(req); if (!safeName(d.project)) return json(res, 400, { ok: false, error: 'Proyek tidak valid' });
        const args = ['lanjut', '--proyek', d.project]; if (['simpan', 'privat', 'publik'].includes(d.unggah)) args.push('--unggah', d.unggah);
        const j = pythonJob('Lanjutkan: ' + d.project.slice(0, 50), args, d.project); return json(res, 200, { ok: true, job: pubJob(j) });
      }
      if (req.method === 'POST' && p === '/api/vp/login') { const j = pythonJob('Login akun (Gemini, Vids, YouTube)', ['login']); return json(res, 200, { ok: true, job: pubJob(j) }); }
      if (req.method === 'POST' && p === '/api/vp/test') { const j = pythonJob('Cek masalah (uji otomatis)', ['uji']); return json(res, 200, { ok: true, job: pubJob(j) }); }
      if (req.method === 'POST' && p === '/api/vp/setup') { const j = pythonJob('Pemeriksaan awal & pasang pustaka', ['setup']); return json(res, 200, { ok: true, job: pubJob(j) }); }
      if (req.method === 'GET' && p === '/api/config') return json(res, 200, { ok: true, cfg: readCfg() });
      if (req.method === 'POST' && p === '/api/config') { const d = await readJson(req); const done = writeCfg(d); return json(res, 200, { ok: true, updated: done, cfg: readCfg() }); }
      if (req.method === 'POST' && (mm = m(/^\/api\/service\/(bridge|web)\/(start|stop)$/))) {
        if (mm[2] === 'start') { const j = startService(mm[1]); return json(res, 200, { ok: true, job: pubJob(j) }); }
        const j = runningJob((x) => x.service === mm[1]);
        if (!j) return json(res, 409, { ok: false, error: 'Layanan ini tidak dijalankan dari dashboard (mungkin dari jendela lain). Tutup jendelanya secara manual.' });
        stopJob(j); return json(res, 200, { ok: true });
      }
      if (req.method === 'GET' && p === '/api/jobs') return json(res, 200, { ok: true, jobs: [...jobs.values()].map((j) => pubJob(j)).reverse() });
      if ((mm = m(/^\/api\/jobs\/(\d+)(?:\/(stream|input|stop))?$/))) {
        const j = jobs.get(mm[1]); if (!j) return json(res, 404, { ok: false, error: 'job tidak ada' });
        if (req.method === 'GET' && !mm[2]) return json(res, 200, { ok: true, job: pubJob(j, true) });
        if (req.method === 'GET' && mm[2] === 'stream') {
          res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
          for (const e of j.log.slice(-300)) res.write(`data: ${JSON.stringify(e)}\n\n`);
          if (j.status !== 'running') { res.write(`event: end\ndata: ${JSON.stringify(pubJob(j))}\n\n`); res.end(); return; }
          j.subs.add(res); req.on('close', () => j.subs.delete(res)); return;
        }
        if (req.method === 'POST' && mm[2] === 'input') { const d = await readJson(req); if (j.status !== 'running') return json(res, 409, { ok: false, error: 'proses sudah selesai' });
          j.child.stdin.write(String(d.text ?? '') + '\n'); addLog(j, '> ' + String(d.text ?? ''), 'in'); return json(res, 200, { ok: true }); }
        if (req.method === 'POST' && mm[2] === 'stop') { stopJob(j); return json(res, 200, { ok: true }); }
      }
      // proxy ke bridge ESBV (hanya jalur yang dikenal)
      if ((mm = m(/^\/api\/bridge(\/.*)$/)) && /^\/(health|video|repurpose|growth|failover)(\/|$)/.test(mm[1])) {
        const body = req.method === 'POST' ? await readBody(req) : undefined;
        const r = await fetchJson(`http://127.0.0.1:${BRIDGE_PORT}${mm[1]}${u.search}`, { method: req.method, headers: { 'Content-Type': 'application/json' }, body }, 8000);
        return json(res, r.status || 502, r.data ?? { ok: false, error: 'Bridge tidak merespons (belum dijalankan?)' });
      }
      return json(res, 404, { ok: false, error: 'rute tidak dikenal' });
    }

    // ---- media proyek video panjang
    let mm;
    if ((mm = p.match(/^\/media\/([^/]+)\/(.+)$/))) {
      if (!safeName(mm[1])) { res.writeHead(400).end(); return; }
      const base = path.join(projectsDir(), mm[1]); const file = path.resolve(base, mm[2]);
      if (!file.startsWith(base + path.sep) || !MIME[path.extname(file).toLowerCase()] || path.basename(file).startsWith('.')) { res.writeHead(403).end('Forbidden'); return; }
      return serveFile(req, res, file);
    }

    // ---- ESBV Web (tema neon)
    if (p === '/esbv') { res.writeHead(302, { Location: '/esbv/' }).end(); return; }
    if (p.startsWith('/esbv/') || p === '/__neon.css') return serveEsbv(req, res, p === '/__neon.css' ? p : p.slice(5));

    // ---- statis
    const rel = p === '/' ? '/index.html' : p; const file = path.resolve(PUB, '.' + rel);
    if (!file.startsWith(PUB + path.sep)) { res.writeHead(403).end('Forbidden'); return; }
    serveFile(req, res, file);
  } catch (e) {
    if (!res.headersSent) json(res, 500, { ok: false, error: e.message }); else res.end();
  }
});

const URL_DASH = `http://localhost:${PORT}`;
function bukaBrowser() {
  if (!process.argv.includes('--open')) return;
  try { if (WIN) spawn('cmd', ['/c', 'start', '', URL_DASH], { windowsHide: true, detached: true, stdio: 'ignore' }).unref();
        else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [URL_DASH], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref(); } catch { /* buka manual */ }
}
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') { console.log(`Dashboard sudah berjalan di ${URL_DASH} (port dipakai). Membuka yang sudah ada.`); bukaBrowser(); setTimeout(() => process.exit(0), 800); return; }
  throw e;
});
server.listen(PORT, '127.0.0.1', () => {
  console.log('');
  console.log('  STUDIO Dashboard  ->  http://localhost:' + PORT);
  bukaBrowser();
  console.log('  Tutup jendela ini untuk menghentikan dashboard (layanan yang dijalankan darinya ikut berhenti).');
  console.log('');
});
// Alamat lama ESBV (http://localhost:3000) tetap hidup agar riwayat & pengaturan di browser tidak hilang.
const web = http.createServer((req, res) => {
  if (!LOCAL_HOST.test(req.headers.host || '')) { res.writeHead(403).end('Forbidden'); return; }
  let p; try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
  serveEsbv(req, res, p);
});
web.on('error', (e) => { console.log(`  (Port ${WEB_PORT} dipakai program lain; ESBV tetap bisa dibuka lewat http://localhost:${PORT}/esbv/)`); });
web.listen(WEB_PORT, '127.0.0.1', () => { sharedUp = true; console.log('  ESBV Web          ->  http://localhost:' + WEB_PORT); });

const bye = () => { for (const j of jobs.values()) if (j.status === 'running') stopJob(j); setTimeout(() => process.exit(0), 500); };
process.on('SIGINT', bye); process.on('SIGTERM', bye);
