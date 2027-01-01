/**
 * ESBV capture — adapter generik untuk situs generator video.
 *
 * MASALAH VERSI LAMA (penyebab video "ngaco"):
 *   Adapter menunggu elemen <video> TERAKHIR di halaman, lalu menekan tombol "Download" APA PUN pertama
 *   yang ditemukan. Halaman generator video selalu penuh video contoh/galeri/template (model fashion,
 *   teater, iklan Oreo, dst). Adapter menganggap video contoh itu sebagai hasil generate dan mengunduhnya
 *   dalam ±8 detik — sebelum generator sempat memproses prompt. QC lama hanya memeriksa "bukan layar hitam,
 *   bukan beku", jadi video contoh lolos dan dirakit jadi episode.
 *
 * PERBAIKAN:
 *   1. BASELINE  — sebelum menekan Generate, semua media yang SUDAH ada dicatat. Hanya media BARU yang boleh
 *                  menjadi kandidat hasil.
 *   2. VERIFIKASI — kartu hasil harus memuat teks prompt kita ("gema prompt"). Tanpa gema, kandidat hanya
 *                  diterima bila satu-satunya media baru, dan ditandai `unverified` agar QC manual wajib.
 *   3. KEMENANGAN KETIKA SELESAI — tidak mengambil apa pun sebelum minimum waktu proses dan sebelum
 *                  indikator "generating/antre/%" hilang.
 *   4. AMBIGU = GAGAL — bila ada >1 media baru tanpa gema, adapter melempar error (bukan menebak).
 *   5. DOWNLOAD DARI KARTU YANG BENAR — tombol unduh dicari di dalam kartu kandidat, bukan di seluruh halaman.
 *   6. PENGATURAN — rasio (9:16) dan durasi klip diatur di UI provider (best-effort) dan dilaporkan di log.
 *   7. PROMPT — ditulis sesuai `maxlength` kotak prompt dan dibaca ulang untuk memastikan benar-benar masuk.
 */
import fs from 'node:fs';
import { echoKey, normKey } from './promptkit.mjs';

export const QUOTA_RE = /batas|kuota|limit|quota|too many|try again later|coba lagi nanti|capacity/i;
const BUSY_RE = /generating|in queue|queue|queuing|rendering|processing|creating video|\b\d{1,3}\s?%|antre|menghasilkan|sedang membuat|sedang diproses|estimated/i;
const ERR_RE = /content (?:policy|violat)|violat|not allowed|sensitive|inappropriate|tidak dapat membuat|gagal membuat|generation failed|failed to generate|something went wrong|terjadi kesalahan|try again|tidak sesuai kebijakan/i;

const MIN_PROCESS_MS = 20000;        // generator sungguhan tidak pernah selesai dalam <20 detik
const MAX_WAIT_MS = 14 * 60 * 1000;  // batas tunggu satu klip
const POLL_MS = 3000;
const IDLE_MS = () => Number(process.env.ESBV_IDLE_MS) || 2 * 60 * 1000;   // tanpa tanda proses & tanpa video baru
const CREDIT_RE = /(?:insufficient|not enough|out of|no more|run out of)\s+(?:\w+\s+)?(?:credits?|tokens?)|(?:credits?|tokens?|kredit)\s+(?:\w+\s+)?(?:insufficient|exhausted|habis|tidak cukup)|upgrade (?:your plan )?to (?:continue|generate)/i;

export const urlKey = u => { try { const x = new URL(u); return x.origin + x.pathname; } catch { return String(u || '').split('?')[0]; } };

/* ------------------------------------------------------------------ */
/* Pemindaian halaman (berjalan di dalam browser)                       */
/* ------------------------------------------------------------------ */

/** Daftar semua <video> di halaman + konteks kartunya. */
export async function scanMedia(page, key) {
  return page.evaluate(k => {
    const norm = t => String(t || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();
    const abs = u => { try { return new URL(u, location.href).href; } catch { return ''; } };
    const out = [];
    document.querySelectorAll('video').forEach(v => {
      if (!v.dataset.esbvId) v.dataset.esbvId = 'v' + Math.random().toString(36).slice(2, 10);
      const srcs = [v.currentSrc, v.getAttribute('src'), ...[...v.querySelectorAll('source')].map(s => s.getAttribute('src'))]
        .filter(Boolean).map(abs);
      // naik ke leluhur SELAMA leluhur itu hanya memuat video ini saja (satu kartu = satu video)
      let el = v, echo = false, card = v;
      for (let i = 0; i < 10 && el.parentElement; i++) {
        const p = el.parentElement;
        if (p.querySelectorAll('video').length !== 1) break;
        el = p; card = p;
        if (k && norm(p.innerText).includes(k)) echo = true;
      }
      const r = v.getBoundingClientRect();
      // kontrol unduh di dalam kartu yang sama
      let dlMark = '';
      if (card !== v) {
        const cands = [...card.querySelectorAll('a[download], a[href*=".mp4" i], [aria-label*="download" i], [aria-label*="unduh" i], [title*="download" i], button, [role="button"]')]
          .filter(x => /download|unduh|save|simpan/i.test((x.innerText || '') + ' ' + (x.getAttribute('aria-label') || '') + ' ' + (x.getAttribute('title') || '') + ' ' + (x.getAttribute('download') || '')));
        if (cands[0]) { dlMark = 'd' + Math.random().toString(36).slice(2, 8); cands[0].setAttribute('data-esbv-dl', dlMark); }
      }
      out.push({
        id: v.dataset.esbvId, srcs, echo, dur: isFinite(v.duration) ? v.duration : 0,
        w: v.videoWidth || 0, h: v.videoHeight || 0, ready: v.readyState >= 2,
        visible: r.width > 20 && r.height > 20, dlMark, hasDl: !!dlMark,
        cardText: (card.innerText || '').replace(/\s+/g, ' ').slice(0, 160),
      });
    });
    return out;
  }, key);
}

async function bodyText(page) { return page.locator('body').innerText({ timeout: 5000 }).catch(() => ''); }

/** Cari kotak prompt: yang paling mirip "prompt", lalu yang terbesar. */
async function markPromptBox(page) {
  return page.evaluate(() => {
    document.querySelectorAll('[data-esbv-box]').forEach(e => e.removeAttribute('data-esbv-box'));
    const vis = e => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 80 && r.height > 20 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const cands = [...document.querySelectorAll('textarea, [contenteditable="true"], [contenteditable=""], input[type="text"]')].filter(e => vis(e) && !e.readOnly && !e.disabled);
    let best = null, bs = -1;
    for (const e of cands) {
      const hint = ((e.getAttribute('placeholder') || '') + ' ' + (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('data-placeholder') || '')).toLowerCase();
      if (/search|cari|email|password|sandi|username|nama/.test(hint)) continue;
      const r = e.getBoundingClientRect();
      const sc = (/prompt|describe|deskripsi|ketik|imagine|idea|video|scene|adegan/.test(hint) ? 1e7 : 0) + (e.tagName === 'TEXTAREA' ? 5e5 : 0) + r.width * r.height;
      if (sc > bs) { bs = sc; best = e; }
    }
    if (!best) return null;
    best.setAttribute('data-esbv-box', '1');
    return { max: Number(best.getAttribute('maxlength')) || 0, tag: best.tagName };
  });
}

/** Cari tombol Generate TERDEKAT dengan kotak prompt (bukan "Create" di navigasi). */
async function markGenerateButton(page) {
  return page.evaluate(() => {
    document.querySelectorAll('[data-esbv-go]').forEach(e => e.removeAttribute('data-esbv-go'));
    const box = document.querySelector('[data-esbv-box]');
    if (!box) return null;
    const vis = e => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 10 && r.height > 10 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const label = e => ((e.innerText || '') + ' ' + (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '')).trim();
    const GO = /\bgenerate\b|\bcreate\b|\bbuat\b|\bsubmit\b|\bkirim\b|\bsend\b|\brender\b/i;
    const NOT_GO = /approval|setting|pengaturan|upgrade|history|riwayat|template|how to|\bask\b/i;
    const hint = e => (e.getAttribute('data-testid') || '') + ' ' + (typeof e.className === 'string' ? e.className : '');
    let el = box;
    for (let lvl = 0; lvl < 9 && el.parentElement; lvl++) {
      el = el.parentElement;
      const btns = [...el.querySelectorAll('button, [role="button"], input[type="submit"]')].filter(vis);
      const ok = btns.filter(b => !NOT_GO.test(label(b)) && !/nav|menu|template|inspiration/i.test(b.className || ''));
      let hits = ok.filter(b => GO.test(label(b)));
      if (!hits.length) hits = ok.filter(b => /generate|submit|send[-_]?(btn|button)/i.test(hint(b)));   // tombol ikon panah
      const live = hits.filter(b => !b.disabled && b.getAttribute('aria-disabled') !== 'true');
      const pick = live[live.length - 1] || hits[hits.length - 1] || (el.tagName === 'FORM' ? btns.find(b => b.type === 'submit') : null);
      if (pick) {
        pick.setAttribute('data-esbv-go', '1');
        const off = pick.disabled || pick.getAttribute('aria-disabled') === 'true';
        return { text: label(pick).slice(0, 40), disabled: !!off, level: lvl };
      }
    }
    return null;
  });
}

/** Klik elemen yang teks-nya persis cocok (untuk opsi rasio / durasi). */
async function clickExactText(page, reSource) {
  const found = await page.evaluate(src => {
    document.querySelectorAll('[data-esbv-opt]').forEach(e => e.removeAttribute('data-esbv-opt'));
    const re = new RegExp(src, 'i');
    const vis = e => { const r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4 && getComputedStyle(e).visibility !== 'hidden'; };
    const els = [...document.querySelectorAll('button, [role="button"], [role="option"], [role="menuitem"], [role="radio"], li, div, span, label')]
      .filter(e => vis(e) && e.children.length <= 2 && re.test((e.innerText || '').trim()));
    const e = els[els.length - 1];
    if (!e) return false;
    e.setAttribute('data-esbv-opt', '1');
    return true;
  }, reSource);
  if (!found) return false;
  await page.locator('[data-esbv-opt="1"]').first().click({ timeout: 4000 }).catch(() => {});
  return true;
}

/** Atur rasio dan durasi di UI provider (best-effort; hasilnya dilaporkan, tidak dianggap pasti). */
export async function applyOptions(page, { aspect, durationSec, log }) {
  const say = m => log && log(m);
  try {
    if (aspect) {
      const want = aspect.replace(':', '\\s?[:/]\\s?');
      let ok = await clickExactText(page, `^${want}$`);
      if (!ok) {
        const opened = await clickExactText(page, '^(16\\s?:\\s?9|9\\s?:\\s?16|1\\s?:\\s?1|4\\s?:\\s?3|3\\s?:\\s?4|21\\s?:\\s?9|auto)$');
        if (opened) { await page.waitForTimeout(500); ok = await clickExactText(page, `^${want}$`); }
      }
      say(ok ? `opsi rasio ${aspect} diklik` : `PERINGATAN: opsi rasio ${aspect} tidak ditemukan di UI provider (hasil akan di-crop ke ${aspect})`);
      await page.waitForTimeout(400);
    }
    if (durationSec) {
      const want = `^${durationSec}\\s?(s|sec|secs|seconds|detik)$`;
      let ok = await clickExactText(page, want);
      if (!ok) {
        const opened = await clickExactText(page, '^\\d{1,2}\\s?(s|sec|secs|seconds|detik)$');
        if (opened) { await page.waitForTimeout(500); ok = await clickExactText(page, want); }
      }
      say(ok ? `opsi durasi ${durationSec}s diklik` : `PERINGATAN: opsi durasi ${durationSec}s tidak ditemukan (durasi default provider dipakai lalu dipotong)`);
      await page.waitForTimeout(400);
    }
  } catch (e) { say('opsi provider gagal diatur: ' + e.message.slice(0, 80)); }
}

/* ------------------------------------------------------------------ */
/* Pengunduhan                                                          */
/* ------------------------------------------------------------------ */

async function saveFromCandidate(page, cand, outPath) {
  // 1) URL langsung (cookie sesi ikut terbawa)
  for (const src of cand.srcs) {
    if (/^https?:/i.test(src) && !/\.m3u8(\?|$)/i.test(src)) {
      const r = await page.request.get(src, { timeout: 120000, headers: { Referer: page.url() } }).catch(() => null);
      if (r?.ok()) {
        const buf = await r.body();
        if (buf.length > 20000) { fs.writeFileSync(outPath, buf); return 'src'; }
      }
    }
    if (/^blob:/i.test(src)) {
      const b64 = await page.evaluate(async u => {
        const blob = await fetch(u).then(r => r.blob());
        return await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(blob); });
      }, src).catch(() => null);
      if (b64 && b64.length > 20000) { fs.writeFileSync(outPath, Buffer.from(b64, 'base64')); return 'blob'; }
    }
  }
  // 2) tombol unduh DI DALAM kartu kandidat
  if (cand.dlMark) {
    const btn = page.locator(`[data-esbv-dl="${cand.dlMark}"]`).first();
    if (await btn.count().catch(() => 0)) {
      const href = await btn.getAttribute('href').catch(() => null);
      if (href && /^https?:/i.test(href)) {
        const r = await page.request.get(new URL(href, page.url()).toString(), { timeout: 120000 }).catch(() => null);
        if (r?.ok()) { const buf = await r.body(); if (buf.length > 20000) { fs.writeFileSync(outPath, buf); return 'dl-href'; } }
      }
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), btn.click({ timeout: 8000 })]);
      await dl.saveAs(outPath);
      return 'dl-click';
    }
  }
  throw new Error('download: tidak ada cara mengunduh klip hasil (src=' + (cand.srcs[0] || '-').slice(0, 80) + ')');
}

/* ------------------------------------------------------------------ */
/* Adapter utama                                                        */
/* ------------------------------------------------------------------ */

/**
 * @param page      Playwright page
 * @param provider  { label, url }
 * @param args      { prompt, outPath, refImage?, aspect?, durationSec?, log?, usedKeys?:Set<string> }
 * @returns         { file, verified:'prompt-echo'|'new-media-only', source, notes:string[] }
 */
export async function genericWebGenerate(page, provider, args) {
  const { prompt, outPath, refImage, aspect, durationSec, log } = args || {};
  const notes = [];
  const say = m => { notes.push(m); if (log) log(m); };
  if (!prompt || !String(prompt).trim()) throw new Error('prompt kosong untuk ' + provider.label);
  if (!outPath) throw new Error('path output tidak ditentukan untuk ' + provider.label);

  await page.goto(provider.url, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});
  await page.waitForTimeout(3500);
  const body0 = await bodyText(page);
  if (/sign in|log in|masuk untuk|login to continue|sign up/i.test(body0) && !await page.locator('textarea, [contenteditable="true"]').count()) {
    throw new Error('login: sesi akun belum masuk pada ' + provider.label);
  }

  if (refImage && fs.existsSync(refImage)) {
    const imageInput = page.locator('input[type="file"][accept*="image" i]').first();
    if (await imageInput.count().catch(() => 0)) {
      await imageInput.setInputFiles(refImage).catch(() => {});
      await page.waitForTimeout(2500);
      say('gambar referensi diunggah');
    }
  }

  await applyOptions(page, { aspect, durationSec, log: say });

  // ---- tulis prompt ----
  // aplikasi web sering masih memuat (spinner) saat dibuka: tunggu kotak prompt, jangan cek sekali saja
  const needLogin = () => new Error('login: belum masuk akun ' + provider.label + ' di jendela bridge — login dulu, lalu coba lagi');
  const boxWait = Number(process.env.ESBV_BOX_MS) || 45000;
  const tBox = Date.now();
  let boxInfo = null;
  for (;;) {
    if (/\/teams\/guest\//i.test(page.url())) throw needLogin();   // Runway mode tamu
    boxInfo = await markPromptBox(page);
    const waited = Date.now() - tBox;
    if (boxInfo) break;
    if (waited > Math.min(15000, boxWait) && /^\s*(log ?in|sign ?in|sign ?up|masuk|daftar)\s*$/im.test(await bodyText(page))) throw needLogin();
    if (waited > boxWait || await page.locator('input[readonly] >> visible=true').count().catch(() => 0)) break;
    await page.waitForTimeout(1500);
  }
  if (!boxInfo) {
    // sebagian situs (mis. Vidu) hanya menampilkan input pemicu: klik dulu agar editor asli terbuka
    const trigger = page.locator('input[readonly] >> visible=true').first();
    if (await trigger.count().catch(() => 0)) { await trigger.click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(1500); boxInfo = await markPromptBox(page); }
  }
  if (!boxInfo) {
    // halaman hanya menampilkan layar masuk ("Continue with Google/Apple/email") = belum login, bukan selector yang salah
    if (/continue with (google|apple|email)|log ?in to continue|sign in to continue|masuk dengan (google|email)/i.test(await bodyText(page))) throw needLogin();
    throw new Error('selector: kotak prompt tidak ditemukan pada ' + provider.label);
  }
  const box = page.locator('[data-esbv-box="1"]').first();
  let text = String(prompt);
  if (boxInfo.max && text.length > boxInfo.max) { text = text.slice(0, boxInfo.max); say(`prompt dipotong ke maxlength kotak (${boxInfo.max})`); }
  // banner/overlay (mis. Hailuo) bisa menutupi kotak prompt: coba klik biasa, lalu paksa, lalu fokus lewat skrip
  await box.click({ timeout: 6000 }).catch(async () => {
    say('kotak prompt tertutup elemen lain — memaksa fokus');
    await page.keyboard.press('Escape').catch(() => {});
    await box.click({ timeout: 4000, force: true }).catch(async () => { await box.evaluate(e => e.focus()).catch(() => {}); });
  });
  await page.keyboard.press('Control+A').catch(() => {});
  await box.fill(text).catch(async () => { await page.keyboard.insertText(text); });
  const typed = await box.evaluate(e => (e.value ?? e.innerText ?? '')).catch(() => '');
  if (typed.replace(/\s+/g, '').length < text.replace(/\s+/g, '').length * 0.9) {
    await box.click(); await page.keyboard.press('Control+A'); await page.keyboard.press('Delete');
    await page.keyboard.insertText(text);
    const again = await box.evaluate(e => (e.value ?? e.innerText ?? '')).catch(() => '');
    if (again.replace(/\s+/g, '').length < text.replace(/\s+/g, '').length * 0.9) throw new Error('selector: prompt tidak masuk ke kotak prompt ' + provider.label + ` (${again.length}/${text.length} karakter)`);
  }
  say(`prompt terisi (${text.length} karakter)`);

  // ---- baseline: semua media yang SUDAH ada sebelum Generate ----
  const key = echoKey(text);
  const before = await scanMedia(page, key);
  const baseKeys = new Set(before.flatMap(m => m.srcs.map(urlKey)));
  const baseIds = new Set(before.map(m => m.id));
  const baseLines = new Set((await bodyText(page)).split('\n').map(s => s.trim()).filter(Boolean));
  say(`baseline: ${before.length} video contoh/galeri di halaman diabaikan`);

  // ---- klik Generate ----
  let go = await markGenerateButton(page);
  for (let i = 0; go?.disabled && i < 6; i++) { await page.waitForTimeout(1500); go = await markGenerateButton(page); }
  if (!go) throw new Error('selector: tombol Generate tidak ditemukan dekat kotak prompt pada ' + provider.label);
  if (go.disabled) throw new Error('selector: tombol Generate nonaktif (kredit habis / prompt belum valid) pada ' + provider.label);
  const bodyBefore = await bodyText(page);
  await page.locator('[data-esbv-go="1"]').first().click({ timeout: 15000 });
  const t0 = Date.now();
  say(`klik "${go.text}"`);

  // ---- tunggu hasil BARU ----
  let stable = 0, lastId = '', busySeen = false, changed = false, lastLog = 0, idleSince = Date.now(), galleryOpened = false;
  const spinners = () => page.locator('[role="progressbar"], [aria-busy="true"] >> visible=true').count().catch(() => 0);
  const baseSpin = await spinners();
  while (Date.now() - t0 < MAX_WAIT_MS) {
    await page.waitForTimeout(POLL_MS);
    const txt = await bodyText(page);
    if (!changed && txt !== bodyBefore) changed = true;
    const newLines = txt.split('\n').map(s => s.trim()).filter(l => l && !baseLines.has(l));
    const newText = newLines.join('\n');
    const busy = BUSY_RE.test(newText) || (await spinners()) > baseSpin;   // hanya teks yang MUNCUL setelah Generate (bukan teks bawaan halaman)
    if (busy) busySeen = true;
    if (CREDIT_RE.test(newText)) throw new Error('quota: kredit ' + provider.label + ' tidak cukup');
    if (QUOTA_RE.test(newText) && /credit|kredit|limit|batas|quota/i.test(newText)) throw new Error('quota: batas gratis/kredit ' + provider.label + ' tercapai');
    if (ERR_RE.test(newText)) throw new Error('rejected: provider menolak/gagal memproses prompt — ' + newLines.find(l => ERR_RE.test(l)).slice(0, 140));

    const elapsed = Date.now() - t0;
    if (!changed && elapsed > 25000) throw new Error('selector: klik Generate tidak memulai proses apa pun pada ' + provider.label + ' (halaman tidak berubah)');

    const media = await scanMedia(page, key);
    const fresh = media.filter(m => m.srcs.length && m.srcs.every(s => !baseKeys.has(urlKey(s))) && (m.echo || !baseIds.has(m.id)));
    const echoed = fresh.filter(m => m.echo);
    if (busy || fresh.length) idleSince = Date.now();
    else if (Date.now() - idleSince > IDLE_MS()) {
      // sekali saja: cek tab Assets/Riwayat. Di sana HANYA klip yang memuat prompt kita yang diterima.
      const tab = page.getByText(/^\s*(assets|my creations|history|library|aset|riwayat)\s*$/i).first();
      if (!galleryOpened && await tab.isVisible().catch(() => false)) {
        galleryOpened = true; idleSince = Date.now();
        await tab.click({ timeout: 5000 }).catch(() => {});
        say('tidak ada hasil di halaman utama — memeriksa tab Assets/Riwayat');
        continue;
      }
      throw new Error(`idle: ${Math.round(IDLE_MS() / 1000)} dtk tanpa tanda proses dan tanpa video baru di ${provider.label}` + (busySeen ? ' (proses sempat berjalan)' : ''));
    }
    let cand = null, verified = '';
    if (echoed.length) { cand = echoed[echoed.length - 1]; verified = 'prompt-echo'; }
    else if (!galleryOpened && fresh.length === 1 && (busySeen || elapsed > 90000)) { cand = fresh[0]; verified = 'new-media-only'; }
    else if (!galleryOpened && fresh.length > 1 && elapsed > 90000) {
      throw new Error(`ambigu: ${fresh.length} video baru muncul tanpa kecocokan prompt di ${provider.label} — tidak menebak (cek bukti fail-*.png)`);
    }

    if (Date.now() - lastLog > 30000) { lastLog = Date.now(); say(`menunggu hasil… ${Math.round(elapsed / 1000)}s · busy=${busy} · media baru=${fresh.length} · cocok-prompt=${echoed.length}`); }

    if (cand && cand.ready && cand.dur > 0.5) {
      if (cand.id === lastId) stable++; else { stable = 0; lastId = cand.id; }
      if (stable >= 2 && elapsed >= MIN_PROCESS_MS && !busy) {
        const how = await saveFromCandidate(page, cand, outPath);
        say(`klip diunduh via ${how} · verifikasi: ${verified}`);
        return { file: outPath, verified, source: cand.srcs[0] || '', notes };
      }
    } else stable = 0;
  }
  throw new Error('timeout: hasil video belum muncul / tidak terdeteksi pada ' + provider.label + (busySeen ? ' (proses sempat berjalan)' : ' (proses tidak pernah terdeteksi)'));
}
