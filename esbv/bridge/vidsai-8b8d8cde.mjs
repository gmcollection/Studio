/**
 * Google Vids "Video AI" — alur sesuai rekaman layar pemilik (Des 2026):
 *   foto -> ChatGPT (dibuatkan prompt) -> Google Vids: pilih rasio (Potret/Lanskap/Persegi) -> Video kosong
 *   -> Sisipkan > Upload foto yang SAMA -> foto jadi chip @Gambar1 di panel "Klip video AI"
 *   -> tempel prompt -> panah kirim -> tunggu 100% -> File > Download > MP4.
 * Video > 10 dtk: dibuat berantai. Frame terakhir klip N = foto (@Gambar1) klip N+1, prompt lanjutan mengunci
 * orang, pakaian, latar, cahaya dan musik; perakitan membuang frame pertama klip berikutnya (sama dengan frame terakhir
 * klip sebelumnya) supaya sambungan tidak tersentak dan tidak ada frame ganda.
 *
 * v4.4: mode "satu perintah" (1-2 foto + perintah), frame terakhir PERSIS (bukan 0,2 dtk sebelum akhir), prompt wajib
 * "satu take tanpa potongan, tanpa teks", dan pemeriksaan sambungan otomatis (potongan di dalam klip + kemiripan frame
 * sambungan) dengan ulang klip yang patah.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const VIDS_MAX_SEC = 10;
const RATIO_LABEL = { '9:16': /^(Potret|Portrait)$/i, '16:9': /^(Lanskap|Landscape)$/i, '1:1': /^(Persegi|Square)$/i };

/* ------------------------------------------------------------------ logika murni (diuji) */

/** Rasio Vids dari ukuran foto: tegak = Potret, lebar = Lanskap, hampir kotak = Persegi. */
export function aspectFromSize(w, h) {
  const r = (Number(w) || 1) / (Number(h) || 1);
  return r > 1.2 ? '16:9' : r < 0.85 ? '9:16' : '1:1';
}

/** Bagi total detik menjadi segmen <= 10 dtk tanpa sisa terlalu pendek (21 dtk -> 10,6,5; bukan 10,10,1). */
export function planSegments(totalSec, { max = VIDS_MAX_SEC, min = 4 } = {}) {
  const total = Math.max(1, Math.round(Number(totalSec) || max));
  if (total <= max) return [total];
  const tens = Math.floor(total / max), rem = total - tens * max;
  if (rem === 0) return Array(tens).fill(max);
  if (rem >= min) return [...Array(tens).fill(max), rem];
  const pair = max + rem, a = Math.ceil(pair / 2);
  return [...Array(tens - 1).fill(max), a, pair - a];
}

const stripChip = t => String(t || '').replace(/^\s*@?\s*Gambar\s?1\b\s*[:,\-–—]?\s*/i, '').trim();

/** Durasi dari kalimat perintah: "25 detik", "30 dtk", "20s", "1 menit", "1,5 menit", "2 minutes". null bila tidak ada. */
export function parseDurationFromText(text) {
  const t = String(text || '').toLowerCase().replace(/(\d),(\d)/g, '$1.$2');
  const m = /(\d+(?:\.\d+)?)\s*(menit|min(?:ute)?s?\b|detik|dtk|sec(?:ond)?s?\b|s\b)/.exec(t);
  if (!m) return null;
  const sec = Math.round(Number(m[1]) * (/^(menit|min)/.test(m[2]) ? 60 : 1));
  return sec >= 3 && sec <= 180 ? sec : null;
}

/** Penjelasan peran foto untuk ChatGPT (1 atau 2 foto). */
const photoRoles = (n, id) => n >= 2
  ? (id ? 'Ada 2 foto terlampir. FOTO 1 = acuan utama (orang/pakaian/latar; diunggah ke Vids sebagai @Gambar1). FOTO 2 = acuan tambahan (misalnya produk/detail, orang kedua, atau latar); tampilkan apa adanya sesuai fotonya. Sebut foto 2 dengan KATA-KATA ("produk di foto kedua"), jangan menulis @Gambar2 di prompt.\n'
         : 'Two photos are attached. PHOTO 1 = main reference (person/clothing/background; uploaded to Vids as @Gambar1). PHOTO 2 = extra reference (e.g. product/detail, a second person, or the location); show it exactly as in the photo. Refer to photo 2 in WORDS ("the product in the second photo"), never write @Gambar2 in the prompt.\n')
  : '';

/** Permintaan untuk ChatGPT: baca foto, tulis prompt tiap segmen yang saling menyambung. */
export function buildPhotoPromptRequest({ segments, aspect = '9:16', note = '', lang = 'id', photos = 1 }) {
  const id = lang !== 'en';
  const list = segments.map((s, i) => `${i + 1}. ${s} detik`).join('\n');
  return (id
    ? `Kamu penulis prompt untuk fitur "Video AI" di Google Vids. Lihat foto terlampir dan tulis prompt video untuk ${segments.length} segmen berurutan (rasio ${aspect}):\n${list}\n\n` +
      photoRoles(photos, true) +
      `ATURAN:\n- Tiap prompt DIAWALI "@Gambar1 " (foto utama akan diunggah ke Vids sebagai @Gambar1).\n` +
      `- Segmen 1 bergerak dari foto. Segmen berikutnya MELANJUTKAN LANGSUNG dari frame terakhir segmen sebelumnya: aksi bersambung, bukan adegan baru.\n` +
      `- Orang/model, wajah, pakaian (model, warna, detail), latar belakang, pencahayaan, dan musik/suasana suara HARUS identik dan terus berlanjut di semua segmen. Jangan ganti atau menambah orang, benda, atau lokasi yang tidak ada di foto.\n` +
      `- SATU take menerus per segmen: tanpa potongan adegan, tanpa pindah lokasi, tanpa close-up bergantian. Hanya satu gerakan kamera/aksi yang wajar. Tanpa teks, caption, subtitle, logo, atau watermark.\n` +
      (note ? `- Perintah pemilik (ikuti, tetapi tetap patuhi aturan di atas): ${note}\n` : '') +
      `\nBalas HANYA JSON valid tanpa markdown: {"kunci":"satu kalimat: orang, pakaian, latar, pencahayaan, musik yang harus tetap sama","segmen":[{"n":1,"sec":${segments[0]},"prompt":"@Gambar1 ..."}]}`
    : `You write prompts for Google Vids "Video AI". Look at the attached photo(s) and write video prompts for ${segments.length} consecutive segments (aspect ${aspect}):\n${list}\n\n` +
      photoRoles(photos, false) +
      `RULES:\n- Every prompt STARTS with "@Gambar1 " (the main photo is uploaded to Vids as @Gambar1).\n` +
      `- Segment 1 animates the photo. Later segments CONTINUE DIRECTLY from the last frame of the previous one: the action carries on, not a new scene.\n` +
      `- Person, face, clothing (cut, color, details), background, lighting and music/ambient sound must stay identical and keep playing across all segments. Never add or swap people, objects or locations not in the photos.\n` +
      `- ONE continuous take per segment: no scene cuts, no location changes, no alternating close-ups. One natural camera move/action only. No text, captions, subtitles, logos or watermarks.\n` +
      (note ? `- Owner's command (follow it, but keep the rules above): ${note}\n` : '') +
      `\nReply ONLY with valid JSON, no markdown: {"kunci":"one sentence: person, clothing, background, lighting, music that must stay the same","segmen":[{"n":1,"sec":${segments[0]},"prompt":"@Gambar1 ..."}]}`);
}

/** Baca balasan ChatGPT. Melempar Error bila jumlah/isi segmen tidak sesuai (pemanggil memakai cadangan). */
export function parsePromptJson(reply, segments) {
  const m = String(reply || '').replace(/```json|```/gi, '').match(/\{[\s\S]*\}/);
  if (!m) throw new Error('balasan ChatGPT bukan JSON');
  const j = JSON.parse(m[0]);
  const arr = Array.isArray(j.segmen) ? j.segmen : [];
  if (arr.length < segments.length) throw new Error(`ChatGPT hanya memberi ${arr.length} dari ${segments.length} segmen`);
  const prompts = segments.map((_, i) => {
    const p = stripChip(arr[i]?.prompt).replace(/@\s?Gambar\s?[2-9]\b/gi, 'foto kedua');   // penomoran @Gambar2+ diatur mesin, bukan ChatGPT
    if (p.length < 15) throw new Error(`prompt segmen ${i + 1} kosong/terlalu pendek`);
    return p;
  });
  return { lock: String(j.kunci || '').slice(0, 400), prompts };
}

/** Prompt cadangan bila ChatGPT gagal: pakai arahan pemilik apa adanya. */
export function fallbackPrompts(segments, note = '') {
  const base = note || 'orang di foto bergerak natural seperti model yang memperagakan pakaian yang sedang dipakai';
  return { lock: '', prompts: segments.map((_, i) => (i === 0 ? base : `lanjutkan gerakan sebelumnya secara alami: ${base}`)) };
}

const TAIL = {
  id: 'Satu take menerus tanpa potongan adegan; orang, pakaian, dan latar tidak berganti. Tanpa teks, caption, subtitle, logo, atau watermark.',
  en: 'One continuous take with no scene cuts; the person, clothing and background never change. No text, captions, subtitles, logos or watermarks.',
};
const TAIL_STRICT = {
  id: ' DILARANG: transisi, potongan, adegan atau lokasi baru, close-up bergantian, orang/pakaian lain. Kamera hanya bergerak pelan di tempat yang sama.',
  en: ' FORBIDDEN: transitions, cuts, new scenes or locations, alternating close-ups, other people or clothing. The camera only moves slowly within the same place.',
};

/**
 * Prompt final yang diketik di Vids. Segmen > 1 dikunci agar menyambung dengan frame terakhir klip sebelumnya.
 * extra  = jumlah gambar tambahan yang dipasang setelah @Gambar1 (segmen 1: foto ke-2; segmen > 1: foto asli sebagai jangkar identitas).
 * strict = tambah larangan keras (dipakai saat klip sebelumnya terdeteksi punya potongan / sambungan patah).
 * Akhiran "satu take, tanpa teks" selalu ikut dan tidak ikut terpotong saat prompt terlalu panjang.
 */
export function finalPrompt(body, { n = 1, lock = '', lang = 'id', max = 1400, extra = 0, strict = false } = {}) {
  const en = lang === 'en', b = stripChip(body);
  const many = extra > 1 ? `@Gambar2–@Gambar${1 + extra}` : '@Gambar2';
  let head, tail;
  if (n <= 1) {
    head = '@Gambar1 ';
    tail = (extra >= 1 ? (en ? ` ${many} is a second reference photo: show it exactly as in that photo.` : ` ${many} adalah foto acuan kedua: tampilkan persis seperti di fotonya.`) : '');
  } else {
    head = en
      ? `@Gambar1 is the exact last frame of the previous clip. Continue DIRECTLY from this frame with no cut or new scene: same person, identical clothing, same background and lighting, and the music/ambient sound carries on without a break. ${lock ? 'Keep fixed: ' + lock + '. ' : ''}`
      : `@Gambar1 adalah frame terakhir klip sebelumnya. Lanjutkan LANGSUNG dari frame ini tanpa potongan atau adegan baru: orang yang sama, pakaian identik, latar belakang dan cahaya sama, dan musik/suasana suara berlanjut tanpa putus. ${lock ? 'Tetap sama: ' + lock + '. ' : ''}`;
    tail = extra >= 1 ? (en ? ` ${many} are the original reference photos: use them ONLY to keep the face, clothing and product identical; do not go back to their pose or background.` : ` ${many} adalah foto acuan asli: pakai HANYA untuk menjaga wajah, pakaian, dan produk tetap sama; jangan kembali ke pose atau latar foto itu.`) : '';
  }
  tail += ' ' + (en ? TAIL.en : TAIL.id) + (strict ? (en ? TAIL_STRICT.en : TAIL_STRICT.id) : '');
  const room = Math.max(60, max - head.length - tail.length - 1);
  let bb = b;
  if (bb.length > room) { const cut = bb.slice(0, room), dot = cut.lastIndexOf('.'); bb = (dot > room * 0.6 ? cut.slice(0, dot + 1) : cut.replace(/\s+\S*$/, '')).trim(); }
  if (bb && !/[.!?…]$/.test(bb)) bb += '.';
  return (head + bb + tail).trim();
}

/* ------------------------------------------------------------------ ffmpeg */

function run(cmd, args, timeout = 600000) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true });
    let out = '', err = '';
    const t = setTimeout(() => { p.kill('SIGKILL'); reject(new Error(cmd + ' timeout')); }, timeout);
    p.stdout.on('data', d => (out += d)); p.stderr.on('data', d => (err += d));
    p.on('error', e => { clearTimeout(t); reject(new Error(cmd + ' tidak ditemukan (' + e.message + ')')); });
    p.on('close', c => { clearTimeout(t); c === 0 ? resolve({ out, err }) : reject(new Error(cmd + ' gagal: ' + err.slice(-300))); });
  });
}
const dur = async f => Number((await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f])).out.trim()) || 0;
const hasAudio = async f => !!(await run('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', f])).out.trim();

/* ------------------------------------------------------------------ pemeriksaan sambungan (v4.4) */

/** Frame terakhir PERSIS (bukan 0,2 dtk sebelum akhir). Frame ini menjadi @Gambar1 klip berikutnya, jadi harus tepat di titik sambung. */
export async function exactLastFrame(video, outJpg) {
  try {
    await run('ffmpeg', ['-y', '-nostdin', '-sseof', '-0.15', '-i', video, '-update', '1', '-q:v', '2', outJpg]);   // tiap frame menimpa file yang sama -> yang tersisa = frame terakhir
    return fs.existsSync(outJpg) ? outJpg : null;
  } catch { return null; }
}

export async function firstFrameOf(video, outJpg) {
  try { await run('ffmpeg', ['-y', '-nostdin', '-i', video, '-frames:v', '1', '-q:v', '2', outJpg]); return fs.existsSync(outJpg) ? outJpg : null; } catch { return null; }
}

/** Miniatur 16x16 RGB (rata-rata area) dari satu gambar. */
function thumb(img, n = 16) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-nostdin', '-v', 'error', '-i', img, '-frames:v', '1', '-vf', `scale=${n}:${n}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { windowsHide: true });
    const chunks = []; p.stdout.on('data', d => chunks.push(d));
    p.on('error', e => reject(new Error('ffmpeg tidak ditemukan (' + e.message + ')')));
    p.on('close', c => { const b = Buffer.concat(chunks); c === 0 && b.length === n * n * 3 ? resolve(b) : reject(new Error('gagal membaca gambar ' + path.basename(img))); });
  });
}

/**
 * Selisih warna+tata letak dua gambar, 0..1 (rata-rata selisih piksel pada miniatur 16x16). Terkalibrasi pada klip Vids asli:
 * adegan yang sama walau pose berubah banyak <= 0,09; sambungan sempurna < 0,03; adegan/latar/pakaian lain >= 0,18.
 * (SSIM tidak dipakai: ia memberi skor mirip pada adegan yang sama sekali berbeda.)
 */
export async function frameDiff(imgA, imgB) {
  const [a, b] = await Promise.all([thumb(imgA), thumb(imgB)]);
  let sum = 0; for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length / 255;
}

/** Potongan adegan di dalam satu klip: [{t, score}]. Klip satu-take Vids tidak punya skor > 0,08; potongan nyata 0,3–0,6. */
export async function detectCuts(video, threshold = 0.25) {
  const { err } = await run('ffmpeg', ['-nostdin', '-hide_banner', '-v', 'info', '-i', video, '-vf', `select='gt(scene,${threshold})',metadata=print:key=lavfi.scene_score`, '-an', '-f', 'null', '-']);
  const cuts = [];
  for (const m of err.matchAll(/pts_time:([\d.]+)[\s\S]*?lavfi\.scene_score=([\d.]+)/g)) cuts.push({ t: Number(m[1]), score: Number(m[2]) });
  return cuts.filter(c => c.t > 0.2);
}

/**
 * Apakah klip ini benar-benar menyambung? (1) tidak ada potongan adegan di dalamnya, (2) frame pertamanya mirip frame terakhir
 * klip sebelumnya (orang, pakaian, latar sama; diukur dengan frameDiff). ok=false -> pemanggil membuat ulang klip dengan prompt lebih ketat.
 */
export async function seamCheck(clip, { prevLast = '', dir = path.dirname(clip), diffMax = 0.13, cutScore = 0.25 } = {}) {
  const issues = [], r = { ok: true, issues, diff: null, cuts: [] };
  try { r.cuts = await detectCuts(clip, cutScore); } catch { /* tidak fatal */ }
  if (r.cuts.length) issues.push(`ada ${r.cuts.length} potongan adegan di dalam klip (detik ${r.cuts.map(c => c.t.toFixed(1)).join(', ')})`);
  if (prevLast && fs.existsSync(prevLast)) {
    const ff = await firstFrameOf(clip, path.join(dir, path.basename(clip).replace(/\.mp4$/, '') + '-first.jpg'));
    if (ff) {
      try { r.diff = await frameDiff(prevLast, ff); } catch { /* tidak fatal */ }
      if (r.diff != null && r.diff > diffMax) issues.push(`frame pertama tidak menyambung dengan frame terakhir klip sebelumnya (selisih warna/tata letak ${(r.diff * 100).toFixed(0)}%, maksimal ${(diffMax * 100).toFixed(0)}%)`);
    }
  }
  r.ok = issues.length === 0;
  return r;
}

/**
 * Gabung klip berantai tanpa tersentak. Klip ke-2 dst. dipangkas `headTrim` dtk di awal (frame itu = frame terakhir klip
 * sebelumnya), tiap klip dipotong ke `secs[i]`, video di-encode ulang seragam, audio diberi fade kecil agar tidak klik.
 * norm: volume tiap klip disamakan (loudnorm) supaya tidak ada lonjakan di sambungan.
 * audio: 'klip' = suara tiap klip dipertahankan; 'musik' = suara klip dibuang, diganti SATU trek musik tanpa putus.
 */
export async function joinSeamless(clips, outFile, { W = 1080, H = 1920, secs = [], headTrim = 0.04, audio = 'klip', music = '', fade = 0.08, norm = true } = {}) {
  const dir = path.dirname(outFile), parts = [];
  for (let i = 0; i < clips.length; i++) {
    const ss = i === 0 ? 0 : headTrim, d0 = await dur(clips[i]);
    const want = Number(secs[i]) > 0 ? Number(secs[i]) : d0;
    const len = Math.max(0.5, Math.min(d0 - ss, want - ss));
    const dst = path.join(dir, `mulus-${String(i + 1).padStart(2, '0')}.mp4`);
    const a = await hasAudio(clips[i]);
    const args = ['-y', '-ss', ss.toFixed(3), '-i', clips[i]];
    if (!a) args.push('-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo');
    args.push('-t', len.toFixed(3), '-map', '0:v:0', '-map', a ? '0:a:0' : '1:a:0',
      '-vf', `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=30,format=yuv420p`,
      '-af', `${a && norm ? 'loudnorm=I=-16:TP=-1.5:LRA=11,' : ''}aresample=44100,afade=t=in:d=${fade},afade=t=out:st=${Math.max(0, len - fade).toFixed(3)}:d=${fade}`,   // volume tiap klip disamakan: musik AI tidak "loncat" di sambungan
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-c:a', 'aac', '-ar', '44100', '-ac', '2', '-shortest', dst);
    await run('ffmpeg', args);
    parts.push(dst);
  }
  const list = path.join(dir, 'mulus.txt');
  fs.writeFileSync(list, parts.map(f => `file '${f.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
  const joined = path.join(dir, audio === 'musik' && music ? 'mulus-joined.mp4' : path.basename(outFile));
  await run('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', joined]);
  if (audio === 'musik' && music && fs.existsSync(music)) {
    const total = await dur(joined);
    await run('ffmpeg', ['-y', '-i', joined, '-stream_loop', '-1', '-i', music, '-map', '0:v', '-map', '1:a', '-c:v', 'copy',
      '-af', `afade=t=out:st=${Math.max(0, total - 1).toFixed(2)}:d=1`, '-c:a', 'aac', '-t', total.toFixed(3), outFile]);
  }
  return { file: outFile, duration: await dur(outFile), parts };
}

/* ------------------------------------------------------------------ driver Playwright */

const q = (page, re, roles = ['button', 'tab', 'menuitem', 'option', 'radio', 'link']) => {
  let loc = page.getByText(re);
  for (const r of roles) loc = loc.or(page.getByRole(r, { name: re }));
  return loc;
};
async function firstVisible(loc, n = 6) {
  const c = Math.min(await loc.count().catch(() => 0), n);
  for (let i = 0; i < c; i++) { const e = loc.nth(i); if (await e.isVisible().catch(() => false)) return e; }
  return null;
}
const PANEL = '[role=complementary]';
const wait = (page, ms) => page.waitForTimeout(ms);

async function pilihRasio(page, aspect, log) {
  const re = RATIO_LABEL[aspect] || RATIO_LABEL['9:16'];
  for (let i = 0; i < 6; i++) {
    const t = await firstVisible(q(page, re));
    if (t) { await t.click({ timeout: 5000 }).catch(() => {}); log(`rasio ${aspect} dipilih`); await wait(page, 800); return; }
    if (i === 1 || i === 3) await page.mouse.click(400, 300).catch(() => {});   // "klik di mana saja" agar pilihan rasio muncul
    await wait(page, 1500);
  }
  log('pilihan rasio di dialog awal tidak tampak — rasio dicek lagi di editor');
}

async function rasioEditor(page, aspect, log) {
  try {
    const box = page.locator('#aspectRatioSelect').first();
    if (!(await box.count())) return;
    if ((await box.locator('input').first().inputValue({ timeout: 3000 }).catch(() => '')).includes(aspect)) return;
    await box.click({ timeout: 4000 }); await wait(page, 800);
    await page.getByRole('option', { name: new RegExp(aspect.replace(':', '\\s*:\\s*')) }).first().click({ timeout: 4000 });
    log(`rasio editor diubah ke ${aspect}`);
  } catch { /* tidak fatal */ }
}

async function bukaEditor(page, aspect, log) {
  await pilihRasio(page, aspect, log);
  const kosong = await firstVisible(q(page, /^(Video kosong|Blank video)$/i)) || await firstVisible(q(page, /(Video kosong|Blank video)/i));
  if (!kosong) throw new Error('selector: tombol "Video kosong" Google Vids tidak ditemukan');
  await kosong.click({ timeout: 8000 });
  const ready = page.locator('#newSceneButton').or(page.getByText(/Klip video AI|AI video clip/i).first());
  try { await ready.first().waitFor({ state: 'visible', timeout: 90000 }); }
  catch { throw new Error('selector: editor Google Vids tidak terbuka setelah "Video kosong"'); }
  await wait(page, 2500);
  for (const re of [/^(Lewati|Skip|Nanti saja|Not now|Mengerti|Got it|Tutup|Close)$/i]) {
    const b = await firstVisible(page.getByRole('button', { name: re }));
    if (b) { await b.click({ timeout: 2000 }).catch(() => {}); await wait(page, 600); }
  }
  await rasioEditor(page, aspect, log);
  if (!(await firstVisible(page.getByText(/Klip video AI|AI video clip/i)))) {
    const rail = await firstVisible(q(page, /^(Video AI|AI video)$/i));
    if (rail) { await rail.click({ timeout: 4000 }).catch(() => {}); await wait(page, 1500); }
  }
}

async function pasangSatuFoto(page, file, k, log) {
  const abs = path.resolve(file);
  const via = async fn => { const [fc] = await Promise.all([page.waitForEvent('filechooser', { timeout: 25000 }), fn()]); await fc.setFiles(abs); };
  const jalur = [
    ['Sisipkan > Upload', () => via(async () => {
      await page.locator('#docs-insert-menu').or(page.getByText(/^(Sisipkan|Insert)$/)).first().click({ timeout: 6000 });
      await wait(page, 700);
      await page.getByRole('menuitem', { name: /^(Upload|Unggah)/i }).first().click({ timeout: 6000 });
    })],
    ['Sisipkan > Gambar > Upload', () => via(async () => {
      await page.locator('#docs-insert-menu').first().click({ timeout: 6000 });
      await page.getByRole('menuitem', { name: /^(Gambar|Image)/i }).first().click({ timeout: 6000 }); await wait(page, 900);
      await page.getByRole('menuitem', { name: /(Upload|Unggah)/i }).first().click({ timeout: 6000 });
    })],
    ['tombol Tambahkan di Bahan', () => via(async () => {
      await page.getByRole('button', { name: /(Tambahkan|Add)/i }).last().click({ timeout: 6000 }); await wait(page, 900);
      await page.getByRole('menuitem', { name: /(Upload|Unggah)/i }).first().click({ timeout: 6000 });
    })],
  ];
  for (const [nama, fn] of jalur) {
    try {
      await page.keyboard.press('Escape').catch(() => {});
      await fn();
      const chip = page.locator(PANEL).getByText(new RegExp(`Gambar\\s?${k}(?!\\d)`, 'i')).first();
      await chip.waitFor({ state: 'visible', timeout: 90000 });   // foto masuk "Bahan" sebagai @Gambar<k>
      log(`foto ke-${k} terpasang sebagai @Gambar${k} (lewat ${nama})`); return;
    } catch (e) { log(`pasang foto ke-${k} lewat ${nama}: ${String(e.message).split('\n')[0].slice(0, 90)}`); }
  }
  throw new Error(`selector: foto ke-${k} tidak bisa dipasang sebagai @Gambar${k} di panel Klip video AI`);
}

/** Unggah semua gambar berurutan: yang pertama jadi @Gambar1, kedua @Gambar2, dst. */
async function pasangFoto(page, files, log) {
  for (let i = 0; i < files.length; i++) await pasangSatuFoto(page, files[i], i + 1, log);
}

async function kotakPrompt(page) {
  const cands = page.locator(`${PANEL} [contenteditable="true"], ${PANEL} [role=textbox], ${PANEL} textarea`);
  const n = await cands.count();
  for (let i = n - 1; i >= 0; i--) if (await cands.nth(i).isVisible().catch(() => false)) return cands.nth(i);
  return null;
}

async function sisipChip(page, k) {
  await page.keyboard.type('@'); await wait(page, 900);
  const opt = await firstVisible(page.getByRole('option', { name: new RegExp(`Gambar\\s?${k}(?!\\d)`, 'i') }).or(page.getByText(new RegExp(`Gambar\\s?${k}(?!\\d)`, 'i'))));
  if (opt) await opt.click({ timeout: 3000 }).catch(() => {}); else await page.keyboard.type('Gambar' + k);
}

async function isiPrompt(page, prompt, log) {
  const box = await kotakPrompt(page);
  if (!box) throw new Error('selector: kotak prompt di panel Klip video AI tidak ditemukan');
  const body = stripChip(prompt);
  await box.click({ timeout: 6000 }); await page.keyboard.press('Control+End');
  // Vids menaruh chip @Gambar1 otomatis di awal kotak saat foto masuk; jangan dihapus. Bila belum ada, buat lewat "@".
  if (!/Gambar\s?1/i.test(await box.innerText().catch(() => ''))) await sisipChip(page, 1);
  // @Gambar2.. di dalam teks dijadikan chip sungguhan lewat menu "@"; sisanya diketik biasa
  const bagian = (' ' + body).split(/(@\s?Gambar\s?[2-9])/i);
  for (const b of bagian) {
    const mm = /^@\s?Gambar\s?([2-9])$/i.exec(b);
    if (mm) { await sisipChip(page, mm[1]); await page.keyboard.insertText(' '); }
    else if (b) await page.keyboard.insertText(b);
  }
  await wait(page, 800);
  const typed = (await box.innerText().catch(() => '')).replace(/\s+/g, ' ');
  if (typed.length < Math.min(body.length * 0.7, 120)) throw new Error('selector: prompt tidak masuk ke kotak (terbaca ' + typed.length + ' karakter)');
  log(`prompt diketik (${body.length} karakter)`);
}

async function aturDurasi(page, sec, log) {
  if (sec >= 9) return;   // bawaan Vids 10 dtk; klip dipotong ke durasi target saat perakitan
  try {
    const opsi = await firstVisible(page.locator(`${PANEL} button, ${PANEL} [role=button], ${PANEL} [role=combobox]`).filter({ hasText: /\d+\s*(dtk|detik|s\b|sec)/i }));
    if (!opsi) return;
    await opsi.click({ timeout: 3000 }); await wait(page, 600);
    const pilih = await firstVisible(page.getByRole('option').or(page.getByRole('menuitemradio')).or(page.getByRole('menuitem')).filter({ hasText: new RegExp(`^\\s*${sec}\\s*(dtk|detik|s\\b|sec)`, 'i') }));
    if (pilih) { await pilih.click({ timeout: 3000 }); log(`durasi klip ${sec} dtk`); } else { await page.keyboard.press('Escape'); log('opsi durasi ' + sec + ' dtk tidak ada; memakai bawaan, dipotong saat perakitan'); }
  } catch { /* kosmetik */ }
}

async function kirim(page, log) {
  const byName = await firstVisible(page.locator(PANEL).getByRole('button', { name: /^(Buat|Kirim|Generate|Submit|Hasilkan|Create)\b/i }));
  let btn = byName;
  if (!btn) {   // panah bulat biru di kanan-bawah panel: tombol aktif paling bawah-kanan
    const ok = await page.evaluate(sel => {
      const p = document.querySelector(sel); if (!p) return false;
      const bs = [...p.querySelectorAll('button,[role=button]')].filter(b => b.offsetParent && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && !(b.innerText || '').trim());
      bs.sort((a, b) => (b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom) || (b.getBoundingClientRect().right - a.getBoundingClientRect().right));
      if (!bs[0]) return false; bs[0].setAttribute('data-esbv-go', '1'); return true;
    }, PANEL);
    if (ok) btn = page.locator('[data-esbv-go="1"]').first();
  }
  if (!btn) throw new Error('selector: tombol kirim (panah) di panel Klip video AI tidak ditemukan');
  await btn.click({ timeout: 6000 }); log('perintah buat video dikirim');
}

const QUOTA = /(mencapai|habis|exceeded|reached|used up).{0,50}(batas|limit|kuota|quota|kredit|credit)|(batas|limit|kuota|quota|kredit|credit).{0,50}(tercapai|habis|reached|exceeded)/i;
const GAGAL = /(tidak dapat membuat|tidak bisa membuat|gagal membuat|couldn.t generate|unable to generate|something went wrong|terjadi kesalahan|melanggar|violat|diblokir|blocked)/i;

async function tungguHasil(page, log, timeoutMs) {
  const t0 = Date.now(); let sawProgress = false, lastPct = -1, calm = 0;
  while (Date.now() - t0 < timeoutMs) {
    await wait(page, 4000);
    const txt = await page.locator(PANEL).first().innerText({ timeout: 4000 }).catch(() => '');
    if (QUOTA.test(txt)) throw new Error('quota: kuota Video AI Google Vids habis');
    const pct = (/(\d{1,3})\s*%/.exec(txt) || [])[1];
    if (pct != null) { sawProgress = true; calm = 0; if (+pct !== lastPct) { lastPct = +pct; log(`membuat video ${pct}%`); } continue; }
    const hasil = await firstVisible(page.getByRole('button', { name: /^(Hapus|Delete)$/i }).or(page.getByText(/^(Tingkatkan resolusi|Upscale)/i)));
    const timer = await page.locator('[role=timer]').first().innerText({ timeout: 2000 }).catch(() => '');
    const total = (/\/\s*(\d+):(\d+)/.exec(timer) || []).slice(1).map(Number);
    const detik = total.length ? total[0] * 60 + total[1] : 0;
    if (sawProgress && (hasil || detik >= 3)) { await wait(page, 3000); log(`video jadi (${detik || '?'} dtk di timeline)`); return; }
    if (GAGAL.test(txt) && (sawProgress || Date.now() - t0 > 25000)) throw new Error('generate: Vids menolak/menggagalkan video — ' + txt.replace(/\s+/g, ' ').slice(0, 160));
    if (!sawProgress && ++calm > 15) throw new Error('timeout: pembuatan video tidak pernah dimulai (tombol kirim mungkin tidak terklik)');
  }
  throw new Error('timeout: video belum selesai dibuat Google Vids');
}

async function unduh(page, outPath, log) {
  let lastErr;
  for (let k = 0; k < 3; k++) {
    try {
      await page.keyboard.press('Escape').catch(() => {});
      const [dl] = await Promise.all([
        page.waitForEvent('download', { timeout: 15 * 60 * 1000 }),
        (async () => {
          await page.locator('#docs-file-menu').or(page.getByText(/^(File|Berkas)$/)).first().click({ timeout: 8000 });
          const induk = page.getByRole('menuitem', { name: /^(Download|Unduh)/i }).first();
          await induk.hover({ timeout: 8000 }); await wait(page, 1000);
          const mp4 = page.getByRole('menuitem', { name: /MP4/i }).first();
          if (!(await mp4.isVisible().catch(() => false))) { await induk.click({ timeout: 5000 }); await wait(page, 1000); }
          await mp4.click({ timeout: 8000 }); await wait(page, 6000);
          await page.getByRole('button', { name: /^(Download|Unduh|Ekspor|Export)$/i }).first().click({ timeout: 3000 }).catch(() => {});
        })(),
      ]);
      await dl.saveAs(outPath); log('MP4 diunduh'); return outPath;
    } catch (e) { lastErr = e; log(`unduh percobaan ${k + 1}: ${String(e.message).split('\n')[0].slice(0, 90)}`); }
  }
  throw new Error('selector: unduh MP4 dari Vids gagal — ' + String(lastErr?.message || '').split('\n')[0]);
}

/** Satu klip Video AI dari 1-3 gambar (@Gambar1, @Gambar2, ...) + prompt. Rasio mengikuti `aspect`. */
export async function generateVidsClip(page, { prompt, outPath, refImage, refImages, aspect = '9:16', durationSec = VIDS_MAX_SEC, log = () => {}, userIndex = 0, timeoutMs = 15 * 60 * 1000 }) {
  const imgs = (Array.isArray(refImages) && refImages.length ? refImages : [refImage]).filter(f => f && fs.existsSync(f)).slice(0, 4);
  if (!imgs.length) throw new Error('selector: Video AI Google Vids butuh foto referensi (@Gambar1) — unggah foto di form Video AI Vids');
  const byEmail = typeof userIndex === 'string' && userIndex.includes('@');   // akun ditentukan lewat alamat Gmail (urutan login di browser tidak penting) atau nomor urut
  await page.goto(byEmail ? `https://docs.google.com/videos/?authuser=${encodeURIComponent(userIndex)}` : `https://docs.google.com/videos/u/${userIndex}/`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await wait(page, 3500);
  if (/accounts\.google\.com/.test(page.url())) throw new Error(`login: akun Google ${byEmail ? userIndex : 'nomor ' + userIndex} belum masuk — login sekali (manual) di jendela bridge`);
  const akun = await page.locator('a[aria-label*="Google Account" i], a[aria-label*="Akun Google" i]').first().getAttribute('aria-label', { timeout: 2500 }).catch(() => null);
  if (akun) log(`akun Google yang dipakai: ${akun.replace(/^(Google Account|Akun Google)\s*:?\s*/i, '')}`);
  if (byEmail && akun && !akun.toLowerCase().includes(userIndex.toLowerCase())) throw new Error(`login: akun ${userIndex} belum masuk di browser bridge (halaman memakai akun lain) — login sekali (manual)`);   // jangan diam-diam memakai akun yang salah
  await bukaEditor(page, aspect, log);
  await pasangFoto(page, imgs, log);
  await isiPrompt(page, prompt, log);
  await aturDurasi(page, Math.min(VIDS_MAX_SEC, Math.max(1, Math.round(durationSec))), log);
  await kirim(page, log);
  await tungguHasil(page, log, timeoutMs);
  return unduh(page, outPath, log);
}
