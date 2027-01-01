/**
 * ESBV Local Automation Bridge
 * ------------------------------
 * Menjalankan browser nyata (profil tersimpan) yang sudah login
 * ke ChatGPT / Gemini / Claude / Grok. ESBV memanggil localhost
 * — tanpa API key, tanpa salin-tempel manual.
 *
 * Start:
 *   cd bridge
 *   npm install
 *   npm run install-browser
 *   npm start
 *
 * Lalu buka ESBV. Provider "bridge-auto" akan dipakai otomatis.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createVideoApi, FAILOVER_DEFAULTS } from './video.mjs';
import { createRepurposeApi } from './repurpose.mjs';
import { createGrowthApi } from './growth.mjs';
import { createFailover } from './failover.mjs';
import { stripChatLabel } from './promptkit.mjs';
import { analyzePrompt, improvePrompt, classifyPrompt, createTestPlan, searchArchive } from './promptlab.mjs';
import { loadAccounts, createChatAccountPool } from './chat-akun.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.BRIDGE_PORT || 3921);
let VERSION = 'tidak diketahui';
try { VERSION = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version; } catch { /* abaikan */ }
const PROFILE = process.env.BRIDGE_PROFILE || path.join(__dirname, '.profile');
const HEADLESS = process.env.BRIDGE_HEADLESS === '1';

// CORS/CSRF boundary for the local bridge. Only the STUDIO dashboard and
// legacy ESBV web UI are allowed to call it from a browser. Requests without
// Origin remain available to local CLI/Node clients; the server binds loopback.
const DASH_PORT = Number(process.env.DASH_PORT || 3800);
const WEB_PORT = Number(process.env.ESBV_PORT || 3000);
const ALLOWED_ORIGINS = new Set([
  `http://localhost:${DASH_PORT}`,
  `http://127.0.0.1:${DASH_PORT}`,
  `http://localhost:${WEB_PORT}`,
  `http://127.0.0.1:${WEB_PORT}`,
  'capacitor://localhost',
]);
function applyCors(req, res) {
  const origin = req.headers.origin;
  res.setHeader('Vary', 'Origin');
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  return !origin || ALLOWED_ORIGINS.has(origin);
}
async function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (Buffer.byteLength(body, 'utf8') > maxBytes) {
      const err = new Error('Request terlalu besar');
      err.status = 413;
      throw err;
    }
  }
  try { return JSON.parse(body || '{}'); }
  catch {
    const err = new Error('JSON tidak valid');
    err.status = 400;
    throw err;
  }
}


/** Target configs — selector situs sering berubah; semua ada di sini */
const TARGETS = {
  gemini: {
    url: 'https://gemini.google.com/app',
    input: 'div[contenteditable="true"], rich-textarea, .ql-editor, [role="textbox"], textarea',
    assistant: 'message-content .markdown, message-content, .model-response-text',
    stop: 'button[aria-label*="Stop" i], button[aria-label*="Hentikan" i], button[aria-label*="Berhenti" i]',
    copy: 'button[aria-label*="Salin" i], button[aria-label*="Copy" i]',
    send: 'button[aria-label*="Send" i], button[aria-label*="Kirim" i]',
  },
  chatgpt: {
    url: 'https://chatgpt.com/',
    input: '#prompt-textarea, div[contenteditable="true"], textarea',
    assistant: '[data-message-author-role="assistant"]',
    stop: 'button[data-testid="stop-button"], button[aria-label*="Stop" i], button[aria-label*="Hentikan" i]',
    copy: 'button[data-testid="copy-turn-action-button"], button[aria-label*="Copy" i], button[aria-label*="Salin" i]',
    send: 'button[data-testid="send-button"], button[data-testid="composer-send-button"], button#composer-submit-button, button[aria-label*="Send" i], button[aria-label*="Kirim" i]',
  },
  claude: {
    url: 'https://claude.ai/new',
    input: 'div[contenteditable="true"], .ProseMirror, fieldset textarea',
    assistant: '.font-claude-response, [data-testid="assistant-message"], .font-claude-message',
    stop: 'button[aria-label*="Stop" i], button[aria-label*="Hentikan" i]',
    copy: 'button[aria-label*="Copy" i], button[aria-label*="Salin" i]',
    send: 'button[aria-label*="Send" i], button[aria-label*="Kirim" i]',
  },
  grok: {
    url: 'https://x.com/i/grok',
    input: 'textarea, div[contenteditable="true"]',
    assistant: '[data-testid="grok-response"], main article',
    stop: 'button[aria-label*="Stop" i], button[aria-label*="Hentikan" i]',
    copy: 'button[aria-label*="Copy" i], button[aria-label*="Salin" i]',
    send: 'button[aria-label*="Send" i], button[aria-label*="Kirim" i], button[aria-label*="Grok something" i]',
  },
};

const DEBUG_DIR = path.join(__dirname, 'debug');
let context = null;
const pagesByTarget = new Map();   // satu tab tetap per AI (tidak ditutup tiap selesai)
const targetFail = new Map();      // target -> waktu gagal terakhir (istirahat singkat)
let chain = Promise.resolve();     // antrean: satu permintaan chat pada satu waktu

async function ensureBrowser() {
  if (context) return context;
  fs.mkdirSync(PROFILE, { recursive: true });
  const ctx = await chromium.launchPersistentContext(PROFILE, {
    headless: HEADLESS,
    viewport: { width: 1280, height: 900 },
  });
  ctx.on('close', () => {
    if (context === ctx) context = null;
    pagesByTarget.clear();
    console.log('[bridge] jendela browser ditutup — akan dibuka lagi otomatis saat dibutuhkan.');
  });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  context = ctx;
  console.log('[bridge] browser profile:', PROFILE);
  return ctx;
}

// v4.6 — akun cadangan ChatGPT/Claude/Grok = profil browser sendiri (satu sesi per profil); login SEKALI, manual. Akun pertama memakai profil utama.
const PROFILE_AKUN_DIR = path.join(__dirname, '.profile-akun');
const extraContexts = new Map();   // label profil -> context
async function ensureProfileBrowser(label) {
  if (!label) return ensureBrowser();
  if (extraContexts.has(label)) return extraContexts.get(label);
  const dir = path.join(PROFILE_AKUN_DIR, label);
  fs.mkdirSync(dir, { recursive: true });
  const ctx = await chromium.launchPersistentContext(dir, { headless: HEADLESS, viewport: { width: 1280, height: 900 } });
  ctx.on('close', () => { if (extraContexts.get(label) === ctx) extraContexts.delete(label); for (const k of [...pagesByTarget.keys()]) if (k.endsWith('|' + label)) pagesByTarget.delete(k); console.log('[bridge] jendela profil akun', label, 'ditutup — dibuka lagi otomatis saat dibutuhkan.'); });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  extraContexts.set(label, ctx);
  console.log('[bridge] profil akun:', dir);
  return ctx;
}

async function getPage(target, acct) {
  const ctx = await ensureProfileBrowser(acct?.profile || null);
  const key = acct?.profile ? `${target}|${acct.profile}` : target;
  let page = pagesByTarget.get(key);
  if (!page || page.isClosed()) {
    page = await ctx.newPage();
    pagesByTarget.set(key, page);
  }
  return page;
}

function messagesToPrompt(messages) {
  const parts = [];
  for (const m of messages || []) {
    if (m.role === 'system') parts.push('[SYSTEM]\n' + m.content);
    else if (m.role === 'user') parts.push('[USER]\n' + m.content);
    else if (m.role === 'assistant') parts.push('[ASSISTANT]\n' + m.content);
  }
  parts.push('\nJawab lengkap dalam bahasa Indonesia kecuali diminta lain. Jangan menolak tugas kreatif yang legal.');
  return parts.join('\n\n');
}

async function dumpDebug(page, target, t, why) {
  try {
    fs.mkdirSync(DEBUG_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const base = path.join(DEBUG_DIR, `${target}-${stamp}`);
    await page.screenshot({ path: base + '.png' }).catch(() => {});
    const info = [`alasan: ${why}`, `url: ${page.url()}`];
    for (const k of ['input', 'assistant', 'stop', 'copy', 'send']) info.push(`${k}: ${await page.locator(t[k]).count().catch(() => '?')} elemen cocok`);
    fs.writeFileSync(base + '.txt', info.join('\n'));
    console.log('[bridge] debug disimpan:', base + '.png / .txt');
  } catch {}
}

async function lastText(page, sel) {
  const loc = page.locator(sel);
  const n = await loc.count().catch(() => 0);
  if (!n) return { n: 0, text: '' };
  const text = stripChatLabel(((await loc.last().innerText().catch(() => '')) || '').trim());
  // buang chip saran / disclaimer yang ikut terbaca
  return { n, text: text.replace(/\n\s*(Continue refining|Translate another|ChatGPT (adalah AI|dapat membuat|can make)|Gemini (dapat|can make))[\s\S]*$/i, '').trim() };
}

async function readViaCopyButton(page, t) {
  try {
    const btns = page.locator(t.copy);
    const n = await btns.count();
    if (!n) return '';
    await page.evaluate(() => navigator.clipboard.writeText('').catch(() => {})).catch(() => {});
    await btns.last().click({ timeout: 5000 });
    await page.waitForTimeout(600);
    return ((await page.evaluate(() => navigator.clipboard.readText())) || '').trim();
  } catch { return ''; }
}


/** Hasil "Salin" situs berformat markdown: bersihkan sisa escape-nya. */
function cleanCopied(t) {
  return String(t || '')
    .replace(/&#x20;/g, ' ').replace(/&nbsp;/g, ' ')
    .replace(/\\\r?\n/g, '\n')              // "\" di akhir baris = line break markdown
    .replace(/\\([_*\[\]#`~|])/g, '$1')
    .trim();
}

/** Cadangan: ambil teks halaman setelah prompt kita, tanpa bergantung pada selector jawaban. */
async function replyFromPageDiff(page, rawBefore, promptText) {
  try {
    const raw = await page.locator('main').first().innerText();
    const words = promptText.replace(/\s+/g, ' ').trim().split(' ').slice(-8).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (words.length < 3) return '';
    const re = new RegExp(words.join('\\s+'), 'g');
    let m, end = -1;
    while ((m = re.exec(raw))) end = m.index + m[0].length;
    if (end < 0) return '';
    let tail = raw.slice(end).trim();
    const noise = /^(ChatGPT adalah AI|ChatGPT dapat membuat|ChatGPT can make|Continue refining|Translate another|ChatGPT bisa membuat kesalahan|Anda menggunakan ChatGPT|Coba Plus|Tanya ChatGPT|Gemini dapat membuat kesalahan|Minta Gemini|Berpikir$)/i;
    tail = tail.split('\n').filter(l => !noise.test(l.trim())).join('\n').trim();
    return tail;
  } catch { return ''; }
}

/** Unggah lampiran ke kotak chat. Gagal = lempar error (jangan pernah kirim tanpa lampiran). */
async function attachFiles(page, input, files) {
  const payload = files.map(f => ({ name: path.basename(String(f.name || 'lampiran')), mimeType: f.mime || 'application/octet-stream', buffer: Buffer.from(f.data, 'base64') }));
  const previews = () => page.locator('img[src^="blob:"], img[src^="data:"]').count().catch(() => 0);
  const before = await previews();
  const shown = async () => {
    for (let i = 0; i < 12; i++) {
      await page.waitForTimeout(1000);
      if (await previews() > before) return true;
      const text = await page.locator('body').innerText().catch(() => '');
      if (payload.every(f => text.includes(f.name.replace(/\.\w+$/, '').slice(0, 12)))) return true;
    }
    return false;
  };
  const fileInput = page.locator('input[type="file"]').first();
  if (await fileInput.count()) {
    await fileInput.setInputFiles(payload).catch(() => {});
    if (await shown()) return;
  }
  // cadangan: seret-lepas ke kotak chat
  await input.evaluate((el, list) => {
    const dt = new DataTransfer();
    for (const f of list) dt.items.add(new File([Uint8Array.from(atob(f.data), c => c.charCodeAt(0))], f.name, { type: f.mime }));
    for (const type of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, files);
  if (await shown()) return;
  throw new Error('lampiran gagal diunggah');
}

const chatPool = createChatAccountPool({ accounts: loadAccounts(path.join(__dirname, 'akun-ai.json')), stateFile: path.join(__dirname, 'chat-akun-state.json') });
// teks halaman yang menandakan kuota/batas pemakaian akun gratis habis (hanya ekor halaman, supaya isi jawaban tidak salah dibaca)
const QUOTA_PAGE = /(?:you(?:'|’)ve|you have|you(?:'|’)re).{0,20}(?:reached|hit|out of).{0,40}(?:limit|messages|usage)|usage limit|reached (?:the |your |our )?(?:daily |free )?(?:plan )?limit|limit.{0,30}(?:resets?|reset in|come back)|anda (?:telah )?(?:mencapai|melebihi)|batas penggunaan|kuota.{0,25}habis|coba lagi (?:nanti|besok|setelah)/i;
const quotaOnPage = async page => QUOTA_PAGE.test((await page.locator('main, body').first().innerText().catch(() => '')).slice(-2500));

async function runChatOnce({ target, messages, prompt, files, acct }) {
  const t = TARGETS[target];
  if (!t) throw new Error('Target tidak dikenal: ' + target + ' (gemini|chatgpt|claude|grok)');
  const page = await getPage(target, acct);
  console.log('[bridge] →', target, acct && acct.id !== 'bawaan' ? `(akun ${acct.id})` : '');
  await page.bringToFront().catch(() => {});
  const byGoogle = !!acct?.authuser;   // akun Google dipilih lewat alamat Gmail
  await page.goto(byGoogle ? `${t.url}${t.url.includes('?') ? '&' : '?'}authuser=${encodeURIComponent(acct.authuser)}` : t.url, { waitUntil: 'domcontentloaded', timeout: 90000 });

  // tunggu kotak input; jika tidak muncul, kemungkinan belum login
  // gagal cepat bila diarahkan ke halaman login
  const loginUrl = () => /accounts\.google\.com|\/i\/flow\/login|auth\.openai\.com|claude\.ai\/login/i.test(page.url());
  const needLogin = () => new Error(`${target}: belum login — login di jendela bridge, lalu coba lagi.`);
  await page.waitForTimeout(1500);
  if (loginUrl()) throw needLogin();
  if (byGoogle) {   // jangan diam-diam memakai akun Google yang salah
    const lab = await page.locator('a[aria-label*="Google Account" i], a[aria-label*="Akun Google" i]').first().getAttribute('aria-label', { timeout: 3000 }).catch(() => null);
    if (lab && !lab.toLowerCase().includes(acct.authuser)) throw new Error(`${target}: belum login — akun ${acct.authuser} belum masuk di browser bridge (halaman memakai akun lain); login sekali, manual`);
  }
  // ambil elemen yang TERLIHAT (elemen pertama di halaman sering tersembunyi)
  const input = page.locator(`${t.input} >> visible=true`).first();
  try { await input.waitFor({ state: 'visible', timeout: 45000 }); }
  catch {
    if (loginUrl()) throw needLogin();
    await dumpDebug(page, target, t, 'kotak input tidak muncul');
    throw new Error(`${target}: kotak input tidak muncul — kemungkinan belum login. Login di jendela ${target} yang terbuka, lalu coba lagi.`);
  }
  await page.waitForTimeout(1200);

  const promptText = prompt || messagesToPrompt(messages);
  const rawBefore = await page.locator('main').first().innerText().catch(() => '');
  const before = await lastText(page, t.assistant);
  if (files?.length) {
    try { await attachFiles(page, input, files); }
    catch (e) { await dumpDebug(page, target, t, e.message); throw e; }
  }
  await page.keyboard.press('Escape').catch(() => {});   // tutup dialog sambutan
  await input.click({ timeout: 15000 });
  await page.keyboard.insertText(promptText);
  await page.waitForTimeout(500);
  const sendBtn = page.locator(`${t.send} >> visible=true`).first();
  // tombol kirim biasanya nonaktif selama file masih diunggah
  if (files?.length) for (let i = 0; i < 60 && !(await sendBtn.isEnabled().catch(() => false)); i++) await page.waitForTimeout(1000);
  if (await sendBtn.count() && await sendBtn.isEnabled().catch(() => false)) await sendBtn.click();
  else await page.keyboard.press('Enter');
  // pastikan pesan benar-benar terkirim (kotak input kosong lagi); kalau tidak, jangan membaca halaman sebagai jawaban
  const left = () => input.evaluate(e => (e.value ?? e.innerText ?? '').trim().length).catch(() => 0);
  await page.waitForTimeout(1500);
  if (await left() > promptText.length * 0.5) { await input.press('Enter').catch(() => {}); await page.waitForTimeout(2000); }
  if (await left() > promptText.length * 0.5) {
    if (await quotaOnPage(page)) throw new Error(`quota: ${target} menolak mengirim — batas pemakaian akun gratis tercapai`);
    await dumpDebug(page, target, t, 'pesan tidak terkirim');
    throw new Error(`${target}: pesan tidak terkirim (tombol kirim tidak ditemukan)`);
  }

  // tunggu jawaban BARU selesai. Dua sinyal: (A) elemen jawaban stabil, (B) tombol "stop" muncul lalu hilang
  let tick = 0, last = '', stable = 0, sawStop = false, stopGone = 0, mainLast = '', mainStable = 0;
  const started = Date.now();
  while (Date.now() - started < 240000) {
    if (page.isClosed()) throw new Error('Tab ' + target + ' ditutup saat menunggu jawaban');
    await page.waitForTimeout(1000);
    const busy = await page.locator(t.stop).first().isVisible().catch(() => false);
    if (busy) { sawStop = true; stopGone = 0; } else if (sawStop) stopGone++;
    const cur = await lastText(page, t.assistant);
    const isNew = cur.n > before.n || (cur.n > 0 && cur.text && cur.text !== before.text);
    if (isNew && cur.text.length >= 3) {
      if (cur.text === last && !busy) stable++; else { stable = 0; last = cur.text; }
      if (stable >= 3) break;
    }
    if (!isNew && !busy && (Date.now() - started) > 15000 && (tick++ % 5 === 4) && await quotaOnPage(page)) throw new Error(`quota: ${target} menjawab dengan pesan batas pemakaian`);
    if (sawStop && stopGone >= 3 && (Date.now() - started) > 4000) break; // generasi selesai walau selector jawaban tidak cocok
    // sinyal (C): seluruh teks halaman berhenti berubah (selector stop & jawaban sama-sama tidak cocok)
    const mt = await page.locator('main').first().innerText().catch(() => '');
    if (mt === mainLast) mainStable++; else { mainStable = 0; mainLast = mt; }
    if (!busy && mainStable >= 6 && (Date.now() - started) > 10000 && mt !== rawBefore) {
      const d = await replyFromPageDiff(page, rawBefore, promptText);
      if (d && d.length >= 30) break;
    }
  }
  await page.waitForTimeout(800);

  let reply = last;
  if (!reply || reply.length < 10) reply = await replyFromPageDiff(page, rawBefore, promptText);
  if (!reply || reply.length < 10) reply = cleanCopied(await readViaCopyButton(page, t));
  if (!reply || reply.length < 10) {
    await dumpDebug(page, target, t, 'jawaban tidak terbaca');
    throw new Error('Jawaban tidak terbaca dari ' + target + ' (selector perlu disesuaikan; lihat folder bridge/debug)');
  }
  console.log('[bridge] ←', target, reply.slice(0, 80).replace(/\s+/g, ' '), '…');
  return reply;
}

/** Coba target pilihan dulu; jika gagal otomatis pindah ke AI lain. Satu per satu (antrean). */
function runChatDetailed(data) {
  const job = async () => {
    const first = data.target || 'gemini';
    const all = ['gemini', 'chatgpt', 'claude', 'grok'];
    let order = data.fallback === false ? [first] : [first, ...all.filter(x => x !== first)];
    const fresh = order.filter(x => !(Date.now() - (targetFail.get(x) || 0) < 5 * 60 * 1000));
    if (fresh.length) order = fresh;
    const withAcct = order.filter(x => chatPool.anyAvailable(x));   // hanya akun terpilih per provider; kuota tidak memicu rotasi akun
    if (withAcct.length) order = withAcct;
    const errors = [];
    for (const tg of order) {
      try {
        const { result: text, acct } = await chatPool.run(tg, a => runChatOnce({ ...data, target: tg, acct: a }));
        targetFail.delete(tg);
        return { text, target: tg, account: acct.id, errors };
      } catch (e) {
        if (!e.allResting) targetFail.set(tg, Date.now());
        errors.push(`${tg}: ${e.message.split('\n')[0]}`);
        console.error('[bridge] error', tg, e.message.split('\n')[0]);
        if (data.fallback !== false && order.length > 1) console.log('[bridge] pindah ke AI berikutnya…');
      }
    }
    throw new Error(errors.join(' | '));
  };
  const p = chain.then(job, job);
  chain = p.catch(() => {});
  return p;
}
async function runChat(data) { return (await runChatDetailed(data)).text; }


/* ---------- Social upload (best-effort via logged-in browser) ---------- */
const UPLOAD = {
  youtube: {
    url: 'https://www.youtube.com/upload',
    run: async (page, { filePath, title, description, tags, coverPath, autoPublish }) => {
      await page.goto('https://www.youtube.com/upload', { waitUntil: 'domcontentloaded', timeout: 90000 });
      await page.waitForTimeout(2000);
      // file input
      const input = page.locator('input[type="file"]').first();
      if (filePath) {
        await input.setInputFiles(filePath);
      } else {
        // no file — open studio and fill metadata only
        await page.goto('https://studio.youtube.com/', { waitUntil: 'domcontentloaded' });
      }
      await page.waitForTimeout(3000);
      // title
      const titleBox = page.locator('#textbox, div[id="textbox"], textarea#title-textarea').first();
      if (await titleBox.count()) {
        await titleBox.click();
        await page.keyboard.press('Control+A');
        await page.keyboard.insertText((title || 'ESBV Short').slice(0, 100));
      }
      // description
      const desc = page.locator('#description-textarea, div[aria-label*="description" i], textarea[name="description"]').first();
      if (await desc.count() && description) {
        await desc.click();
        await page.keyboard.insertText(String(description).slice(0, 4800));
      }
      if (coverPath) {
        const th = page.locator('input#file-loader, input[type="file"][accept*="image"]').first();
        if (await th.count()) await th.setInputFiles(coverPath).catch(() => {});
      }
      const notKids = page.locator('tp-yt-paper-radio-button[name="VIDEO_MADE_FOR_KIDS_NOT_MADE_FOR_KIDS"]').first();
      if (await notKids.count()) await notKids.click().catch(() => {});
      // leave on review screen — user can hit Publish; or try Next buttons
      for (let i = 0; i < 3; i++) {
        const next = page.locator('ytcp-button#next-button, button:has-text("Next"), button:has-text("Berikutnya")').first();
        if (await next.count() && await next.isEnabled().catch(() => false)) {
          await next.click();
          await page.waitForTimeout(1200);
        } else break;
      }
      if (autoPublish) {
        const pub = page.locator('input[name="PUBLIC"], tp-yt-paper-radio-button[name="PUBLIC"]').first();
        if (await pub.count()) await pub.click().catch(() => {});
        const done = page.locator('ytcp-button#done-button, button:has-text("Publish"), button:has-text("Publikasikan")').first();
        if (await done.count() && await done.isEnabled().catch(() => false)) {
          await done.click();
          return { status: 'published', platform: 'youtube', note: 'Perintah publish dikirim. Cek YouTube Studio untuk memastikan.' };
        }
      }
      return { status: 'prepared', platform: 'youtube', note: 'Metadata terisi. Selesaikan Publish di jendela browser jika diminta konfirmasi.' };
    },
  },
  tiktok: {
    url: 'https://www.tiktok.com/tiktokstudio/upload',
    run: async (page, { filePath, title, description, autoPublish }) => {
      await page.goto('https://www.tiktok.com/tiktokstudio/upload?from=webapp', { waitUntil: 'domcontentloaded', timeout: 90000 });
      await page.waitForTimeout(2500);
      if (filePath) {
        const input = page.locator('input[type="file"]').first();
        if (await input.count()) await input.setInputFiles(filePath);
      }
      await page.waitForTimeout(2000);
      const cap = page.locator('div[contenteditable="true"], textarea').first();
      if (await cap.count()) {
        await cap.click();
        await page.keyboard.insertText(((title || '') + ' ' + (description || '')).trim().slice(0, 2000));
      }
      if (autoPublish) {
        const post = page.locator('button:has-text("Post"), button:has-text("Posting")').last();
        for (let i = 0; i < 40 && !(await post.isEnabled().catch(() => false)); i++) await page.waitForTimeout(3000);
        if (await post.isEnabled().catch(() => false)) {
          await post.click();
          return { status: 'published', platform: 'tiktok', note: 'Perintah Post dikirim. Cek TikTok Studio untuk memastikan.' };
        }
      }
      return { status: 'prepared', platform: 'tiktok', note: 'Caption terisi. Klik Post di jendela browser untuk konfirmasi akhir.' };
    },
  },
  instagram: {
    url: 'https://www.instagram.com/',
    run: async (page, { filePath, title, description }) => {
      // Instagram web upload is limited; open create flow
      await page.goto('https://www.instagram.com/', { waitUntil: 'domcontentloaded', timeout: 90000 });
      await page.waitForTimeout(2000);
      // try new post icon
      const create = page.locator('svg[aria-label="New post"], svg[aria-label="Postingan baru"], a[href*="/create"]').first();
      if (await create.count()) await create.click();
      await page.waitForTimeout(1500);
      if (filePath) {
        const input = page.locator('input[type="file"]').first();
        if (await input.count()) await input.setInputFiles(filePath);
      }
      return { status: 'prepared', platform: 'instagram', note: 'Alur create dibuka. Selesaikan caption & share di jendela browser (IG web terbatas).' };
    },
  },
};

async function runUpload({ platform = 'youtube', filePath, title, description, tags, coverPath, autoPublish }) {
  const u = UPLOAD[platform];
  if (!u) throw new Error('Platform tidak didukung: ' + platform + ' (youtube|tiktok|instagram)');
  const ctx = await ensureBrowser();
  const page = await ctx.newPage();
  try {
    console.log('[upload] →', platform, title || '');
    const result = await u.run(page, { filePath, title, description, tags, coverPath, autoPublish });
    console.log('[upload] ←', platform, result.status);
    // keep page open so user can confirm Publish
    return result;
  } catch (e) {
    await page.close().catch(() => {});
    throw e;
  }
}


// Failover: pekerjaan generate yang gagal terus diparkir, lalu bridge mengerjakan posting/follow selagi menunggu.
let failoverApi = null;
const videoApi = createVideoApi({
  ensureBrowser, runChat, runUpload, root: path.join(__dirname, 'video-jobs'),
  failover: () => failoverApi?.settings() ?? FAILOVER_DEFAULTS,
  onPark: (job, info) => failoverApi?.kick(info),
});
const repurposeApi = createRepurposeApi();
const growthApi = createGrowthApi({ ensureBrowser, runChat, root: path.join(__dirname, 'growth-data') });
failoverApi = createFailover({ video: videoApi, growth: growthApi, root: path.join(__dirname, 'failover-data') });

const server = http.createServer(async (req, res) => {
  // Reject untrusted browser origins before any endpoint is dispatched.
  if (!applyCors(req, res)) {
    res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'Origin tidak diizinkan' }));
    return;
  }
  if (req.method === 'OPTIONS') {
    if (!req.headers.origin) { res.writeHead(400).end(); return; }
    res.writeHead(204); res.end(); return;
  }

  const url = new URL(req.url, 'http://127.0.0.1');

  if (await videoApi.handle(req, res, url)) return;
  if (await repurposeApi(req, res, url)) return;
  if (await growthApi(req, res, url)) return;
  if (await failoverApi(req, res, url)) return;

  // PromptLab AI Integrated — local deterministic tools + read-only prompt archives.
  if (req.method === 'GET' && url.pathname === '/promptlab/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true, module: 'PromptLab AI Integrated', version: '1.0.0', capabilities: ['analyze', 'improve', 'classify', 'test-plan', 'archive-search'], archiveReadOnly: true }));
    return;
  }
  if (req.method === 'GET' && url.pathname === '/promptlab/archive') {
    const q = url.searchParams.get('q') || '';
    const limit = Number(url.searchParams.get('limit') || 25);
    const result = searchArchive(q, { limit });
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(result));
    return;
  }
  if (req.method === 'POST' && url.pathname.startsWith('/promptlab/')) {
    let data;
    try { data = await readJsonBody(req, 96 * 1024); }
    catch (e) { res.writeHead(e.status || 400, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: e.message })); return; }
    try {
      const prompt = String(data.prompt || '');
      const action = url.pathname.slice('/promptlab/'.length);
      const handlers = { analyze: analyzePrompt, improve: improvePrompt, classify: classifyPrompt, 'test-plan': createTestPlan };
      if (!handlers[action]) { res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: 'Endpoint PromptLab tidak ditemukan.' })); return; }
      const result = handlers[action](prompt);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(result));
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: e.message || 'PromptLab gagal memproses permintaan.' }));
    }
    return;
  }

  if (req.method === 'GET' && url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      ok: true,
      attachments: true,
      version: VERSION,
      growth: true,
      follow: true,
      failover: true,
      promptlab: true,
      targets: Object.keys(TARGETS), upload: Object.keys(UPLOAD),
      profile: PROFILE,
      headless: HEADLESS,
    }));
    return;
  }

  if (req.method === 'GET' && url.pathname === '/chat/accounts') {   // status akun AI (kuota/login) — tanpa data rahasia
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, accounts: chatPool.status() }));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/chat/accounts/retry') {   // setelah Anda login manual: coba lagi akun yang istirahat karena "belum login" (kuota tetap dihormati)
    for (const [t, list] of Object.entries(chatPool.status())) for (const a of list) if (!a.available && a.kind !== 'quota') chatPool.clear(t, a.id);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, accounts: chatPool.status() }));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/chat/accounts/reset') {
    let d;
    try { d = await readJsonBody(req, 64 * 1024); }
    catch (e) { res.writeHead(e.status || 400, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: e.message })); return; }
    const target = String(d.target || '');
    const accountId = String(d.accountId || '');
    const selected = chatPool.accounts(target)[0];
    if (!selected || selected.id !== accountId) { res.writeHead(400); res.end(JSON.stringify({ ok: false, error: 'target/account bukan akun terpilih' })); return; }
    if (d.confirmQuotaReset !== true) { res.writeHead(409); res.end(JSON.stringify({ ok: false, error: 'konfirmasi hanya setelah kuota provider resmi pulih' })); return; }
    chatPool.clear(target, accountId);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, target, reset: true }));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/chat') {
    let data;
    try { data = await readJsonBody(req); }
    catch (e) { res.writeHead(e.status || 400, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: e.message })); return; }

    try {
      const out = await runChatDetailed(data);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, text: out.text, target: out.target, account: out.account, fellBack: out.target !== (data.target || 'gemini') }));
    } catch (e) {
      console.error('[bridge] error', e.message);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        ok: false,
        error: e.message,
        hint: 'Kalau pertama kali: login manual di jendela browser yang terbuka, lalu coba lagi. Selector situs bisa berubah — edit TARGETS di server.mjs.',
      }));
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/upload') {
    let data;
    try { data = await readJsonBody(req); }
    catch (e) { res.writeHead(e.status || 400, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: e.message })); return; }
    try {
      const result = await runUpload(data);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, ...result }));
    } catch (e) {
      console.error('[upload] error', e.message);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        ok: false,
        error: e.message,
        hint: 'Login dulu ke YouTube/TikTok/Instagram di jendela bridge. File video opsional (path lokal).',
      }));
    }
    return;
  }

  res.writeHead(404);
  res.end('ESBV Bridge · POST /chat · POST /upload · POST /video/start · POST /repurpose/upload · POST /repurpose/render · /growth/* · /failover/* · GET /health');
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error('');
    console.error(`[GAGAL] Port ${PORT} sudah dipakai. Hampir pasti bridge VERSI LAMA masih berjalan, sehingga fitur baru (follow/growth) tidak aktif.`);
    console.error('Solusi: jalankan TUTUP-BRIDGE-LAMA.bat (di folder ESBV), lalu MULAI.bat lagi.');
    process.exit(1);
  }
  throw e;
});
server.listen(PORT, '127.0.0.1', () => {
  console.log('');
  console.log('ESBV Automation Bridge v' + VERSION);
  console.log('  http://127.0.0.1:' + PORT);
  console.log('  Profile :', PROFILE);
  console.log('  Targets :', Object.keys(TARGETS).join(', '));
  console.log('');
  console.log('Pertama kali: jendela browser akan terbuka → login Gemini/ChatGPT/Claude/Grok.');
  console.log('Login tersimpan di profile. Setelah itu fully otomatis.');
  console.log('');
});
