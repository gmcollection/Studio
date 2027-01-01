/**
 * ESBV Video Pipeline
 * -------------------
 * adegan (prompt) -> klip per adegan (failover antar AI gratis)
 *   -> QC otomatis per klip (ffprobe/ffmpeg) -> regenerasi jika gagal
 *   -> rakit (normalisasi + concat) -> QC akhir + perbaikan sinkron audio
 *   -> cover + metadata per platform -> menunggu QC manual kamu.
 *
 * Wajib: ffmpeg + ffprobe ada di PATH.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { genericWebGenerate } from './capture.mjs';
import { generateVidsClip, planSegments, aspectFromSize, buildPhotoPromptRequest, parsePromptJson, fallbackPrompts, finalPrompt, joinSeamless, parseDurationFromText, exactLastFrame, seamCheck } from './vidsai.mjs';
import { parseStoryboard, parseSceneBody, compactPrompt, limitFor, planDuration, cutAtSentence, cleanTranslation } from './promptkit.mjs';

const QUOTA_RE = /batas|kuota|limit|quota|too many|try again later|coba lagi nanti|capacity/i;
// Kuota harian/bulanan tidak diasumsikan pulih otomatis; state quota diblokir sampai reset manual.
const COOLDOWN_ERROR_MS = 2 * 60 * 1000;   // error selector/jaringan: istirahat singkat saja, bukan 'kena batas'
const MAX_WAIT_MS = 45 * 60 * 1000;        // maksimum menunggu provider pulih sebelum adegan ditandai waiting
const AUTO_RESUME_MS = 5 * 60 * 1000;      // job yang belum lengkap dicoba lagi otomatis tiap 5 menit
const AUTO_RESUME_MAX = 24;

/** Batas "berhenti dan cari pekerjaan lain" (bisa diubah dari /failover/settings). */
export const FAILOVER_DEFAULTS = {
  enabled: true,
  failLimit: 6,        // gagal beruntun dalam SATU pekerjaan sebelum pekerjaan itu diparkir
  parkMinutes: 30,     // pekerjaan yang diparkir dicoba lagi setelah sekian menit
  maxParks: 3,         // setelah diparkir sekian kali karena gagal, tidak dicoba otomatis lagi (menunggu kamu)
  shortWaitSec: 120,   // semua provider istirahat lebih lama dari ini = parkir, jangan menunggu
};

export const PLATFORMS = {
  youtube:   { label: 'YouTube Shorts', aspect: '9:16', maxSec: 180, titleMax: 100, descMax: 5000, tagsMax: 15 },
  tiktok:    { label: 'TikTok',         aspect: '9:16', maxSec: 600, titleMax: 150, descMax: 2200, tagsMax: 8 },
  instagram: { label: 'Instagram Reels', aspect: '9:16', maxSec: 90, titleMax: 125, descMax: 2200, tagsMax: 10 },
};

function run(cmd, args, { timeout = 600000 } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true });
    let out = '', err = '';
    const t = setTimeout(() => { p.kill('SIGKILL'); reject(new Error(cmd + ' timeout')); }, timeout);
    p.stdout.on('data', d => (out += d));
    p.stderr.on('data', d => (err += d));
    p.on('error', e => { clearTimeout(t); reject(new Error(cmd + ' tidak ditemukan — install ffmpeg dan tambahkan ke PATH (' + e.message + ')')); });
    p.on('close', code => { clearTimeout(t); code === 0 ? resolve({ out, err }) : reject(new Error(cmd + ' gagal: ' + err.slice(-400))); });
  });
}

/** Sanitasi prompt adegan (cadangan bila web mengirim sisa label). */
export function cleanPrompt(t) {
  let x = String(t || '').replace(/^\s*teks biasa\s*$/gim, '').replace(/\[\s*INSERT GLOBAL CONTINUITY RULES HERE\s*\]/gi, '');
  const cut = x.search(/\n\s*(?:\*+\s*)?ADEGAN\s*\d+\s*[—–:-]/i); // header adegan berikutnya yang ikut terbawa
  if (cut > 120) x = x.slice(0, cut);
  return x.replace(/\n{3,}/g, '\n\n').trim();
}

/** Ambil frame terakhir klip -> dipakai sebagai jangkar kontinuitas adegan berikutnya. */
export async function lastFrame(videoFile, outJpg) {
  try {
    await run('ffmpeg', ['-y', '-sseof', '-0.2', '-i', videoFile, '-frames:v', '1', '-q:v', '2', outJpg]);
    return outJpg;
  } catch { return null; }
}

export async function probe(file) {
  const { out } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', file]);
  const j = JSON.parse(out);
  const v = (j.streams || []).find(s => s.codec_type === 'video');
  const a = (j.streams || []).find(s => s.codec_type === 'audio');
  return { duration: Number(j.format?.duration || 0), width: v?.width || 0, height: v?.height || 0, hasVideo: !!v, hasAudio: !!a };
}

function sumMatches(text, re) {
  let s = 0, m;
  while ((m = re.exec(text))) s += Number(m[1]);
  return s;
}

/** QC satu klip. Return { ok, issues[], info } */
export async function qcClip(file, { minSec = 2, targetSec = 8 } = {}) {
  const issues = [];
  if (!fs.existsSync(file) || fs.statSync(file).size < 20000) return { ok: false, issues: ['file kosong / terlalu kecil'], info: null };
  let info;
  try { info = await probe(file); } catch (e) { return { ok: false, issues: ['tidak bisa dibaca: ' + e.message], info: null }; }
  if (!info.hasVideo) issues.push('tidak ada stream video');
  if (info.duration < minSec) issues.push(`terlalu pendek (${info.duration.toFixed(1)}s)`);
  if (info.duration > targetSec * 3) issues.push(`terlalu panjang (${info.duration.toFixed(1)}s)`);
  if (issues.length === 0) {
    const { err } = await run('ffmpeg', ['-hide_banner', '-i', file, '-vf', 'blackdetect=d=0.4:pix_th=0.10,freezedetect=n=-55dB:d=1.5', '-an', '-f', 'null', '-']).catch(e => ({ err: e.message }));
    const black = sumMatches(err, /black_duration:([\d.]+)/g);
    const freeze = sumMatches(err, /freeze_duration:\s*([\d.]+)/g);
    if (info.duration && black / info.duration > 0.35) issues.push(`terlalu banyak layar hitam (${black.toFixed(1)}s)`);
    if (info.duration && freeze / info.duration > 0.7) issues.push(`gambar hampir diam/beku (${freeze.toFixed(1)}s)`);
  }
  return { ok: issues.length === 0, issues, info };
}

/* ------------------------------------------------------------------ */
/* Provider video                                                      */
/* ------------------------------------------------------------------ */

function findFont() {
  const c = ['C:/Windows/Fonts/arial.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/System/Library/Fonts/Supplemental/Arial.ttf',
    '/usr/share/fonts/truetype/google-fonts/ofl/opensans/OpenSans[wdth,wght].ttf'];
  return c.find(f => fs.existsSync(f));
}

/**
 * Driver situs. Selector situs gratisan sering berubah — kalibrasi di sini.
 * Aturan: lempar Error bila gagal; pesan berisi "batas/limit/quota" = kuota habis -> provider diistirahatkan.
 */
const SITE_PROVIDERS = {
  dreamina: { label: 'Dreamina / CapCut', url: 'https://dreamina.capcut.com/ai-tool/video',
    async generate(page, args) { return genericWebGenerate(page, this, args); } },
  kling: { label: 'Kling AI', url: 'https://kling.ai/app/video/new',
    async generate(page, args) { return genericWebGenerate(page, this, args); } },
  hailuo: { label: 'Hailuo AI', url: 'https://hailuoai.video/',
    async generate(page, args) { return genericWebGenerate(page, this, args); } },
  pixverse: { label: 'PixVerse', url: 'https://app.pixverse.ai/',
    async generate(page, args) { return genericWebGenerate(page, this, args); } },
  vidu: { label: 'Vidu AI', url: 'https://www.vidu.com/',
    async generate(page, args) { return genericWebGenerate(page, this, args); } },
  runway: { label: 'Runway', url: 'https://app.runwayml.com/',
    async generate(page, args) { return genericWebGenerate(page, this, args); } },
  leonardo: { label: 'Leonardo AI', url: 'https://app.leonardo.ai/',
    async generate(page, args) { return genericWebGenerate(page, this, args); } },
  firefly: { label: 'Adobe Firefly', url: 'https://firefly.adobe.com/',
    async generate(page, args) { return genericWebGenerate(page, this, args); } },
  vids: { label: 'Google Vids (Video AI)', url: 'https://docs.google.com/videos/u/0/',
    // alur rekaman pemilik: rasio -> Video kosong -> upload foto (@Gambar1) -> prompt -> kirim -> unduh MP4. Rincian di vidsai.mjs
    async generate(page, args) { return generateVidsClip(page, args); } },
};

/** Daftarkan provider tambahan (dipakai tes & adapter khusus situs). */
export function registerProvider(name, def) { SITE_PROVIDERS[name] = def; }

/* ------------------------------------------------------------------ */
/* Rakit + perbaikan                                                    */
/* ------------------------------------------------------------------ */

async function normalizeClip(src, dst, { W, H, maxSec }) {
  const info = await probe(src);
  // durasi adegan adalah KONTRAK: klip dari provider (biasanya 5-10 dtk) dipotong ke durasi target adegan
  if (maxSec > 0 && info.duration > maxSec) info.duration = maxSec;
  const vf = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=30,format=yuv420p`;
  const fade = Math.max(0, info.duration - 0.06).toFixed(2);
  const af = `aresample=44100,afade=t=in:d=0.05,afade=t=out:st=${fade}:d=0.05`;
  const args = ['-y', '-i', src];
  if (!info.hasAudio) args.push('-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo');
  args.push('-map', '0:v:0', '-map', info.hasAudio ? '0:a:0' : '1:a:0', '-vf', vf, '-af', af,
    '-t', info.duration.toFixed(3), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-ar', '44100', '-ac', '2', '-shortest', dst);
  await run('ffmpeg', args);
}

export async function assemble(clips, outFile, { W = 1080, H = 1920, music, secs = [] } = {}) {
  const dir = path.dirname(outFile);
  const norm = [];
  for (let i = 0; i < clips.length; i++) {
    const dst = path.join(dir, `norm-${String(i + 1).padStart(2, '0')}.mp4`);
    await normalizeClip(clips[i], dst, { W, H, maxSec: Number(secs[i]) || 0 });
    norm.push(dst);
  }
  const list = path.join(dir, 'concat.txt');
  fs.writeFileSync(list, norm.map(f => `file '${f.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
  const joined = path.join(dir, 'joined.mp4');
  await run('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', joined]);

  // QC akhir + perbaikan sinkron: audio & video harus sama panjang
  const issues = [];
  let p = await probe(joined);
  const expected = (await Promise.all(norm.map(probe))).reduce((s, x) => s + x.duration, 0);
  if (Math.abs(p.duration - expected) > 0.6) issues.push(`durasi gabungan ${p.duration.toFixed(1)}s ≠ total klip ${expected.toFixed(1)}s`);
  const aDur = await audioDuration(joined);
  let src = joined;
  if (aDur != null && Math.abs(aDur - p.duration) > 0.15) {
    const fixed = path.join(dir, 'joined-fixed.mp4');
    await run('ffmpeg', ['-y', '-i', joined, '-c:v', 'copy', '-af', 'apad', '-c:a', 'aac', '-t', p.duration.toFixed(3), fixed]);
    src = fixed;
    issues.push(`audio ${aDur.toFixed(2)}s vs video ${p.duration.toFixed(2)}s → diperbaiki otomatis`);
  }
  if (music && fs.existsSync(music)) {
    const m = path.join(dir, 'with-music.mp4');
    await run('ffmpeg', ['-y', '-i', src, '-stream_loop', '-1', '-i', music, '-filter_complex', '[1:a]volume=0.12[m];[0:a][m]amix=inputs=2:duration=first[a]', '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-shortest', m]);
    src = m;
  }
  fs.copyFileSync(src, outFile);
  p = await probe(outFile);
  return { file: outFile, duration: p.duration, width: p.width, height: p.height, notes: issues };
}

async function audioDuration(file) {
  try {
    const { out } = await run('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=duration', '-of', 'csv=p=0', file]);
    const n = Number(out.trim());
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch { return null; }
}

export async function makeCover(videoFile, outJpg, { W = 1080, H = 1920 } = {}) {
  await run('ffmpeg', ['-y', '-i', videoFile, '-vf', `thumbnail=120,scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`, '-frames:v', '1', '-q:v', '2', outJpg]);
  return outJpg;
}

/* ------------------------------------------------------------------ */
/* Orkestrasi job                                                       */
/* ------------------------------------------------------------------ */

export function createVideoApi({ ensureBrowser, runChat, runUpload, root, failover = () => FAILOVER_DEFAULTS, onPark = () => {}, cooldownErrorMs = COOLDOWN_ERROR_MS }) {
  fs.mkdirSync(root, { recursive: true });
  const stateFile = path.join(root, 'provider-state.json');
  const jobs = new Map();
  let state = {};
  try { state = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch {}
  const atomicJson = (file, value) => {
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
    fs.renameSync(tmp, file);
  };
  const saveState = () => atomicJson(stateFile, state);

  const jobDir = id => path.join(root, id);
  const save = job => {
    fs.mkdirSync(jobDir(job.id), { recursive: true });
    atomicJson(path.join(jobDir(job.id), 'job.json'), job);
  };
  const log = (job, m) => { job.log.push(`[${new Date().toLocaleTimeString('id-ID')}] ${m}`); if (job.log.length > 300) job.log.shift(); console.log('[video]', job.id, m); save(job); };

  const parkTimers = new Map();
  const clearParkTimer = id => { clearTimeout(parkTimers.get(id)); parkTimers.delete(id); };
  const fo = () => ({ ...FAILOVER_DEFAULTS, ...(failover() || {}) });
  const failLimitOf = job => Math.max(1, Number(job.failLimit) || fo().failLimit);
  const hhmm = t => new Date(t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

  const available = name => !['quota', 'login'].includes(state[name]?.kind) && !(state[name]?.until > Date.now());
  // Akun Google yang dipilih pengguna dipertahankan untuk sesi ini. Kuota tidak memicu
  // rotasi ke akun lain; pemulihan otomatis hanya berpindah ke provider berbeda yang diizinkan.
  const accKey = u => `vids@${u}`;
  const configuredAccounts = () => { try { return (JSON.parse(fs.readFileSync(path.join(root, '..', 'akun-google.json'), 'utf8')).vids || []).filter(x => typeof x === 'string' && x.includes('@')).map(x => x.trim().toLowerCase()); } catch { return []; } };
  const accountAvailable = u => !(state[accKey(u)]?.until > Date.now());
  // 2x gagal berturut-turut karena selector/login = istirahat panjang, sama seperti kuota habis
  const cool = (name, quota, why) => {
    const previous = state[name] || {};
    const loginRequired = /accounts\\.google\\.com|signin|sign in|login|belum masuk|belum login/i.test(String(why));
    const selectorError = /selector|locator\\./i.test(String(why));
    if (quota) {
      state[name] = { ...previous, until: null, why, kind: 'quota', fails: 0, resetRequired: true, lastMarkedAt: Date.now() };
    } else if (loginRequired) {
      // Login diminta satu kali; status disimpan lintas restart sampai pengguna
      // menyelesaikan login manual lalu mengaktifkan ulang provider.
      state[name] = { ...previous, until: null, why, kind: 'login', fails: 0, requiresManualLogin: true, lastMarkedAt: Date.now() };
    } else {
      const kind = selectorError ? 'ui' : 'other';
      const fails = kind === 'ui' ? ((state[name]?.kind === 'ui' ? state[name].fails : 0) || 0) + 1 : 0;
      const long = fails >= 2;
      state[name] = { ...previous, until: Date.now() + (long ? cooldownErrorMs * 10 : cooldownErrorMs), why, kind, fails, lastMarkedAt: Date.now() };
    }
    saveState();
  };
  // Pertahankan kuota dan status login lintas restart; hanya error sementara dibersihkan.
  for (const k of Object.keys(state)) if (!['quota', 'login', 'ok'].includes(state[k].kind)) delete state[k];

  const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  const providerSec = sec => (sec <= 5 ? 5 : 10);   // opsi durasi yang lazim di UI provider

  /** Prompt final klip Vids dari isi (ChatGPT) + kunci kontinuitas; strict = larangan potongan diperkeras. */
  const vidsExtra = (job, n) => (n <= 1 ? Math.max(0, (job.refImages?.length || 1) - 1) : (job.anchorImages?.length || 0));
  const vidsPrompt = (job, n, strict = false) => finalPrompt(job.vids.bodies[n - 1], { n, lock: job.vids.lock, lang: job.lang, extra: vidsExtra(job, n), strict });

  async function genWithProvider(name, job, scene, outPath, prompt) {
    const prov = SITE_PROVIDERS[name];
    const ctx = await ensureBrowser();
    const page = await ctx.newPage();
    try {
      return await prov.generate(page, {
        prompt, outPath, refImage: scene.refImage, refImages: scene.refImages, aspect: job.aspect, durationSec: name === 'vids' ? scene.sec : providerSec(scene.sec), userIndex: job.vidsUser || 0,
        log: m => log(job, `Adegan ${scene.n} · ${name}: ${m}`),
      });
    }
    catch (e) {
      // simpan bukti untuk kalibrasi selector: screenshot + teks halaman + URL
      try {
        const base = path.join(jobDir(job.id), `fail-scene${String(scene.n).padStart(2, '0')}-${name}-${Date.now()}`);
        await page.screenshot({ path: base + '.png', fullPage: false }).catch(() => {});
        const body = await page.locator('body').innerText({ timeout: 3000 }).catch(() => '');
        fs.writeFileSync(base + '.txt', `url: ${page.url()}\nerror: ${e.message}\n\nPROMPT YANG DIKIRIM (${prompt.length} karakter):\n${prompt}\n\n----- TEKS HALAMAN -----\n${body.slice(0, 6000)}`);
        e.message += ` [bukti: ${path.basename(base)}.png/.txt]`;
        if (/accounts\.google\.com|signin|login/i.test(page.url())) e.message = 'login: belum masuk akun Google di jendela bridge — login dulu, sesi tersimpan. ' + e.message;
      } catch {}
      throw e;
    }
    finally { await page.close().catch(() => {}); }
  }

  /** Terjemahkan + padatkan prompt ke bahasa Inggris (generator video jauh lebih akurat dengan Inggris). */
  async function toEnglish(job, scene, idText, max) {
    if (!job.english || typeof runChat !== 'function') return null;
    if (scene.en && scene.enMax === max && cleanTranslation(scene.en)) return scene.en;
    scene.en = null;
    try {
      const reply = await Promise.race([
        runChat({ target: job.chatTarget || 'gemini', prompt:
          `Translate the following Indonesian video-scene description into ONE English text-to-video prompt of at most ${max - 60} characters. ` +
          `Translate only what is written. Do NOT add any location, name, culture, object or detail that is not in the text. If it is too long, condense it without adding anything. ` +
          `Remove narration, audio, music, subtitle and editing instructions. Output ONLY the prompt text — no quotes, no markdown, no preface, no follow-up suggestions.\n\n${idText}` }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout terjemahan')), 150000)),
      ]);
      let en = cleanTranslation(reply);
      if (!en) { log(job, `Adegan ${scene.n}: balasan terjemahan ditolak (penolakan/terlalu pendek) — memakai prompt asli`); return null; }
      const tail = ` Vertical ${job.aspect} video, single continuous shot. No text, subtitles, watermark or logo.`;
      // buang kalimat format yang sudah ada di terjemahan agar tidak dobel dengan akhiran
      en = en.replace(/\s*(?:Realistic cinematic video in a vertical|Vertical \d+:\d+ video)[^.]*\./gi, '').replace(/\s*No text, subtitles[^.]*\./gi, '');
      en = cutAtSentence(en, max - tail.length) + tail;
      scene.en = en; scene.enMax = max;
      return en;
    } catch (e) { log(job, `Adegan ${scene.n}: terjemahan Inggris dilewati (${e.message.slice(0, 80)}) — memakai prompt Indonesia ringkas`); return null; }
  }

  /** Prompt VISUAL-saja yang muat di kotak prompt provider tertentu. */
  async function buildPrompt(job, scene, name) {
    if (scene.ready) return String(scene.raw || scene.prompt);   // prompt sudah final (dari alur foto -> ChatGPT -> Vids)
    const max = limitFor(name);
    const compact = compactPrompt({ body: scene.raw || scene.prompt }, { maxChars: max, aspect: job.aspect, lockFallback: job.lock || {}, negativeFallback: job.negative || '' }).prompt;
    return (await toEnglish(job, scene, compact, max)) || compact;
  }

  async function makeSheet(file, out) {
    try {
      const info = await probe(file);
      await run('ffmpeg', ['-y', '-i', file, '-vf', `fps=${(4 / Math.max(info.duration, 1)).toFixed(4)},scale=180:-2,tile=4x1`, '-frames:v', '1', '-q:v', '4', out]);
      return out;
    } catch { return null; }
  }

  /** Kirim hasil ke AI chat (gambar kontak-sheet) dan minta verdict JSON. null = tidak bisa diperiksa (jangan blokir pekerjaan). */
  async function askAi(job, prompt, filePaths) {
    if (!job.aiReview || typeof runChat !== 'function') return null;
    try {
      const files = filePaths.filter(f => f && fs.existsSync(f)).map(f => ({ name: path.basename(f), mime: 'image/jpeg', data: fs.readFileSync(f).toString('base64') }));
      if (!files.length) return null;
      const reply = await Promise.race([
        runChat({ target: job.chatTarget || 'gemini', prompt, files }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout review AI')), 150000)),
      ]);
      const m = String(reply || '').replace(/```json|```/g, '').match(/\{[\s\S]*\}/);
      return m ? JSON.parse(m[0]) : null;
    } catch (e) { log(job, `Review AI dilewati (${String(e.message).split('\n')[0].slice(0, 90)}) — klip diterima tanpa review AI`); return null; }
  }

  /** AI memeriksa satu klip: sesuai prompt? tokoh/latar tersambung dengan adegan sebelumnya? gerak wajar? */
  async function aiReviewScene(job, scene, prev) {
    const prompt = `Kamu QC video otomatis. Gambar pertama = 4 frame klip adegan ${scene.n}` + (prev?.sheet ? ' (gambar sebelumnya = 4 frame adegan ' + prev.n + ' untuk pembanding kesinambungan)' : '') + `.\n` +
      `Prompt adegan: "${String(scene.sentPrompt || scene.raw || scene.prompt).slice(0, 700)}"\n` +
      `Nilai: (1) isi klip sesuai prompt, (2) tokoh/kostum/latar masih tersambung dengan adegan sebelumnya, (3) gerak wajar tanpa wajah/tubuh rusak atau glitch.\n` +
      `Tolak HANYA bila jelas salah (objek/tokoh lain, video contoh, rusak). Balas HANYA JSON: {"cocok":true|false,"masalah":"singkat"}`;
    const v = await askAi(job, prompt, [prev?.sheet, scene.sheet]);
    return v && typeof v.cocok === 'boolean' ? { ok: v.cocok, why: String(v.masalah || '').slice(0, 160) } : null;
  }

  /** AI memeriksa video gabungan: adakah sambungan antar adegan yang patah / tidak sinkron? Mengembalikan nomor adegan bermasalah. */
  async function aiReviewFinal(job, ordered, finalFile) {
    const sheet = finalFile.replace(/\.mp4$/, '-sheet.jpg');
    try { const info = await probe(finalFile); await run('ffmpeg', ['-y', '-i', finalFile, '-vf', `fps=${(8 / Math.max(info.duration, 1)).toFixed(4)},scale=180:-2,tile=4x2`, '-frames:v', '1', '-q:v', '4', sheet]); } catch { return null; }
    const prompt = `Kamu QC video otomatis. Gambar = 8 frame berurutan dari video gabungan ${ordered.length} adegan (urutan adegan: ${ordered.map(s => s.n).join(', ')}).\n` +
      `Cari sambungan antar adegan yang patah (tokoh/latar tiba-tiba berbeda), alur tidak masuk akal, atau gerak yang tidak sinkron. Tolak HANYA bila jelas.\n` +
      `Balas HANYA JSON: {"ok":true|false,"adegan_bermasalah":[nomor adegan yang harus dibuat ulang],"catatan":"singkat"}`;
    const v = await askAi(job, prompt, [sheet]);
    if (!v) return null;
    const bad = (Array.isArray(v.adegan_bermasalah) ? v.adegan_bermasalah : []).map(Number).filter(n => ordered.some(s => s.n === n));
    return { ok: v.ok !== false && !bad.length, bad, note: String(v.catatan || '').slice(0, 200) };
  }

  async function doScene(job, scene) {
    scene.attempts = scene.attempts || [];
    // v3.9: cukup percobaan untuk memutar SEMUA provider minimal sekali (adegan ini dilanjutkan di provider lain, bukan diulang dari awal)
    const maxTries = Math.max(job.maxTries, job.providers.length); // satu percobaan per provider; tidak mengulang akun untuk menghindari kuota
    const prev = job.scenes[scene.n - 2];
    const tried = new Set();   // provider yang sudah dicoba & gagal untuk adegan ini pada putaran sekarang
    for (let t = 0; t < maxTries; t++) {
      const order = job.providers.filter(p => available(p));
      // utamakan provider yang BELUM dicoba untuk adegan ini; bila semua sudah dicoba, mulai putaran baru
      let name = order.find(p => !tried.has(p)) || null;
      if (!name && order.length) { tried.clear(); name = order[0]; }
      if (!name) {
        // semua provider sedang istirahat: TUNGGU sampai ada yang pulih (jangan menyerah), baru lanjut
        const soonest = Math.min(...job.providers.map(p => state[p]?.until || Infinity));
        // FAILOVER: jangan menunggu lama. Bila provider baru pulih lebih dari beberapa menit lagi, parkir job ini
        // dan biarkan bridge mengerjakan hal lain (follow / posting) selama menunggu.
        if (fo().enabled && (!Number.isFinite(soonest) || soonest - Date.now() > fo().shortWaitSec * 1000)) {
          scene.status = 'waiting'; scene.note = 'semua provider sedang istirahat; job diparkir, dicoba lagi saat provider pulih';
          const quotaOnly = job.providers.every(p => state[p]?.kind === 'quota');
          job.parkWhy = quotaOnly ? 'kuota provider habis; menunggu reset resmi atau reset manual setelah provider menyatakan kuota pulih' : (Number.isFinite(soonest) ? `semua provider istirahat, paling cepat pulih pukul ${hhmm(soonest)}` : 'semua provider tidak tersedia');
          job.parkRetryAt = Number.isFinite(soonest) ? soonest + 5000 : 0;
          job.parkRest = true;
          return 'park';
        }
        const waited = Date.now() - (scene.waitSince || (scene.waitSince = Date.now()));
        if (!Number.isFinite(soonest) || waited > MAX_WAIT_MS || soonest - Date.now() > MAX_WAIT_MS) { scene.status = 'waiting'; scene.note = 'provider belum pulih setelah menunggu lama; akan dicoba otomatis lagi, atau tambahkan klip manual'; return false; }
        scene.status = 'waiting'; scene.note = `menunggu provider pulih (${Math.ceil((soonest - Date.now()) / 1000)} dtk)`; save(job);
        log(job, `Adegan ${scene.n}: semua provider istirahat — menunggu ${Math.ceil(Math.max(soonest - Date.now(), 1000) / 1000)} dtk`);
        await new Promise(r => setTimeout(r, Math.min(Math.max(soonest - Date.now(), 1000), 60000)));
        t--; continue;
      }
      scene.waitSince = 0;
      // KONTINUITAS: bila adegan sebelumnya dikerjakan provider lain (provider berpindah di tengah job), frame terakhir
      // adegan sebelumnya dipakai sebagai gambar referensi agar karakter/latar tersambung.
      const switched = !!(prev?.provider && prev.provider !== name);
      scene.refImage = ((job.useRefFrame || switched || (name === 'vids' && scene.n > 1)) && prev?.lastFrame && fs.existsSync(prev.lastFrame)) ? prev.lastFrame : job.refImage;   // foto lampiran pengguna
      if (name === 'vids' && job.refImages?.length) {   // @Gambar1 = foto asli (klip 1) atau frame terakhir PERSIS klip sebelumnya; sisanya foto acuan
        scene.refImages = scene.refImage === prev?.lastFrame && scene.n > 1 ? [prev.lastFrame, ...(job.anchorImages || [])] : [...job.refImages];
      }
      if (switched && scene.refImage === prev?.lastFrame) log(job, `Adegan ${scene.n}: provider berpindah (${prev.provider} → ${name}) — melanjutkan dari frame terakhir adegan ${prev.n}, adegan yang sudah selesai TIDAK diulang`);
      const out = path.join(jobDir(job.id), `scene-${String(scene.n).padStart(2, '0')}-${name}-${Date.now()}.mp4`);
      scene.status = 'generating'; scene.provider = name; save(job);
      log(job, `Adegan ${scene.n}: ${name} (percobaan ${t + 1})`);
      try {
        const prompt = await buildPrompt(job, scene, name);
        scene.sentPrompt = prompt;
        log(job, `Adegan ${scene.n}: prompt dikirim ${prompt.length} karakter (${job.english && scene.en === prompt ? 'Inggris' : 'Indonesia ringkas'})`);
        const r = await genWithProvider(name, job, scene, out, prompt);
        const meta = typeof r === 'string' ? { file: r, verified: 'unknown', notes: [] } : r;
        const qc = await qcClip(out, { targetSec: scene.sec, minSec: Math.min(2, scene.sec * 0.6) });
        const h = fs.existsSync(out) ? sha(out) : '';
        // PEMERIKSAAN ISI: klip yang sama persis dengan adegan lain / klip yang sudah ditolak = video contoh/galeri provider
        const dupOf = job.scenes.find(x => x !== scene && x.status === 'ok' && x.hash && x.hash === h);
        if (qc.ok && h && dupOf) { qc.ok = false; qc.issues.push(`klip identik dengan adegan ${dupOf.n} (kemungkinan video contoh provider)`); }
        if (qc.ok && h && (job.rejectHashes || []).includes(h)) { qc.ok = false; qc.issues.push('klip identik dengan klip yang sudah kamu tolak'); }
        // v4.4: sambungan harus benar-benar menyambung — tidak ada potongan adegan di dalam klip, dan frame pertama = lanjutan frame terakhir klip sebelumnya
        if (qc.ok && job.seamless && job.seamCheck !== false) {
          const sm = await seamCheck(out, { prevLast: scene.n > 1 ? prev?.lastFrame : '', dir: jobDir(job.id), diffMax: job.seamDiffMax || 0.13 });
          scene.seam = { ok: sm.ok, diff: sm.diff, cuts: sm.cuts.length, redos: scene.seamRedos || 0 };
          if (sm.ok) log(job, `Adegan ${scene.n}: sambungan baik${sm.diff != null ? ` (selisih frame sambung ${(sm.diff * 100).toFixed(1)}%)` : ''}, satu take tanpa potongan`);
          else if ((scene.seamRedos || 0) < (job.seamRedoMax ?? 2)) {
            scene.seamRedos = (scene.seamRedos || 0) + 1;
            if (h) (job.rejectHashes = job.rejectHashes || []).push(h);
            scene.attempts.push({ provider: name, file: out, ok: false, issues: ['sambungan: ' + sm.issues.join('; ')] });
            if (job.vids?.bodies) { scene.raw = scene.prompt = vidsPrompt(job, scene.n, true); }   // ulang dengan larangan potongan yang lebih keras
            log(job, `Adegan ${scene.n}: sambungan patah — ${sm.issues.join('; ')} → dibuat ulang dengan prompt lebih ketat (${scene.seamRedos}/${job.seamRedoMax ?? 2})`);
            tried.add(name); continue;
          } else {
            (job.warnings = job.warnings || []).push(`Adegan ${scene.n}: sambungan masih kurang mulus setelah ${scene.seamRedos || 0}x diulang (${sm.issues.join('; ')}). Periksa titik sambung ini atau klik ulang klip ${scene.n}.`);
            log(job, `Adegan ${scene.n}: sambungan belum sempurna setelah diulang — klip terakhir dipakai, ditandai di peringatan`);
          }
        }
        scene.attempts.push({ provider: name, file: out, ok: qc.ok, issues: qc.issues, verified: meta.verified });
        if (qc.ok) {
          // v3.9: AI memeriksa isi & kesinambungan klip. Klip yang jelas salah diulang otomatis (provider lain didahulukan), tanpa menunggu pemilik.
          const sheet = await makeSheet(out, out.replace(/\.mp4$/, '-sheet.jpg'));
          scene.sheet = sheet;
          if (job.aiReview && (scene.aiRedos || 0) < job.aiRedoMax) {
            const rv = await aiReviewScene(job, scene, prev);
            if (rv && !rv.ok) {
              scene.aiRedos = (scene.aiRedos || 0) + 1;
              if (h) (job.rejectHashes = job.rejectHashes || []).push(h);
              scene.attempts[scene.attempts.length - 1].ok = false; scene.attempts[scene.attempts.length - 1].issues = ['review AI: ' + rv.why];
              tried.add(name);
              log(job, `Adegan ${scene.n}: review AI menolak klip ${name} (${rv.why}) → dibuat ulang otomatis (${scene.aiRedos}/${job.aiRedoMax})`);
              continue;
            }
            if (rv) log(job, `Adegan ${scene.n}: review AI — klip sesuai`);
          } else if (job.aiReview && scene.aiRedos >= job.aiRedoMax) {
            (job.warnings = job.warnings || []).push(`Adegan ${scene.n}: sudah ${scene.aiRedos}x ditolak review AI; klip terakhir dipakai — periksa saat QC akhir.`);
          }
          state[name] = { kind: 'ok', why: '', until: null, lastVerifiedAt: Date.now() }; saveState();
          job.failStreak = 0;
          scene.status = 'ok'; scene.file = out; scene.hash = h; scene.placeholder = false;
          scene.verified = meta.verified; scene.needsReview = meta.verified !== 'prompt-echo';
          scene.note = scene.needsReview ? 'hasil tidak bisa dicocokkan otomatis dengan prompt — PERIKSA klip ini sebelum merakit' : '';
          if (qc.info && job.size) {
            const [W, H] = job.size; const asp = qc.info.width / Math.max(qc.info.height, 1), want = W / H;
            if (Math.abs(asp - want) > 0.05) scene.note += ` rasio asli ${qc.info.width}x${qc.info.height} akan di-crop ke ${W}x${H}.`;
          }
          scene.lastFrame = (name === 'vids' ? await exactLastFrame(out, out.replace(/\.mp4$/, '-last.jpg')) : null) || await lastFrame(out, out.replace(/\.mp4$/, '-last.jpg'));
          log(job, `Adegan ${scene.n}: lolos QC dari ${name} · verifikasi ${meta.verified}`);
          return true;
        }
        log(job, `Adegan ${scene.n}: QC gagal — ${qc.issues.join('; ')} → ulang`);
        if (dupOf || (qc.issues.join().includes('identik'))) cool(name, false, qc.issues.join('; '));
        tried.add(name);
        if (afterFail(job, scene, tried, name, `QC: ${qc.issues.join('; ').slice(0, 120)}`)) return 'park';
      } catch (e) {
        const quota = /^quota/i.test(e.message) || (QUOTA_RE.test(e.message) && !/locator|selector|Timeout|bukti:/i.test(e.message));
        scene.attempts.push({ provider: name, ok: false, issues: [e.message] });
        if (quota && name === 'vids') {
          log(job, `Adegan ${scene.n}: kuota Google Vids habis. Akun tetap dipilih; sistem mencoba provider alternatif yang tersedia dan tidak merotasi akun untuk melewati kuota.`);
        }
        if (name !== 'local') cool(name, quota, e.message);
        log(job, `Adegan ${scene.n}: ${name} gagal — ${e.message.slice(0, 200)}${quota ? ' (kuota; provider diblokir sampai reset resmi)' : ''}`);
        tried.add(name);
        if (afterFail(job, scene, tried, name, `${name}: ${e.message.split('\n')[0].slice(0, 120)}`)) return 'park';
      }
    }
    scene.status = 'failed';
    return false;
  }

  /**
   * v3.9 — Setelah satu percobaan gagal: bila MASIH ADA provider lain yang tersedia dan belum dicoba untuk adegan ini,
   * langsung pindah ke sana (job dilanjutkan, bukan dihentikan dan bukan mengulang adegan yang sudah selesai).
   * Hanya bila semua provider sudah habis dicoba, kegagalan dihitung (countFail) menuju parkir.
   */
  function afterFail(job, scene, tried, name, why) {
    const alt = job.providers.find(p => p !== name && available(p) && !tried.has(p));
    if (alt) {
      log(job, `Adegan ${scene.n}: ${name} tidak bisa melanjutkan (${why.slice(0, 90)}) → pindah ke ${alt}, lanjut dari adegan ${scene.n}`);
      return false;
    }
    return countFail(job, scene, why);
  }

  /** Catat satu percobaan gagal. true = batas gagal beruntun tercapai → job harus berhenti & diparkir. */
  function countFail(job, scene, why) {
    job.failStreak = (job.failStreak || 0) + 1;
    const limit = failLimitOf(job);
    if (!fo().enabled) return false;
    log(job, `Gagal beruntun ${job.failStreak}/${limit}`);
    if (job.failStreak < limit) return false;
    scene.status = 'failed';
    job.parkWhy = `${job.failStreak}x gagal beruntun (terakhir: ${why})`;
    job.parkRetryAt = 0; job.parkRest = false;
    return true;
  }

  /** Hentikan job yang macet, simpan alasannya, jadwalkan coba ulang, dan beri tahu pekerja cadangan. */
  function parkJob(job) {
    const cfg = fo();
    if (!job.parkRest) job.parks = (job.parks || 0) + 1;
    const canRetry = job.parkRest || job.parks <= cfg.maxParks;
    const quotaWait = job.providers.every(p => state[p]?.kind === 'quota');
    const retryAt = quotaWait ? null : (canRetry ? Math.max(job.parkRetryAt || 0, Date.now() + (job.parkRest ? 60000 : cfg.parkMinutes * 60000)) : null);
    job.status = 'needs_attention'; job.stalled = true;
    job.parked = { at: Date.now(), why: job.parkWhy || 'gagal berulang', retryAt, rest: !!job.parkRest, n: job.parks || 0 };
    for (const s of job.scenes) if (s.status === 'generating') s.status = 'failed';
    log(job, `DIHENTIKAN OTOMATIS: ${job.parked.why}. Bridge beralih ke pekerjaan lain (follow / posting) agar tidak menunggu sia-sia. ` +
      (retryAt ? `Job ini dicoba lagi pukul ${hhmm(retryAt)}${job.parkRest ? '' : ` (parkir ke-${job.parks}/${cfg.maxParks})`}.` : `Sudah ${cfg.maxParks}x diparkir — tidak dicoba otomatis lagi. Cek login/kredit/selector lalu klik "Coba lagi".`));
    save(job);
    scheduleParkRetry(job);
    try { onPark(job, { id: job.id, why: job.parked.why, retryAt }); } catch (e) { console.error('[video] onPark:', e.message); }
  }

  function scheduleParkRetry(job) {
    clearParkTimer(job.id);
    const at = job.parked?.retryAt;
    if (!at) return;
    const t = setTimeout(() => {
      parkTimers.delete(job.id);
      if (job.status !== 'needs_attention' || !job.parked) return;
      log(job, 'Waktu coba lagi tiba — melanjutkan adegan yang belum selesai.');
      for (const s of job.scenes) if (s.status !== 'ok') { s.status = 'pending'; s.waitSince = 0; }
      pipeline(job);
    }, Math.max(1000, at - Date.now()));
    t.unref?.();
    parkTimers.set(job.id, t);
  }

  async function pipeline(job) {
    try {
      clearParkTimer(job.id);
      job.status = 'generating'; job.stalled = false; job.parked = null; job.failStreak = 0; job.parkWhy = ''; job.parkRetryAt = 0; job.parkRest = false; save(job);
      const okBefore = job.scenes.filter(s => s.status === 'ok').length;
      let misses = 0, park = false;
      for (const sc of job.scenes) {
        if (sc.status === 'ok') continue;
        // dua adegan berturut-turut gagal total: adegan berikutnya hampir pasti sama, jangan buang kredit
        if (misses >= 2 || job.providers.every(p => !available(p) && (state[p]?.until - Date.now()) > MAX_WAIT_MS)) break;
        const r = await doScene(job, sc);
        if (r === 'park') { park = true; break; }
        misses = r ? 0 : misses + 1;
      }
      if (job.scenes.every(s => s.status === 'ok')) await afterScenes(job);
      else if (park || fo().enabled) {
        // failover aktif: semua keadaan "belum selesai" berujung parkir (bukan menunggu/coba ulang rapat 5 menit)
        if (!park) {
          const quotaOnly = job.providers.every(p => state[p]?.kind === 'quota');
          job.parkWhy = quotaOnly ? 'kuota provider habis; pekerjaan disimpan sampai reset resmi' : (job.providers.every(p => !available(p)) ? 'semua provider istirahat' : 'adegan gagal dibuat di semua provider');
        }
        parkJob(job);
      } else {
        job.status = 'needs_attention';
        job.resumes = (job.resumes || 0) + 1;
        if (job.scenes.filter(s => s.status === 'ok').length === okBefore) {
          job.stalled = true;
          const why = job.providers.map(p => `${p}: ${(state[p]?.why || 'gagal').split('\n')[0].slice(0, 90)}`).join(' | ');
          log(job, `DIHENTIKAN: satu putaran tanpa satu klip pun, tidak dicoba otomatis lagi. Cek login/kredit lalu klik "Coba lagi". ${why}`);
        } else if (job.resumes <= AUTO_RESUME_MAX) {
          log(job, `Ada adegan belum selesai — otomatis dicoba lagi dalam ${AUTO_RESUME_MS / 60000} menit (ke-${job.resumes}/${AUTO_RESUME_MAX}). Bukti kegagalan ada di folder job (fail-*.png/.txt).`);
          setTimeout(() => {
            if (job.status !== 'needs_attention') return;
            for (const s of job.scenes) if (s.status !== 'ok') { s.status = 'pending'; s.waitSince = 0; }
            pipeline(job);
          }, AUTO_RESUME_MS);
        } else log(job, 'Auto-coba habis — lihat fail-*.png/.txt, perbaiki selector/login, lalu /video/retry atau /video/clip');
      }
    } catch (e) {
      job.status = 'error'; job.error = e.message; log(job, 'Error: ' + e.message);
    }
    save(job);
  }

  /** Semua adegan lolos QC teknis. Default: BERHENTI untuk review isi per adegan sebelum dirakit. */
  async function afterScenes(job) {
    if (job.reviewScenes) {
      job.status = 'waiting_scene_review';
      const weak = job.scenes.filter(s => s.needsReview).map(s => s.n);
      log(job, `Semua adegan selesai. Periksa isi tiap klip (sesuai prompt?) lalu klik "Setujui semua & rakit". ${weak.length ? 'Adegan yang WAJIB diperiksa: ' + weak.join(', ') + '.' : ''}`);
      save(job);
      return;
    }
    await finish(job);
  }

  async function finish(job) {
    // v3.9: rakit HANYA bila semua adegan benar-benar ada, berurutan 1..N. Klip yang hilang dikerjakan ulang SENDIRI
    // (adegan lain tidak disentuh) supaya hasil akhir tidak bolong/acak.
    const ordered = [...job.scenes].sort((a, b) => a.n - b.n);
    const missing = ordered.filter(s => s.status !== 'ok' || !s.file || !fs.existsSync(s.file));
    if (missing.length) {
      for (const s of missing) { s.status = 'pending'; s.file = null; s.hash = ''; }
      log(job, `Perakitan ditunda: klip adegan ${missing.map(s => s.n).join(', ')} tidak ditemukan — hanya adegan itu yang dikerjakan ulang, adegan lain tetap dipakai.`);
      return pipeline(job);
    }
    job.status = 'assembling'; log(job, 'Merakit semua klip…');
    const [W, H] = job.size;
    const out = path.join(jobDir(job.id), 'final.mp4');
    const res = job.seamless
      ? Object.assign(await joinSeamless(ordered.map(s => s.file), out, { W, H, secs: ordered.map(s => s.sec), audio: job.audioMode || 'klip', music: job.musicFile || '' }), { width: W, height: H, notes: ['disambung mulus: frame pertama klip lanjutan dibuang karena sama dengan frame terakhir klip sebelumnya', ...(ordered.some(x => x.seam) ? ['pemeriksaan sambungan: ' + ordered.filter(x => x.n > 1).map(x => `klip ${x.n - 1}→${x.n} ${x.seam?.diff != null ? 'selisih ' + (x.seam.diff * 100).toFixed(1) + '%' : '-'}${x.seam?.ok === false ? ' (kurang mulus)' : ''}`).join(', ')] : [])] })
      : await assemble(ordered.map(s => s.file), out, { W, H, secs: ordered.map(s => s.sec) });
    // jejak provider per adegan (adegan 1 dari A, adegan 2 dari B, ...) untuk pemeriksaan QC manual
    job.timeline = ordered.map(s => ({ n: s.n, provider: s.provider, sec: s.sec, file: path.basename(s.file) }));
    const used = [...new Set(ordered.map(s => s.provider).filter(Boolean))];
    if (used.length > 1) log(job, `Klip berasal dari ${used.length} provider (${ordered.map(s => `${s.n}:${s.provider}`).join(' · ')}) — disambung berurutan; periksa kesamaan tokoh/gaya saat QC.`);
    job.final = res;
    res.notes.forEach(n => log(job, 'Perbaikan: ' + n));
    job.warnings = (job.warnings || []).filter(w => /^Adegan \d+: (sudah \d+x ditolak review AI|sambungan)|^Prompt tidak dibuat ChatGPT|^Foto ke-2/.test(w));
    if (job.targetTotal && Math.abs(res.duration - job.targetTotal) > 1.5) job.warnings.push(`Durasi final ${res.duration.toFixed(1)}s tidak sama dengan target ${job.targetTotal}s`);
    for (const [k, p] of Object.entries(PLATFORMS)) {
      if (res.duration > p.maxSec) job.warnings.push(`${p.label}: durasi ${res.duration.toFixed(0)}s melebihi ${p.maxSec}s`);
    }
    if (job.aiReview && !job.aiFinalDone) {
      job.aiFinalDone = true;
      const fv = await aiReviewFinal(job, ordered, out);
      if (fv && !fv.ok && fv.bad.length) {
        for (const n of fv.bad) { const sc = ordered.find(x => x.n === n); if (sc.hash) (job.rejectHashes = job.rejectHashes || []).push(sc.hash); sc.status = 'pending'; sc.file = null; sc.hash = ''; sc.aiRedos = 0; }
        log(job, `Review AI atas video gabungan: adegan ${fv.bad.join(', ')} bermasalah (${fv.note}) → hanya adegan itu dibuat ulang, lalu dirakit lagi.`);
        return pipeline(job);
      }
      if (fv?.note) job.warnings.push('Catatan review AI: ' + fv.note);
      log(job, fv ? 'Review AI atas video gabungan: ' + (fv.ok ? 'tersambung baik' : 'ada catatan (lihat peringatan)') : 'Review AI video gabungan tidak tersedia.');
    }
    job.status = 'waiting_qc';
    log(job, `Selesai: ${res.duration.toFixed(1)}s ${res.width}x${res.height} — menunggu persetujuan QC manual`);
  }

  async function makeMetadata(job, platforms, topic) {
    const out = {};
    const base = topic || job.title || 'Konten ESBV';
    let ai = null;
    try {
      const reply = await runChat({ target: job.chatTarget || 'gemini', prompt:
        `Buat metadata posting video pendek untuk topik: "${base}". Ringkasan adegan: ${job.scenes.map(s => s.prompt.slice(0, 120)).join(' | ').slice(0, 900)}\n` +
        `Balas HANYA JSON valid tanpa markdown: {"judul":"...","deskripsi":"...","hashtag":["tanpa tanda #", ...10 item]} dalam bahasa Indonesia.` });
      ai = JSON.parse(reply.replace(/```json|```/g, '').trim().match(/\{[\s\S]*\}/)[0]);
    } catch { /* pakai template */ }
    for (const pf of platforms) {
      const p = PLATFORMS[pf]; if (!p) continue;
      const tags = (ai?.hashtag?.length ? ai.hashtag : ['ceritarakyat', 'indonesia', 'umkm', 'esbv']).slice(0, p.tagsMax).map(t => '#' + String(t).replace(/^#/, '').replace(/\s+/g, ''));
      const title = (ai?.judul || base).slice(0, p.titleMax);
      let desc = ai?.deskripsi || `${base}\n\nTonton sampai habis.`;
      if (pf === 'youtube' && !/#shorts/i.test(desc + tags.join(' '))) tags.unshift('#Shorts');
      desc = (desc + '\n\n' + tags.join(' ')).slice(0, p.descMax);
      out[pf] = { title, description: desc, tags: tags.map(t => t.slice(1)), aspect: p.aspect, maxSec: p.maxSec };
    }
    job.metadata = out; save(job);
    return out;
  }

  /** Unggah video final satu job ke platform. Dipakai tombol Publish DAN pekerja cadangan (failover). */
  async function publishJob(job, platforms, autoPublish, { keepGoing = false } = {}) {
    const results = {}; let okN = 0;
    for (const platform of platforms) {
      const meta = job.metadata[platform];
      try {
        results[platform] = await runUpload({
          platform, filePath: path.join(jobDir(job.id), 'final.mp4'),
          title: meta.title, description: meta.description,
          coverPath: job.covers?.[platform], autoPublish: autoPublish === true,
        });
        okN++;
      } catch (e) {
        if (!keepGoing) throw e;
        results[platform] = { status: 'error', platform, error: e.message.split('\n')[0] };
        log(job, `Upload ${platform} gagal: ${e.message.split('\n')[0].slice(0, 160)}`);
      }
    }
    if (!okN) throw new Error('semua upload gagal: ' + Object.values(results).map(r => r.error).join(' | '));
    job.uploads = results;
    job.status = autoPublish === true ? 'publish_command_sent' : 'upload_prepared';
    log(job, autoPublish === true ? 'Perintah publikasi dikirim ke platform terpilih.' : 'Upload disiapkan; publikasi akhir menunggu konfirmasi pada platform.');
    return results;
  }

  const loadJob = id => jobs.get(id) || (() => { try { const j = JSON.parse(fs.readFileSync(path.join(jobDir(id), 'job.json'), 'utf8')); jobs.set(id, j); return j; } catch { return null; } })();
  const allJobs = () => {
    try { for (const d of fs.readdirSync(root, { withFileTypes: true })) if (d.isDirectory() && /^[a-f0-9]{8}$/.test(d.name)) loadJob(d.name); } catch {}
    return [...jobs.values()];
  };

  const publicJob = j => ({ ...j, rejectHashes: undefined, scenes: j.scenes.map(s => ({ n: s.n, title: s.title, sec: s.sec, status: s.status, provider: s.provider, placeholder: s.placeholder, note: s.note,
    verified: s.verified, needsReview: !!s.needsReview, prompt: String(s.prompt || '').slice(0, 1500), hasClip: !!(s.file && fs.existsSync(s.file)), hasSheet: !!(s.sheet && fs.existsSync(s.sheet)),
    sentPrompt: s.sentPrompt ? String(s.sentPrompt).slice(0, 2500) : '', issues: s.attempts?.slice(-1)[0]?.issues, seam: s.seam })) });

  async function readJson(req) {
    let b = ''; for await (const c of req) b += c;
    return JSON.parse(b || '{}');
  }
  const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };

  /** return true bila rute ditangani */
  async function handle(req, res, url) {
    if (!url.pathname.startsWith('/video')) return false;
    try {
      if (req.method === 'GET' && url.pathname === '/video/vids/accounts') {   // daftar akun Google + status istirahat
        return send(res, 200, { ok: true, accounts: configuredAccounts().map(id => ({ id, available: accountAvailable(id), why: state[accKey(id)]?.why || '', kind: state[accKey(id)]?.kind || '', until: state[accKey(id)]?.until || 0, lastMarkedAt: state[accKey(id)]?.lastMarkedAt || 0 })) }), true;
      }
      if (req.method === 'GET' && url.pathname === '/video/providers') {
        send(res, 200, { ok: true, providers: Object.keys(SITE_PROVIDERS).map(n => ({ name: n, label: SITE_PROVIDERS[n].label, url: SITE_PROVIDERS[n].url, available: available(n), until: state[n]?.until || null, why: state[n]?.why || null, kind: state[n]?.kind || '', lastVerifiedAt: state[n]?.lastVerifiedAt || 0 })) });
        return true;
      }
      if (req.method === 'POST' && url.pathname === '/video/providers/reset') {
        const d = await readJson(req);
        const name = String(d.provider || '');
        if (!Object.hasOwn(SITE_PROVIDERS, name)) return send(res, 400, { ok: false, error: 'provider tidak dikenal' }), true;
        if (state[name]?.kind === 'quota' && d.confirmQuotaReset !== true) return send(res, 409, { ok: false, error: 'kuota ditandai habis. Konfirmasi hanya setelah provider menyatakan kuota sudah pulih.' }), true;
        delete state[name]; saveState();
        let resumed = 0;
        for (const job of allJobs()) {
          if (job.status === 'needs_attention' && job.parked && job.providers?.includes(name)) {
            job.parked.retryAt = Date.now() + 1500;
            job.parked.why = `provider ${name} diaktifkan kembali secara manual`;
            save(job); scheduleParkRetry(job); resumed++;
          }
        }
        return send(res, 200, { ok: true, provider: name, resumed }), true;
      }
      if (req.method === 'POST' && url.pathname === '/video/start') {
        const d = await readJson(req);
        const aspect = ['16:9', '1:1'].includes(d.aspect) ? d.aspect : '9:16';
        const size = aspect === '16:9' ? [1920, 1080] : aspect === '1:1' ? [1080, 1080] : [1080, 1920];
        // sumber adegan: teks storyboard mentah (disarankan) ATAU daftar scenes siap pakai
        let items = [];
        const boards = d.boards || (d.board ? [d.board] : []);
        for (const b of boards) items.push(...parseStoryboard(b));
        if (!items.length && Array.isArray(d.scenes)) items = d.scenes.map((x, i) => ({ n: i + 1, title: x.title || '', narration: x.narration || '', body: String(x.prompt || x) , sec: Number(x.sec) || 0 }));
        if (!items.length) return send(res, 400, { ok: false, error: 'tidak ada adegan: kirim "board" (teks storyboard) atau "scenes"' }), true;
        await run('ffmpeg', ['-version']).catch(e => { throw new Error(e.message); });

        // DURASI = KONTRAK. Target total dibagi ke adegan; klip provider dipotong ke durasi ini saat dirakit.
        const targetTotal = Number(d.targetTotal) > 0 ? Number(d.targetTotal) : 0;
        const warnings = [];
        let secs = items.map(x => Number(x.sec) || 0);
        if (targetTotal) {
          const each = Math.max(2, Math.round((targetTotal / items.length) * 2) / 2);
          secs = items.map(() => each);
          const total = each * items.length;
          if (Math.abs(total - targetTotal) > 1) warnings.push(`Target ${targetTotal}s dengan ${items.length} adegan → tiap adegan ${each}s (total ${total}s).`);
          if (each < 4) warnings.push(`Adegan hanya ${each}s sedangkan provider membuat klip 5-10s: yang dipakai hanya ${each} detik pertama tiap klip. Lebih baik kurangi jumlah adegan agar tiap adegan ≥5s.`);
        } else secs = secs.map(x => x || 8);

        // blok kontinuitas (karakter/kostum) + negative dari adegan pertama yang memilikinya, dipakai sebagai cadangan
        let lock = {}, negative = '';
        for (const it of items) { const ps = parseSceneBody(it.body); if (Object.keys(ps.lock).length) { lock = ps.lock; negative = ps.negative; break; } }

        const id = crypto.randomBytes(4).toString('hex');
        fs.mkdirSync(jobDir(id), { recursive: true });
        const job = {
          id, title: d.title || 'Konten ESBV', chatTarget: d.chatTarget || 'gemini', size, aspect, targetTotal,
          providers: (d.providers?.length ? d.providers : Object.keys(SITE_PROVIDERS)).filter(p => SITE_PROVIDERS[p]),
          maxTries: Math.min(Math.max(Number(d.maxTries) || 6, 1), 24),
          failLimit: Math.min(Math.max(Math.floor(Number(d.failLimit)) || fo().failLimit, 1), 24),   // gagal beruntun → job diparkir
          failStreak: 0, parks: 0, parked: null,
          english: d.english !== false,            // prompt diterjemahkan ke Inggris (lebih akurat di generator video)
          useRefFrame: d.useRefFrame === true,     // frame terakhir sebagai gambar referensi (opsional; bisa mengubah mode provider)
          reviewScenes: d.reviewScenes === true,   // bawaan: TIDAK berhenti; AI yang memeriksa tiap adegan, pemilik hanya QC final. true = review manual per adegan
          aiReview: d.aiReview !== false,          // AI memeriksa klip & hasil gabungan, mengulang adegan yang jelas salah
          aiRedoMax: Math.min(Math.max(Math.floor(Number(d.aiRedoMax)) || 2, 0), 5),
          lock, negative, warnings, rejectHashes: [],
          status: 'queued', log: [], created: Date.now(),
          scenes: items.map((it, i) => ({ n: i + 1, title: it.title || '', narration: it.narration || '', raw: it.body,
            prompt: compactPrompt({ body: it.body }, { maxChars: 1200, aspect, lockFallback: lock, negativeFallback: negative }).prompt, sec: secs[i], status: 'pending' })),
        };
        const ref = /^data:image\/jpeg;base64,(.+)$/.exec(d.refImage || '');
        if (ref) { job.refImage = path.join(jobDir(id), 'referensi.jpg'); fs.writeFileSync(job.refImage, Buffer.from(ref[1], 'base64')); }
        warnings.forEach(w => log(job, 'PERHATIAN: ' + w));
        jobs.set(id, job); save(job);
        pipeline(job);
        send(res, 200, { ok: true, id, scenes: job.scenes.length, secEach: secs, warnings });
        return true;
      }
      if (req.method === 'POST' && url.pathname === '/video/vids/start') {
        // foto -> ChatGPT (prompt tiap segmen) -> Google Vids Video AI (berantai, mulus) -> final.mp4
        const d = await readJson(req);
        // "satu perintah": 1-2 foto + perintah; semua dikerjakan otomatis sampai video jadi
        const rawPhotos = (Array.isArray(d.photos) && d.photos.length ? d.photos : [d.photo]).filter(Boolean).slice(0, 2);
        const phs = rawPhotos.map(x => /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(x || ''));
        if (!phs.length || phs.some(x => !x)) return send(res, 400, { ok: false, error: 'kirim "photo" (atau "photos", maks. 2) berupa data URL JPG/PNG/WEBP' }), true;
        await run('ffmpeg', ['-version']).catch(e => { throw new Error(e.message); });
        const id = crypto.randomBytes(4).toString('hex');
        fs.mkdirSync(jobDir(id), { recursive: true });
        const photoFiles = phs.map((ph, i) => { const f = path.join(jobDir(id), (i ? 'referensi-' + (i + 1) : 'referensi') + '.' + (ph[1] === 'jpeg' ? 'jpg' : ph[1])); fs.writeFileSync(f, Buffer.from(ph[2], 'base64')); return f; });
        const photoFile = photoFiles[0], ph = phs[0];
        const infos = await Promise.all(photoFiles.map(f => probe(f).catch(() => null)));
        const info = infos[0];
        if (infos.some(x => !x?.width)) return send(res, 400, { ok: false, error: 'foto tidak bisa dibaca' }), true;
        const aspect = ['9:16', '16:9', '1:1'].includes(d.aspect) ? d.aspect : aspectFromSize(info.width, info.height);   // vertikal/lanskap otomatis dari FOTO 1
        const size = aspect === '16:9' ? [1920, 1080] : aspect === '1:1' ? [1080, 1080] : [1080, 1920];
        // daftar akun Google (urutan pemakaian): "accounts":[0,1,2]; "userIndex" lama = satu akun. Akun yang sedang istirahat dilewati.
        const parseAcct = x => { if (typeof x === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.trim())) return x.trim().toLowerCase(); const n = Number(x); return x !== '' && x != null && Number.isInteger(n) && n >= 0 && n <= 9 ? n : null; };
        const asked = (Array.isArray(d.accounts) && d.accounts.length ? d.accounts : (d.userIndex != null ? [d.userIndex] : [])).map(parseAcct).filter(x => x !== null);
        const accts0 = [...new Set(asked.length ? asked : configuredAccounts())].slice(0, 12);   // tidak diisi = daftar di akun-google.json
        const accts = accts0.length ? accts0 : [0];
        const lang = d.lang === 'en' ? 'en' : 'id', note = String(d.command || d.note || '').slice(0, 800);
        const fromCmd = parseDurationFromText(note);
        const wantSec = Number(d.totalSec) > 0 ? Number(d.totalSec) : (fromCmd || 10);   // kolom durasi > durasi di perintah > 10 dtk
        const segments = planSegments(Math.min(Math.max(wantSec, 3), 180));
        const job = {
          id, title: d.title || 'Video AI Google Vids', chatTarget: d.chatTarget || 'chatgpt', size, aspect, targetTotal: segments.reduce((a, b) => a + b, 0),
          providers: ['vids'], maxTries: 5, seamRedoMax: 2, failLimit: 3, failStreak: 0, parks: 0, parked: null, english: false, useRefFrame: true, reviewScenes: false,
          aiReview: d.aiReview === true, aiRedoMax: 1, seamless: true, audioMode: d.audioMode === 'musik' ? 'musik' : 'klip', musicFile: d.musicFile || '',
          vidsUser: accts[0], vidsUsers: accts, refImage: photoFile, refImages: photoFiles, anchorImages: photoFiles.length > 1 ? photoFiles : (d.anchor === true ? [photoFile] : []), lang, lock: {}, negative: '', warnings: [], rejectHashes: [],
          status: 'prompting', log: [], created: Date.now(), vids: { segments, note, photos: photoFiles.length, bodies: [], lock: '', durationFrom: Number(d.totalSec) > 0 ? 'kolom durasi' : fromCmd ? 'perintah' : 'bawaan 10 dtk' },
          scenes: segments.map((sec, i) => ({ n: i + 1, title: 'Klip ' + (i + 1), narration: '', raw: '', prompt: '(menunggu prompt dari ChatGPT)', sec, status: 'pending', ready: true })),
        };
        jobs.set(id, job); save(job);
        // Gunakan satu akun yang dipilih pengguna untuk job ini; tidak ada rotasi otomatis saat kuota habis.
        job.vidsUsers = [job.vidsUser];
        if (photoFiles.length > 1 && aspectFromSize(infos[1].width, infos[1].height) !== aspect) job.warnings.push(`Foto ke-2 berbeda arah (${infos[1].width}x${infos[1].height}) dari foto 1; rasio video mengikuti foto 1 (${aspect}).`);
        log(job, `${photoFiles.length} foto · foto 1 ${info.width}x${info.height} → rasio ${aspect}; durasi ${segments.reduce((a, b) => a + b, 0)} dtk (dari ${job.vids.durationFrom}); ${segments.length} klip: ${segments.join(' + ')} dtk`);
        (async () => {
          let pr;
          try {
            log(job, 'ChatGPT membaca foto dan menulis prompt…');
            const reply = await runChat({ target: job.chatTarget, prompt: buildPhotoPromptRequest({ segments, aspect, note, lang, photos: photoFiles.length }),
              files: photoFiles.map((f, i) => ({ name: path.basename(f), mime: 'image/' + phs[i][1], data: phs[i][2] })) });
            pr = parsePromptJson(reply, segments);
            log(job, 'Prompt dari ChatGPT diterima' + (pr.lock ? ' · kunci kontinuitas: ' + pr.lock.slice(0, 120) : ''));
          } catch (e) {
            log(job, 'ChatGPT gagal (' + String(e.message).split('\n')[0].slice(0, 120) + ') — memakai arahan Anda apa adanya');
            job.warnings.push('Prompt tidak dibuat ChatGPT: periksa isi prompt tiap klip sebelum disetujui.');
            pr = fallbackPrompts(segments, note);
          }
          job.vids.lock = pr.lock; job.vids.bodies = pr.prompts;
          job.scenes.forEach((sc, i) => { sc.raw = sc.prompt = vidsPrompt(job, i + 1); });
          save(job);
          pipeline(job);
        })().catch(e => { job.status = 'error'; job.error = e.message; log(job, 'Error: ' + e.message); });
        send(res, 200, { ok: true, id, aspect, segments, photos: photoFiles.length, totalSec: job.targetTotal, durationFrom: job.vids.durationFrom });
        return true;
      }
      const m = url.pathname.match(/^\/video\/([a-f0-9]{8})(?:\/(\w+))?(?:\/(\w+))?(?:\/(\w+))?$/);
      if (m || url.pathname === '/video/retry' || url.pathname === '/video/clip' || url.pathname === '/video/metadata') {
        let id = m?.[1];
        let d = {};
        if (req.method === 'POST') { d = await readJson(req); id = id || d.id; }
        const job = loadJob(id);
        if (!job) return send(res, 404, { ok: false, error: 'job tidak ditemukan' }), true;
        if (req.method === 'GET' && m && !m[2]) return send(res, 200, { ok: true, job: publicJob(job) }), true;
        const streamMp4 = f => {
          if (!f || !fs.existsSync(f)) return send(res, 404, { ok: false, error: 'belum ada' }), true;
          const st = fs.statSync(f);
          const rg = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
          if (rg) {
            const a = rg[1] ? Number(rg[1]) : 0, b = rg[2] ? Math.min(Number(rg[2]), st.size - 1) : st.size - 1;
            res.writeHead(206, { 'Content-Type': 'video/mp4', 'Content-Range': `bytes ${a}-${b}/${st.size}`, 'Content-Length': b - a + 1, 'Accept-Ranges': 'bytes' });
            fs.createReadStream(f, { start: a, end: b }).pipe(res);
          } else {
            res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': st.size, 'Accept-Ranges': 'bytes' });
            fs.createReadStream(f).pipe(res);
          }
          return true;
        };
        if (req.method === 'GET' && m?.[2] === 'final') return streamMp4(path.join(jobDir(id), 'final.mp4'));

        // ---- review per adegan ----
        if (m?.[2] === 'scene' && /^\d+$/.test(m[3] || '')) {
          const sc = job.scenes.find(x => x.n === Number(m[3]));
          if (!sc) return send(res, 404, { ok: false, error: 'adegan tidak ada' }), true;
          if (req.method === 'GET' && m[4] === 'clip') return streamMp4(sc.file);
          if (req.method === 'GET' && m[4] === 'sheet') {
            if (!sc.sheet || !fs.existsSync(sc.sheet)) return send(res, 404, { ok: false }), true;
            res.writeHead(200, { 'Content-Type': 'image/jpeg' }); fs.createReadStream(sc.sheet).pipe(res); return true;
          }
          if (req.method === 'POST' && m[4] === 'redo') {
            if (['generating', 'assembling'].includes(job.status)) return send(res, 409, { ok: false, error: 'job masih berjalan' }), true;
            if (sc.hash) (job.rejectHashes = job.rejectHashes || []).push(sc.hash);   // klip ini tidak boleh terpilih lagi
            sc.status = 'pending'; sc.file = null; sc.hash = ''; sc.sheet = null; sc.verified = ''; sc.needsReview = false; sc.en = null; sc.waitSince = 0;
            if (d.prompt && String(d.prompt).trim().length > 20) { sc.raw = String(d.prompt); sc.prompt = sc.raw; }   // prompt boleh diperbaiki saat ulang
            try { fs.unlinkSync(path.join(jobDir(id), 'final.mp4')); } catch {}
            log(job, `Adegan ${sc.n}: diulang atas permintaan review${d.reason ? ' — ' + String(d.reason).slice(0, 120) : ''}`);
            pipeline(job);
            return send(res, 200, { ok: true }), true;
          }
        }
        if (m?.[2] === 'scenes' && m[3] === 'approve' && req.method === 'POST') {
          if (job.status !== 'waiting_scene_review') return send(res, 409, { ok: false, error: 'job tidak sedang menunggu review adegan' }), true;
          if (!job.scenes.every(x => x.status === 'ok')) return send(res, 409, { ok: false, error: 'masih ada adegan belum selesai' }), true;
          finish(job).catch(e => { job.status = 'error'; job.error = e.message; log(job, 'Error merakit: ' + e.message); });
          return send(res, 200, { ok: true }), true;
        }
        if (req.method === 'GET' && m?.[2] === 'cover') {
          const platform = url.searchParams.get('platform') || 'youtube';
          const f = path.join(jobDir(id), `cover-${platform}.jpg`);
          if (!PLATFORMS[platform] || !fs.existsSync(f)) return send(res, 404, { ok: false }), true;
          res.writeHead(200, { 'Content-Type': 'image/jpeg' }); fs.createReadStream(f).pipe(res); return true;
        }
        if (m?.[2] === 'approve' && req.method === 'POST') {
          if (job.status !== 'waiting_qc') return send(res, 409, { ok: false, error: 'job belum berada pada WAITING_QC' }), true;
          const approved = d.approved === true;
          if (!approved) {
            job.status = 'rejected_qc'; job.qcNote = String(d.note || 'Ditolak saat QC').slice(0, 1000);
            log(job, 'QC ditolak: ' + job.qcNote);
            return send(res, 200, { ok: true, status: job.status }), true;
          }
          const [W, H] = job.size;
          job.covers = {};
          for (const [platform, spec] of Object.entries(PLATFORMS)) {
            const dims = platform === 'youtube' ? [1080, 1920] : platform === 'tiktok' ? [1080, 1920] : [1080, 1920];
            const cover = path.join(jobDir(job.id), `cover-${platform}.jpg`);
            await makeCover(path.join(jobDir(job.id), 'final.mp4'), cover, { W: dims[0], H: dims[1] });
            job.covers[platform] = cover;
          }
          await makeMetadata(job, d.platforms || Object.keys(PLATFORMS), d.topic);
          job.status = 'approved_ready_to_publish';
          log(job, 'QC disetujui. Cover dan metadata platform dibuat; menunggu perintah upload.');
          return send(res, 200, { ok: true, status: job.status, covers: job.covers, metadata: job.metadata }), true;
        }
        if (m?.[2] === 'publish' && req.method === 'POST') {
          if (job.status !== 'approved_ready_to_publish') return send(res, 409, { ok: false, error: 'QC belum disetujui atau metadata belum dibuat' }), true;
          if (typeof runUpload !== 'function') return send(res, 503, { ok: false, error: 'upload bridge tidak tersedia' }), true;
          const platforms = (d.platforms || Object.keys(job.metadata || {})).filter(p => PLATFORMS[p] && job.metadata?.[p]);
          if (!platforms.length) return send(res, 400, { ok: false, error: 'platform tidak valid' }), true;
          const results = await publishJob(job, platforms, d.autoPublish === true);
          return send(res, 200, { ok: true, status: job.status, uploads: results }), true;
        }
        if (url.pathname === '/video/retry') {
          if (['generating', 'assembling'].includes(job.status)) return send(res, 409, { ok: false, error: 'masih berjalan' }), true;
          for (const s of job.scenes) if (s.status !== 'ok' || (d.replacePlaceholders && s.placeholder)) { s.status = 'pending'; s.placeholder = false; }
          job.parks = 0;   // dicoba manual = kamu sudah memeriksa penyebabnya; hitungan parkir mulai dari awal
          pipeline(job);
          return send(res, 200, { ok: true }), true;
        }
        if (url.pathname === '/video/clip') { // klip manual untuk satu adegan
          const sc = job.scenes.find(s => s.n === Number(d.scene));
          if (!sc || !d.filePath) return send(res, 400, { ok: false, error: 'scene/filePath wajib' }), true;
          const qc = await qcClip(d.filePath, { targetSec: sc.sec });
          if (!qc.ok) return send(res, 422, { ok: false, error: 'klip tidak lolos QC: ' + qc.issues.join('; ') }), true;
          sc.file = d.filePath; sc.status = 'ok'; sc.placeholder = false; log(job, `Adegan ${sc.n}: klip manual dipakai`);
          if (job.scenes.every(s => s.status === 'ok')) await afterScenes(job);
          return send(res, 200, { ok: true, job: publicJob(job) }), true;
        }
        if (url.pathname === '/video/metadata') {
          const meta = await makeMetadata(job, d.platforms || Object.keys(PLATFORMS), d.topic);
          return send(res, 200, { ok: true, metadata: meta }), true;
        }
      }
      send(res, 404, { ok: false, error: 'rute video tidak dikenal' });
      return true;
    } catch (e) {
      send(res, 500, { ok: false, error: e.message });
      return true;
    }
  }

  // Resume interrupted jobs after bridge restart. Completed/QC jobs remain untouched.
  for (const name of fs.readdirSync(root, { withFileTypes: true }).filter(x => x.isDirectory()).map(x => x.name)) {
    try {
      const file = path.join(root, name, 'job.json');
      const job = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (job.status === 'needs_attention' && job.parked) {
        // job yang diparkir sebelum bridge dimatikan: jadwalkan ulang coba-lagi, dan bangunkan pekerja cadangan
        jobs.set(job.id, job);
        scheduleParkRetry(job);
        const info = { id: job.id, why: job.parked.why, retryAt: job.parked.retryAt };
        // bangunkan pekerja cadangan hanya bila job MASIH diparkir (waktu coba-lagi bisa sudah lewat dan job sudah jalan lagi)
        setTimeout(() => { if (job.parked) { try { onPark(job, info); } catch {} } }, 3000).unref?.();
        continue;
      }
      if (['generating', 'queued', 'assembling', 'needs_attention'].includes(job.status) && !job.stalled) {
        job.resumes = 0;
        jobs.set(job.id, job);
        for (const sc of job.scenes || []) if (sc.status === 'generating') sc.status = 'pending';
        setTimeout(() => pipeline(job), 1500);
      }
    } catch {}
  }

  return {
    handle,
    /** job yang sedang diparkir (menunggu coba-lagi / menunggu kamu) */
    parkedJobs: () => allJobs().filter(j => j.status === 'needs_attention' && j.parked).map(j => ({ id: j.id, title: j.title, why: j.parked.why, retryAt: j.parked.retryAt, parks: j.parks || 0 })),
    /** video yang sudah lolos QC kamu tapi belum diunggah */
    readyToPublish: () => allJobs().filter(j => j.status === 'approved_ready_to_publish' && j.metadata && Object.keys(j.metadata).length && !j.uploads && (j.autoPostFails || 0) < 2),
    /** unggah otomatis satu job siap-posting; gagal dua kali = dilewati (tombol manual tetap ada) */
    publishReady: async (job, { autoPublish = false } = {}) => {
      try { return await publishJob(job, Object.keys(job.metadata).filter(p => PLATFORMS[p]), autoPublish, { keepGoing: true }); }
      catch (e) { job.autoPostFails = (job.autoPostFails || 0) + 1; log(job, `Posting otomatis gagal (${job.autoPostFails}/2): ${e.message.slice(0, 160)}`); throw e; }
      finally { save(job); }
    },
  };
}
