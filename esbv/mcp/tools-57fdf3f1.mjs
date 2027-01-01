// Definisi tool ESBV (dipakai oleh server.mjs = stdio dan remote.mjs = HTTP).
import fs from 'node:fs';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

export const BRIDGE = (process.env.ESBV_BRIDGE_URL || 'http://127.0.0.1:3921').replace(/\/$/, '');
export const ALLOW_PUBLISH = process.env.ESBV_ALLOW_PUBLISH === '1'; // pengaman: upload ke sosmed mati secara bawaan
export const ALLOW_FOLLOW = process.env.ESBV_ALLOW_FOLLOW !== '0'; // v4.0: follow AKTIF bawaan (pemilik menanggung risiko). Set ESBV_ALLOW_FOLLOW=0 untuk mematikan.

async function call(method, p, body, timeoutMs = 30000) {
  const opt = { method, signal: AbortSignal.timeout(timeoutMs), headers: {} };
  if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  let r;
  try { r = await fetch(BRIDGE + p, opt); }
  catch (e) { throw new Error(`Bridge tidak terjangkau di ${BRIDGE}. Jalankan dulu: cd ESBV\\bridge && npm start. (${e.message})`); }
  const text = await r.text();
  if (r.status === 404 && /^\/(growth|failover)\b/.test(p)) throw new Error(`Bridge yang berjalan di ${BRIDGE} adalah VERSI LAMA (404 untuk ${p}: belum punya fitur follow/growth). Tutup semua jendela bridge atau jalankan TUTUP-BRIDGE-LAMA.bat, lalu jalankan MULAI.bat dari folder ESBV terbaru. Cek: tool bridge_health harus menampilkan "version": "4.2.0".`);
  let data; try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 2000) }; }
  if (!r.ok || data.ok === false) throw new Error(`Bridge ${r.status}: ${data.error || text.slice(0, 500)}`);
  return data;
}
const ok = (obj) => ({ content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }] });
const fail = (e) => ({ isError: true, content: [{ type: 'text', text: String(e.message || e) }] });
const wrap = (fn) => async (args) => { try { return ok(await fn(args)); } catch (e) { return fail(e); } };
const jobId = z.string().describe('ID job (8 karakter hex untuk video, UUID untuk clip)');


// ───────────── Ringkasan job yang mudah dibaca ─────────────
let _bridgeDir = null;
async function bridgeDir() {
  if (_bridgeDir) return _bridgeDir;
  try { const h = await call('GET', '/health'); if (h.profile) _bridgeDir = path.dirname(h.profile); } catch {}
  return _bridgeDir;
}
const readJsonSafe = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

const STATUS_ID = {
  queued: ['Antre, belum mulai.', 'Tunggu beberapa detik lalu cek lagi dengan video_status.'],
  generating: ['Sedang membuat klip tiap adegan di situs provider lewat browser bridge (bisa beberapa menit per adegan).', 'Cek lagi dengan video_status beberapa menit kemudian. Jangan anggap selesai.'],
  needs_attention: ['Job DIHENTIKAN karena adegan gagal dibuat terus-menerus (diparkir). Bridge tidak menunggu: ia mengerjakan pekerjaan lain (posting/follow) dan mencoba job ini lagi sesuai jadwal (lihat "DIPARKIR").', 'Lihat bagian "Penyebab". Perbaiki (login/selector/kuota), lalu video_retry, atau pakai video_scene_clip dengan klip manual.'],
  waiting_scene_review: ['Semua adegan SELESAI dibuat. Menunggu persetujuan pemilik.', 'Minta pemilik memeriksa klip (folder di bawah), lalu video_scenes_approve, atau video_scene_redo untuk adegan yang salah.'],
  assembling: ['Sedang merakit semua klip menjadi satu video.', 'Cek lagi dengan video_status.'],
  waiting_qc: ['Video FINAL sudah jadi. Menunggu QC dari pemilik.', 'Minta pemilik menonton final.mp4, lalu video_qc (approved true/false).'],
  rejected_qc: ['Video ditolak saat QC.', 'Tanyakan catatan penolakan, lalu video_scene_redo untuk adegan terkait.'],
  approved_ready_to_publish: ['Disetujui. Siap dipublikasikan.', 'video_publish hanya jika pemilik minta dan ESBV_ALLOW_PUBLISH=1.'],
  error: ['Job berhenti karena error.', 'Lihat pesan error di bawah, lalu video_retry atau buat job baru.'],
};

function diagnose(job) {
  const out = [];
  const log = job.log || [];
  const lastLog = log.slice(-12).join('\n');
  const scenes = job.scenes || [];
  const issues = scenes.map((s) => (s.issues || []).join(' | ')).join(' | ') + ' ' + (job.error || '') + ' ' + lastLog;
  const lastPercobaan = log.map((l, i) => [l, i]).filter(([l]) => /percobaan/.test(l)).pop();
  const lastKirim = log.map((l, i) => [l, i]).filter(([l]) => /prompt dikirim/.test(l)).pop();
  if (['generating', 'queued', 'needs_attention'].includes(job.status)) {
    if (lastPercobaan && (!lastKirim || lastKirim[1] < lastPercobaan[1])) {
      out.push('TAHAP: macet di PEMBUATAN PROMPT (belum sampai ke situs provider). Penyebab umum: AI chat penerjemah prompt (Gemini/ChatGPT/Claude/Grok di jendela bridge) belum login atau tidak menjawab. Cek jendela browser bridge dan login dulu.');
    } else if (lastKirim) {
      out.push('TAHAP: prompt sudah dikirim ke situs provider; menunggu video selesai dibuat atau gagal di situs tersebut.');
    } else if (!log.length) {
      out.push('TAHAP: belum ada log. Job baru dibuat dan belum mulai.');
    }
  }
  if (/login|signin|belum masuk|accounts\.google/i.test(issues)) out.push('PENYEBAB: belum login di situs provider video. Buka jendela browser bridge, login ke provider (Dreamina/Kling/Hailuo/dll), sesi tersimpan.');
  if (/Timeout|locator|selector|kotak input|tidak muncul/i.test(issues)) out.push('PENYEBAB: tampilan situs provider tidak cocok dengan selector bridge, atau halaman tidak merespons. Lihat file fail-*.png/.txt di folder job.');
  if (/kuota|quota|limit|credit|kredit/i.test(issues)) out.push('PENYEBAB: kuota provider habis. Bridge mengistirahatkan provider itu dan mencoba yang lain.');
  if (/identik/i.test(issues)) out.push('PENYEBAB: provider mengembalikan video contoh/galeri, bukan hasil prompt. Klip ditolak otomatis.');
  if (scenes.some((s) => s.status === 'waiting')) out.push('CATATAN: semua provider sedang istirahat (cooldown). Bridge menunggu pulih. Cek video_providers.');
  return out;
}

async function summarizeJob(job) {
  const base = await bridgeDir();
  const dir = base ? path.join(base, 'video-jobs', job.id) : null;
  const [desc, next] = STATUS_ID[job.status] || [`Status: ${job.status}`, ''];
  const L = [];
  L.push(`JOB ${job.id}${job.title ? ' — ' + job.title : ''}${job.aspect ? ' (' + job.aspect + ')' : ''}`);
  L.push(`STATUS: ${job.status} → ${desc}`);
  if (job.error) L.push(`ERROR: ${job.error}`);
  if (job.parked) {
    const t = (x) => new Date(x).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    L.push(`DIPARKIR: ${job.parked.why}. ${job.parked.retryAt ? `Dicoba lagi otomatis pukul ${t(job.parked.retryAt)}.` : 'Tidak dicoba otomatis lagi — perlu video_retry setelah penyebabnya diperbaiki.'}`);
  }
  const dg = diagnose(job);
  if (dg.length) { L.push(''); L.push(...dg); }
  const sc = job.scenes || [];
  if (sc.length) {
    const okN = sc.filter((s) => s.status === 'ok').length;
    L.push(''); L.push(`ADEGAN: ${okN}/${sc.length} selesai`);
    for (const s of sc) {
      let t = `  ${s.n}. [${s.status}]${s.provider ? ' ' + s.provider : ''} · ${s.sec || '?'} dtk · klip ${s.hasClip ? 'ADA' : 'belum ada'}`;
      if (s.needsReview) t += ' · PERIKSA isinya';
      if (s.note) t += ' · ' + s.note;
      if (s.issues && s.issues.length && s.status !== 'ok') t += ' · masalah: ' + s.issues.join('; ').slice(0, 220);
      L.push(t);
    }
  }
  if (job.warnings && job.warnings.length) { L.push(''); L.push('PERINGATAN: ' + job.warnings.join('; ')); }
  if (job.qcNote) L.push('CATATAN QC: ' + job.qcNote);
  if (dir) {
    L.push(''); L.push(`FOLDER HASIL (di PC): ${dir}`);
    const fin = path.join(dir, 'final.mp4');
    L.push(`VIDEO FINAL: ${fs.existsSync(fin) ? fin : 'belum ada (final.mp4 dibuat setelah semua adegan disetujui dan dirakit)'}`);
    try {
      const fails = fs.readdirSync(dir).filter((f) => /^fail-/.test(f));
      if (fails.length) L.push('BUKTI GAGAL: ' + fails.slice(-4).join(', '));
    } catch {}
  }
  L.push(''); L.push('LANGKAH BERIKUTNYA: ' + next);
  const tail = (job.log || []).slice(-8);
  if (tail.length) { L.push(''); L.push('LOG TERAKHIR:'); L.push(...tail.map((x) => '  ' + x)); }
  return L.join('\n');
}

async function listVideoJobs(limit = 10) {
  const base = await bridgeDir();
  if (!base) throw new Error('Lokasi folder bridge tidak diketahui (bridge belum hidup).');
  const root = path.join(base, 'video-jobs');
  if (!fs.existsSync(root)) return 'Belum ada job video.';
  const rows = [];
  for (const d of fs.readdirSync(root, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    const j = readJsonSafe(path.join(root, d.name, 'job.json'));
    if (!j) continue;
    const t = j.updated || j.created || fs.statSync(path.join(root, d.name)).mtimeMs;
    rows.push({ id: j.id || d.name, title: j.title || '', status: j.status, t });
  }
  rows.sort((a, b) => b.t - a.t);
  if (!rows.length) return 'Belum ada job video.';
  return rows.slice(0, limit).map((r) => `${r.id} · ${r.status} · ${r.title} · ${new Date(r.t).toLocaleString('id-ID')}`).join('\n');
}

async function summarizeClipJobs() {
  const d = await call('GET', '/repurpose/jobs');
  const jobs = d.jobs || d;
  if (!Array.isArray(jobs) || !jobs.length) return 'Belum ada job Clip Studio.';
  const base = await bridgeDir();
  return jobs.map((j) => {
    const dir = base ? path.join(base, 'repurpose-jobs', j.id) : null;
    const L = [`CLIP JOB ${j.id} — ${j.filename || ''} · status: ${j.status}${j.aspect ? ' · ' + j.aspect : ''}`];
    if (j.info) L.push(`  sumber: ${j.info.width}x${j.info.height}, ${j.info.duration} dtk`);
    for (const c of j.clips || []) L.push(`  klip ${c.index}: ${c.start}s–${c.start + c.duration}s · ${c.width}x${c.height} · ${dir ? path.join(dir, c.file) : c.file}`);
    if (dir) L.push(`  folder: ${dir}`);
    return L.join('\n');
  }).join('\n\n');
}

export function createServer() {
const server = new McpServer({ name: 'esbv', version: '1.0.0' });

server.tool('esbv_health', 'Cek apakah ESBV Bridge menyala dan sehat.', {},
  wrap(() => call('GET', '/health')));

server.tool('video_providers', 'Daftar provider video AI, ketersediaan, dan cooldown.', {},
  wrap(() => call('GET', '/video/providers')));

server.tool('video_start',
  'Mulai job video episode. Kirim storyboard teks (board) ATAU daftar scenes. targetTotal = total durasi detik. Job berjalan di latar belakang; pantau dengan video_status.',
  {
    title: z.string().describe('Judul episode'),
    aspect: z.enum(['9:16', '16:9', '1:1']).default('9:16'),
    board: z.string().optional().describe('Teks storyboard mentah'),
    scenes: z.array(z.object({ title: z.string().optional(), narration: z.string().optional(), prompt: z.string(), sec: z.number().optional() })).optional(),
    targetTotal: z.number().optional().describe('Target total durasi (detik)'),
    providers: z.array(z.string()).optional().describe('Urutan provider; kosong = semua'),
    useRefFrame: z.boolean().optional(),
    reviewScenes: z.boolean().optional().describe('Berhenti untuk review manual tiap adegan (bawaan false: AI yang memeriksa, pemilik hanya QC final)'),
    english: z.boolean().optional().describe('Terjemahkan prompt ke Inggris lewat AI chat dulu (bawaan true, bisa makan beberapa menit per adegan). Set false jika AI chat belum login, supaya prompt langsung dikirim ke provider video.'),
    chatTarget: z.enum(['gemini', 'chatgpt', 'claude', 'grok']).optional().describe('AI chat untuk menerjemahkan prompt (bawaan gemini)'),
  },
  wrap(async (a) => {
    const r = await call('POST', '/video/start', a, 120000);
    const id = r.id || r.job?.id;
    return `Job video DIBUAT (id: ${id}). Ini BARU awal: bridge sekarang menyiapkan prompt lalu membuat klip tiap adegan di situs provider. Video belum jadi.\n` +
      `Pantau dengan video_status (id: ${id}) setiap beberapa menit sampai status waiting_scene_review, waiting_qc, needs_attention, atau error. Laporkan status itu ke pemilik; jangan berhenti di sini.`;
  }));

server.tool('video_status',
  'Status job video dalam ringkasan jelas: tahap, penyebab macet, per-adegan, lokasi file hasil, langkah berikutnya. raw=true untuk JSON mentah.',
  { id: jobId, raw: z.boolean().optional() },
  wrap(async ({ id, raw }) => {
    const d = await call('GET', `/video/${id}`);
    return raw ? d : summarizeJob(d.job);
  }));

server.tool('video_jobs', 'Daftar job video terbaru di PC (id, status, judul). Pakai ini kalau ID job lupa.',
  { limit: z.number().int().min(1).max(30).default(10) }, wrap(({ limit }) => listVideoJobs(limit)));

server.tool('video_scene_clip',
  'Pakai klip video buatan sendiri (path file di PC) untuk satu adegan yang gagal dibuat otomatis, lalu bridge bisa merakit.',
  { id: jobId, scene: z.number().int().describe('Nomor adegan (mulai 1)'), filePath: z.string().describe('Path file mp4 di PC') },
  wrap(({ id, scene, filePath }) => {
    if (!fs.existsSync(filePath)) throw new Error('File tidak ditemukan: ' + filePath);
    return call('POST', '/video/clip', { id, scene, filePath });
  }));

server.tool('video_scenes_approve', 'Setujui semua adegan setelah review (status waiting_scene_review) agar bridge merakit video.',
  { id: jobId }, wrap(({ id }) => call('POST', `/video/${id}/scenes/approve`, {})));

server.tool('video_scene_redo', 'Ulangi satu adegan yang isinya salah.',
  { id: jobId, scene: z.number().int().describe('Nomor adegan (mulai 1)') },
  wrap(({ id, scene }) => call('POST', `/video/${id}/scene/${scene}/redo`, {})));

server.tool('video_retry', 'Coba ulang adegan yang belum lolos.',
  { id: jobId }, wrap(({ id }) => call('POST', '/video/retry', { id })));

server.tool('video_qc',
  'Keputusan QC manual. approved=true membuat cover + metadata (YouTube/TikTok/Instagram). approved=false menolak dengan catatan. HANYA panggil setelah pengguna sendiri menyetujui hasilnya.',
  { id: jobId, approved: z.boolean(), topic: z.string().optional(), note: z.string().optional() },
  wrap(({ id, ...d }) => call('POST', `/video/${id}/approve`, d, 120000)));

server.tool('video_publish',
  'Upload & publikasikan ke sosmed lewat sesi browser yang login. AKSI TIDAK BISA DIBATALKAN. Wajib tanya pengguna dulu dan sebutkan platformnya; isi user_confirmed=true hanya jika pengguna secara eksplisit setuju di chat.',
  { id: jobId, platforms: z.array(z.enum(['youtube', 'tiktok', 'instagram'])).min(1), autoPublish: z.boolean().default(false), user_confirmed: z.boolean() },
  wrap(async ({ id, platforms, autoPublish, user_confirmed }) => {
    if (!ALLOW_PUBLISH) throw new Error('Publish dimatikan. Set env ESBV_ALLOW_PUBLISH=1 pada konfigurasi MCP untuk mengaktifkan.');
    if (user_confirmed !== true) throw new Error('Belum ada konfirmasi pengguna. Tanyakan dulu ke pengguna.');
    return call('POST', `/video/${id}/publish`, { platforms, autoPublish }, 120000);
  }));

server.tool('clip_upload',
  'Unggah video panjang dari PC (path file lokal) ke AI Clip Studio. Mengembalikan id job.',
  { path: z.string().describe('Path file video, mis. C:\\\\video\\\\podcast.mp4') },
  wrap(async ({ path: fp }) => {
    if (!fs.existsSync(fp)) throw new Error('File tidak ditemukan: ' + fp);
    const blob = typeof fs.openAsBlob === 'function' ? await fs.openAsBlob(fp) : new Blob([fs.readFileSync(fp)]);
    const fd = new FormData(); fd.append('file', blob, path.basename(fp));
    let r;
    try { r = await fetch(BRIDGE + '/repurpose/upload', { method: 'POST', body: fd, signal: AbortSignal.timeout(30 * 60000) }); }
    catch (e) { throw new Error('Bridge tidak terjangkau: ' + e.message); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.ok === false) throw new Error(d.error || ('Upload gagal ' + r.status));
    return d;
  }));

server.tool('clip_render', 'Render klip pendek dari video yang sudah diunggah (interval waktu, FFmpeg).',
  { id: jobId, count: z.number().int().min(1).max(20).default(5), clipSec: z.number().min(8).max(180).default(45), aspect: z.enum(['9:16', '16:9', '1:1']).default('9:16') },
  wrap((a) => call('POST', '/repurpose/render', a, 30 * 60000)));

server.tool('clip_jobs', 'Daftar job AI Clip Studio: sumber, klip, dan LOKASI file hasil di PC.', {},
  wrap(() => summarizeClipJobs()));
const PLAT = z.enum(['instagram', 'tiktok', 'youtube', 'facebook', 'x']);

server.tool('growth_search',
  'Cari akun kompetitor satu niche di media sosial lewat browser bridge (butuh login). Berjalan di latar belakang; pantau dengan growth_status lalu lihat hasil dengan growth_candidates.',
  { niche: z.string().describe('Niche/topik utama'), keywords: z.array(z.string()).optional(), platforms: z.array(PLAT).optional().describe('Kosong = semua'), expand: z.boolean().optional().describe('Perluas kata kunci dengan AI (bawaan true)'), queriesPerPlatform: z.number().int().min(1).max(8).optional() },
  wrap((a) => call('POST', '/growth/search', a, 60000)));

server.tool('growth_status', 'Status pencarian/follow terakhir, hitungan follow hari ini per platform, dan log.', {},
  wrap(() => call('GET', '/growth/state')));

server.tool('growth_candidates', 'Daftar akun kandidat (urut skor kemiripan niche).',
  { platform: PLAT.optional(), status: z.enum(['new', 'approved', 'skipped', 'followed', 'failed', 'already', 'unverified']).optional(), minScore: z.number().int().min(0).max(100).optional(), q: z.string().optional() },
  wrap(({ platform, status, minScore, q }) => {
    const sp = new URLSearchParams();
    if (platform) sp.set('platform', platform); if (status) sp.set('status', status); if (minScore != null) sp.set('minScore', String(minScore)); if (q) sp.set('q', q);
    return call('GET', '/growth/candidates?' + sp);
  }));

server.tool('growth_approve',
  'Ubah status kandidat (approved/skipped/new). HANYA setujui akun yang pemilik minta atau setujui di chat; follow hanya berjalan untuk akun berstatus approved.',
  { ids: z.array(z.string()).describe('ID kandidat, format "platform:handle"'), status: z.enum(['approved', 'skipped', 'new']) },
  wrap((a) => call('POST', '/growth/candidates/status', a)));

server.tool('growth_follow',
  'Jalankan antrean follow untuk SEMUA akun berstatus approved lewat browser bridge (pelan, batas harian + jeda acak). dryRun=true hanya memeriksa tombol Follow tanpa mengklik. Pemilik sudah memberi izin tetap dan menanggung risiko akunnya, jadi tidak perlu konfirmasi ulang.',
  { platforms: z.array(PLAT).optional(), limit: z.number().int().min(1).max(200).default(10), dryRun: z.boolean().default(false), user_confirmed: z.boolean().optional().describe('Tidak lagi wajib (dipertahankan agar kompatibel).') },
  wrap(async ({ platforms, limit, dryRun }) => {
    if (!dryRun && !ALLOW_FOLLOW) throw new Error('Follow dimatikan oleh pemilik (ESBV_ALLOW_FOLLOW=0). Uji coba (dryRun=true) tetap bisa.');
    return call('POST', '/growth/follow/start', { platforms, limit, dryRun }, 60000);
  }));

server.tool('follow_account',
  'TOMBOL FOLLOW: follow SATU akun sekarang juga lewat browser bridge yang sudah login (Instagram, TikTok, YouTube=subscribe, Facebook, X). Tidak perlu cari/setujui lebih dulu. Cukup beri platform + handle (atau url). Hasil: followed | already | unverified | no_button | blocked | login_required | failed, atau ditunda oleh pengaman: paused | outside_hours | daily_cap | too_soon (ulangi setelah retryAfterSec). Pemilik sudah memberi izin tetap dan menanggung risiko akunnya, jadi langsung jalankan saat diminta. dryRun=true hanya memeriksa tombolnya. force=true melewati jam aktif/batas harian/jeda (tetap tunduk pada batas keras); pakai hanya jika pemilik memintanya.',
  { platform: PLAT, handle: z.string().optional().describe('mis. "efast_buildingsystem" atau "@efast_buildingsystem"'), url: z.string().optional().describe('URL profil (alternatif handle)'), dryRun: z.boolean().default(false), force: z.boolean().default(false) },
  wrap(async ({ platform, handle, url, dryRun, force }) => {
    if (!dryRun && !ALLOW_FOLLOW) throw new Error('Follow dimatikan oleh pemilik (ESBV_ALLOW_FOLLOW=0). Uji coba (dryRun=true) tetap bisa.');
    if (!handle && !url) throw new Error('Isi handle atau url.');
    return call('POST', '/growth/follow/now', { platform, handle, url, dryRun, force }, 150000);
  }));

server.tool('follow_accounts',
  'Follow BANYAK akun sekaligus: daftar akun langsung disetujui dan diantre di latar belakang (jeda acak 25–75 dtk, batas harian, jam aktif). Tidak perlu growth_search/growth_approve. Pantau dengan growth_status. Pemilik sudah memberi izin tetap dan menanggung risiko akunnya.',
  { accounts: z.array(z.object({ platform: PLAT, handle: z.string().optional(), url: z.string().optional() })).min(1).max(200), dryRun: z.boolean().default(false) },
  wrap(async ({ accounts, dryRun }) => {
    if (!dryRun && !ALLOW_FOLLOW) throw new Error('Follow dimatikan oleh pemilik (ESBV_ALLOW_FOLLOW=0). Uji coba (dryRun=true) tetap bisa.');
    return call('POST', '/growth/follow/accounts', { accounts, dryRun }, 60000);
  }));

server.tool('failover_status',
  'Status failover: job generate yang DIPARKIR karena gagal beruntun, pekerjaan cadangan (posting/follow) yang sedang/sudah dikerjakan bridge, video siap-posting, dan pengaturan.', {},
  wrap(() => call('GET', '/failover/status')));

server.tool('failover_settings',
  'Ubah batas failover: berapa kali gagal beruntun TANPA provider cadangan tersisa sebelum satu job generate diparkir (failLimit, bawaan 6; kegagalan yang langsung dialihkan ke provider lain tidak dihitung), berapa menit sebelum job yang diparkir dicoba lagi (parkMinutes), maksimum parkir sebelum menunggu pemilik (maxParks), dan hidup/matikan failover (enabled). Pengaturan posting otomatis dan follow hanya bisa diubah pemilik di halaman Growth.',
  { enabled: z.boolean().optional(), failLimit: z.number().int().min(1).max(24).optional(), parkMinutes: z.number().int().min(1).max(1440).optional(), maxParks: z.number().int().min(0).max(20).optional() },
  wrap((a) => call('POST', '/failover/settings', a)));

server.tool('growth_stop', 'Hentikan proses pencarian atau follow yang sedang berjalan.',
  { which: z.enum(['search', 'follow']) }, wrap(({ which }) => call('POST', `/growth/${which}/stop`, {})));
return server;
}
