/**
 * ESBV Growth Engine — riset akun kompetitor satu niche + antrean follow terkontrol.
 *
 * Alur: CARI (kata kunci niche, diperluas AI) → SKOR kemiripan → kamu SETUJUI → FOLLOW pelan-pelan.
 * Memakai browser bridge yang sudah login (sama seperti upload). Tanpa API key.
 *
 * Pengaman bawaan (platform sosmed membatasi/menghukum follow massal otomatis):
 *  - hanya akun yang kamu SETUJUI yang di-follow
 *  - batas harian per platform + batas keras yang tidak bisa dilewati (HARD_MAX)
 *  - jeda acak antar-aksi, hanya di jam aktif, berhenti otomatis jika terdeteksi captcha/dibatasi
 *  - mode uji coba (dry-run) tidak mengklik apa pun
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PLATFORMS = ['instagram', 'tiktok', 'youtube', 'facebook', 'x'];
export const HARD_MAX = { instagram: 60, tiktok: 100, youtube: 100, facebook: 50, x: 80 };
export const DEFAULTS = {
  dailyCap: { instagram: 25, tiktok: 40, youtube: 30, facebook: 20, x: 30 },
  delayMinSec: 25,
  delayMaxSec: 75,
  hourFrom: 8,
  hourTo: 22,
  maxFailStreak: 3,
  minScore: 20,
  ownHandles: [],
};
const DOMAIN = { instagram: 'instagram.com', tiktok: 'tiktok.com', youtube: 'youtube.com', facebook: 'facebook.com', x: 'x.com' };
const MAX_CANDIDATES = 5000;

/* ───────────── fungsi murni (diuji di test/growth.test.mjs) ───────────── */
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const int = (v, d = 0) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? n : d; };
const uniq = (a) => [...new Set(a)];
const norm = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const STOP = new Set(['dan', 'yang', 'di', 'ke', 'dari', 'untuk', 'dengan', 'atau', 'ini', 'itu', 'the', 'and', 'for', 'with', 'of', 'in', 'to', 'by']);
export const tokens = (s) => norm(s).split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && !STOP.has(t));
export const cleanHandle = (h) => String(h || '').trim().replace(/^@/, '').toLowerCase();

export function cleanSettings(inp = {}, base = DEFAULTS) {
  const out = { ...base, dailyCap: { ...base.dailyCap }, ownHandles: [...(base.ownHandles || [])] };
  if (inp.dailyCap && typeof inp.dailyCap === 'object') {
    for (const p of PLATFORMS) if (inp.dailyCap[p] != null) out.dailyCap[p] = clamp(int(inp.dailyCap[p], out.dailyCap[p]), 0, HARD_MAX[p]);
  }
  if (inp.delayMinSec != null) out.delayMinSec = clamp(int(inp.delayMinSec, out.delayMinSec), 10, 600);
  if (inp.delayMaxSec != null) out.delayMaxSec = clamp(int(inp.delayMaxSec, out.delayMaxSec), 10, 1800);
  if (out.delayMaxSec < out.delayMinSec) out.delayMaxSec = out.delayMinSec;
  if (inp.hourFrom != null) out.hourFrom = clamp(int(inp.hourFrom, out.hourFrom), 0, 23);
  if (inp.hourTo != null) out.hourTo = clamp(int(inp.hourTo, out.hourTo), 1, 24);
  if (out.hourTo <= out.hourFrom) out.hourTo = Math.min(24, out.hourFrom + 1);
  if (inp.maxFailStreak != null) out.maxFailStreak = clamp(int(inp.maxFailStreak, out.maxFailStreak), 1, 10);
  if (inp.minScore != null) out.minScore = clamp(int(inp.minScore, out.minScore), 0, 100);
  if (Array.isArray(inp.ownHandles)) out.ownHandles = uniq(inp.ownHandles.map(cleanHandle).filter(Boolean)).slice(0, 50);
  return out;
}

/** "1,2 jt" "12.5K Followers" "12.500 pengikut" → angka. null jika tidak ada. */
export function parseCount(text) {
  const m = String(text || '').match(/(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(k|m|b|rb|jt|ribu|juta)?\s*(?:followers?|pengikut|subscribers?|pelanggan)/i);
  if (!m) return null;
  const unit = (m[2] || '').toLowerCase();
  let num;
  if (unit) num = parseFloat(m[1].replace(',', '.'));
  else if (/^\d{1,3}([.,]\d{3})+$/.test(m[1])) num = parseInt(m[1].replace(/[.,]/g, ''), 10);
  else num = parseFloat(m[1].replace(',', '.'));
  const mult = { k: 1e3, rb: 1e3, ribu: 1e3, m: 1e6, jt: 1e6, juta: 1e6, b: 1e9 }[unit] || 1;
  return Number.isFinite(num) ? Math.round(num * mult) : null;
}

export function unwrapRedirect(href) {
  let h = String(href || '');
  if (h.startsWith('//')) h = 'https:' + h;
  try {
    const u = new URL(h);
    if (/duckduckgo\.com$/.test(u.hostname) && u.pathname.startsWith('/l/')) {
      const t = u.searchParams.get('uddg');
      if (t) return decodeURIComponent(t);
    }
    if (/(^|\.)bing\.com$/.test(u.hostname) && u.pathname.startsWith('/ck/a')) {
      const t = u.searchParams.get('u');
      if (t && /^a1/.test(t)) return Buffer.from(t.slice(2).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    }
  } catch { /* abaikan */ }
  return h;
}

const RESERVED = {
  instagram: new Set(['explore', 'reels', 'reel', 'p', 'accounts', 'direct', 'stories', 'tv', 'about', 'legal', 'privacy', 'web', 'developer', 'challenge', 'login', 'nametag', 'directory', 'locations', 'topics', 'tags', 'hashtag', 'create', 'static']),
  facebook: new Set(['search', 'groups', 'watch', 'marketplace', 'events', 'gaming', 'pages', 'login', 'policies', 'help', 'privacy', 'public', 'hashtag', 'stories', 'reel', 'reels', 'photo', 'photos', 'video', 'videos', 'share', 'sharer', 'dialog', 'plugins', 'profile.php', 'people', 'friends', 'notifications', 'messages', 'settings', 'bookmarks', 'ads', 'business', 'legal', 'about', 'careers', 'recover', 'l.php', 'permalink.php', 'story.php', 'tr', 'home.php']),
  x: new Set(['home', 'explore', 'search', 'i', 'settings', 'messages', 'notifications', 'compose', 'login', 'signup', 'tos', 'privacy', 'hashtag', 'intent', 'share', 'jobs', 'lists', 'communities', 'premium', 'account', 'download']),
};

/** URL profil kanonik dari tautan apa pun (juga tautan redirect DuckDuckGo). null jika bukan profil. */
export function parseProfileUrl(platform, raw) {
  let u;
  try { u = new URL(unwrapRedirect(raw)); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|web|mobile)\./, '');
  const segs = u.pathname.split('/').filter(Boolean);
  if (!segs.length) return null;
  const first = segs[0];
  let handle = null; let url = null;
  switch (platform) {
    case 'tiktok':
      if (host !== 'tiktok.com' || !/^@[A-Za-z0-9._]{2,}$/.test(first)) return null;
      handle = first.slice(1); url = `https://www.tiktok.com/@${handle}`; break;
    case 'instagram':
      if (host !== 'instagram.com' || RESERVED.instagram.has(first.toLowerCase()) || !/^[A-Za-z0-9._]{2,30}$/.test(first)) return null;
      handle = first; url = `https://www.instagram.com/${handle}/`; break;
    case 'youtube':
      if (host !== 'youtube.com') return null;
      if (/^@[A-Za-z0-9._-]{2,}$/.test(first)) handle = first;
      else if (['channel', 'c', 'user'].includes(first) && segs[1] && /^[A-Za-z0-9_.-]+$/.test(segs[1])) handle = `${first}/${segs[1]}`;
      else return null;
      url = `https://www.youtube.com/${handle}`; break;
    case 'facebook': {
      if (host !== 'facebook.com' && host !== 'fb.com') return null;
      const h = first === 'pg' && segs[1] ? segs[1] : first;
      if (RESERVED.facebook.has(h.toLowerCase()) || !/^[A-Za-z0-9.\-]{3,}$/.test(h)) return null;
      handle = h; url = `https://www.facebook.com/${handle}`; break;
    }
    case 'x':
      if (host !== 'x.com' && host !== 'twitter.com') return null;
      if (RESERVED.x.has(first.toLowerCase()) || !/^[A-Za-z0-9_]{1,15}$/.test(first)) return null;
      handle = first; url = `https://x.com/${handle}`; break;
    default: return null;
  }
  return { platform, handle, url };
}

const CANON = { tiktok: (h) => `https://www.tiktok.com/@${h}`, instagram: (h) => `https://www.instagram.com/${h}/`, youtube: (h) => `https://www.youtube.com/@${h}`, x: (h) => `https://x.com/${h}` };

/** Judul hasil pencarian web seperti "Nama (@handle) • Instagram" → profil. */
export function extractFromText(platform, text) {
  const m = String(text || '').match(/\(@([A-Za-z0-9._]{2,30})\)/);
  if (!m || !CANON[platform]) return null;
  return parseProfileUrl(platform, CANON[platform](m[1]));
}

/** Ubah hasil mentah {href,text,ctx} dari halaman menjadi kandidat unik. */
export function toCandidates(platform, raw) {
  const seen = new Map();
  for (const r of raw || []) {
    const prof = parseProfileUrl(platform, r.href) || extractFromText(platform, r.text);
    if (!prof) continue;
    const key = prof.handle.toLowerCase();
    const ctx = String(r.ctx || '');
    const name = String(r.text || ctx.split('\n')[0] || '').split(/[•|\n]|\(@/)[0].trim().slice(0, 80);
    const cur = seen.get(key) || { ...prof, name: '', snippet: '', followers: null };
    if (!cur.name && name) cur.name = name;
    if (ctx.length > cur.snippet.length) cur.snippet = ctx.replace(/\s+/g, ' ').trim().slice(0, 300);
    cur.followers = cur.followers ?? parseCount(ctx) ?? parseCount(r.text);
    seen.set(key, cur);
  }
  return [...seen.values()];
}

/** Skor kemiripan niche 0–100 dari frasa & token kata kunci. */
export function scoreCandidate(c, terms) {
  const phrases = uniq((terms || []).map(norm).map((s) => s.trim()).filter((s) => s.length >= 3));
  const kw = new Set(phrases.flatMap(tokens));
  if (!kw.size) return 0;
  const text = norm(`${c.handle} ${c.name} ${c.snippet}`);
  const have = new Set(tokens(text));
  let phraseHits = 0;
  for (const p of phrases) if (text.includes(p)) phraseHits++;
  let tokHits = 0;
  for (const t of kw) if (have.has(t) || text.includes(t)) tokHits++;
  let score = Math.min(50, phraseHits * 25) + (tokHits / kw.size) * 40;
  score += Math.min(10, ((c.hits || 1) - 1) * 4);
  return clamp(Math.round(score), 0, 100);
}

export function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // cegah formula injection dari data hasil scraping
  return '"' + s.replace(/"/g, '""') + '"';
}

/* ───────────── driver browser (selector sering berubah — semua ada di sini) ───────────── */
const NATIVE = {
  tiktok: (q) => `https://www.tiktok.com/search/user?q=${encodeURIComponent(q)}`,
  youtube: (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=EgIQAg%253D%253D`,
  facebook: (q) => `https://www.facebook.com/search/pages/?q=${encodeURIComponent(q)}`,
  x: (q) => `https://x.com/search?q=${encodeURIComponent(q)}&f=user`,
};
const bingUrl = (platform, q) => `https://www.bing.com/search?q=${encodeURIComponent(`site:${DOMAIN[platform]} ${q}`)}&setlang=id`;
const webUrl = (platform, q) => `https://html.duckduckgo.com/html/?q=${encodeURIComponent(`site:${DOMAIN[platform]} ${q}`)}`;

const EXTRACT_ANCHORS = () => [...document.querySelectorAll('a[href]')].map((a) => {
  let el = a; let ctx = '';
  for (let i = 0; i < 4 && el.parentElement; i++) { el = el.parentElement; const t = el.innerText || ''; if (t.length > 40) { ctx = t; break; } }
  return { href: a.href, text: (a.innerText || '').trim().slice(0, 120), ctx: ctx.slice(0, 400) };
});
const EXTRACT_WEB = () => [...document.querySelectorAll('.result, .web-result')].map((r) => {
  const a = r.querySelector('a.result__a, a[href]');
  const sn = r.querySelector('.result__snippet');
  return a ? { href: a.getAttribute('href') || '', text: (a.innerText || '').trim(), ctx: ((sn && sn.innerText) || '').trim() } : null;
}).filter(Boolean);

const EXTRACT_BING = () => [...document.querySelectorAll('li.b_algo')].map((r) => {
  const a = r.querySelector('h2 a');
  const sn = r.querySelector('.b_caption p, p');
  return a ? { href: a.href || a.getAttribute('href') || '', text: (a.innerText || '').trim(), ctx: ((sn && sn.innerText) || '').trim() } : null;
}).filter(Boolean);

const LOGIN_RE = /\/(login|accounts\/login|i\/flow\/login|checkpoint)(\/|\?|$)/i;
const BLOCK_RE = /(action blocked|try again later|we limit how often|temporarily blocked|suspicious activity|confirm it'?s you|verify it'?s you|captcha|coba lagi nanti|dibatasi|aktivitas mencurigakan|verifikasi bahwa ini kamu|terlalu banyak|too many (requests|actions))/i;

async function looksBlocked(page) {
  if (/challenge|checkpoint|captcha/i.test(page.url())) return true;
  const dlg = await page.evaluate(() => [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].map((d) => d.innerText || '').join('\n').slice(0, 2000)).catch(() => '');
  if (BLOCK_RE.test(dlg)) return true;
  const cap = await page.locator('#captcha_container, .captcha-verify-container, iframe[src*="captcha"]').count().catch(() => 0);
  return cap > 0;
}

const DEBUG_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'growth-data', 'debug');
// scopes: area pencarian tombol. SENGAJA sempit: jangan ada fallback ke area luas, karena bisa mengklik "Follow" milik akun saran (akun yang salah).
// out: penanda halaman belum login (form/tombol login) — dipakai untuk membedakan "belum login" dari "tombol berubah".
const FOLLOW_CFG = {
  instagram: { scopes: [{ s: 'header', b: 'button, div[role="button"], a[role="button"]' }], can: /^(follow|ikuti|follow back|ikuti balik|follow balik)$/i, done: /^(following|mengikuti|requested|diminta)$/i, out: 'input[name="username"], input[name="password"], a[href*="/accounts/login"], a[href*="/accounts/emailsignup"]' },
  tiktok: { scopes: [{ s: '[data-e2e="user-page"]', b: 'button' }, { s: null, b: '[data-e2e="follow-button"], [data-e2e="user-follow-button"]' }], can: /^(follow|ikuti)$/i, done: /^(following|mengikuti|friends|teman|requested|diminta)$/i, out: '[data-e2e="top-login-button"], #loginContainer, [data-e2e="login-modal"]' },
  youtube: { scopes: [{ s: null, b: 'yt-subscribe-button-view-model button, ytd-subscribe-button-renderer button, #subscribe-button button' }], can: /^(subscribe|langganan)$/i, done: /(subscribed|berlangganan|disubscribe)/i },
  facebook: { scopes: [{ s: '[role="main"]', b: 'div[role="button"], a[role="button"], button' }], can: /^(follow|ikuti)$/i, done: /^(following|mengikuti)$/i, out: 'input[name="email"], input[name="pass"], form[action*="login"]' },
  x: { scopes: [{ s: '[data-testid="primaryColumn"]', b: '[data-testid$="-follow"], [data-testid$="-unfollow"], button' }], can: /^(follow|ikuti)$/i, done: /^(following|mengikuti|requested|diminta|unfollow)$/i, out: '[data-testid="loginButton"], [data-testid="signupButton"], a[href="/login"]' },
};
const clean = (t) => String(t || '').replace(/\s+/g, ' ').trim();

async function findBtn(page, cfg, re) {
  for (const { s: sc, b: sel } of cfg.scopes) {
    const loc = sc ? page.locator(sc).first().locator(sel) : page.locator(sel);
    const n = Math.min(await loc.count().catch(() => 0), 40);
    for (let i = 0; i < n; i++) {
      const b = loc.nth(i);
      let t = clean(await b.innerText().catch(() => ''));
      if (!t) t = clean(await b.getAttribute('aria-label').catch(() => ''));
      if (re.test(t) && (await b.isVisible().catch(() => false))) return { b, t };
    }
  }
  return null;
}


/** Cadangan saat selector area gagal: tombol yang berada satu wadah dengan NAMA AKUN target, dan HANYA satu yang cocok
 *  (jika ada >1 tombol cocok di wadah itu, itu daftar saran → diabaikan, supaya tidak salah akun). */
async function findAnchored(page, re, handle) {
  const h0 = String(handle || '').replace(/^@/, '');
  if (!h0 || h0.includes('/')) return null;
  const jh = await page.evaluateHandle(({ handle: hd, src }) => {
    const can = new RegExp(src, 'i');
    const norm = (t) => (t || '').replace(/\s+/g, ' ').trim();
    const names = [...document.querySelectorAll('h1,h2,h3,span,a,div,p')].filter((e) => e.children.length === 0 && norm(e.textContent).toLowerCase().replace(/^@/, '') === hd.toLowerCase());
    for (const n of names) {
      let c = n;
      for (let i = 0; i < 8 && c.parentElement; i++) {
        c = c.parentElement;
        const btns = [...c.querySelectorAll('button,[role="button"]')].filter((b) => b.getClientRects().length > 0 && can.test(norm(b.innerText || b.getAttribute('aria-label'))));
        if (btns.length === 1) return btns[0];
        if (btns.length > 1) break;
      }
    }
    return null;
  }, { handle: h0, src: re.source }).catch(() => null);
  const el = jh && jh.asElement();
  if (!el) { if (jh) await jh.dispose().catch(() => {}); return null; }
  return { b: el, t: clean(await el.innerText().catch(() => '')) };
}

/** Tutup popup umum yang menutupi tombol (notifikasi, simpan login, dll). Tidak pernah menekan "terima cookie". */
async function dismissOverlays(page) {
  const re = /^(not now|nanti saja|lain kali|decline optional cookies|tolak cookie opsional|close|tutup|maybe later|skip|lewati)$/i;
  for (let k = 0; k < 2; k++) {
    const loc = page.locator('[role="dialog"] button, [role="dialog"] div[role="button"], [role="alertdialog"] button');
    const n = Math.min(await loc.count().catch(() => 0), 15);
    let hit = false;
    for (let i = 0; i < n; i++) {
      const b = loc.nth(i);
      const t = clean(await b.innerText().catch(() => '')) || clean(await b.getAttribute('aria-label').catch(() => ''));
      if (re.test(t)) { await b.click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(700); hit = true; break; }
    }
    if (!hit) break;
  }
}

/** Tunggu sampai tombol Follow / status "sudah follow" muncul (halaman sosmed memuat tombol terlambat). */
async function waitState(page, cfg, ms, cand) {
  const end = Date.now() + ms;
  let tick = 0;
  for (;;) {
    const done = (await findBtn(page, cfg, cfg.done)) || (cand && (await findAnchored(page, cfg.done, cand.handle)));
    if (done) return { kind: 'done', hit: done };
    const can = (await findBtn(page, cfg, cfg.can)) || (cand && (await findAnchored(page, cfg.can, cand.handle)));
    if (can) return { kind: 'can', hit: can };
    if (Date.now() >= end) return null;
    if (++tick === 3) await dismissOverlays(page); // popup menutupi halaman → tutup sekali di sekitar detik ke-2
    await page.waitForTimeout(600);
  }
}

/** Saat tombol tidak ketemu: kumpulkan bukti (screenshot + daftar tombol) agar bisa diperbaiki, dan deteksi belum login. */
async function diagnose(page, platform, cand, cfg) {
  const loggedOut = cfg.out ? await page.locator(cfg.out).count().catch(() => 0) : 0;
  const labels = await page.evaluate(() => [...document.querySelectorAll('button,[role="button"]')].map((b) => (b.innerText || b.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 25)).catch(() => []);
  let shot = null;
  try { fs.mkdirSync(DEBUG_DIR, { recursive: true }); shot = path.join(DEBUG_DIR, `${platform}-${String(cand.handle).replace(/[^\w.-]/g, '_')}-${Date.now()}.png`); await page.screenshot({ path: shot }); } catch { shot = null; }
  const title = await page.title().catch(() => '');
  return { loggedOut, labels, shot, title, url: page.url() };
}

export const realDriver = {
  async search(page, platform, query) {
    const steps = [];
    if (NATIVE[platform]) steps.push({ url: NATIVE[platform](query), extract: EXTRACT_ANCHORS });
    steps.push({ url: webUrl(platform, query), extract: EXTRACT_WEB, web: true });
    steps.push({ url: bingUrl(platform, query), extract: EXTRACT_BING, web: true }); // cadangan bila DuckDuckGo diblokir jaringan/ISP
    let results = [];
    let lastErr = null;
    for (const s of steps) {
      try {
        await page.goto(s.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await page.waitForTimeout(2500);
        if (!s.web && LOGIN_RE.test(page.url())) throw new Error(`${platform}: belum login di jendela browser bridge`);
        if (s.web && /anomaly|captcha|unusual traffic/i.test(await page.title().catch(() => ''))) throw new Error('mesin pencari web meminta captcha');
        for (let i = 0; i < 3; i++) { await page.evaluate(() => window.scrollBy(0, 1400)).catch(() => {}); await page.waitForTimeout(1200); }
        const raw = await page.evaluate(s.extract);
        const found = toCandidates(platform, raw);
        results = results.concat(found);
        if (results.length >= 5) break;
      } catch (e) { lastErr = e; if (/belum login/.test(e.message) && !s.web) continue; }
    }
    if (!results.length && lastErr) throw lastErr;
    return results;
  },

  async follow(page, platform, cand, { dryRun } = {}) {
    const cfg = FOLLOW_CFG[platform];
    if (!cfg) return { result: 'failed', note: 'platform tidak didukung' };
    await page.goto(cand.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.bringToFront().catch(() => {});
    await page.waitForTimeout(2000 + Math.random() * 1000);
    if (LOGIN_RE.test(page.url())) return { result: 'login_required', note: 'diarahkan ke halaman login — login dulu di jendela browser bridge' };
    if (await looksBlocked(page)) return { result: 'blocked' };
    const st = await waitState(page, cfg, 12000, platform === 'youtube' ? null : cand);
    if (st && st.kind === 'done') return { result: 'already' };
    if (!st) {
      if (await looksBlocked(page)) return { result: 'blocked' };
      const d = await diagnose(page, platform, cand, cfg);
      const extra = { shot: d.shot, labels: d.labels };
      if (d.loggedOut) return { result: 'login_required', note: `halaman menampilkan form/tombol login — login ke ${platform} di jendela browser bridge lalu coba lagi.` + (d.shot ? ` Screenshot: ${d.shot}` : ''), ...extra };
      return { result: 'no_button', note: `tombol Follow tidak ditemukan (akun tidak ada/privat, atau selector berubah). Tombol terlihat: ${d.labels.slice(0, 12).join(' | ') || '(tidak ada)'}. Judul: "${d.title}".` + (d.shot ? ` Screenshot: ${d.shot}` : ''), ...extra };
    }
    const hit = st.hit;
    if (dryRun) return { result: 'dry_ok' };
    await hit.b.scrollIntoViewIfNeeded().catch(() => {});
    await page.waitForTimeout(600 + Math.random() * 900);
    await hit.b.click({ timeout: 8000 });
    await page.waitForTimeout(2000);
    if (await looksBlocked(page)) return { result: 'blocked' };
    const after = await waitState(page, cfg, 6000, platform === 'youtube' ? null : cand);
    if (after && after.kind === 'done') return { result: 'followed' };
    if (after && after.kind === 'can') return { result: 'failed', note: 'tombol Follow tidak berubah setelah diklik' };
    return { result: 'unverified', note: 'tombol berubah tetapi status belum terkonfirmasi — cek manual' };
  },
};

/* ───────────── API bridge ───────────── */
const ORIGIN_OK = /^(https?|capacitor):\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createGrowthApi({ ensureBrowser, runChat, root, driver = realDriver, sleep = defaultSleep, now = () => Date.now() } = {}) {
  fs.mkdirSync(root, { recursive: true });
  const file = path.join(root, 'state.json');
  const today = () => new Date(now()).toLocaleDateString('sv-SE');
  const hour = () => new Date(now()).getHours();

  let st = { settings: cleanSettings({}), candidates: {}, daily: {}, blocked: {}, history: [] };
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); st = { ...st, ...j, settings: cleanSettings(j.settings || {}) }; } catch { /* mulai baru */ }
  const save = () => {
    try { const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(st, null, 1)); fs.renameSync(tmp, file); } catch (e) { console.error('[growth] gagal simpan:', e.message); }
  };

  const jobs = { search: null, follow: null };
  const log = (job, msg) => {
    const line = `[${new Date(now()).toTimeString().slice(0, 8)}] ${msg}`;
    job.log.push(line); if (job.log.length > 300) job.log.shift();
    console.log('[growth]', msg);
  };
  const newJob = (kind) => ({ kind, running: true, stop: false, startedAt: now(), finishedAt: null, log: [], summary: {}, error: null });
  const todayCount = (p) => (st.daily[today()] || {})[p] || 0;
  let lastFollowAt = 0; // waktu follow sungguhan terakhir (dipakai jeda minimum follow langsung)
  let directBusy = false;
  const bump = (p) => {
    lastFollowAt = now();
    const d = today();
    const keep = Object.fromEntries(Object.entries(st.daily).filter(([k]) => k !== d).slice(-6)); // simpan 7 hari terakhir
    keep[d] = { ...(st.daily[d] || {}) };
    keep[d][p] = (keep[d][p] || 0) + 1;
    st.daily = keep;
  };
  const rand = (a, b) => a + Math.random() * (b - a);
  const wait = async (job, sec) => { for (let i = 0; i < Math.round(sec) && !job.stop; i++) await sleep(1000); };
  const scoreAll = (terms) => { for (const c of Object.values(st.candidates)) c.score = scoreCandidate(c, terms); };

  /* ---- pencarian ---- */
  async function expandKeywords(niche, base) {
    const prompt = `Niche akun media sosial: "${niche}". Kata kunci awal: ${base.join(', ') || '-'}.\nBuat 8 kata kunci/frasa pendek (campur Bahasa Indonesia dan Inggris) yang dipakai untuk MENCARI akun serupa di TikTok/Instagram/YouTube. Jawab HANYA array JSON string, tanpa teks lain.`;
    const out = await runChat({ target: 'gemini', messages: [{ role: 'user', content: prompt }] });
    const m = String(out && out.text !== undefined ? out.text : out).match(/\[[\s\S]*?\]/);
    if (!m) throw new Error('jawaban AI bukan array JSON');
    return uniq(JSON.parse(m[0]).map((x) => String(x).trim()).filter((x) => x.length >= 2 && x.length <= 60)).slice(0, 8);
  }

  async function runSearch(job, { niche, keywords, platforms, expand, perPlatform }) {
    let terms = uniq([niche, ...keywords].map((s) => String(s || '').trim()).filter(Boolean));
    if (expand && runChat) {
      try { const more = await expandKeywords(niche || terms[0], terms); terms = uniq([...terms, ...more]); log(job, `Kata kunci diperluas AI: ${more.join(', ')}`); }
      catch (e) { log(job, `Perluasan kata kunci AI dilewati: ${e.message.split('\n')[0]}`); }
    }
    const queries = terms.slice(0, perPlatform);
    job.summary = { terms, queries, found: 0, added: 0, errors: [] };
    const own = new Set(st.settings.ownHandles);
    const ctx = await ensureBrowser();
    const page = await ctx.newPage();
    try {
      for (const platform of platforms) {
        let platformDown = false;
        for (const q of queries) {
          if (job.stop || platformDown) break;
          log(job, `Cari di ${platform}: "${q}"`);
          try {
            const found = await driver.search(page, platform, q);
            job.summary.found += found.length;
            for (const f of found) {
              const id = `${platform}:${f.handle.toLowerCase()}`;
              if (own.has(f.handle.toLowerCase())) continue;
              const cur = st.candidates[id];
              if (cur) { cur.hits = (cur.hits || 1) + 1; cur.name ||= f.name; cur.followers ??= f.followers; if ((f.snippet || '').length > (cur.snippet || '').length) cur.snippet = f.snippet; continue; }
              if (Object.keys(st.candidates).length >= MAX_CANDIDATES) continue;
              st.candidates[id] = { id, platform, handle: f.handle, url: f.url, name: f.name || '', snippet: f.snippet || '', followers: f.followers ?? null, hits: 1, score: 0, status: 'new', foundAt: now() };
              job.summary.added++;
            }
          } catch (e) {
            const msg = `${platform} "${q}": ${e.message.split('\n')[0]}`;
            job.summary.errors.push(msg); log(job, 'Gagal — ' + msg);
            if (/belum login/i.test(e.message)) platformDown = true;
          }
          await wait(job, rand(2, 5));
        }
      }
    } finally { try { await page.close(); } catch { /* abaikan */ } }
    scoreAll(terms);
    st.lastTerms = terms;
    save();
    log(job, `Selesai. ${job.summary.added} kandidat baru (total ${Object.keys(st.candidates).length}).`);
  }

  /* ---- follow ---- */
  const inWindow = () => { const h = hour(); return h >= st.settings.hourFrom && h < st.settings.hourTo; };

  async function runFollow(job, { platforms, limit, dryRun, onlyIds }) {
    const only = Array.isArray(onlyIds) ? new Set(onlyIds) : null;
    const s = st.settings;
    const stopped = new Set(); const seen = new Set(); const streak = {};
    const stats = { followed: 0, unverified: 0, already: 0, failed: 0, dryOk: 0, blocked: [] };
    job.summary = stats;
    const pick = () => {
      const list = Object.values(st.candidates).filter((c) => c.status === 'approved' && (!only || only.has(c.id)) && platforms.includes(c.platform) && !seen.has(c.id) && !stopped.has(c.platform)).sort((a, b) => b.score - a.score);
      for (const c of list) {
        if (!dryRun) {
          if ((st.blocked[c.platform] || 0) > now()) { stopped.add(c.platform); log(job, `${c.platform} masih dijeda (terdeteksi dibatasi) sampai ${new Date(st.blocked[c.platform]).toLocaleString('id-ID')}.`); continue; }
          if (todayCount(c.platform) >= s.dailyCap[c.platform]) { stopped.add(c.platform); log(job, `${c.platform}: batas harian ${s.dailyCap[c.platform]} tercapai.`); continue; }
        }
        return c;
      }
      return null;
    };
    const ctx = await ensureBrowser();
    const page = await ctx.newPage();
    let n = 0;
    try {
      while (!job.stop && n < limit) {
        if (!dryRun && !inWindow()) { log(job, `Di luar jam aktif (${s.hourFrom}:00–${s.hourTo}:00). Berhenti; jalankan lagi saat jam aktif.`); break; }
        const c = pick();
        if (!c) { log(job, 'Tidak ada lagi kandidat disetujui yang bisa diproses (habis, atau batas harian/dijeda).'); break; }
        seen.add(c.id); n++;
        let r;
        try { r = await driver.follow(page, c.platform, c, { dryRun }); }
        catch (e) { r = { result: 'failed', note: e.message.split('\n')[0] }; }
        const rec = { t: now(), platform: c.platform, handle: c.handle, result: r.result + (dryRun ? ' (uji coba)' : ''), note: r.note || '' };
        st.history = [...(st.history || []).slice(-499), rec];
        log(job, `${c.platform} @${c.handle}: ${r.result}${r.note ? ' — ' + r.note : ''}`);
        switch (r.result) {
          case 'followed': case 'unverified':
            c.status = r.result; c.followedAt = now(); c.note = r.note || ''; streak[c.platform] = 0;
            if (!dryRun) bump(c.platform);
            stats[r.result]++; break;
          case 'already': c.status = 'already'; stats.already++; break;
          case 'dry_ok': c.dryOk = true; stats.dryOk++; streak[c.platform] = 0; break;
          case 'blocked':
            if (!dryRun) st.blocked[c.platform] = now() + 24 * 3600 * 1000;
            stopped.add(c.platform); stats.blocked.push(c.platform);
            log(job, `${c.platform}: terdeteksi captcha/pembatasan — DIHENTIKAN untuk platform ini (jeda 24 jam). Buka akunnya manual dan selesaikan verifikasi.`); break;
          case 'login_required': stopped.add(c.platform); log(job, `${c.platform}: belum login di jendela bridge — dilewati.`); break;
          default:
            c.status = 'failed'; c.note = r.note || r.result; stats.failed++;
            streak[c.platform] = (streak[c.platform] || 0) + 1;
            if (streak[c.platform] >= s.maxFailStreak) { stopped.add(c.platform); log(job, `${c.platform}: ${streak[c.platform]} gagal beruntun — dihentikan (selector mungkin berubah atau akun dibatasi).`); }
        }
        save();
        if (!job.stop && n < limit) await wait(job, rand(s.delayMinSec, s.delayMaxSec));
      }
    } finally { try { await page.close(); } catch { /* abaikan */ } save(); }
    log(job, dryRun ? `Uji coba selesai: ${stats.dryOk} tombol Follow ditemukan, tidak ada yang diklik.` : `Selesai: ${stats.followed} di-follow, ${stats.unverified} belum terverifikasi, ${stats.already} sudah di-follow, ${stats.failed} gagal.`);
  }

  const start = (kind, fn) => {
    if (jobs.search?.running || jobs.follow?.running) { const e = new Error('Masih ada proses growth yang berjalan. Hentikan atau tunggu selesai.'); e.status = 409; throw e; }
    const job = newJob(kind); jobs[kind] = job;
    job.done = fn(job).catch((e) => { job.error = e.message; log(job, 'ERROR: ' + e.message); }).finally(() => { job.running = false; job.finishedAt = now(); });
    return job;
  };


  /* ---- TOMBOL FOLLOW LANGSUNG (dipanggil Claude lewat MCP atau halaman Growth) ---- */
  const profileOf = (platform, d) => {
    if (!PLATFORMS.includes(platform)) return null;
    const h = cleanHandle(d.handle);
    const guess = d.url || (platform === 'facebook' ? (h ? `https://www.facebook.com/${h}` : '') : (CANON[platform] ? CANON[platform](h) : ''));
    return parseProfileUrl(platform, guess);
  };
  const upsertCandidate = (platform, prof, d, status) => {
    const id = `${platform}:${prof.handle.toLowerCase()}`;
    const cur = st.candidates[id];
    if (cur) { if (status && ['new', 'skipped', 'failed', 'approved'].includes(cur.status)) cur.status = status; return cur; }
    st.candidates[id] = { id, platform, handle: prof.handle, url: prof.url, name: String(d.name || '').slice(0, 80), snippet: 'ditambahkan lewat tombol follow', followers: null, hits: 1, score: 50, status: status || 'new', foundAt: now() };
    return st.candidates[id];
  };

  /** Follow SATU akun sekarang juga (tanpa perlu cari/setujui lebih dulu). Pengaman tetap jalan kecuali force=true. */
  async function followNow(d = {}) {
    const platform = String(d.platform || '');
    const prof = profileOf(platform, d);
    if (!prof) { const e = new Error('Platform/handle/URL profil tidak valid.'); e.status = 400; throw e; }
    const s = st.settings;
    if (s.ownHandles.includes(prof.handle.toLowerCase())) return { ok: true, result: 'skipped_own', handle: prof.handle, note: 'itu akun milikmu sendiri' };
    if (directBusy || jobs.follow?.running) { const e = new Error('Masih ada proses follow yang berjalan. Tunggu selesai atau hentikan dulu.'); e.status = 409; throw e; }
    const dryRun = d.dryRun === true; const force = d.force === true;
    const c = upsertCandidate(platform, prof, d, null);
    if (!dryRun && !force) {
      if ((st.blocked[platform] || 0) > now()) return { ok: true, result: 'paused', handle: prof.handle, note: `${platform} dijeda sampai ${new Date(st.blocked[platform]).toLocaleString('id-ID')} karena terdeteksi dibatasi. Selesaikan verifikasi manual, atau ulangi dengan force=true.` };
      if (!inWindow()) return { ok: true, result: 'outside_hours', handle: prof.handle, note: `di luar jam aktif (${s.hourFrom}:00–${s.hourTo}:00). Ulangi saat jam aktif atau pakai force=true.` };
      if (todayCount(platform) >= s.dailyCap[platform]) return { ok: true, result: 'daily_cap', handle: prof.handle, note: `batas harian ${s.dailyCap[platform]} tercapai. Naikkan di Pengaturan pengaman atau pakai force=true.` };
      const gap = Math.ceil((lastFollowAt + s.delayMinSec * 1000 - now()) / 1000);
      if (lastFollowAt && gap > 0) return { ok: true, result: 'too_soon', handle: prof.handle, retryAfterSec: gap, note: `jeda antar-follow belum cukup, ulangi ${gap} detik lagi.` };
    }
    if (!dryRun && force && todayCount(platform) >= HARD_MAX[platform]) return { ok: true, result: 'daily_cap', handle: prof.handle, note: `batas keras ${HARD_MAX[platform]}/hari tidak bisa dilewati.` };
    directBusy = true;
    let r; let page;
    try {
      const ctx = await ensureBrowser(); page = await ctx.newPage();
      try { r = await driver.follow(page, platform, c, { dryRun }); } catch (e) { r = { result: 'failed', note: e.message.split('\n')[0] }; }
    } finally { directBusy = false; try { if (page) await page.close(); } catch { /* abaikan */ } }
    st.history = [...(st.history || []).slice(-499), { t: now(), platform, handle: prof.handle, result: r.result + (dryRun ? ' (uji coba)' : '') + ' [langsung]', note: r.note || '' }];
    switch (r.result) {
      case 'followed': case 'unverified': c.status = r.result; c.followedAt = now(); c.note = r.note || ''; if (!dryRun) bump(platform); break;
      case 'already': c.status = 'already'; break;
      case 'dry_ok': c.dryOk = true; break;
      case 'blocked': if (!dryRun) st.blocked[platform] = now() + 24 * 3600 * 1000; break;
      case 'login_required': break;
      default: c.status = 'failed'; c.note = r.note || r.result;
    }
    save();
    console.log('[growth] follow langsung', platform, '@' + prof.handle, r.result);
    return { ok: true, platform, handle: prof.handle, url: prof.url, dryRun, result: r.result, note: r.note || '', shot: r.shot || undefined, labels: r.labels || undefined, today: { done: todayCount(platform), cap: s.dailyCap[platform] } };
  }

  /** Daftar akun → langsung disetujui + antrean follow dijalankan di latar belakang (jeda acak & batas harian). */
  function followAccounts(d = {}) {
    const list = Array.isArray(d.accounts) ? d.accounts.slice(0, 200) : [];
    const ids = []; const bad = [];
    for (const a of list) {
      const platform = String((a && a.platform) || d.platform || '');
      const prof = a ? profileOf(platform, typeof a === 'string' ? { handle: a } : a) : null;
      if (!prof || st.settings.ownHandles.includes(prof.handle.toLowerCase())) { bad.push(a); continue; }
      const c = upsertCandidate(platform, prof, a, 'approved');
      if (c.status === 'approved') ids.push(c.id);
    }
    if (!ids.length) { const e = new Error('Tidak ada akun valid untuk di-follow' + (bad.length ? ` (${bad.length} ditolak: format salah atau akun sendiri)` : '') + '.'); e.status = 400; throw e; }
    save();
    const args = { platforms: uniq(ids.map((id) => id.split(':')[0])), limit: ids.length, dryRun: d.dryRun === true, onlyIds: ids };
    const job = start('follow', (j) => runFollow(j, args));
    return { ok: true, started: true, queued: ids.length, rejected: bad.length, dryRun: args.dryRun, job: pubJob(job) };
  }

  /* ---- dipakai failover.mjs: pekerjaan cadangan saat pembuatan video macet ---- */
  /** Berapa follow yang MASIH boleh dikerjakan sekarang (jam aktif, tidak dijeda, di bawah batas harian, ada kandidat disetujui). */
  const followPlan = (platforms = PLATFORMS) => {
    const s = st.settings;
    if (jobs.search?.running || jobs.follow?.running) return { can: false, count: 0, reason: 'proses growth lain sedang berjalan' };
    if (!inWindow()) return { can: false, count: 0, reason: `di luar jam aktif (${s.hourFrom}:00–${s.hourTo}:00)` };
    const per = {}; let count = 0;
    for (const p of plats(platforms)) {
      if ((st.blocked[p] || 0) > now()) continue;
      const room = Math.max(0, s.dailyCap[p] - todayCount(p));
      const n = Object.values(st.candidates).filter((c) => c.status === 'approved' && c.platform === p).length;
      const k = Math.min(room, n);
      if (k > 0) { per[p] = k; count += k; }
    }
    return count ? { can: true, count, per } : { can: false, count: 0, reason: 'tidak ada kandidat disetujui yang bisa di-follow (habis, batas harian tercapai, atau platform dijeda)' };
  };
  /** Mulai follow sungguhan (bukan uji coba) di latar belakang. Mengembalikan { started, job } atau { started:false, reason }. */
  const startFollow = ({ platforms, limit } = {}) => {
    const plan = followPlan(platforms);
    if (!plan.can) return { started: false, reason: plan.reason };
    const args = { platforms: plats(platforms), limit: clamp(int(limit, 10), 1, 200), dryRun: false };
    try { return { started: true, job: start('follow', (j) => runFollow(j, args)), plan }; }
    catch (e) { return { started: false, reason: e.message }; }
  };

  /* ---- HTTP ---- */
  const json = (res, status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' }); res.end(JSON.stringify(obj)); return true; };
  const readJson = async (req) => { let b = ''; for await (const c of req) { b += c; if (b.length > 512 * 1024) throw new Error('Request terlalu besar'); } return b ? JSON.parse(b) : {}; };
  const pubJob = (j) => (j ? { kind: j.kind, running: j.running, startedAt: j.startedAt, finishedAt: j.finishedAt, summary: j.summary, error: j.error, log: j.log.slice(-60) } : null);
  const plats = (v) => { const a = (Array.isArray(v) ? v : PLATFORMS).filter((p) => PLATFORMS.includes(p)); return a.length ? uniq(a) : PLATFORMS; };

  async function handle(req, res, url) {
    if (!url.pathname.startsWith('/growth/')) return false;
    try {
      if (req.method === 'POST') {
        const o = req.headers.origin;
        if (o && !ORIGIN_OK.test(o)) return json(res, 403, { ok: false, error: 'Origin tidak diizinkan' });
      }
      const p = url.pathname;

      if (req.method === 'GET' && p === '/growth/state') {
        const counts = {};
        for (const c of Object.values(st.candidates)) { counts[c.platform] ||= {}; counts[c.platform][c.status] = (counts[c.platform][c.status] || 0) + 1; }
        const t = today();
        return json(res, 200, {
          ok: true, settings: st.settings, hardMax: HARD_MAX, platforms: PLATFORMS, counts,
          today: Object.fromEntries(PLATFORMS.map((x) => [x, { done: (st.daily[t] || {})[x] || 0, cap: st.settings.dailyCap[x] }])),
          blocked: Object.fromEntries(Object.entries(st.blocked).filter(([, v]) => v > now())),
          inWindow: inWindow(), lastTerms: st.lastTerms || [], history: (st.history || []).slice(-30).reverse(),
          search: pubJob(jobs.search), follow: pubJob(jobs.follow),
        });
      }

      if (req.method === 'GET' && p === '/growth/candidates') {
        const q = norm(url.searchParams.get('q') || '');
        const plat = url.searchParams.get('platform'); const status = url.searchParams.get('status');
        const min = int(url.searchParams.get('minScore'), 0);
        const list = Object.values(st.candidates)
          .filter((c) => (!plat || c.platform === plat) && (!status || c.status === status) && c.score >= min && (!q || norm(`${c.handle} ${c.name} ${c.snippet}`).includes(q)))
          .sort((a, b) => b.score - a.score || (b.followers || 0) - (a.followers || 0));
        return json(res, 200, { ok: true, total: list.length, candidates: list.slice(0, 500) });
      }

      if (req.method === 'GET' && p === '/growth/export.csv') {
        const rows = [['platform', 'handle', 'url', 'name', 'followers', 'score', 'status', 'hits']];
        for (const c of Object.values(st.candidates).sort((a, b) => b.score - a.score)) rows.push([c.platform, c.handle, c.url, c.name, c.followers ?? '', c.score, c.status, c.hits || 1]);
        res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="esbv-kompetitor.csv"', 'Access-Control-Allow-Origin': '*' });
        res.end('\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n'));
        return true;
      }

      if (req.method === 'POST' && p === '/growth/settings') {
        st.settings = cleanSettings(await readJson(req), st.settings); save();
        return json(res, 200, { ok: true, settings: st.settings });
      }

      if (req.method === 'POST' && p === '/growth/search') {
        const d = await readJson(req);
        const niche = String(d.niche || '').trim();
        const keywords = (Array.isArray(d.keywords) ? d.keywords : String(d.keywords || '').split(/[,\n]/)).map((x) => String(x).trim()).filter(Boolean).slice(0, 20);
        if (niche.length < 2 && !keywords.length) return json(res, 400, { ok: false, error: 'Isi niche atau kata kunci.' });
        const args = { niche, keywords, platforms: plats(d.platforms), expand: d.expand !== false, perPlatform: clamp(int(d.queriesPerPlatform, 4), 1, 8) };
        const job = start('search', (j) => runSearch(j, args));
        return json(res, 202, { ok: true, started: true, job: pubJob(job) });
      }

      if (req.method === 'POST' && p === '/growth/candidates/add') {
        const d = await readJson(req);
        const platform = String(d.platform || '');
        const prof = parseProfileUrl(platform, d.url || (CANON[platform] ? CANON[platform](cleanHandle(d.handle)) : ''));
        if (!prof) return json(res, 400, { ok: false, error: 'Platform/handle/URL profil tidak valid.' });
        const id = `${platform}:${prof.handle.toLowerCase()}`;
        st.candidates[id] ||= { id, platform, handle: prof.handle, url: prof.url, name: String(d.name || '').slice(0, 80), snippet: 'ditambahkan manual', followers: null, hits: 1, score: 50, status: 'new', foundAt: now() };
        save();
        return json(res, 200, { ok: true, candidate: st.candidates[id] });
      }

      if (req.method === 'POST' && p === '/growth/candidates/status') {
        const d = await readJson(req);
        const status = d.status;
        if (!['approved', 'skipped', 'new'].includes(status)) return json(res, 400, { ok: false, error: 'status harus approved|skipped|new' });
        let ids = Array.isArray(d.ids) ? d.ids : [];
        if (d.minScore != null) ids = Object.values(st.candidates).filter((c) => c.status === 'new' && c.score >= int(d.minScore) && (!d.platform || c.platform === d.platform)).map((c) => c.id);
        let n = 0;
        for (const id of ids) { const c = st.candidates[id]; if (c && ['new', 'approved', 'skipped', 'failed'].includes(c.status)) { c.status = status; n++; } }
        save();
        return json(res, 200, { ok: true, changed: n });
      }

      if (req.method === 'POST' && p === '/growth/candidates/clear') {
        const d = await readJson(req);
        const keep = d.status ? (c) => c.status !== d.status : () => false;
        st.candidates = Object.fromEntries(Object.entries(st.candidates).filter(([, c]) => keep(c)));
        save();
        return json(res, 200, { ok: true, total: Object.keys(st.candidates).length });
      }

      if (req.method === 'POST' && p === '/growth/follow/start') {
        const d = await readJson(req);
        const args = { platforms: plats(d.platforms), limit: clamp(int(d.limit, 20), 1, 200), dryRun: d.dryRun === true };
        if (!Object.values(st.candidates).some((c) => c.status === 'approved' && args.platforms.includes(c.platform))) return json(res, 400, { ok: false, error: 'Belum ada kandidat berstatus "disetujui" untuk platform itu.' });
        const job = start('follow', (j) => runFollow(j, args));
        return json(res, 202, { ok: true, started: true, dryRun: args.dryRun, job: pubJob(job) });
      }

      if (req.method === 'POST' && p === '/growth/follow/now') {
        return json(res, 200, await followNow(await readJson(req)));
      }

      if (req.method === 'POST' && p === '/growth/follow/accounts') {
        return json(res, 202, followAccounts(await readJson(req)));
      }

      if (req.method === 'POST' && (p === '/growth/follow/stop' || p === '/growth/search/stop')) {
        const j = p.includes('follow') ? jobs.follow : jobs.search;
        if (j?.running) { j.stop = true; log(j, 'Permintaan berhenti diterima…'); }
        return json(res, 200, { ok: true, running: !!j?.running });
      }

      return json(res, 404, { ok: false, error: 'Endpoint growth tidak dikenal' });
    } catch (e) {
      return json(res, e.status || 500, { ok: false, error: e.message });
    }
  }
  handle.followPlan = followPlan;
  handle.startFollow = startFollow;
  return handle;
}
