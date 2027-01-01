/**
 * ESBV Failover — "jangan menunggu sia-sia".
 * ------------------------------------------
 * Bila satu pekerjaan generate (video) gagal terus-menerus (bawaan 6x beruntun), video.mjs menghentikan
 * pekerjaan itu ("diparkir") lalu memanggil modul ini. Selama pekerjaan itu diparkir, bridge mengerjakan
 * pekerjaan lain yang TIDAK butuh generate:
 *
 *   1. Posting   — video yang sudah kamu setujui di QC tetapi belum diunggah.
 *   2. Follow    — akun kompetitor berstatus "disetujui" (semua pengaman growth tetap berlaku:
 *                  batas harian, jeda acak, jam aktif, berhenti bila captcha/dibatasi).
 *
 * Pekerjaan yang diparkir dicoba lagi otomatis (bawaan 30 menit, maks 3x), tanpa kamu perlu menunggu.
 * Modul ini TIDAK membuat pekerjaan generate baru dan TIDAK menyetujui apa pun atas namamu.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PLATFORMS as GROWTH_PLATFORMS } from './growth.mjs';
import { FAILOVER_DEFAULTS } from './video.mjs';

export const DEFAULTS = {
  ...FAILOVER_DEFAULTS,
  doPublish: true,          // unggah video yang sudah disetujui QC
  autoPublish: false,       // false = isi form saja (status "upload_prepared"); true = klik Publish/Post sendiri
  doFollow: true,           // follow akun kompetitor yang sudah disetujui
  followLimit: 10,          // follow per putaran
  followPlatforms: [...GROWTH_PLATFORMS],
  idleCheckMin: 5,          // selama masih ada job diparkir dan tidak ada kerjaan, cek lagi tiap sekian menit
};

const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const int = (v, d) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? n : d; };
const bool = (v, d) => (typeof v === 'boolean' ? v : d);

export function cleanSettings(inp = {}, base = DEFAULTS) {
  const o = { ...base, followPlatforms: [...(base.followPlatforms || DEFAULTS.followPlatforms)] };
  o.enabled = bool(inp.enabled, o.enabled);
  if (inp.failLimit != null) o.failLimit = clamp(int(inp.failLimit, o.failLimit), 1, 24);
  if (inp.parkMinutes != null) o.parkMinutes = clamp(int(inp.parkMinutes, o.parkMinutes), 1, 24 * 60);
  if (inp.maxParks != null) o.maxParks = clamp(int(inp.maxParks, o.maxParks), 0, 20);
  if (inp.shortWaitSec != null) o.shortWaitSec = clamp(int(inp.shortWaitSec, o.shortWaitSec), 0, 1800);
  o.doPublish = bool(inp.doPublish, o.doPublish);
  o.autoPublish = bool(inp.autoPublish, o.autoPublish);
  o.doFollow = bool(inp.doFollow, o.doFollow);
  if (inp.followLimit != null) o.followLimit = clamp(int(inp.followLimit, o.followLimit), 1, 100);
  if (Array.isArray(inp.followPlatforms)) { const a = inp.followPlatforms.filter((p) => GROWTH_PLATFORMS.includes(p)); o.followPlatforms = a.length ? [...new Set(a)] : [...GROWTH_PLATFORMS]; }
  if (inp.idleCheckMin != null) o.idleCheckMin = clamp(int(inp.idleCheckMin, o.idleCheckMin), 1, 120);
  return o;
}

const ORIGIN_OK = /^(https?|capacitor):\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

/**
 * @param video   hasil createVideoApi (parkedJobs, readyToPublish, publishReady)
 * @param growth  hasil createGrowthApi (followPlan, startFollow)
 */
export function createFailover({ video, growth, root, now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  fs.mkdirSync(root, { recursive: true });
  const file = path.join(root, 'state.json');
  let settings = cleanSettings({});
  try { settings = cleanSettings(JSON.parse(fs.readFileSync(file, 'utf8')).settings || {}); } catch { /* mulai baru */ }
  const saveSettings = () => { try { fs.writeFileSync(file, JSON.stringify({ settings }, null, 1)); } catch (e) { console.error('[failover] gagal simpan:', e.message); } };

  const activity = [];
  const stats = { rounds: 0, posted: 0, followRuns: 0, followed: 0, lastRoundAt: null, lastIdleReason: '' };
  const note = (msg) => {
    const line = `[${new Date(now()).toTimeString().slice(0, 8)}] ${msg}`;
    activity.push(line); if (activity.length > 120) activity.shift();
    console.log('[failover]', msg);
  };

  let busy = false, timer = null, pendingKick = false;

  /** Satu putaran: kerjakan semua yang bisa dikerjakan sekarang. Mengembalikan jumlah pekerjaan yang benar-benar jalan. */
  async function round({ force = false } = {}) {
    const s = settings;
    let did = 0;
    const parked = video.parkedJobs();
    if (!s.enabled) return { did, why: 'failover dimatikan' };
    if (!parked.length && !force) return { did, why: 'tidak ada job yang diparkir' };
    stats.rounds++; stats.lastRoundAt = now();

    const why = [];
    if (!s.doPublish) why.push('posting dimatikan');
    else if (!video.readyToPublish().length) why.push('tidak ada video yang sudah disetujui QC dan menunggu diposting');
    if (s.doPublish) {
      for (const job of video.readyToPublish()) {
        note(`Posting video "${job.title}" (job ${job.id}) ke ${Object.keys(job.metadata).join(', ')}${s.autoPublish ? '' : ' — mode siapkan saja (belum klik Publish)'}`);
        try { await video.publishReady(job, { autoPublish: s.autoPublish }); stats.posted++; did++; note(`Posting job ${job.id}: ${job.status}`); }
        catch (e) { note(`Posting job ${job.id} gagal: ${e.message.split('\n')[0].slice(0, 160)}`); }
      }
    }

    if (s.doFollow) {
      const plan = growth.followPlan(s.followPlatforms);
      if (plan.can) {
        const r = growth.startFollow({ platforms: s.followPlatforms, limit: s.followLimit });
        if (r.started) {
          stats.followRuns++; did++;
          note(`Follow terkontrol dimulai (${Object.entries(r.plan.per).map(([p, n]) => `${p}:${n}`).join(', ')}; maks ${s.followLimit})`);
          await r.job.done;
          const f = r.job.summary?.followed || 0; stats.followed += f;
          note(`Follow selesai: ${f} di-follow, ${r.job.summary?.failed || 0} gagal${r.job.summary?.blocked?.length ? ', DIBATASI: ' + r.job.summary.blocked.join(',') : ''}`);
        } else why.push(`follow: ${r.reason}`);
      } else why.push(`follow: ${plan.reason}`);
    } else why.push('follow dimatikan');
    stats.lastIdleReason = did ? '' : why.join('; ');
    return { did, why: did ? '' : why.join('; ') };
  }

  /** Jalankan putaran berulang selama masih ada yang bisa dikerjakan, lalu jadwalkan cek berikutnya. */
  async function tick({ force = false } = {}) {
    if (busy) { pendingKick = true; return; }
    busy = true; clearTimer(timer); timer = null;
    try {
      for (let i = 0; i < 30; i++) {
        const r = await round({ force: force && i === 0 });
        if (!r.did) {
          if (settings.enabled && r.why && i === 0) {
            const stillParked = video.parkedJobs().length;
            if (stillParked || force) note(`Belum ada pekerjaan lain yang bisa dikerjakan — ${r.why}.` + (stillParked ? ` Cek lagi ${settings.idleCheckMin} menit lagi.` : ''));
          }
          break;
        }
      }
    } catch (e) { note('ERROR: ' + e.message); }
    finally { busy = false; }
    if (pendingKick) { pendingKick = false; return tick(); }
    if (settings.enabled && video.parkedJobs().length) {
      timer = setTimer(() => tick().catch(() => {}), settings.idleCheckMin * 60000);
      timer.unref?.();
    }
  }

  /** Dipanggil video.mjs saat satu job diparkir. */
  function kick(info = {}) {
    if (!settings.enabled) return;
    note(`Job ${info.id || '?'} diparkir: ${info.why || 'gagal berulang'} → mencari pekerjaan lain…`);
    setTimeout(() => tick().catch(() => {}), 50).unref?.();
  }

  const status = () => ({
    settings, running: busy, stats, activity: activity.slice(-40),
    parked: video.parkedJobs(),
    ready: video.readyToPublish().map((j) => ({ id: j.id, title: j.title })),
    follow: growth.followPlan(settings.followPlatforms),
  });

  /* ---- HTTP ---- */
  const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' }); res.end(JSON.stringify(obj)); return true; };
  const readJson = async (req) => { let b = ''; for await (const c of req) { b += c; if (b.length > 64 * 1024) throw new Error('Request terlalu besar'); } return b ? JSON.parse(b) : {}; };

  async function handle(req, res, url) {
    if (!url.pathname.startsWith('/failover/')) return false;
    try {
      if (req.method === 'POST') { const o = req.headers.origin; if (o && !ORIGIN_OK.test(o)) return json(res, 403, { ok: false, error: 'Origin tidak diizinkan' }); }
      if (req.method === 'GET' && url.pathname === '/failover/status') return json(res, 200, { ok: true, ...status() });
      if (req.method === 'POST' && url.pathname === '/failover/settings') {
        settings = cleanSettings(await readJson(req), settings); saveSettings();
        if (settings.enabled && video.parkedJobs().length) tick().catch(() => {});
        return json(res, 200, { ok: true, settings });
      }
      if (req.method === 'POST' && url.pathname === '/failover/run') {   // kerjakan sekarang (walau tidak ada job diparkir)
        tick({ force: true }).catch(() => {});
        return json(res, 202, { ok: true, started: true });
      }
      return json(res, 404, { ok: false, error: 'Endpoint failover tidak dikenal' });
    } catch (e) { return json(res, e.status || 500, { ok: false, error: e.message }); }
  }
  handle.settings = () => settings;
  handle.kick = kick;
  handle.tick = tick;
  handle.status = status;
  return handle;
}
