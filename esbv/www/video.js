/* EFAST Lite — Studio Video: gambar -> storyboard -> video (dimuat setelah app.js)
   Video dirender langsung di browser (Canvas + MediaRecorder): tanpa GPU, tanpa server, tanpa unggah. */
(() => {
'use strict';
const { $, $$, esc, uid, toast, normUrl, friendly, httpErr, S } = window.EF;
const cfg = () => window.EF.cfg;

const MAX_SCENES = 10, MAX_MB = 15;
const MOTIONS = {
  zoom_in: 'Zoom masuk', zoom_out: 'Zoom keluar', geser_kanan: 'Geser ke kanan',
  geser_kiri: 'Geser ke kiri', geser_atas: 'Geser ke atas', diam: 'Diam',
};
const MOTION_CYCLE = ['zoom_in', 'geser_kanan', 'zoom_out', 'geser_kiri', 'zoom_in', 'geser_atas'];
// z = skala (1 = pas menutup bingkai), f = posisi geser 0..1 (0.5 = tengah)
const MOTION_DEF = {
  zoom_in: { z: [1, 1.22], fx: [.5, .5], fy: [.5, .5] },
  zoom_out: { z: [1.22, 1], fx: [.5, .5], fy: [.5, .5] },
  geser_kanan: { z: [1.18, 1.18], fx: [.1, .9], fy: [.5, .5] },
  geser_kiri: { z: [1.18, 1.18], fx: [.9, .1], fy: [.5, .5] },
  geser_atas: { z: [1.18, 1.18], fx: [.5, .5], fy: [.9, .1] },
  diam: { z: [1, 1], fx: [.5, .5], fy: [.5, .5] },
};

/* ---------- State (tetap ada saat pindah menu; gambar tidak disimpan ke localStorage) ---------- */
const V = window.EF.V = {
  items: [], brief: '', lang: 'Indonesia', ratio: '16:9', res: 480, fps: 24, captions: true, defDur: 4,
  model: '', vis: {}, geminiNote: '',
  gen: { running: false, text: '', ac: null, stopped: false },
  mode: 'ai', aiModel: cfg().geminiVideoModel || 'gemini-omni-1.2-flash', aiRes: '720p', aiGen: { running: false, text: '', ac: null, stopped: false },
  rec: { running: false, pct: 0, text: '', cancel: false },
  canvas: document.createElement('canvas'), out: null, // out = { url, name, size, mime }
};

const isVision = async name => {
  if (name in V.vis) return V.vis[name];
  let v = /llava|moondream|vl\b|vision|minicpm-v|gemma3/i.test(name);
  try {
    const r = await fetch(normUrl(cfg().ollamaUrl, 'http://localhost:11434') + '/api/show', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: name }), signal: AbortSignal.timeout(5000) });
    if (r.ok) {
      const j = await r.json();
      if (Array.isArray(j.capabilities)) v = j.capabilities.includes('vision');
      else v = !!(j.projector_info || (j.details && (j.details.families || []).includes('clip')));
    }
  } catch { /* pakai tebakan dari nama */ }
  return (V.vis[name] = v);
};

/* ---------- Tampilan utama ---------- */
window.EF.renderVideo = function () {
  const sel = (id, opts, cur) => `<select id="${id}">${opts.map(([v, l]) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  $('#view').innerHTML = `<div class="pad"><div class="eyebrow">STUDIO VIDEO</div><h1>Dari gambar jadi storyboard, lalu video</h1>
  <p class="lead">Unggah gambar, biarkan AI menyusun adegan dan teksnya, ubah sesukamu, lalu jadikan <strong>video generatif</strong>. Mode Video AI mengubah gambar menjadi klip bergerak dengan model Gemini Omni; slideshow hanya tersedia sebagai opsi offline.</p>

  <div class="card" id="v-s1"><h2>1. Gambar &amp; ide</h2>
   <div id="v-drop" class="drop"><input id="v-file" type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden>
    <button type="button" class="b p" id="v-pick">＋ Pilih gambar</button> <span class="hint">atau seret gambar ke sini · maks. ${MAX_SCENES} gambar, ${MAX_MB} MB per gambar</span></div>
   <div id="v-thumbs" class="thumbs"></div>
   <label class="f"><span>Ide / alur cerita (opsional, makin jelas makin bagus)</span><textarea id="v-brief" rows="3" maxlength="1500" placeholder="Contoh: Promosi proyek rumah type 36 untuk keluarga muda. Nada hangat, tutup dengan ajakan menghubungi kami.">${esc(V.brief)}</textarea></label>
   <div class="grid3">
    <label class="f"><span>Bahasa teks</span>${sel('v-lang', [['Indonesia', 'Indonesia'], ['English', 'English']], V.lang)}</label>
    <label class="f"><span>Provider AI</span>${sel('v-prov', [['ollama', window.EF.IS_APP ? 'Ollama di komputer (Wi-Fi)' : 'Ollama lokal'], ['gemini', 'Gemini online' + (window.EF.IS_APP ? ' — disarankan di HP' : '')], ['offline', 'Tanpa AI (isi manual)']], cfg().provider)}</label>
    <label class="f" id="v-modelbox"><span>Model untuk membaca gambar</span><select id="v-model"><option>Memeriksa…</option></select></label>
   </div>
   <div id="v-aihint"></div></div>

  <div class="card" id="v-s2" style="margin-top:12px"><h2>2. Storyboard</h2>
   <div class="row"><button class="b p" id="v-gen">✦ Buat storyboard</button><button class="b d" id="v-genstop" hidden>■ Berhenti</button><span id="v-gentxt" class="hint"></span></div>
   <div id="v-scenes" class="scenes"></div></div>

  <div class="card" id="v-s3" style="margin-top:12px"><h2>3. Video</h2>
   <label class="f"><span>Cara membuat video</span>${sel('v-mode', [['ai', 'Video AI · generate klip bergerak + audio dari Gemini Omni'], ['slide', 'Slideshow offline · zoom &amp; geser, tanpa internet']], V.mode)}</label>
   <div id="v-aipanel"></div>
   <div class="grid3">
    <label class="f"><span>Bentuk bingkai</span>${sel('v-ratio', [['16:9', '16:9 · YouTube / layar lebar'], ['9:16', '9:16 · Reels / TikTok / Story'], ['1:1', '1:1 · Feed persegi']], V.ratio)}</label>
    <label class="f"><span>Kualitas</span>${sel('v-res', [[480, '480p · ringan (disarankan)'], [720, '720p · lebih tajam']], V.res)}</label>
    <label class="f"><span>Durasi awal tiap adegan</span>${sel('v-dur', [[3, '3 detik'], [4, '4 detik'], [5, '5 detik'], [6, '6 detik'], [8, '8 detik']], V.defDur)}</label>
   </div>
   <label class="row" style="gap:6px"><input type="checkbox" id="v-cap" ${V.captions ? 'checked' : ''}> Tampilkan teks narasi di video</label>
   <div class="row" id="v-makerow"><button class="b p" id="v-make">▶ Buat slideshow offline</button><button class="b d" id="v-stop" hidden>■ Batalkan</button><button class="b vids" id="v-vids" hidden>🎬 Salin prompt adegan</button><span id="v-total" class="hint"></span></div>
   <div class="bar" id="v-bar" hidden><i></i></div><div class="hint" id="v-rectxt"></div>
   <div id="v-stage" class="stage"></div>
   <div id="v-out"></div>
   <p class="hint">Saat merekam, biarkan tab ini tetap terbuka di depan (browser memperlambat tab yang tersembunyi). Video disimpan dalam format MP4 bila browser mendukung, jika tidak WebM.</p></div></div>`;
  bind(); drawThumbs(); drawScenes(); drawRec(); drawGen(); drawAi(); prepareModels();
};

function bind() {
  const pick = $('#v-pick'), file = $('#v-file'), drop = $('#v-drop');
  pick.onclick = () => file.click();
  file.onchange = e => { addImages([...e.target.files]); e.target.value = ''; };
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => addImages([...e.dataTransfer.files]));
  $('#v-brief').oninput = e => { V.brief = e.target.value; };
  $('#v-lang').onchange = e => { V.lang = e.target.value; };
  $('#v-prov').onchange = e => { cfg().provider = e.target.value; window.EF.saveCfg(); window.EF.renderShell(); prepareModels(); };
  $('#v-model').onchange = e => { V.model = e.target.value; modelHint(); };
  $('#v-ratio').onchange = e => { V.ratio = e.target.value; };
  $('#v-res').onchange = e => { V.res = +e.target.value; };
  $('#v-dur').onchange = e => { V.defDur = +e.target.value; V.items.forEach(it => { it.dur = V.defDur; }); drawScenes(); };
  $('#v-cap').onchange = e => { V.captions = e.target.checked; };
  $('#v-gen').onclick = () => generateAll();
  $('#v-genstop').onclick = () => { V.gen.stopped = true; V.gen.ac && V.gen.ac.abort(); };
  $('#v-mode').onchange = e => { V.mode = e.target.value; drawAi(); drawScenes(); };
  $('#v-make').onclick = makeVideo;
  $('#v-stop').onclick = () => { V.rec.cancel = true; };
}

/* ---------- Gambar ---------- */
function addImages(files) {
  const imgs = files.filter(f => /^image\//.test(f.type) || /\.(png|jpe?g|webp|gif)$/i.test(f.name));
  if (imgs.length !== files.length) toast('Hanya gambar (PNG, JPG, WEBP, GIF) yang bisa dipakai.');
  for (const f of imgs) {
    if (V.items.length >= MAX_SCENES) { toast(`Maksimal ${MAX_SCENES} gambar.`); break; }
    if (f.size > MAX_MB * 1024 * 1024) { toast(`${f.name} melebihi ${MAX_MB} MB.`); continue; }
    V.items.push({ id: uid(), file: f, url: URL.createObjectURL(f), title: '', narration: '', motion: MOTION_CYCLE[V.items.length % MOTION_CYCLE.length], dur: V.defDur, aiPrompt: '', clip: null, clipErr: '' });
  }
  drawThumbs(); drawScenes();
}
function removeItem(id) {
  const i = V.items.findIndex(x => x.id === id); if (i < 0) return;
  URL.revokeObjectURL(V.items[i].url); if (V.items[i].clip) URL.revokeObjectURL(V.items[i].clip.url); V.items.splice(i, 1); drawThumbs(); drawScenes();
}
function moveItem(id, d) {
  const i = V.items.findIndex(x => x.id === id), j = i + d; if (i < 0 || j < 0 || j >= V.items.length) return;
  [V.items[i], V.items[j]] = [V.items[j], V.items[i]]; drawThumbs(); drawScenes();
}
function drawThumbs() {
  const el = $('#v-thumbs'); if (!el) return;
  el.innerHTML = V.items.map((it, i) => `<div class="th"><img src="${it.url}" alt="Gambar ${i + 1}"><span>${i + 1}</span></div>`).join('');
}

/* ---------- AI: pilih model & deteksi kemampuan melihat gambar ---------- */
async function prepareModels() {
  const box = $('#v-modelbox'), sel = $('#v-model'), hint = $('#v-aihint'); if (!sel) return;
  const p = cfg().provider;
  box.hidden = p !== 'ollama';
  if (p === 'offline') { hint.innerHTML = '<div class="note">Tanpa AI: storyboard diisi kerangka kosong. Tulis judul dan narasi tiap adegan sendiri.</div>'; return; }
  if (p === 'gemini') {
    hint.innerHTML = `<label class="f"><span>API key Google AI Studio (${window.EF.KEYNOTE})</span><input id="v-gkey" type="password" autocomplete="off" spellcheck="false" value="${esc(S.geminiKey)}"></label><p class="hint">Gemini bisa melihat gambar. Gambar dikecilkan lalu dikirim langsung dari browser ke Google.</p>`;
    $('#v-gkey').oninput = e => { S.geminiKey = e.target.value.trim(); }; return;
  }
  hint.innerHTML = '<p class="hint">Memeriksa Ollama…</p>';
  await window.EF.refreshModels();
  if (!$('#v-model')) return;
  const names = S.models.map(m => m.name);
  if (!names.length) {
    sel.innerHTML = '<option value="">(belum ada model)</option>';
    hint.innerHTML = `<div class="note warn"><strong>${S.ollamaState === 'nomodel' ? 'Ollama aktif, tetapi belum ada model.' : 'Ollama belum aktif.'}</strong> Anda tetap bisa membuat video: klik <em>Buat storyboard</em> untuk kerangka kosong lalu isi teks sendiri. Untuk storyboard otomatis, buka <a href="#" data-act="studio-konek">Studio → Koneksi</a> dan unduh <code>moondream</code> (membaca gambar) atau <code>qwen2.5:1.5b</code> (teks saja).${S.ollamaState === 'down' ? ' Jalankan ulang <code>JALANKAN.bat</code> versi terbaru jika Ollama tidak mau menyala.' : ''}</div>`;
    return;
  }
  await Promise.all(names.map(isVision));
  if (!$('#v-model')) return;
  if (!names.includes(V.model)) V.model = names.find(n => V.vis[n]) || (names.includes(cfg().model) ? cfg().model : names[0]);
  sel.innerHTML = names.map(n => `<option value="${esc(n)}" ${n === V.model ? 'selected' : ''}>${esc(n)}${V.vis[n] ? '  (bisa lihat gambar)' : ''}</option>`).join('');
  modelHint();
}
function modelHint() {
  const hint = $('#v-aihint'); if (!hint || cfg().provider !== 'ollama' || !V.model) return;
  hint.innerHTML = V.vis[V.model]
    ? '<p class="hint">Model ini bisa membaca gambar: tiap adegan ditulis berdasarkan isi gambarnya.</p>'
    : `<div class="note warn"><strong>Model ini hanya membaca teks.</strong> Storyboard akan disusun dari ide/alur cerita yang Anda tulis, bukan dari isi gambar. Agar AI benar-benar melihat gambar, unduh <code>moondream</code> (ringan) atau <code>qwen2.5vl:3b</code> di <a href="#" data-act="studio-konek">Studio → Koneksi</a>.</div>`;
}

/* ---------- AI: menulis adegan ---------- */
async function smallB64(file, max = 768) {
  const bmp = await createImageBitmap(file); const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close && bmp.close();
  return c.toDataURL('image/jpeg', 0.85).split(',')[1];
}
function sceneSystem() { return 'Anda penulis storyboard untuk video pendek. Balas HANYA dengan satu objek JSON valid, tanpa penjelasan, tanpa markdown.'; }
function scenePrompt(i, n, prev, seesImage) {
  return `Ide video: ${V.brief.trim() || '(tidak ada; simpulkan dari gambar)'}\nIni adegan ${i + 1} dari ${n}.${i === 0 ? ' Adegan pembuka.' : ''}${i === n - 1 && n > 1 ? ' Adegan penutup.' : ''}${prev ? `\nNarasi adegan sebelumnya: ${prev}` : ''}\n${seesImage ? 'Lihat gambar terlampir dan tulis adegan yang cocok dengan isinya.' : 'Gambar tidak dapat dilihat; tulis adegan berdasarkan ide video saja.'}\nBahasa: ${V.lang}.\nFormat JSON persis: {"judul":"maks 5 kata","narasi":"satu kalimat teks layar, maks 14 kata","gerak":"salah satu dari: zoom_in, zoom_out, geser_kanan, geser_kiri, geser_atas, diam"}`;
}
function parseScene(txt) {
  let j = null;
  try { j = JSON.parse(txt); } catch { const m = String(txt).match(/\{[\s\S]*\}/); if (m) { try { j = JSON.parse(m[0]); } catch { /* abaikan */ } } }
  if (!j || typeof j !== 'object') return null;
  const s = v => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
  return { title: s(j.judul || j.title).slice(0, 60), narration: s(j.narasi || j.narration || j.caption).slice(0, 200), motion: MOTIONS[s(j.gerak || j.motion)] ? s(j.gerak || j.motion) : '' };
}
function timeoutSignal(ac, ms) { const t = setTimeout(() => ac.abort(new Error('timeout')), ms); return () => clearTimeout(t); }

async function askOllama(prompt, b64, ac) {
  const base = normUrl(cfg().ollamaUrl, 'http://localhost:11434');
  const options = { num_ctx: Math.max(cfg().ctx || 2048, 2048), num_predict: 220, temperature: 0.7 };
  if (cfg().numThread > 0) options.num_thread = cfg().numThread;
  const user = { role: 'user', content: prompt, ...(b64 ? { images: [b64] } : {}) };
  const done = timeoutSignal(ac, 300000);
  try {
    const r = await fetch(base + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ac.signal,
      body: JSON.stringify({ model: V.model, stream: false, format: 'json', keep_alive: cfg().keepAlive, options, messages: [{ role: 'system', content: sceneSystem() }, user] }) });
    if (!r.ok) throw await httpErr(r, 'Ollama');
    const j = await r.json(); if (j.error) throw new Error('Ollama: ' + j.error);
    return (j.message && j.message.content) || '';
  } finally { done(); }
}
async function askGemini(prompt, b64, ac) {
  if (!S.geminiKey) throw new Error('Masukkan API key Google AI Studio dulu.');
  const parts = [{ text: prompt }]; if (b64) parts.push({ inlineData: { mimeType: 'image/jpeg', data: b64 } });
  const done = timeoutSignal(ac, 90000);
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg().geminiModel)}:generateContent`, { method: 'POST', signal: ac.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': S.geminiKey },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: sceneSystem() }] }, contents: [{ role: 'user', parts }], generationConfig: { maxOutputTokens: 400, responseMimeType: 'application/json' } }) });
    if (!r.ok) throw await httpErr(r, 'Gemini');
    const j = await r.json(); return (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
  } finally { done(); }
}
async function writeScene(idx, ac) {
  const it = V.items[idx], p = cfg().provider; const prev = idx > 0 ? V.items[idx - 1].narration : '';
  const sees = p === 'gemini' || (p === 'ollama' && V.vis[V.model]);
  const b64 = sees ? await smallB64(it.file, p === 'gemini' ? 1024 : 640) : null;
  const prompt = scenePrompt(idx, V.items.length, prev, sees);
  const txt = p === 'gemini' ? await askGemini(prompt, b64, ac) : await askOllama(prompt, b64, ac);
  const r = parseScene(txt); if (!r || (!r.title && !r.narration)) throw new Error('Jawaban AI tidak terbaca (bukan JSON). Coba lagi atau ganti model.');
  it.title = r.title || it.title; it.narration = r.narration || it.narration; if (r.motion) it.motion = r.motion;
}
const errText = (e, p) => (e && e.message === 'timeout') ? 'Waktu tunggu habis (model terlalu lambat untuk komputer ini; coba model lebih kecil).' : friendly(e, p === 'gemini' ? 'Gemini' : 'Ollama');
async function generateAll() {
  if (V.gen.running) return;
  if (!V.items.length) return toast('Pilih minimal satu gambar dulu.');
  const p = cfg().provider;
  if (p === 'offline' || (p === 'ollama' && !V.model)) {
    V.items.forEach((it, i) => { if (!it.title) it.title = `Adegan ${i + 1}`; });
    drawScenes(); toast('Kerangka storyboard dibuat. Isi narasi tiap adegan sendiri.'); return;
  }
  V.gen = { running: true, text: '', ac: null, stopped: false };
  let fail = 0, consec = 0, lastErr = '';
  for (let i = 0; i < V.items.length && !V.gen.stopped; i++) {
    V.gen.text = `AI menulis adegan ${i + 1} dari ${V.items.length}…${p === 'ollama' ? ' (di komputer lambat bisa 1–3 menit per adegan)' : ''}`; drawGen();
    const ac = new AbortController(); V.gen.ac = ac;
    try { await writeScene(i, ac); consec = 0; drawScenes(); }
    catch (e) {
      if (V.gen.stopped) break;
      fail++; consec++; lastErr = errText(e, p);
      if (!V.items[i].title) V.items[i].title = `Adegan ${i + 1}`;
      if (consec >= 2) break; // dua gagal beruntun: kemungkinan koneksi/model bermasalah
    }
  }
  const stopped = V.gen.stopped; V.gen = { running: false, text: '', ac: null, stopped: false }; drawGen(); drawScenes();
  V.items.forEach((it, i) => { if (!it.title) it.title = `Adegan ${i + 1}`; });
  toast(stopped ? 'Dihentikan.' : fail ? `Ada ${fail} adegan gagal: ${lastErr} Isi manual atau klik "Tulis ulang".` : 'Storyboard siap. Silakan sunting lalu buat video.');
  drawScenes();
}
async function regenOne(id) {
  if (V.gen.running) return; const idx = V.items.findIndex(x => x.id === id); if (idx < 0) return;
  const p = cfg().provider; if (p === 'offline' || (p === 'ollama' && !V.model)) return toast('Pilih provider AI yang aktif dulu.');
  const ac = new AbortController(); V.gen = { running: true, text: `AI menulis ulang adegan ${idx + 1}…`, ac, stopped: false }; drawGen();
  try { await writeScene(idx, ac); toast('Adegan diperbarui.'); }
  catch (e) { toast(V.gen.stopped ? 'Dihentikan.' : errText(e, p)); }
  finally { V.gen = { running: false, text: '', ac: null, stopped: false }; drawGen(); drawScenes(); }
}
function drawGen() {
  const g = $('#v-gen'); if (!g) return;
  g.disabled = V.gen.running; $('#v-genstop').hidden = !V.gen.running; $('#v-gentxt').textContent = V.gen.text;
}

/* ---------- Daftar adegan (storyboard) ---------- */
function drawScenes() {
  const el = $('#v-scenes'); if (!el) return;
  const tot = V.items.reduce((a, b) => a + (+b.dur || 0), 0);
  const vb = $('#v-vids'); if (vb) { vb.hidden = !V.items.length; vb.onclick = () => window.EF.copy(V.items.map((x, i) => `Adegan ${i + 1}${x.title ? ' — ' + x.title : ''} (${Math.min(15, Math.max(3, +x.dur || 5))} detik)\n${(x.narration || '').trim()}${x.aiPrompt ? '\nGerak: ' + x.aiPrompt : ''}`).join('\n\n')); }
  const t = $('#v-total'); if (t) t.textContent = V.items.length ? `${V.items.length} adegan · total ± ${tot} detik` : '';
  if (!V.items.length) { el.innerHTML = '<p class="hint">Belum ada gambar. Tambahkan gambar di langkah 1; tiap gambar menjadi satu adegan.</p>'; return; }
  el.innerHTML = V.items.map((it, i) => `<article class="scene" data-id="${it.id}">
    <img src="${it.url}" alt="Adegan ${i + 1}">
    <div class="sc-body">
      <div class="row between" style="margin:0"><strong>Adegan ${i + 1}</strong>
       <span class="sc-act"><button class="b" data-sc="up" title="Naikkan" ${i === 0 ? 'disabled' : ''}>↑</button><button class="b" data-sc="down" title="Turunkan" ${i === V.items.length - 1 ? 'disabled' : ''}>↓</button><button class="b" data-sc="regen" title="Tulis ulang dengan AI">✦ Tulis ulang</button><button class="b d" data-sc="del" title="Hapus adegan">Hapus</button></span></div>
      <label class="f"><span>Judul</span><input type="text" maxlength="60" data-f="title" value="${esc(it.title)}"></label>
      <label class="f"><span>Narasi / teks layar</span><textarea rows="2" maxlength="200" data-f="narration">${esc(it.narration)}</textarea></label>
      <div class="two"><label class="f"><span>Gerakan kamera</span><select data-f="motion">${Object.entries(MOTIONS).map(([k, l]) => `<option value="${k}" ${it.motion === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="f"><span>Durasi klip AI (3–15 detik)</span><input type="number" min="3" max="15" step="1" data-f="dur" value="${Math.min(15, Math.max(3, it.dur))}"></label></div>
      ${V.mode === 'ai' ? `<label class="f"><span>Arahan gerak untuk video AI (opsional, kosong = otomatis dari gerakan kamera &amp; narasi)</span><textarea rows="2" maxlength="400" data-f="aiPrompt" placeholder="Contoh: kamera maju pelan, orang di foto tersenyum dan melambai, daun bergoyang tertiup angin">${esc(it.aiPrompt)}</textarea></label>
      <div class="clip">${it.clip ? `<video src="${it.clip.url}" controls playsinline preload="metadata"></video><div class="row" style="margin:4px 0 0"><a class="b" href="${it.clip.url}" download="adegan-${i + 1}.mp4" style="text-decoration:none">⬇ Unduh klip</a><button class="b" data-sc="clip">↻ Buat ulang klip</button><span class="hint">${(it.clip.size / 1048576).toFixed(1)} MB</span></div>` : `<div class="row" style="margin:4px 0 0"><button class="b p" data-sc="clip">✦ Buat klip AI adegan ini</button></div>${it.clipErr ? `<div class="err" style="margin:6px 0 0">${esc(it.clipErr)}</div>` : ''}`}</div>` : ''}
    </div></article>`).join('');
  $$('.scene', el).forEach(card => {
    const id = card.dataset.id;
    $$('[data-f]', card).forEach(inp => {
      const upd = () => { const it = V.items.find(x => x.id === id); if (!it) return; const f = inp.dataset.f; it[f] = f === 'dur' ? Math.min(15, Math.max(3, +inp.value || V.defDur)) : inp.value; if (f === 'dur') { const tt = $('#v-total'); if (tt) tt.textContent = `${V.items.length} adegan · total ± ${V.items.reduce((a, b) => a + b.dur, 0)} detik`; } };
      inp.oninput = upd; inp.onchange = upd;
    });
    $$('[data-sc]', card).forEach(b => { b.onclick = () => ({ up: () => moveItem(id, -1), down: () => moveItem(id, 1), del: () => removeItem(id), regen: () => regenOne(id), clip: () => generateClips(id) })[b.dataset.sc](); });
  });
}

/* ---------- Render video ---------- */
function dims(ratio = V.ratio) {
  const [a, b] = ratio.split(':').map(Number); let w, h;
  if (a >= b) { h = V.res; w = Math.round(V.res * a / b); } else { w = V.res; h = Math.round(V.res * b / a); }
  return [w - (w % 2), h - (h % 2)];
}
function pickMime() {
  if (typeof MediaRecorder === 'undefined') return '';
  return ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m)) || '';
}
const ease = t => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

function drawCover(ctx, bmp, W, H, motion, p) {
  const m = MOTION_DEF[motion] || MOTION_DEF.zoom_in, e = ease(Math.min(1, Math.max(0, p)));
  const base = Math.max(W / bmp.width, H / bmp.height), z = lerp(m.z[0], m.z[1], e);
  const dw = bmp.width * base * z, dh = bmp.height * base * z;
  const x = -(dw - W) * lerp(m.fx[0], m.fx[1], e), y = -(dh - H) * lerp(m.fy[0], m.fy[1], e);
  ctx.drawImage(bmp, x, y, dw, dh);
}
function wrapText(ctx, text, maxW) {
  const words = text.split(/\s+/), lines = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur); return lines;
}
function drawCaption(ctx, text, W, H, alpha) {
  if (!text || alpha <= 0) return;
  const fs = Math.round(Math.min(W, H) * 0.05); ctx.font = `600 ${fs}px "Segoe UI", system-ui, Arial, sans-serif`;
  const lines = wrapText(ctx, text, W * 0.84).slice(0, 4), lh = Math.round(fs * 1.3), pad = Math.round(fs * 0.6);
  const bw = Math.min(W * 0.92, Math.max(...lines.map(l => ctx.measureText(l).width)) + pad * 2), bh = lines.length * lh + pad;
  const by = H - bh - H * (H > W ? 0.14 : 0.07);
  ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = 'rgba(0,0,0,.58)'; ctx.fillRect((W - bw) / 2, by, bw, bh);
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  lines.forEach((l, i) => ctx.fillText(l, W / 2, by + pad / 2 + lh * i + lh / 2)); ctx.restore();
}

async function loadBitmaps(W, H) {
  const long = Math.round(Math.max(W, H) * 1.3), out = [];
  for (const it of V.items) {
    let bmp;
    try {
      const probe = await createImageBitmap(it.file); const k = Math.min(1, long / Math.max(probe.width, probe.height));
      if (k < 1) { const rw = Math.round(probe.width * k), rh = Math.round(probe.height * k); probe.close && probe.close(); bmp = await createImageBitmap(it.file, { resizeWidth: rw, resizeHeight: rh, resizeQuality: 'high' }); } else bmp = probe;
    } catch { throw new Error(`Gambar "${it.file.name}" tidak dapat dibaca browser.`); }
    out.push(bmp);
  }
  return out;
}

async function makeVideo() {
  if (V.rec.running) return;
  if (!V.items.length) return toast('Pilih minimal satu gambar dulu.');
  if (!('MediaRecorder' in window) || !HTMLCanvasElement.prototype.captureStream) return toast('Browser ini belum mendukung perekaman video. Pakai Chrome, Edge, atau Firefox terbaru.');
  const mime = pickMime(); if (!mime) return toast('Browser tidak punya format video yang didukung.');
  if (V.out) { URL.revokeObjectURL(V.out.url); V.out = null; }
  V.rec = { running: true, pct: 0, text: 'Menyiapkan gambar…', cancel: false }; drawRec();
  const [W, H] = dims(), fps = V.fps, canvas = V.canvas; canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: false });
  let bitmaps = [];
  try {
    bitmaps = await loadBitmaps(W, H);
    const items = V.items.map(it => ({ motion: it.motion, dur: Math.min(15, Math.max(2, +it.dur || V.defDur)), text: V.captions ? it.narration.trim() : '' }));
    let acc = 0; const starts = items.map(it => { const s = acc; acc += it.dur; return s; }); const T = acc;
    const draw = t => {
      let i = items.length - 1; while (i > 0 && t < starts[i]) i--;
      const it = items[i], local = Math.max(0, t - starts[i]), TR = Math.min(0.7, it.dur * 0.3);
      ctx.globalAlpha = 1; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
      if (i > 0 && local < TR) { drawCover(ctx, bitmaps[i - 1], W, H, items[i - 1].motion, 1); ctx.globalAlpha = ease(local / TR); }
      drawCover(ctx, bitmaps[i], W, H, it.motion, local / it.dur); ctx.globalAlpha = 1;
      if (it.text) drawCaption(ctx, it.text, W, H, Math.min(1, local / 0.4, (it.dur - local) / 0.3));
      const fade = Math.min(1, t / 0.5, (T - t) / 0.5); if (fade < 1) { ctx.fillStyle = `rgba(0,0,0,${1 - Math.max(0, fade)})`; ctx.fillRect(0, 0, W, H); }
      return i;
    };
    draw(0);
    const stream = canvas.captureStream(fps), chunks = [];
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: Math.round(W * H * fps * 0.1) });
    rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    const stopped = new Promise(res => { rec.onstop = res; });
    rec.start(500); drawRec(); const t0 = performance.now();
    await new Promise(resolve => {
      const tick = () => {
        const t = (performance.now() - t0) / 1000;
        if (V.rec.cancel || t >= T) { resolve(); return; }
        const i = draw(t); V.rec.pct = Math.round(t / T * 100); V.rec.text = `Merekam adegan ${i + 1} dari ${items.length} · ${Math.round(t)}/${T} detik`; drawRec();
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    if (!V.rec.cancel) { draw(T - 0.02); await new Promise(r => setTimeout(r, 250)); }
    if (rec.state !== 'inactive') rec.stop(); await stopped; stream.getTracks().forEach(t => t.stop());
    if (V.rec.cancel) { V.rec = { running: false, pct: 0, text: 'Dibatalkan.', cancel: false }; }
    else {
      const blob = new Blob(chunks, { type: mime.split(';')[0] }); if (!blob.size) throw new Error('Hasil rekaman kosong. Coba kualitas 480p atau tutup tab berat lain.');
      const ext = /mp4/.test(mime) ? 'mp4' : 'webm';
      V.out = { url: URL.createObjectURL(blob), name: `efast-video.${ext}`, size: blob.size, ext, w: W, h: H, T };
      V.rec = { running: false, pct: 100, text: 'Selesai.', cancel: false };
    }
  } catch (e) { V.rec = { running: false, pct: 0, text: '', cancel: false }; toast(e.message || 'Gagal membuat video.'); }
  finally { bitmaps.forEach(b => b.close && b.close()); drawRec(); }
}
function drawRec() {
  const bar = $('#v-bar'); if (!bar) return;
  const r = V.rec; $('#v-make').disabled = r.running; $('#v-stop').hidden = !r.running;
  bar.hidden = !r.running; $('#v-bar i').style.width = r.pct + '%'; $('#v-rectxt').textContent = r.text;
  const stage = $('#v-stage'), out = $('#v-out');
  if (r.running) { if (V.canvas.parentElement !== stage) { stage.innerHTML = ''; stage.appendChild(V.canvas); } out.innerHTML = ''; return; }
  stage.innerHTML = '';
  out.innerHTML = V.out ? `<div class="card" style="margin-top:10px"><video src="${V.out.url}" controls playsinline style="width:100%;max-height:70vh;background:#000;border-radius:8px"></video>
    <div class="row" style="margin:8px 0 0"><a class="b p" href="${V.out.url}" download="${V.out.name}" style="text-decoration:none">⬇ Unduh ${V.out.ext.toUpperCase()}</a><span class="hint">${V.out.w}×${V.out.h} · ${V.out.T} detik · ${(V.out.size / 1048576).toFixed(1)} MB</span></div>
    ${V.out.ext === 'webm' ? '<p class="hint">Format WebM bisa diputar di browser dan banyak aplikasi; untuk MP4 pakai Chrome/Edge terbaru atau ubah dengan konverter gratis.</p>' : ''}</div>` : '';
}
/* ---------- Video AI opsional (Gemini Omni Flash lewat Interactions API) ---------- */
const CAM = {
  zoom_in: 'slow cinematic push-in toward the subject', zoom_out: 'slow cinematic pull-back revealing more of the scene',
  geser_kanan: 'smooth camera pan to the right', geser_kiri: 'smooth camera pan to the left',
  geser_atas: 'gentle upward camera tilt', diam: 'locked-off static camera with subtle natural motion inside the scene',
};
const aiRatio = () => (V.ratio === '9:16' ? '9:16' : '16:9'); // Omni hanya mendukung 16:9 dan 9:16
function aiPromptFor(it) {
  const body = it.aiPrompt.trim() || `${CAM[it.motion] || CAM.zoom_in}. Subtle natural motion (wind, light, people or objects moving naturally).${it.title || it.narration ? ` Scene: ${[it.title, it.narration].filter(Boolean).join(' - ')}.` : ''}${V.brief.trim() ? ` Overall story: ${V.brief.trim().slice(0, 300)}` : ''}`;
  return `<FIRST_FRAME> Single continuous shot, no scene cuts. ${body} Keep the subject, composition and colors of the image. No text overlays, no subtitles. No dialogue. Soft natural ambient sound only.`;
}
async function fetchVideoUri(uri, ac) {
  const fileMatch = String(uri).match(/\/files\/([^/:?]+)/);
  for (let i = 0; i < 36; i++) {
    if (fileMatch) {
      const meta = await fetch(`https://generativelanguage.googleapis.com/v1beta/files/${encodeURIComponent(fileMatch[1])}`, { headers: { 'x-goog-api-key': S.geminiKey }, signal: ac.signal });
      if (meta.ok) {
        const info = await meta.json(); const state = String(info.state || '').toUpperCase();
        if (state === 'FAILED') throw new Error('Google gagal menyiapkan berkas video. Coba gambar atau prompt lain.');
        if (state === 'ACTIVE') {
          const r = await fetch(uri, { headers: { 'x-goog-api-key': S.geminiKey }, signal: ac.signal });
          if (r.ok) return r.blob();
        }
      } else if (meta.status !== 404) throw await httpErr(meta, 'Gemini');
    } else {
      const r = await fetch(uri, { headers: { 'x-goog-api-key': S.geminiKey }, signal: ac.signal });
      if (r.ok) return r.blob();
      if (r.status !== 404 && r.status !== 400 && r.status !== 409) throw await httpErr(r, 'Gemini');
    }
    await new Promise(res => setTimeout(res, 5000));
  }
  throw new Error('Video belum siap diunduh dari Google setelah 3 menit. Coba lagi.');
}
async function waitInteraction(interaction, ac) {
  let current = interaction;
  const status = () => String(current && current.status || '').toLowerCase();
  if (!current || !current.id || !status() || ['completed', 'failed', 'cancelled'].includes(status())) return current;
  for (let i = 0; i < 96; i++) {
    if (['failed', 'cancelled'].includes(status())) throw new Error('Gemini menghentikan proses pembuatan video. Coba prompt atau gambar lain.');
    await new Promise((resolve, reject) => {
      const t = setTimeout(resolve, 5000);
      ac.signal.addEventListener('abort', () => { clearTimeout(t); reject(ac.signal.reason || new DOMException('Dibatalkan.', 'AbortError')); }, { once: true });
    });
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/interactions/${encodeURIComponent(current.id)}`, { headers: { 'x-goog-api-key': S.geminiKey }, signal: ac.signal });
    if (!r.ok) throw await httpErr(r, 'Gemini');
    current = await r.json();
    if (['completed', 'failed', 'cancelled'].includes(status())) break;
  }
  if (!['completed'].includes(status())) throw new Error('Gemini belum menyelesaikan render setelah 8 menit. Coba lagi.');
  return current;
}
async function makeClip(it, ac) {
  const b64 = await smallB64(it.file, 1280);
  const duration = `${Math.min(15, Math.max(3, Math.round(+it.dur || 8)))}s`;
  const body = { model: V.aiModel.trim() || 'gemini-omni-1.2-flash', input: [{ type: 'image', data: b64, mime_type: 'image/jpeg' }, { type: 'text', text: aiPromptFor(it) }], response_format: { type: 'video', aspect_ratio: aiRatio(), resolution: V.aiRes, duration, delivery: 'uri' }, generation_config: { video_config: { task: 'image_to_video' } } };
  const done = timeoutSignal(ac, 480000);
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', { method: 'POST', signal: ac.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': S.geminiKey }, body: JSON.stringify(body) });
    if (!r.ok) {
      if (r.status === 401 || r.status === 403) throw new Error('Gemini menolak permintaan: API key salah, atau model video ini butuh akun dengan penagihan (billing) aktif di Google AI Studio.');
      throw await httpErr(r, 'Gemini');
    }
    const j = await waitInteraction(await r.json(), ac);
    const step = (j.steps || []).filter(s => s.type === 'model_output').pop();
    const v = (step && (step.content || []).find(c => c.type === 'video')) || j.output_video;
    if (!v || (!v.data && !v.uri)) throw new Error('Gemini tidak mengembalikan video (kemungkinan ditolak filter keamanan, mis. foto orang tertentu). Ganti gambar atau arahan gerak.');
    const blob = v.data ? await (await fetch(`data:${v.mime_type || 'video/mp4'};base64,${v.data}`)).blob() : await fetchVideoUri(v.uri, ac);
    if (it.clip) URL.revokeObjectURL(it.clip.url);
    it.clip = { url: URL.createObjectURL(blob), size: blob.size }; it.clipErr = '';
  } finally { done(); }
}
async function generateClips(onlyId) {
  if (V.aiGen.running) return;
  if (!S.geminiKey) { toast('Masukkan API key Google AI Studio dulu.'); const k = $('#v-gkey2'); if (k) k.focus(); return; }
  const targets = onlyId ? V.items.filter(x => x.id === onlyId) : V.items.filter(x => !x.clip);
  if (!targets.length) return toast(V.items.length ? 'Semua adegan sudah punya klip. Pakai "Buat ulang klip" untuk mengulang satu adegan.' : 'Pilih minimal satu gambar dulu.');
  if (!onlyId && !confirm(`Akan membuat ${targets.length} klip video AI lewat Gemini API (${V.aiModel}).\n\nIni memakai kuota API Anda dan bisa dikenai biaya di akun Google. Lanjutkan?`)) return;
  V.aiGen = { running: true, text: '', ac: null, stopped: false };
  let ok = 0, fail = 0, consec = 0, lastErr = '';
  for (const it of targets) {
    if (V.aiGen.stopped) break;
    const n = V.items.indexOf(it) + 1; V.aiGen.text = `AI membuat klip adegan ${n}… (biasanya 1–6 menit per klip, jangan tutup tab)`; drawAi();
    const ac = new AbortController(); V.aiGen.ac = ac;
    try { await makeClip(it, ac); ok++; consec = 0; }
    catch (e) {
      if (V.aiGen.stopped) break;
      fail++; consec++; lastErr = (e && e.message === 'timeout') ? 'Waktu tunggu habis (8 menit).' : friendly(e, 'Gemini'); it.clipErr = lastErr;
      if (consec >= 2) break;
    }
    drawScenes();
  }
  const stopped = V.aiGen.stopped; V.aiGen = { running: false, text: '', ac: null, stopped: false }; drawAi(); drawScenes();
  toast(stopped ? 'Dihentikan.' : fail ? `${ok} klip jadi, ${fail} gagal: ${lastErr}` : `${ok} klip siap. Klik "Gabungkan jadi satu video".`);
}
function drawAi() {
  const el = $('#v-aipanel'), mk = $('#v-makerow'); if (!el) return;
  const ai = V.mode === 'ai'; mk.hidden = ai; if (!ai) { el.innerHTML = ''; return; }
  const g = V.aiGen, have = V.items.filter(x => x.clip).length;
  if (!$('#v-aigo')) {
    el.innerHTML = `<div class="note warn"><strong>Video AI memakai Gemini API milik Anda.</strong> Tiap klip dibuat di server Google dari gambar adegan (gambar dikirim ke Google), memakai kuota dan <em>kemungkinan berbayar</em>; cek <a href="https://ai.google.dev/gemini-api/docs/pricing" target="_blank" rel="noopener noreferrer">halaman harga</a>. Hasilnya klip bersuara dengan watermark SynthID. Foto orang tertentu bisa ditolak filter keamanan. Bingkai 1:1 tidak didukung (dipakai 16:9).</div>
    <div class="grid3"><label class="f"><span>API key Google AI Studio (${window.EF.KEYNOTE})</span><input id="v-gkey2" type="password" autocomplete="off" spellcheck="false" value="${esc(S.geminiKey)}"></label>
    <label class="f"><span>Model video</span><input id="v-aimodel" type="text" value="${esc(V.aiModel)}"></label>
    <label class="f"><span>Resolusi klip</span><select id="v-aires"><option value="360p">360p · cepat &amp; hemat</option><option value="720p">720p · standar</option></select></label></div>
    <div class="row"><button class="b p" id="v-aigo"></button><button class="b d" id="v-aistop" hidden>■ Berhenti</button><button class="b p" id="v-aistitch"></button><span id="v-aitxt" class="hint"></span></div>`;
    $('#v-gkey2').oninput = e => { S.geminiKey = e.target.value.trim(); };
    $('#v-aimodel').onchange = e => { V.aiModel = e.target.value.trim() || 'gemini-omni-1.2-flash'; cfg().geminiVideoModel = V.aiModel; window.EF.saveCfg(); };
    $('#v-aires').value = V.aiRes; $('#v-aires').onchange = e => { V.aiRes = e.target.value; };
    $('#v-aigo').onclick = () => generateClips();
    $('#v-aistop').onclick = () => { V.aiGen.stopped = true; V.aiGen.ac && V.aiGen.ac.abort(); };
    $('#v-aistitch').onclick = stitchClips;
  }
  $('#v-aigo').textContent = `✦ Buat klip AI${V.items.length ? ` (${V.items.length - have} adegan)` : ''}`;
  $('#v-aigo').disabled = g.running || (V.items.length > 0 && have === V.items.length);
  $('#v-aistop').hidden = !g.running; $('#v-aistitch').textContent = `▶ Gabungkan ${have} klip jadi satu video`;
  $('#v-aistitch').disabled = g.running || V.rec.running || !have; $('#v-aitxt').textContent = g.text;
}

async function stitchClips() {
  if (V.rec.running) return;
  const list = V.items.filter(it => it.clip);
  if (!list.length) return toast('Belum ada klip AI. Buat klip dulu.');
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return toast('Browser ini belum mendukung perekaman video. Pakai Chrome, Edge, atau Firefox terbaru.');
  const mime = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m));
  if (!mime) return toast('Browser tidak punya format video yang didukung.');
  if (V.out) { URL.revokeObjectURL(V.out.url); V.out = null; }
  V.rec = { running: true, pct: 0, text: 'Menyiapkan penggabungan…', cancel: false }; drawRec(); drawAi();
  const [W, H] = dims(aiRatio()), fps = V.fps, canvas = V.canvas; canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: false });
  let actx = null, dest = null;
  try { const AC = window.AudioContext || window.webkitAudioContext; actx = new AC(); await actx.resume(); dest = actx.createMediaStreamDestination(); } catch { actx = null; dest = null; }
  const stream = canvas.captureStream(fps); if (dest) dest.stream.getAudioTracks().forEach(t => stream.addTrack(t));
  const chunks = [], rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: Math.round(W * H * fps * 0.12) });
  rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  const stopped = new Promise(res => { rec.onstop = res; });
  let total = 0;
  try {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); rec.start(500);
    for (let k = 0; k < list.length && !V.rec.cancel; k++) {
      const it = list[k], v = document.createElement('video'); v.playsInline = true; v.preload = 'auto'; v.src = it.clip.url;
      await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('Klip adegan tidak dapat diputar browser.')); });
      if (actx && dest) { try { actx.createMediaElementSource(v).connect(dest); } catch { /* tanpa suara */ } }
      const dur = v.duration || 1; total += dur; await v.play();
      await new Promise(res => {
        let fin = false; const end = () => { if (!fin) { fin = true; res(); } };
        v.onended = end;
        const tick = () => {
          if (fin) return; if (V.rec.cancel || v.ended) return end();
          ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
          if (v.videoWidth) { const sc = Math.max(W / v.videoWidth, H / v.videoHeight), dw = v.videoWidth * sc, dh = v.videoHeight * sc; ctx.drawImage(v, (W - dw) / 2, (H - dh) / 2, dw, dh); }
          if (V.captions && it.narration.trim()) drawCaption(ctx, it.narration.trim(), W, H, Math.min(1, v.currentTime / 0.4, Math.max(0, dur - v.currentTime) / 0.3));
          V.rec.pct = Math.round((k + Math.min(1, v.currentTime / dur)) / list.length * 100); V.rec.text = `Menggabungkan klip ${k + 1} dari ${list.length} (diputar real-time)`; drawRec();
          requestAnimationFrame(tick);
        };
        tick();
      });
      v.pause(); v.removeAttribute('src'); v.load();
    }
    if (!V.rec.cancel) await new Promise(r => setTimeout(r, 300));
    if (rec.state !== 'inactive') rec.stop(); await stopped; stream.getTracks().forEach(t => t.stop());
    if (V.rec.cancel) V.rec = { running: false, pct: 0, text: 'Dibatalkan.', cancel: false };
    else {
      const blob = new Blob(chunks, { type: mime.split(';')[0] }); if (!blob.size) throw new Error('Hasil gabungan kosong. Coba lagi.');
      const ext = /mp4/.test(mime) ? 'mp4' : 'webm';
      V.out = { url: URL.createObjectURL(blob), name: `efast-video-ai.${ext}`, size: blob.size, ext, w: W, h: H, T: Math.round(total) };
      V.rec = { running: false, pct: 100, text: 'Selesai.', cancel: false };
    }
  } catch (e) { try { if (rec.state !== 'inactive') rec.stop(); } catch { /* abaikan */ } V.rec = { running: false, pct: 0, text: '', cancel: false }; toast(e.message || 'Gagal menggabungkan klip.'); }
  finally { if (actx) actx.close().catch(() => {}); drawRec(); drawAi(); }
}

})();
