// Menguji alur foto -> ChatGPT -> Google Vids (provider tiruan) -> sambungan mulus. ffmpeg asli, tanpa browser/akun.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { spawnSync } from 'node:child_process';
import { createVideoApi, registerProvider } from '../video.mjs';
import { aspectFromSize, planSegments, buildPhotoPromptRequest, parsePromptJson, fallbackPrompts, finalPrompt, joinSeamless, parseDurationFromText, exactLastFrame, detectCuts, frameDiff, seamCheck } from '../vidsai.mjs';
import { fileURLToPath } from 'node:url';
const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'esbv-vidsai-'));
const ff = (...a) => { const r = spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...a], { encoding: 'utf8' }); if (r.status) throw new Error(r.stderr); };
const dur = f => Number(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }).stdout);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const waitFor = async (fn, ms = 30000, what = 'kondisi') => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('timeout ' + what); await sleep(50); } };

// ---- 1. logika murni
assert.equal(aspectFromSize(1080, 1920), '9:16'); assert.equal(aspectFromSize(1920, 1080), '16:9'); assert.equal(aspectFromSize(1000, 1000), '1:1');
assert.deepEqual(planSegments(8), [8]); assert.deepEqual(planSegments(10), [10]); assert.deepEqual(planSegments(20), [10, 10]);
assert.deepEqual(planSegments(25), [10, 10, 5]); assert.deepEqual(planSegments(21), [10, 6, 5]); assert.deepEqual(planSegments(12), [6, 6]);
for (const t of [11, 13, 21, 22, 23, 31, 47, 60]) { const p = planSegments(t); assert.equal(p.reduce((a, b) => a + b), t); assert.ok(p.every(x => x <= 10 && x >= 4), t + ': ' + p); }
const req = buildPhotoPromptRequest({ segments: [10, 5], aspect: '9:16', note: 'jalan ke depan' });
assert.match(req, /@Gambar1/); assert.match(req, /1\. 10 detik/); assert.match(req, /jalan ke depan/); assert.match(req, /musik/);
const pj = parsePromptJson('```json\n{"kunci":"anak, kemeja hijau","segmen":[{"n":1,"sec":10,"prompt":"@Gambar1 berjalan ke depan seperti model"},{"n":2,"sec":5,"prompt":"Gambar1 berputar pelan lalu tersenyum ke kamera"}]}\n```', [10, 5]);
assert.equal(pj.prompts[1], 'berputar pelan lalu tersenyum ke kamera'); assert.equal(pj.lock, 'anak, kemeja hijau');
assert.throws(() => parsePromptJson('{"segmen":[{"prompt":"@Gambar1 hanya satu segmen saja"}]}', [10, 5]), /1 dari 2/);
assert.throws(() => parsePromptJson('maaf tidak bisa', [10]), /bukan JSON/);
assert.match(finalPrompt('berjalan', { n: 1 }), /^@Gambar1 berjalan\. ?Satu take menerus tanpa potongan adegan/);   // akhiran satu-take selalu ada
assert.match(finalPrompt('berjalan', { n: 1, lang: 'en' }), /One continuous take with no scene cuts/);
assert.ok(!/DILARANG/.test(finalPrompt('berjalan', { n: 2 })) && /DILARANG: transisi, potongan/.test(finalPrompt('berjalan', { n: 2, strict: true })));
const long = finalPrompt('kalimat panjang. '.repeat(200), { n: 2, lock: 'kemeja hijau', strict: true });
assert.ok(long.length <= 1400 && /DILARANG/.test(long) && /Tanpa teks, caption/.test(long), 'akhiran tidak ikut terpotong: ' + long.length);
assert.match(finalPrompt('x y z berputar', { n: 1, extra: 1 }), /@Gambar2 adalah foto acuan kedua/);
assert.match(finalPrompt('berputar', { n: 2, extra: 2 }), /@Gambar2–@Gambar3 adalah foto acuan asli.*jangan kembali ke pose/);
assert.equal(parseDurationFromText('buat video 25 detik anak camping'), 25); assert.equal(parseDurationFromText('durasi 1,5 menit'), 90);
assert.equal(parseDurationFromText('20s product shot'), 20); assert.equal(parseDurationFromText('2 minutes'), 120);
assert.equal(parseDurationFromText('video bagus tanpa durasi'), null); assert.equal(parseDurationFromText('1 detik'), null); assert.equal(parseDurationFromText('500 detik'), null);
const req2 = buildPhotoPromptRequest({ segments: [10], aspect: '16:9', photos: 2, note: 'iklan celana' });
assert.match(req2, /Ada 2 foto terlampir/); assert.match(req2, /jangan menulis @Gambar2/); assert.match(req2, /SATU take menerus/); assert.ok(!/Ada 2 foto/.test(buildPhotoPromptRequest({ segments: [10] })));
assert.equal(parsePromptJson('{"segmen":[{"prompt":"@Gambar1 tunjukkan @Gambar2 dekat saku"}]}', [10]).prompts[0], 'tunjukkan foto kedua dekat saku');
const f2 = finalPrompt('@Gambar1 berputar', { n: 2, lock: 'kemeja hijau, taman' });
assert.match(f2, /^@Gambar1 adalah frame terakhir klip sebelumnya/); assert.match(f2, /pakaian identik/); assert.match(f2, /kemeja hijau, taman/); assert.ok(!/@Gambar1 .*@Gambar1/.test(f2));
assert.ok(finalPrompt('x'.repeat(3000), { n: 2 }).length <= 1400);
assert.equal(fallbackPrompts([10, 10], 'jalan').prompts.length, 2);
console.log('✓ 1. segmen, rasio, durasi dari perintah, prompt ChatGPT 1-2 foto, prompt lanjutan + akhiran satu-take');

// ---- 2. sambungan mulus: video asli 12 dtk dipotong jadi 2 klip yang saling berbagi 1 frame (seperti klip Vids berantai)
const src = path.join(tmp, 'asli.mp4');
ff('-f', 'lavfi', '-i', 'testsrc2=s=360x640:d=12:r=30', '-f', 'lavfi', '-i', 'sine=f=440:d=12', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', src);
const c1 = path.join(tmp, 'k1.mp4'), c2 = path.join(tmp, 'k2.mp4');
ff('-i', src, '-t', '6', '-c:v', 'libx264', '-c:a', 'aac', c1);
ff('-ss', '5.9667', '-i', src, '-c:v', 'libx264', '-c:a', 'aac', c2);   // klip 2 mulai dari frame terakhir klip 1
const out = path.join(tmp, 'mulus.mp4');
const j = await joinSeamless([c1, c2], out, { W: 360, H: 640, secs: [6, 6.03] });
assert.ok(Math.abs(j.duration - 12) < 0.2, 'durasi ' + j.duration);
const tiny = spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-i', out, '-i', src, '-lavfi', '[0:v][1:v]psnr', '-f', 'null', '-'], { encoding: 'utf8' });
const psnr = /average:([\d.]+|inf)/.exec(spawnSync('ffmpeg', ['-nostdin', '-i', out, '-i', src, '-lavfi', '[0:v]trim=end=11.9[a];[1:v]trim=end=11.9[b];[a][b]psnr', '-f', 'null', '-'], { encoding: 'utf8' }).stderr);
assert.ok(psnr && (psnr[1] === 'inf' || Number(psnr[1]) > 25), 'video gabungan harus tetap selaras dengan aslinya (tanpa frame ganda/loncat), PSNR=' + psnr?.[1]);
const withAudio = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', out], { encoding: 'utf8' }).stdout.trim();
assert.ok(withAudio, 'audio ada');
const music = path.join(tmp, 'musik.m4a'); ff('-f', 'lavfi', '-i', 'sine=f=220:d=3', music);
const jm = await joinSeamless([c1, c2], path.join(tmp, 'musik.mp4'), { W: 360, H: 640, secs: [6, 6.03], audio: 'musik', music });
assert.ok(Math.abs(jm.duration - 12) < 0.25, 'mode musik: durasi ' + jm.duration);
console.log('✓ 2. sambungan mulus (PSNR ' + psnr[1] + ' dB terhadap video asli, durasi ' + j.duration.toFixed(2) + ' dtk); mode satu-musik');

// ---- 2b. pemeriksaan sambungan pada klip Vids ASLI milik pemilik (fixture kecil)
const kid = path.join(FIX, 'satu-take.mp4'), banyak = path.join(FIX, 'banyak-potongan.mp4');
assert.deepEqual(await detectCuts(kid), [], 'klip satu-take Vids tidak boleh dianggap punya potongan');
const cuts = await detectCuts(banyak);
assert.ok(cuts.length >= 2 && cuts.every(c => c.score > 0.3), 'klip berpotongan harus terdeteksi: ' + JSON.stringify(cuts));
{
  // frame terakhir persis: lebih dekat ke frame akhir daripada ke frame 0,2 dtk sebelumnya (yang dulu dipakai lastFrame)
  const L = path.join(tmp, 'last.jpg'); assert.ok(await exactLastFrame(kid, L));
  const d = dur(kid), at = t => { const f = path.join(tmp, `at${t}.jpg`); ff('-ss', String(t), '-i', kid, '-frames:v', '1', f); return f; };
  const dEnd = await frameDiff(L, at(d - 0.05)), dOld = await frameDiff(L, at(d - 0.6));
  assert.ok(dEnd < 0.03 && dEnd < dOld, `frame terakhir persis: selisih ke akhir ${dEnd.toFixed(3)} vs 0,6 dtk sebelumnya ${dOld.toFixed(3)}`);
  // lanjutan sebenarnya (3 dtk terakhir klip yang sama): lolos. Pose berubah banyak tapi adegan sama: tetap lolos. Adegan lain: gagal.
  const cont = path.join(tmp, 'lanjutan.mp4'); ff('-ss', String(d - 3), '-i', kid, '-c:v', 'libx264', '-an', cont);
  const lastOfFirst = path.join(tmp, 'last-first.jpg'); ff('-ss', '3', '-i', kid, '-frames:v', '1', lastOfFirst);   // "klip 1 berakhir" di detik 3, klip lanjutan dimulai dari d-3 (pose lain, adegan sama)
  const good = await seamCheck(cont, { prevLast: lastOfFirst, dir: tmp });
  assert.ok(good.ok, 'adegan sama harus lolos: ' + JSON.stringify(good));
  const bad = await seamCheck(banyak, { prevLast: L, dir: tmp });
  assert.ok(!bad.ok && bad.cuts.length >= 2 && bad.diff > 0.13 && bad.issues.length === 2, 'klip berpotongan + adegan lain harus ditolak: ' + JSON.stringify(bad));
  const diffOnly = path.join(tmp, 'adegan-lain.mp4'); ff('-ss', '0', '-t', '3.5', '-i', banyak, '-c:v', 'libx264', '-an', diffOnly);   // 3,5 dtk pertama: satu take tetapi orang/latar lain
  const other = await seamCheck(diffOnly, { prevLast: L, dir: tmp });
  assert.ok(!other.ok && other.cuts.length === 0 && other.diff > 0.13, 'satu take tapi orang/latar lain harus ditolak: ' + JSON.stringify(other));
  console.log(`✓ 2b. klip Vids asli: satu-take 0 potongan, klip berpotongan ${cuts.length} terdeteksi; frame terakhir persis (selisih ${dEnd.toFixed(3)}); sambungan adegan sama lolos (${good.diff.toFixed(3)}), adegan lain ditolak (${other.diff.toFixed(3)})`);
}

// ---- 3. alur lengkap lewat API dengan provider "vids" tiruan
const calls = [];
const badCalls = new Set();   // nomor panggilan provider yang menghasilkan klip patah (berpotongan + adegan lain)
let goodN = 0;
const quotaAccounts = new Set();   // nomor akun Google yang kuota Vids-nya habis
registerProvider('vids', { label: 'vids tiruan', url: 'about:blank', async generate(page, a) {
  calls.push({ prompt: a.prompt, ref: a.refImage, refs: a.refImages, aspect: a.aspect, userIndex: a.userIndex });
  if (quotaAccounts.has(a.userIndex)) throw new Error('quota: kuota Video AI Google Vids habis');
  const tmpOut = a.outPath.replace(/\.mp4$/, '.tmp.mp4');
  if (badCalls.has(calls.length)) ff('-i', banyak, '-t', String(6.5 + calls.length * 0.1), '-vf', 'scale=360:640', '-c:v', 'libx264', '-an', tmpOut);   // tiap generate Vids menghasilkan video berbeda
  else ff('-ss', String(goodN++ * 5.9667), '-i', src, '-t', '6', '-c:v', 'libx264', '-c:a', 'aac', tmpOut);
  fs.renameSync(tmpOut, a.outPath); return a.outPath;
} });
async function harness(name, runChat) {
  const root = path.join(tmp, name); fs.mkdirSync(root, { recursive: true });
  const api = createVideoApi({ ensureBrowser: async () => ({ newPage: async () => ({ close: async () => {}, screenshot: async () => {}, locator: () => ({ innerText: async () => '' }), url: () => 'about:blank' }) }), runChat, runUpload: async () => ({}), root });
  const server = createServer(async (rq, rs) => { if (await api.handle(rq, rs, new URL(rq.url, 'http://x'))) return; rs.writeHead(404).end(); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { post: async (p, b) => (await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).json(), get: async p => (await fetch(base + p)).json(), close: () => server.close() };
}
const jpg = (w, h) => { const f = path.join(tmp, `foto${w}x${h}.jpg`); ff('-f', 'lavfi', '-i', `testsrc2=s=${w}x${h}:d=1`, '-frames:v', '1', f); return 'data:image/jpeg;base64,' + fs.readFileSync(f).toString('base64'); };
{
  const chatCalls = [];
  const h = await harness('t3', async a => { chatCalls.push(a); return '{"kunci":"anak laki-laki, kemeja hijau, celana krem, teras kayu","segmen":[{"n":1,"sec":6,"prompt":"@Gambar1 berjalan ke depan seperti model memperagakan celana"},{"n":2,"sec":6,"prompt":"@Gambar1 berhenti, berputar pelan, tersenyum ke kamera"}]}'; });
  const r = await h.post('/video/vids/start', { photo: jpg(360, 640), totalSec: 12, note: 'model memperagakan celana', userIndex: 1 });
  assert.ok(r.ok, JSON.stringify(r)); assert.equal(r.aspect, '9:16'); assert.deepEqual(r.segments, [6, 6]);
  const job = await waitFor(async () => { const x = (await h.get('/video/' + r.id)).job; return ['waiting_qc', 'error', 'needs_attention'].includes(x.status) && x; }, 60000, 'job selesai');
  assert.equal(job.status, 'waiting_qc', JSON.stringify(job.log.slice(-4)));
  assert.equal(chatCalls[0].target, 'chatgpt'); assert.equal(chatCalls[0].files.length, 1, 'foto dikirim ke ChatGPT');
  assert.equal(calls.length, 2); assert.equal(calls[0].aspect, '9:16'); assert.equal(calls[0].userIndex, 1);
  assert.match(calls[0].ref, /referensi\.jpg$/, 'klip 1 memakai foto asli');
  assert.match(calls[1].ref, /-last\.jpg$/, 'klip 2 memakai frame terakhir klip 1 sebagai @Gambar1');
  assert.match(calls[0].prompt, /^@Gambar1 berjalan ke depan/); assert.match(calls[1].prompt, /^@Gambar1 adalah frame terakhir klip sebelumnya.*teras kayu.*berputar pelan/s);
  assert.ok(Math.abs(job.final.duration - 11.96) < 0.3, 'final ' + job.final.duration);
  assert.ok(job.final.notes.some(n => /disambung mulus/.test(n)));
  console.log('✓ 3. foto → ChatGPT → 2 klip berantai (frame terakhir jadi @Gambar1) → final ' + job.final.duration.toFixed(2) + ' dtk');
  h.close();
}
{
  calls.length = 0; goodN = 0;
  const h = await harness('t4', async () => { throw new Error('chatgpt: belum login'); });
  const r = await h.post('/video/vids/start', { photo: jpg(640, 360), totalSec: 8, note: 'produk berputar di meja' });
  assert.equal(r.aspect, '16:9'); assert.deepEqual(r.segments, [8]);
  const job = await waitFor(async () => { const x = (await h.get('/video/' + r.id)).job; return ['waiting_qc', 'error', 'needs_attention'].includes(x.status) && x; }, 60000, 'job selesai');
  assert.equal(job.status, 'waiting_qc'); assert.match(calls[0].prompt, /^@Gambar1 produk berputar di meja/);
  assert.ok(job.warnings.some(w => /tidak dibuat ChatGPT/.test(w)), 'peringatan bila ChatGPT gagal');
  assert.equal(calls[0].aspect, '16:9');
  console.log('✓ 4. foto lanskap → rasio 16:9; ChatGPT gagal → arahan pemilik dipakai + peringatan');
  h.close();
}
const chat2 = async () => '{"kunci":"anak laki-laki, kemeja hijau, celana krem tactical, teras kayu","segmen":[{"n":1,"sec":6,"prompt":"@Gambar1 berjalan pelan ke depan, tangan menunjuk saku celana"},{"n":2,"sec":6,"prompt":"@Gambar1 berhenti, berputar pelan, tersenyum"}]}';
{
  // ---- 6. SATU PERINTAH: 2 foto + perintah (durasi dibaca dari perintah); klip 2 patah di percobaan pertama -> dibuat ulang otomatis
  calls.length = 0; goodN = 0; badCalls.clear(); badCalls.add(2);
  const chatCalls = [];
  const h = await harness('t6', async a => { chatCalls.push(a); return chat2(); });
  const r = await h.post('/video/vids/start', { photos: [jpg(360, 640), jpg(300, 300)], command: 'iklan celana tactical 12 detik, model berjalan' });
  assert.ok(r.ok, JSON.stringify(r)); assert.equal(r.photos, 2); assert.equal(r.totalSec, 12); assert.equal(r.durationFrom, 'perintah'); assert.deepEqual(r.segments, [6, 6]); assert.equal(r.aspect, '9:16');
  const job = await waitFor(async () => { const x = (await h.get('/video/' + r.id)).job; return ['waiting_qc', 'error', 'needs_attention'].includes(x.status) && x; }, 90000, 'job 2 foto selesai');
  assert.equal(job.status, 'waiting_qc', JSON.stringify(job.log.slice(-5)));
  assert.equal(chatCalls[0].files.length, 2, 'kedua foto dikirim ke ChatGPT'); assert.match(chatCalls[0].prompt, /Ada 2 foto terlampir/); assert.match(chatCalls[0].prompt, /iklan celana tactical 12 detik/);
  assert.equal(calls.length, 3, 'klip1 + klip2 patah + klip2 diulang');
  assert.equal(calls[0].refs.length, 2); assert.match(calls[0].refs[0], /referensi\.jpg$/); assert.match(calls[0].refs[1], /referensi-2\.jpg$/);
  assert.equal(calls[1].refs.length, 3); assert.match(calls[1].refs[0], /-last\.jpg$/); assert.match(calls[1].refs[1], /referensi\.jpg$/); assert.match(calls[1].refs[2], /referensi-2\.jpg$/);
  assert.match(calls[0].prompt, /@Gambar2 adalah foto acuan kedua/); assert.match(calls[1].prompt, /@Gambar2–@Gambar3 adalah foto acuan asli/);
  assert.ok(!/DILARANG/.test(calls[1].prompt) && /DILARANG/.test(calls[2].prompt), 'percobaan ulang memakai prompt lebih ketat');
  assert.ok(job.scenes[1].seam.ok && job.scenes[1].seam.redos === 1, JSON.stringify(job.scenes[1].seam));
  assert.ok(job.log.some(l => /sambungan patah/.test(l)) && job.log.some(l => /Adegan 2: sambungan baik/.test(l)));
  assert.ok(job.warnings.some(w => /^Foto ke-2/.test(w)));
  assert.ok(Math.abs(job.final.duration - 11.96) < 0.3, 'final ' + job.final.duration); assert.ok(job.final.notes.some(n => /pemeriksaan sambungan: klip 1→2/.test(n)));
  console.log('✓ 6. satu perintah: 2 foto + durasi dari perintah; klip patah terdeteksi lalu dibuat ulang (prompt diperketat); final ' + job.final.duration.toFixed(2) + ' dtk');
  h.close();
}
{
  // ---- 7. klip tetap patah setelah batas ulang: tidak macet, dipakai dengan peringatan jelas
  calls.length = 0; goodN = 0; badCalls.clear(); [2, 3, 4].forEach(n => badCalls.add(n));
  const h = await harness('t7', async () => chat2());
  const r = await h.post('/video/vids/start', { photo: jpg(360, 640), totalSec: 12 });
  const job = await waitFor(async () => { const x = (await h.get('/video/' + r.id)).job; return ['waiting_qc', 'error', 'needs_attention'].includes(x.status) && x; }, 90000, 'job 7 selesai');
  assert.equal(job.status, 'waiting_qc', JSON.stringify(job.log.slice(-5))); assert.equal(calls.length, 4);
  assert.ok(job.warnings.some(w => /^Adegan 2: sambungan masih kurang mulus setelah 2x diulang/.test(w)), JSON.stringify(job.warnings));
  assert.equal(calls[1].refs.length, 1, '1 foto tanpa kunci identitas: klip lanjutan hanya @Gambar1 = frame terakhir');
  console.log('✓ 7. sambungan tetap patah setelah 2x ulang → klip dipakai + peringatan (tidak macet)');
  h.close();
}
{
  // ---- 8. kunci identitas (1 foto + anchor): foto asli ikut sebagai @Gambar2 di klip lanjutan
  calls.length = 0; goodN = 0; badCalls.clear();
  const h = await harness('t8', async () => chat2());
  const r = await h.post('/video/vids/start', { photo: jpg(360, 640), totalSec: 12, anchor: true });
  await waitFor(async () => { const x = (await h.get('/video/' + r.id)).job; return ['waiting_qc', 'error', 'needs_attention'].includes(x.status) && x; }, 90000, 'job 8 selesai');
  assert.equal(calls[0].refs.length, 1); assert.equal(calls[1].refs.length, 2); assert.match(calls[1].refs[1], /referensi\.jpg$/); assert.match(calls[1].prompt, /@Gambar2 adalah foto acuan asli/);
  console.log('✓ 8. kunci identitas: foto asli ikut sebagai @Gambar2 di klip lanjutan');
  h.close();
}
{
  // ---- 9. kuota Vids: tidak ada rotasi akun untuk melewati batas; status tersimpan lintas restart
  calls.length = 0; goodN = 0; badCalls.clear(); quotaAccounts.clear(); quotaAccounts.add(0);
  const h = await harness('t9', async () => chat2());
  const r = await h.post('/video/vids/start', { photo: jpg(360, 640), totalSec: 5, accounts: [0, 1, 2] });
  await waitFor(() => {
    const sf = path.join(tmp, 't9', 'provider-state.json');
    if (!fs.existsSync(sf)) return false;
    try { return JSON.parse(fs.readFileSync(sf, 'utf8')).vids?.kind === 'quota'; } catch { return false; }
  }, 30000, 'status kuota tersimpan');
  const job = (await h.get('/video/' + r.id)).job;
  assert.deepEqual(calls.map(c => c.userIndex), [0], 'hanya profil yang dipilih yang digunakan');
  assert.equal(job.vidsUser, 0);
  assert.deepEqual(job.vidsUsers, [0], 'daftar profil disederhanakan ke satu profil untuk pekerjaan ini');
  const h2 = await harness('t9', async () => chat2());
  const provider = (await h2.get('/video/providers')).providers.find(x => x.name === 'vids');
  assert.equal(provider.available, false, 'status kuota bertahan setelah bridge dimulai ulang');
  assert.equal(provider.why.includes('kuota'), true);
  quotaAccounts.clear();
  console.log('✓ 9. kuota Vids tidak memicu rotasi akun; profil terpilih dan status kuota bertahan lintas restart');
  h.close(); h2.close();
}
{ const h = await harness('t5', async () => ''); const r = await h.post('/video/vids/start', { totalSec: 10 }); assert.equal(r.ok, false); h.close(); console.log('✓ 5. tanpa foto ditolak'); }
fs.rmSync(tmp, { recursive: true, force: true });
console.log('SEMUA TES VIDS AI LULUS');
