/**
 * ESBV promptkit — fungsi murni (tanpa Playwright/ffmpeg) untuk:
 *  1. membaca storyboard teks hasil AI menjadi daftar adegan,
 *  2. memadatkan prompt adegan menjadi prompt VISUAL saja yang muat di kotak prompt generator video.
 *
 * Kenapa perlu: prompt mentah dari storyboard berisi narasi, instruksi audio, blok MASTER CONTINUITY LOCK
 * (ulang di tiap adegan), negative prompt, dan catatan editing. Panjangnya 4000+ karakter. Kotak prompt
 * generator video (Dreamina dll.) hanya menerima ±1000–2500 karakter dan tidak membaca narasi/audio.
 * Versi lama memotong teks secara buta di karakter ke-3000 sehingga bagian penting hilang/terpotong.
 */

/* ---------- batas panjang prompt per provider (konservatif) ---------- */
export const PROMPT_LIMITS = {
  dreamina: 1400, kling: 1800, hailuo: 1800, pixverse: 1800, vidu: 1400,
  runway: 900, leonardo: 1400, firefly: 900, vids: 1400, default: 1200,
};
export const limitFor = name => PROMPT_LIMITS[name] || PROMPT_LIMITS.default;

/* ---------- util ---------- */
const clean = s => String(s || '').replace(/\r/g, '').replace(/```[a-z]*/gi, '').replace(/ /g, ' ');
const oneLine = s => String(s || '').replace(/\s+/g, ' ').trim();
const LABEL_RE = /^\s*([A-ZÀ-Ý][A-ZÀ-Ý0-9 \/&()\-—–.]{2,70}?)\s*:\s*(.*)$/;

/** Perkiraan sederhana: pecah teks jadi kalimat. */
function sentences(t) { return (String(t).match(/[^.!?\n]+[.!?]?/g) || []).map(s => s.trim()).filter(Boolean); }

/** Potong di batas kalimat, bukan di tengah kata. */
export function cutAtSentence(t, max) {
  t = oneLine(t);
  if (t.length <= max) return t;
  let out = '';
  for (const s of sentences(t)) {
    if ((out + ' ' + s).trim().length > max) break;
    out = (out + ' ' + s).trim();
  }
  if (out.length >= max * 0.4) return out;
  const hard = t.slice(0, max);
  return hard.replace(/\s+\S*$/, '').trim();
}

/* ---------- baca storyboard ---------- */

/**
 * Pecah isi satu prompt adegan menjadi bagian-bagian berlabel.
 * Return { sections:[{label,text}], lock:{KARAKTER,KOSTUM,...}, negative, preface }
 */
export function parseSceneBody(body) {
  const lines = clean(body).split('\n');
  const sections = [], lock = {};
  let negative = '', preface = [], cur = null, inLock = false, inNeg = false, stop = false;
  const push = () => { if (cur && !inLock && !inNeg) sections.push({ label: cur.label, text: oneLine(cur.buf.join(' ')) }); };
  for (const raw of lines) {
    const line = raw.trim();
    if (stop) continue;
    if (/^transisi akhir\s*:/i.test(line)) { push(); cur = null; stop = true; continue; }
    if (/^(?:pada\s+)?(?:panduan editing|prompt cover|prompt full)/i.test(line)) { push(); cur = null; stop = true; continue; }
    const m = LABEL_RE.exec(line);
    if (m && !/^(?:HTTP|HTTPS)$/i.test(m[1])) {
      const label = m[1].trim().replace(/\s+/g, ' ');
      if (/^MASTER CONTINUITY LOCK/i.test(label)) { push(); cur = null; inLock = true; inNeg = false; continue; }
      if (/^NEGATIVE PROMPT/i.test(label)) { push(); cur = null; inLock = false; inNeg = true; negative = m[2] || ''; continue; }
      if (inNeg) { negative += ' ' + line; continue; }
      if (inLock) { cur = { label, buf: [m[2] || ''] }; lock[label] = (lock[label] ? lock[label] + ' ' : '') + (m[2] || ''); cur.lockKey = label; continue; }
      push(); cur = { label, buf: [m[2] || ''] };
      continue;
    }
    if (!line) continue;
    if (inNeg) { negative += ' ' + line; continue; }
    if (inLock) { if (cur?.lockKey) lock[cur.lockKey] += ' ' + line; continue; }
    if (cur) cur.buf.push(line); else preface.push(line);
  }
  push();
  return { sections, lock, negative: oneLine(negative), preface: oneLine(preface.join(' ')) };
}

/**
 * Baca teks storyboard (hasil AI) menjadi adegan.
 * Mendukung: blok berpagar ```, blok tanpa pagar (hasil salin dari chat), dan label "Prompt Dreamina:".
 * Return [{ n, title, narration, body }]
 */
export function parseStoryboard(board) {
  const text = clean(board);
  const starts = [...text.matchAll(/^\s*(?:\*+\s*)?PROMPT\s+ADEGAN\s*(\d+)\b[^\n]*/gim)];
  const out = [];
  for (let i = 0; i < starts.length; i++) {
    const s = starts[i];
    const from = s.index + s[0].length;
    let to = i + 1 < starts.length ? starts[i + 1].index : text.length;
    const tail = text.slice(from, to);
    const endRel = tail.search(/^\s*(?:\*+\s*)?(?:PROMPT\s+(?:COVER|FULL)|PANDUAN\s+EDITING|#{2,}\s)/im);
    let block = endRel >= 0 ? tail.slice(0, endRel) : tail;
    const header = s[0].replace(/^\s*\**\s*PROMPT\s+ADEGAN\s*\d+\s*[:—–-]*\s*/i, '').replace(/\*+/g, '').trim();
    const nar = /^\s*Narasi\s*:\s*\n?\s*["“]?([\s\S]*?)["”]?\s*\n\s*(?:Prompt\b|\S+\s*:)/im.exec(block);
    // isi prompt: setelah penanda "Prompt <engine>:" jika ada
    let body = block;
    const mk = /^\s*Prompt\s+[A-Za-z]+\s*:\s*$/im.exec(block);
    if (mk) body = block.slice(mk.index + mk[0].length);
    else body = block.replace(/^\s*(?:Durasi|Narasi)\s*:[^\n]*(?:\n(?!\s*\n)[^\n]*)?/gim, '');
    body = body.replace(/^\s*text\s*$/im, '').trim();
    if (body.length < 30) continue;
    out.push({ n: Number(s[1]), title: header, narration: oneLine(nar?.[1] || ''), body });
  }
  return out;
}

/* ---------- padatkan jadi prompt visual ---------- */

const NO_TEXT = 'Tanpa teks, subtitle, watermark, logo.';
const DROP_LABELS = /^(AUDIO|NARASI|AKHIR ADEGAN|KONTINUITAS VISUAL|SUARA|MUSIK|TEKS|SUBTITLE|CATATAN)/i;
const LABEL_EN = {
  'ADEGAN': 'Scene', 'OPENING VISUAL': 'Opening', 'AKSI': 'Action', 'GERAKAN KAMERA': 'Camera', 'KOMPOSISI': 'Composition',
  'LATAR': 'Setting', 'PENCAHAYAAN': 'Lighting', 'KARAKTER': 'Character', 'KOSTUM': 'Costume', 'KERIS': 'Keris',
  'KONTINUITAS KARAKTER': 'Continuity',
};

/**
 * Susun prompt visual-saja dari satu adegan.
 * @returns {{prompt:string, parts:object, dropped:string[]}}
 */
export function compactPrompt(scene, { maxChars = 1200, aspect = '9:16', style = '', lockFallback = {}, negativeFallback = '' } = {}) {
  const body = typeof scene === 'string' ? scene : scene.body;
  const parsed = parseSceneBody(body);
  const dropped = [];
  const keep = [];
  for (const s of parsed.sections) {
    if (!s.text) continue;
    if (DROP_LABELS.test(s.label)) { dropped.push(s.label); continue; }
    // kalimat tentang subtitle/editing/narasi bukan instruksi visual untuk generator video
    const txt = sentences(s.text).filter(x => !/subtitle|saat editing|teks penutup|narasi|voice ?over|ditambahkan/i.test(x)).join(' ');
    if (txt) keep.push({ label: s.label, text: txt });
  }
  // prompt bebas (tanpa label): pakai preface apa adanya, tanpa kalimat meta "Buat video ..."
  let free = parsed.preface.replace(/^buat\s+(?:video|sebuah video)[^.]*\.\s*/i, '');
  const lock = Object.keys(parsed.lock).length ? parsed.lock : lockFallback;
  const pick = k => Object.entries(lock).find(([l]) => l.toUpperCase().startsWith(k))?.[1];
  const hasChar = keep.some(s => /^(KARAKTER|KOSTUM)/i.test(s.label));
  const allTxt = free + ' ' + keep.map(s => s.text).join(' ');
  // jangkar tokoh HANYA bila tokohnya tampil utuh; adegan lanskap / detail benda tidak boleh disisipi wajah
  const showsCharacter = /\b(raja|pria|tokoh|sosok|wajah)\b/i.test(allTxt) && !/hanya bagian tangan|macro|tanpa (?:orang|tokoh)/i.test(allTxt);
  const anchorParts = [];
  if (!hasChar && showsCharacter) { const a = pick('KARAKTER'), c = pick('KOSTUM'); if (a) anchorParts.push(oneLine(a)); if (c) anchorParts.push(oneLine(c)); }
  const anchor = anchorParts.join(' ');
  const neg = oneLine(parsed.negative || negativeFallback).split(/\s*,\s*/).filter(Boolean).slice(0, 18).join(', ');

  const lead = `${style || 'Video sinematik realistis'}, format vertikal ${aspect}, satu pengambilan gambar kontinu tanpa potongan.`;
  const rendered = keep.map(s => ({ label: s.label, text: s.text }));
  const fmt = () => {
    const bodyTxt = (free ? [free] : []).concat(rendered.map(s => `${s.label}: ${s.text}`)).join(' ');
    const parts = [bodyTxt];
    if (anchor) parts.push('KONSISTENSI TOKOH: ' + anchor);
    parts.push(lead);
    if (neg) parts.push('HINDARI: ' + neg + '.');
    parts.push(NO_TEXT);
    return parts.filter(Boolean).join('\n');
  };

  let out = fmt();
  // 1) buang daftar hindari bila kepanjangan, 2) potong anchor, 3) pangkas kalimat terakhir bagian terpanjang
  let negCut = neg, anchorCut = anchor;
  const rebuild = () => {
    const bodyTxt = (free ? [free] : []).concat(rendered.map(s => `${s.label}: ${s.text}`)).join(' ');
    return [bodyTxt, anchorCut ? 'KONSISTENSI TOKOH: ' + anchorCut : '', lead, negCut ? 'HINDARI: ' + negCut + '.' : '', NO_TEXT].filter(Boolean).join('\n');
  };
  out = rebuild();
  if (out.length > maxChars && negCut) { negCut = cutAtSentence(negCut, 160).replace(/[,\s]+$/, ''); out = rebuild(); }
  if (out.length > maxChars && negCut) { negCut = ''; out = rebuild(); }
  if (out.length > maxChars && anchorCut) { anchorCut = cutAtSentence(anchorCut, 330); out = rebuild(); }
  let guard = 0;
  while (out.length > maxChars && guard++ < 200) {
    // bagian terpanjang dipangkas satu kalimat; label penting (AKSI/GERAKAN/ADEGAN) dipertahankan minimal 1 kalimat
    const cand = rendered.filter(s => sentences(s.text).length > 1).sort((a, b) => b.text.length - a.text.length)[0];
    if (!cand) break;
    const ss = sentences(cand.text); ss.pop(); cand.text = ss.join(' ');
    out = rebuild();
  }
  if (out.length > maxChars) out = cutAtSentence(out.replace(/\n/g, ' '), maxChars);
  return { prompt: out, parts: { anchor: anchorCut, negative: negCut, dropped }, dropped, lock, negative: parsed.negative };
}

/* ---------- jadwal durasi ---------- */

/** Rencanakan jumlah dan durasi adegan agar total TEPAT mengikuti target. */
export function planDuration(totalSec) {
  const total = Math.max(3, Math.min(600, Number(totalSec) || 10));
  const clip = total <= 30 ? 5 : 8;                // panjang klip yang realistis dibuat generator gratis
  const count = Math.max(1, Math.round(total / clip));
  const each = Math.round((total / count) * 10) / 10;
  return { total, count, each, clip };
}

/** Normalisasi untuk perbandingan teks (dipakai verifikasi prompt di halaman provider). */
export function normKey(t, len = 40) {
  return String(t || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim().slice(0, len).trim();
}

/**
 * Kunci pendek dari AWAL prompt (bagian khas adegan) untuk mencari "gema" prompt di kartu hasil provider.
 * Label "OPENING VISUAL:" dst. dibuang karena tidak ikut tampil di kartu.
 */
export function echoKey(prompt) {
  const first = String(prompt || '').trim().replace(/^[A-Za-zÀ-ÿ ]{2,30}:\s*/, '');
  return normKey(first, 36);
}

/* ---------- penyaring balasan terjemahan ---------- */
const REFUSAL_RE = /i['’]?m having a hard time|i (?:can['’]?t|cannot) (?:help|fulfil|assist|create|generate)|i['’]?m (?:unable|not able) to|can i help you with something else|as an ai\b|saya tidak (?:dapat|bisa) (?:membantu|membuat|memenuhi)|dapat membuat kesalahan|can make mistakes/i;
const CHIP_RE = /(?:continue refining\b|translate another\b|generate [a-z ,]{0,60}?variations?\b|would you like me to\b|let me know if\b|apakah (?:anda|kamu) ingin\b|(?:chatgpt|gemini|claude) (?:adalah ai|dapat membuat|can make))[\s\S]*$/i;

/** Kembalikan teks terjemahan yang bersih, atau null bila tidak layak dikirim ke generator video. */
const UI_LABEL_RE = /^\s*(?:claude merespons|claude responded|claude said|chatgpt said|chatgpt berkata|gemini said|gemini berkata|you said|kamu bilang|anda berkata)\s*[:：]?\s*/i;
/** Buang label UI chat yang ikut terbaca ("Claude merespons:") dan kalimat yang diulang persis. */
export function stripChatLabel(text) {
  let t = String(text || '');
  for (let i = 0; i < 3 && UI_LABEL_RE.test(t); i++) t = t.replace(UI_LABEL_RE, '');
  return t;
}
export function stripChatNoise(text) {
  const t = stripChatLabel(text);
  const parts = t.split(/(?<=[.!?])\s+/), seen = new Set(), out = [];
  for (const p of parts) { const k = p.toLowerCase().replace(/\s+/g, ' ').trim(); if (k.length > 25 && seen.has(k)) continue; seen.add(k); out.push(p); }
  return out.join(' ');
}
export function cleanTranslation(reply) {
  const t = stripChatNoise(String(reply || '').replace(/```[a-z]*/gi, '').replace(/’/g, "'"));
  if (REFUSAL_RE.test(t.slice(0, 250))) return null;
  const en = t.replace(CHIP_RE, '').replace(/\s+/g, ' ').replace(/^["'\s]+|["'\s]+$/g, '').trim();
  return en.length >= 80 && !REFUSAL_RE.test(en) ? en : null;
}
