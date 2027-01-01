// Menguji failover: job generate yang gagal beruntun DIHENTIKAN (diparkir) lalu bridge mengerjakan pekerjaan lain.
// Memakai ffmpeg asli + provider tiruan (tanpa browser, tanpa akun, tanpa kuota).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { spawnSync } from 'node:child_process';
import { createVideoApi, registerProvider } from '../video.mjs';
import { createFailover, cleanSettings, DEFAULTS } from '../failover.mjs';
import { createGrowthApi } from '../growth.mjs';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'esbv-failover-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 20000, what = 'kondisi') => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('timeout menunggu ' + what); await sleep(25); } };

// ---------- util ----------
let clipN = 0;
function makeClip(out) {
  const r = spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=360x640:d=4:r=24,hue=h=${(clipN++ * 53) % 360},noise=alls=40:allf=t`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', out], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 60000 });
  if (r.status !== 0) throw new Error('ffmpeg wajib ada untuk tes ini: ' + r.stderr);
}
const fakeBrowser = async () => ({ newPage: async () => ({ close: async () => {}, screenshot: async () => {}, locator: () => ({ innerText: async () => '' }), url: () => 'about:blank' }) });

/** Daftarkan N provider tiruan f<prefix>1..N yang perilakunya mengikuti skrip global: 'fail' | 'quota' | 'ok'. */
function registerFakes(prefix, n, script, calls) {
  const names = [];
  for (let i = 1; i <= n; i++) {
    const name = `${prefix}${i}`; names.push(name);
    registerProvider(name, {
      label: name, url: 'about:blank',
      async generate(page, { outPath }) {
        const step = typeof script === 'function' ? script(calls.length) : (script[calls.length] ?? script.at(-1));
        calls.push(name);
        if (step === 'fail') throw new Error('selector: tombol Generate tidak ditemukan');
        if (step === 'err') throw new Error('jaringan putus sementara');
        if (step === 'quota') throw new Error('quota: kuota habis');
        makeClip(outPath); return outPath;
      },
    });
  }
  return names;
}

async function setup(name, { settings = {}, runUpload, seedJobs = [], cooldownErrorMs, runChat = async () => '' } = {}) {
  const root = path.join(tmpRoot, name); fs.mkdirSync(root, { recursive: true });
  for (const j of seedJobs) { fs.mkdirSync(path.join(root, j.id), { recursive: true }); fs.writeFileSync(path.join(root, j.id, 'job.json'), JSON.stringify(j)); }
  const parks = [];
  const cfg = { enabled: true, failLimit: 6, parkMinutes: 30, maxParks: 3, shortWaitSec: 120, ...settings };
  const api = createVideoApi({ ensureBrowser: fakeBrowser, runChat, runUpload, root, failover: () => cfg, onPark: (job, info) => parks.push(info), ...(cooldownErrorMs ? { cooldownErrorMs } : {}) });
  const server = createServer(async (req, res) => { const u = new URL(req.url, 'http://x'); if (await api.handle(req, res, u)) return; res.writeHead(404).end(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (p, body) => (await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) })).json();
  const get = async (p) => (await fetch(base + p)).json();
  return { api, cfg, parks, post, get, close: () => server.close(), root };
}
const startJob = (h, extra = {}) => h.post('/video/start', { title: 'Uji', english: false, reviewScenes: true, scenes: [{ sec: 5, prompt: 'adegan satu: seorang pria berjalan di sawah pagi hari dengan cahaya hangat' }, { sec: 5, prompt: 'adegan dua: pria itu duduk di bawah pohon besar sambil minum teh' }], ...extra });
const jobOf = async (h, id) => (await h.get('/video/' + id)).job;

try {
  // ===== 1. semua provider sudah dicoba & gagal → baru dihitung gagal → job diparkir; adegan berikutnya TIDAK disentuh =====
  {
    const calls = []; const names = registerFakes('a', 3, ['err'], calls);
    const h = await setup('t1', { settings: { failLimit: 1 } });
    const r = await startJob(h, { providers: names });
    assert.ok(r.ok, JSON.stringify(r));
    const job = await waitFor(async () => { const j = await jobOf(h, r.id); return j.parked && j; }, 30000, 'job diparkir');
    assert.deepEqual(calls, ['a1', 'a2', 'a3'], 'tiap provider dicoba SEKALI bergantian untuk adegan 1: ' + calls);
    assert.equal(job.status, 'needs_attention');
    assert.equal(job.failStreak, 1, 'hanya kegagalan terakhir (tanpa provider cadangan) yang dihitung');
    assert.match(job.parked.why, /1x gagal beruntun/);
    assert.equal(job.scenes[1].status, 'pending', 'adegan 2 tidak dikerjakan');
    assert.equal(h.parks.length, 1, 'pekerja cadangan dibangunkan tepat sekali');
    assert.ok(job.log.some((l) => /pindah ke a2/.test(l)), 'log menyebut perpindahan provider');
    console.log('✓ 1. semua provider habis dicoba → baru diparkir (bukan karena hitungan gagal biasa)');
    h.close();
  }

  // ===== 2. keberhasilan MENGULANG hitungan (gagal-gagal-ok, gagal-gagal-ok dengan batas 3 → tidak parkir) =====
  {
    const calls = []; const names = registerFakes('b', 9, ['fail', 'fail', 'ok', 'fail', 'fail', 'ok'], calls);
    const h = await setup('t2', { settings: { failLimit: 3 } });
    const r = await startJob(h, { providers: names });
    const job = await waitFor(async () => { const j = await jobOf(h, r.id); return ['waiting_scene_review', 'needs_attention', 'error'].includes(j.status) && j; }, 40000, 'job selesai');
    assert.equal(job.status, 'waiting_scene_review', 'tidak boleh diparkir: tidak pernah 3 gagal beruntun. status=' + job.status + ' ' + (job.parked?.why || ''));
    assert.equal(h.parks.length, 0);
    assert.equal(calls.length, 6);
    console.log('✓ 2. keberhasilan mereset hitungan gagal beruntun');
    h.close();
  }

  // ===== 3. semua provider istirahat lama → parkir SEGERA (tidak menunggu), tidak dihitung sebagai gagal-parkir =====
  {
    const calls = []; const names = registerFakes('c', 2, ['quota'], calls);
    const h = await setup('t3');
    const t0 = Date.now();
    const r = await startJob(h, { providers: names });
    const job = await waitFor(async () => { const j = await jobOf(h, r.id); return j.parked && j; }, 15000, 'parkir karena provider istirahat');
    assert.ok(Date.now() - t0 < 10000, 'tidak menunggu pemulihan provider (6 jam)');
    assert.equal(job.parked.rest, true);
    assert.match(job.parked.why, /kuota provider habis|provider istirahat/);
    assert.equal(job.parked.retryAt, null, 'kuota tidak dicoba ulang otomatis sebelum reset resmi');
    assert.equal(job.parks || 0, 0, 'parkir karena provider istirahat tidak menghabiskan jatah parkir');
    assert.equal(job.parked.retryAt, null, 'kuota harian/bulanan menunggu reset resmi, bukan perkiraan 6 jam');
    assert.equal(h.parks.length, 1);
    console.log('✓ 3. kuota habis → job aman diparkir sampai reset resmi');
    h.close();
  }

  // ===== 4. coba lagi otomatis setelah masa parkir; kali ini berhasil =====
  {
    const calls = []; const names = registerFakes('d', 2, (i) => (i < 2 ? 'err' : 'ok'), calls);
    const h = await setup('t4', { settings: { parkMinutes: 0.02, failLimit: 1 }, cooldownErrorMs: 200 });   // ±1,2 detik
    const r = await startJob(h, { providers: names, scenes: [{ sec: 5, prompt: 'satu adegan saja: perahu kecil melintasi danau saat matahari terbit' }] });
    const job = await waitFor(async () => { const j = await jobOf(h, r.id); return j.status === 'waiting_scene_review' && j; }, 40000, 'job pulih sendiri');
    assert.equal(h.parks.length, 1);
    assert.equal(job.parked, null, 'status parkir dibersihkan setelah dilanjutkan');
    assert.equal(job.parks, 1);
    assert.ok(job.log.some((l) => /Waktu coba lagi tiba/.test(l)));
    console.log('✓ 4. job yang diparkir dicoba lagi otomatis dan selesai');
    h.close();
  }

  // ===== 5. jatah parkir habis → tidak dicoba otomatis lagi (menunggu kamu), lalu "Coba lagi" manual mereset =====
  {
    const calls = []; const names = registerFakes('e', 2, ['err'], calls);
    const h = await setup('t5', { settings: { failLimit: 1, maxParks: 1, parkMinutes: 0.02 }, cooldownErrorMs: 200 });
    const r = await startJob(h, { providers: names });
    const job = await waitFor(async () => { const j = await jobOf(h, r.id); return j.parked && j.parks === 2 && j; }, 40000, 'parkir ke-2');
    assert.equal(job.parked.retryAt, null, 'jatah habis: tidak ada jadwal coba lagi');
    const n = calls.length; await sleep(1800);
    assert.equal(calls.length, n, 'tidak ada percobaan lagi setelah jatah habis');
    assert.equal(h.parks.length, 2);
    assert.match(job.log.at(-1), /tidak dicoba otomatis lagi/);
    await h.post('/video/retry', { id: r.id });
    const j2 = await waitFor(async () => { const j = await jobOf(h, r.id); return j.parked && j.parks === 1 && j; }, 20000, 'retry manual mereset hitungan');
    assert.ok(j2.parked.retryAt, 'setelah retry manual, jatah parkir dihitung dari awal');
    console.log('✓ 5. jatah parkir habis → berhenti sendiri; retry manual mereset');
    h.close();
  }

  // ===== 6. failover dimatikan → tidak ada parkir, perilaku lama =====
  {
    const calls = []; const names = registerFakes('g', 2, ['quota'], calls);
    const h = await setup('t6', { settings: { enabled: false } });
    const r = await startJob(h, { providers: names });
    const job = await waitFor(async () => { const j = await jobOf(h, r.id); return j.stalled && j; }, 20000, 'perilaku lama');
    assert.equal(job.parked, null); assert.equal(h.parks.length, 0);
    console.log('✓ 6. failover dimatikan → perilaku lama tetap utuh');
    h.close();
  }

  // ===== 7. posting video yang sudah disetujui: sukses, dan gagal 2x → dilewati =====
  {
    const mkJob = (id) => ({ id, title: 'Siap ' + id, status: 'approved_ready_to_publish', size: [1080, 1920], aspect: '9:16', providers: [], scenes: [], log: [], metadata: { youtube: { title: 't', description: 'd' }, tiktok: { title: 't', description: 'd' } }, covers: {} });
    const ups = []; let failAll = false;
    const runUpload = async (a) => { ups.push(a.platform + ':' + a.autoPublish); if (failAll) throw new Error('belum login'); return { status: 'prepared', platform: a.platform }; };
    const h = await setup('t7', { runUpload, seedJobs: [mkJob('aaaaaaa1'), mkJob('bbbbbbb2')] });
    assert.equal(h.api.readyToPublish().length, 2);
    const j1 = h.api.readyToPublish().find((j) => j.id === 'aaaaaaa1');
    await h.api.publishReady(j1, { autoPublish: false });
    assert.deepEqual(ups, ['youtube:false', 'tiktok:false']);
    assert.equal(j1.status, 'upload_prepared');
    assert.equal(h.api.readyToPublish().length, 1, 'job yang sudah diunggah tidak diunggah dua kali');
    failAll = true;
    const j2 = h.api.readyToPublish()[0];
    await assert.rejects(h.api.publishReady(j2)); await assert.rejects(h.api.publishReady(j2));
    assert.equal(h.api.readyToPublish().length, 0, 'gagal 2x → dilewati (tombol manual tetap ada)');
    console.log('✓ 7. posting otomatis: sukses sekali, gagal 2x dilewati');
    h.close();
  }

  // ===== 8. pekerja cadangan (failover.mjs) dengan video & growth tiruan =====
  {
    const root = path.join(tmpRoot, 't8');
    let parked = [{ id: 'p1', title: 'Macet', why: '6x gagal' }];
    const published = []; let ready = [{ id: 'r1', title: 'Siap', metadata: { youtube: {} } }];
    const video = { parkedJobs: () => parked, readyToPublish: () => ready, publishReady: async (j, o) => { published.push([j.id, o.autoPublish]); ready = []; } };
    let plan = { can: true, count: 3, per: { instagram: 3 } }; const followCalls = [];
    const growth = { followPlan: () => plan, startFollow: (a) => { followCalls.push(a); plan = { can: false, count: 0, reason: 'batas harian tercapai' }; return { started: true, plan: { per: { instagram: 3 } }, job: { done: Promise.resolve(), summary: { followed: 3, failed: 0 } } }; } };
    const timers = [];
    const fo = createFailover({ video, growth, root, setTimer: (fn, ms) => { const t = { fn, ms, unref() {} }; timers.push(t); return t; }, clearTimer: () => {} });

    await fo.tick();
    assert.deepEqual(published, [['r1', false]], 'posting dulu, default hanya menyiapkan (autoPublish=false)');
    assert.equal(followCalls.length, 1); assert.equal(followCalls[0].limit, 10);
    assert.equal(fo.status().stats.followed, 3);
    assert.equal(timers.at(-1).ms, 5 * 60000, 'masih ada job diparkir & tak ada kerjaan → cek lagi 5 menit');

    // tidak ada job diparkir → tidak mengerjakan apa pun
    parked = []; plan = { can: true, count: 1, per: { x: 1 } }; followCalls.length = 0;
    await fo.tick(); assert.equal(followCalls.length, 0, 'tanpa job diparkir, pekerja cadangan diam');
    await fo.tick({ force: true }); assert.equal(followCalls.length, 1, 'force = kerjakan sekarang');

    // dimatikan
    parked = [{ id: 'p1' }]; followCalls.length = 0; plan = { can: true, count: 1, per: { x: 1 } };
    const server = createServer(async (req, res) => { const u = new URL(req.url, 'http://x'); if (await fo(req, res, u)) return; res.writeHead(404).end(); });
    await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
    const post = async (p, body, headers = {}) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }); return { s: r.status, j: await r.json() }; };
    assert.equal((await post('/failover/settings', {}, { origin: 'https://evil.example' })).s, 403);
    let r = await post('/failover/settings', { enabled: false, failLimit: 999, parkMinutes: 0, followLimit: 5000, autoPublish: true, followPlatforms: ['bogus'] });
    assert.equal(r.j.settings.failLimit, 24); assert.equal(r.j.settings.parkMinutes, 1); assert.equal(r.j.settings.followLimit, 100);
    assert.equal(r.j.settings.autoPublish, true); assert.deepEqual(r.j.settings.followPlatforms, DEFAULTS.followPlatforms);
    await fo.tick(); assert.equal(followCalls.length, 0, 'enabled=false → tidak mengerjakan apa pun');
    const st = await (await fetch(base + '/failover/status')).json();
    assert.equal(st.ok, true); assert.ok(Array.isArray(st.activity));
    // settings bertahan setelah restart
    const fo2 = createFailover({ video, growth, root });
    assert.equal(fo2.settings().failLimit, 24); assert.equal(fo2.settings().enabled, false);
    server.close();
    assert.equal(cleanSettings({ failLimit: 6 }).failLimit, 6);
    console.log('✓ 8. pekerja cadangan: posting→follow, diam bila tak ada job macet, pengaturan aman & tersimpan');
  }

  // ===== 9. bridge dimulai ulang saat job diparkir: jadwal coba-lagi dipulihkan + pekerja cadangan dibangunkan =====
  {
    const calls = []; const names = registerFakes('h', 3, ['ok'], calls);
    const parkedJob = { id: 'cccccc03', title: 'Diparkir sebelum restart', chatTarget: 'gemini', size: [1080, 1920], aspect: '9:16', targetTotal: 0, providers: names, maxTries: 6, failLimit: 6, english: false, useRefFrame: false,
      reviewScenes: true, lock: {}, negative: '', warnings: [], rejectHashes: [], status: 'needs_attention', stalled: true, parks: 1, failStreak: 6, log: [], created: Date.now(),
      parked: { at: Date.now() - 60000, why: '6x gagal beruntun (uji)', retryAt: Date.now() + 6000, rest: false, n: 1 },
      scenes: [{ n: 1, title: '', narration: '', raw: 'perahu kecil melintasi danau saat matahari terbit', prompt: 'perahu kecil melintasi danau saat matahari terbit', sec: 5, status: 'failed' }] };
    const h = await setup('t9', { seedJobs: [parkedJob] });
    await waitFor(() => h.parks.length >= 1, 8000, 'pekerja cadangan dibangunkan setelah restart');
    assert.equal(h.parks[0].id, 'cccccc03');
    const job = await waitFor(async () => { const j = await jobOf(h, 'cccccc03'); return j.status === 'waiting_scene_review' && j; }, 30000, 'job dilanjutkan sesuai jadwal tersimpan');
    assert.equal(job.parked, null); assert.equal(calls.length, 1);
    console.log('✓ 9. restart bridge: jadwal coba-lagi & pekerja cadangan dipulihkan');
    h.close();

    // 9b. waktu coba-lagi sudah LEWAT saat bridge menyala: job langsung dilanjutkan, tanpa error dan tanpa membangunkan pekerja cadangan
    const calls2 = []; const names2 = registerFakes('i', 3, ['ok'], calls2);
    const overdue = { ...parkedJob, id: 'dddddd04', providers: names2, parked: { ...parkedJob.parked, retryAt: Date.now() - 5000 } };
    const h2 = await setup('t9b', { seedJobs: [overdue] });
    const j2 = await waitFor(async () => { const j = await jobOf(h2, 'dddddd04'); return j.status === 'waiting_scene_review' && j; }, 30000, 'job terlambat dilanjutkan');
    await sleep(3500);
    assert.equal(j2.parked, null); assert.equal(h2.parks.length, 0, 'job sudah jalan lagi: pekerja cadangan tidak perlu dibangunkan');
    console.log('✓ 9b. waktu coba-lagi sudah lewat saat restart: job langsung dilanjutkan');
    h2.close();
  }

  // ===== 10. ujung-ke-ujung tanpa mock antar-komponen: semua provider gagal → parkir → pekerja cadangan → follow lewat growth API asli =====
  {
    const calls = []; const names = registerFakes('j', 3, ['err'], calls);
    const root = path.join(tmpRoot, 't10'); fs.mkdirSync(root, { recursive: true });
    let fo;
    const video = createVideoApi({ ensureBrowser: fakeBrowser, runChat: async () => '', runUpload: async () => ({}), root: path.join(root, 'video'), failover: () => ({ ...fo.settings(), failLimit: 1 }), onPark: (j, i) => fo.kick(i) });
    const followed = [];
    const driver = { async search() { return []; }, async follow(page, platform, c) { followed.push(`${platform}:${c.handle}`); return { result: 'followed' }; } };
    const growth = createGrowthApi({ ensureBrowser: fakeBrowser, root: path.join(root, 'growth'), driver, sleep: async () => {}, now: () => new Date(2026, 11, 12, 10, 0, 0).getTime() });
    fo = createFailover({ video, growth, root: path.join(root, 'fo') });
    const server = createServer(async (req, res) => { const u = new URL(req.url, 'http://x'); if (await growth(req, res, u)) return; if (await video.handle(req, res, u)) return; res.writeHead(404).end(); });
    await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
    const post = async (p, body) => (await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) })).json();
    await post('/growth/candidates/add', { platform: 'instagram', handle: 'pdl.one' });
    await post('/growth/candidates/add', { platform: 'instagram', handle: 'pdl.two' });
    await post('/growth/candidates/add', { platform: 'instagram', handle: 'belum.disetujui' });
    await post('/growth/candidates/status', { ids: ['instagram:pdl.one', 'instagram:pdl.two'], status: 'approved' });

    assert.equal(followed.length, 0, 'belum ada job macet → belum ada follow');
    const r = await post('/video/start', { title: 'Macet', english: false, providers: names, scenes: [{ sec: 5, prompt: 'adegan uji yang selalu gagal: kapal layar di tengah badai laut malam hari' }] });
    await waitFor(() => followed.length === 2, 30000, 'follow berjalan otomatis setelah job diparkir');
    assert.deepEqual(followed.sort(), ['instagram:pdl.one', 'instagram:pdl.two'], 'hanya akun yang disetujui; "belum.disetujui" tidak disentuh');
    assert.equal(calls.length, 3, 'job macet berhenti setelah 3 provider habis dicoba');
    const gs = await (await fetch(base + '/growth/state')).json();
    assert.equal(gs.today.instagram.done, 2, 'hitungan harian growth ikut bertambah (pengaman cap tetap berlaku)');
    const st = fo.status();
    assert.equal(st.stats.followed, 2); assert.ok(st.activity.some((l) => /diparkir/.test(l)) && st.activity.some((l) => /Follow selesai: 2/.test(l)));
    const job = (await (await fetch(base + '/video/' + r.id)).json()).job;
    assert.ok(job.parked, 'job macet tetap tercatat diparkir, tidak hilang');
    server.close();
    console.log('✓ 10. ujung-ke-ujung: semua provider gagal → parkir → follow otomatis (hanya akun disetujui)');
  }

  // ===== 11. KASUS UTAMA: provider A habis kuota di adegan 2 → provider B MELANJUTKAN adegan 2,3 (adegan 1 tidak diulang) → rakitan berurutan =====
  {
    const log11 = [];
    let aCalls = 0;
    registerProvider('k_gemini', { label: 'A', url: 'about:blank', async generate(page, { outPath, refImage }) {
      aCalls++; log11.push({ p: 'A', ref: !!refImage });
      if (aCalls > 1) throw new Error('quota: kuota habis');
      makeClip(outPath); return outPath;
    } });
    registerProvider('k_claude', { label: 'B', url: 'about:blank', async generate(page, { outPath, refImage }) {
      log11.push({ p: 'B', ref: !!refImage });
      makeClip(outPath); return outPath;
    } });
    const h = await setup('t11');
    const r = await startJob(h, { providers: ['k_gemini', 'k_claude'], scenes: [
      { sec: 4, prompt: 'adegan satu: seorang pria berjalan di sawah pagi hari dengan cahaya hangat' },
      { sec: 4, prompt: 'adegan dua: pria itu duduk di bawah pohon besar sambil minum teh' },
      { sec: 4, prompt: 'adegan tiga: pria itu berdiri dan menatap gunung di kejauhan saat senja' } ] });
    const job = await waitFor(async () => { const j = await jobOf(h, r.id); return ['waiting_scene_review', 'needs_attention', 'error'].includes(j.status) && j; }, 60000, 'job selesai');
    assert.equal(job.status, 'waiting_scene_review', 'TIDAK boleh diparkir; status=' + job.status + ' ' + (job.parked?.why || ''));
    assert.equal(h.parks.length, 0, 'tidak ada parkir');
    assert.deepEqual(log11.map((x) => x.p), ['A', 'A', 'B', 'B'], 'A: adegan 1 ok, adegan 2 kuota habis; B: adegan 2 dan 3. Urutan: ' + log11.map((x) => x.p));
    assert.deepEqual(job.scenes.map((s) => s.provider), ['k_gemini', 'k_claude', 'k_claude']);
    assert.ok(job.scenes.every((s) => s.status === 'ok' && s.hasClip));
    assert.equal(log11[2].ref, true, 'B menerima frame terakhir adegan 1 sebagai referensi kontinuitas');
    assert.ok(job.log.some((l) => /pindah ke k_claude/.test(l)) && job.log.some((l) => /TIDAK diulang/.test(l)));
    assert.equal(job.log.filter((l) => /Adegan 1: k_/.test(l) && /percobaan/.test(l)).length, 1, 'adegan 1 hanya dikerjakan sekali');
    // rakit: semua tersambung berurutan
    const ap = await h.post(`/video/${r.id}/scenes/approve`, {});
    assert.ok(ap.ok, JSON.stringify(ap));
    const fin = await waitFor(async () => { const j = await jobOf(h, r.id); return j.status === 'waiting_qc' && j; }, 60000, 'perakitan');
    assert.deepEqual(fin.timeline.map((x) => `${x.n}:${x.provider}`), ['1:k_gemini', '2:k_claude', '3:k_claude']);
    assert.ok(Math.abs(fin.final.duration - 12) < 0.8, 'durasi final = jumlah adegan (±): ' + fin.final.duration);
    assert.ok(fin.log.some((l) => /berasal dari 2 provider/.test(l)));
    console.log('✓ 11. kuota provider A habis di adegan 2 → B melanjutkan (adegan 1 tidak diulang) → rakitan berurutan');
    h.close();
  }

  // ===== 12. diparkir di tengah job lalu dilanjutkan: adegan yang sudah selesai TIDAK dibuat ulang =====
  {
    const calls = []; let phase = 'err';
    const done = [];
    registerProvider('m_one', { label: 'M', url: 'about:blank', async generate(page, { outPath }) {
      calls.push('m_one'); if (phase === 'err' && calls.length > 1) throw new Error('jaringan putus sementara'); makeClip(outPath); done.push(outPath); return outPath; } });
    const h = await setup('t12', { settings: { failLimit: 1, parkMinutes: 0.02 }, cooldownErrorMs: 200 });
    const r = await startJob(h, { providers: ['m_one'] });
    const parked = await waitFor(async () => { const j = await jobOf(h, r.id); return j.parked && j; }, 30000, 'parkir di adegan 2');
    assert.equal(parked.scenes[0].status, 'ok'); assert.equal(parked.scenes[1].status, 'failed');
    const clip1 = parked.scenes[0].hasClip;
    phase = 'ok';
    const fin = await waitFor(async () => { const j = await jobOf(h, r.id); return j.status === 'waiting_scene_review' && j; }, 40000, 'lanjut setelah parkir');
    assert.ok(clip1);
    assert.equal(done.length, 2, 'hanya 2 klip dibuat seumur job: adegan 1 (sekali) + adegan 2 (setelah lanjut)');
    assert.equal(fin.log.filter((l) => /Adegan 1: m_one \(percobaan/.test(l)).length, 1, 'adegan 1 tidak pernah diulang');
    console.log('✓ 12. job diparkir lalu dilanjutkan: adegan yang sudah jadi tidak diulang');
    h.close();
  }

  // ===== 13. TANPA review manual: AI menolak klip adegan 2 → dibuat ulang otomatis → dirakit → langsung menunggu QC FINAL pemilik =====
  {
    let gen = 0; const prompts = [];
    registerProvider('n_one', { label: 'N', url: 'about:blank', async generate(page, { outPath }) { gen++; makeClip(outPath); return outPath; } });
    let finalChecks = 0;
    const runChat = async ({ prompt, files }) => {
      prompts.push(prompt);
      assert.ok(files?.length, 'gambar frame ikut dikirim ke AI');
      if (/8 frame berurutan/.test(prompt)) { finalChecks++; return '{"ok":true,"adegan_bermasalah":[],"catatan":"tersambung"}'; }
      if (/adegan 2/.test(prompt.split('\n')[0]) && gen === 2) return '{"cocok":false,"masalah":"tokoh berbeda dari adegan 1"}';   // klip pertama adegan 2 ditolak
      return '{"cocok":true,"masalah":""}';
    };
    const h = await setup('t13', { runChat, cooldownErrorMs: 200 });
    const r = await h.post('/video/start', { title: 'Tanpa review manual', english: false, providers: ['n_one'], scenes: [
      { sec: 4, prompt: 'adegan satu: seorang pria berjalan di sawah pagi hari dengan cahaya hangat' },
      { sec: 4, prompt: 'adegan dua: pria itu duduk di bawah pohon besar sambil minum teh' } ] });
    const job = await waitFor(async () => { const j = await jobOf(h, r.id); return ['waiting_qc', 'waiting_scene_review', 'needs_attention', 'error'].includes(j.status) && j; }, 90000, 'job selesai');
    assert.equal(job.status, 'waiting_qc', 'langsung ke QC final pemilik, tanpa berhenti di review adegan. status=' + job.status);
    assert.equal(gen, 3, 'adegan 1 sekali, adegan 2 dua kali (1 ditolak AI)');
    assert.ok(job.log.some((l) => /review AI menolak klip/.test(l)) && job.log.some((l) => /tersambung baik/.test(l)));
    assert.equal(finalChecks, 1); assert.equal(job.scenes[0].status, 'ok');
    assert.ok(job.final.duration > 6, 'video final jadi');
    console.log('✓ 13. AI memeriksa adegan & hasil gabungan, mengulang yang salah, pemilik hanya QC final');
    h.close();
  }

  // ===== 14. review AI gagal/tidak ada → tidak memblokir; tetap sampai QC final =====
  {
    registerProvider('o_one', { label: 'O', url: 'about:blank', async generate(page, { outPath }) { makeClip(outPath); return outPath; } });
    const h = await setup('t14', { runChat: async () => { throw new Error('gemini: belum login'); } });
    const r = await h.post('/video/start', { title: 'AI mati', english: false, providers: ['o_one'], scenes: [{ sec: 4, prompt: 'satu adegan: perahu kecil melintasi danau saat matahari terbit' }] });
    const job = await waitFor(async () => { const j = await jobOf(h, r.id); return ['waiting_qc', 'needs_attention', 'error'].includes(j.status) && j; }, 60000, 'selesai');
    assert.equal(job.status, 'waiting_qc');
    assert.ok(job.log.some((l) => /Review AI dilewati/.test(l)));
    console.log('✓ 14. AI review tidak tersedia → pekerjaan tetap lanjut sampai QC final');
    h.close();
  }

  console.log('\nfailover OK');
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
  setTimeout(() => process.exit(process.exitCode || 0), 100).unref?.();
}
