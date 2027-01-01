/* EFAST Lite — Studio & pengaturan (dimuat setelah app.js) */
(() => {
'use strict';
const { $, $$, esc, uid, K, store, PRESETS, toast, normUrl, friendly, httpErr, saveCfg, S } = window.EF;
const cfg = () => window.EF.cfg;
const COMFY = 'http://localhost:8188';
const OLLAMA = 'http://localhost:11434';

const RECS = [
  ['qwen2.5:0.5b', '≈ 0,4 GB', '≥ 2 GB', 'Paling ringan & cepat; cocok PC sangat lemah. Kualitas dasar.'],
  ['gemma3:1b', '≈ 0,8 GB', '≥ 3 GB', 'Kecil, rapi untuk tanya-jawab singkat.'],
  ['qwen2.5:1.5b', '≈ 1 GB', '≥ 4 GB', 'Seimbang untuk obrolan & Bahasa Indonesia sederhana.'],
  ['qwen2.5-coder:1.5b', '≈ 1 GB', '≥ 4 GB', 'Fokus coding.'],
  ['llama3.2:3b', '≈ 2 GB', '≥ 6 GB', 'Lebih pintar, perlu RAM lebih lega.'],
  ['moondream', '≈ 1,7 GB', '≥ 4 GB', 'Bisa membaca gambar; ringan. Dipakai Studio video untuk storyboard otomatis.'],
  ['qwen2.5vl:3b', '≈ 3,2 GB', '≥ 8 GB', 'Membaca gambar jauh lebih baik; butuh RAM lebih lega.'],
];

let status = { ollama: ['', 'Belum diuji'], comfy: ['', 'Belum diuji'] };
let pullAbort = null;
let wf = null, wfName = '', results = [], running = false, jobText = '', mediaFiles = [];
let localFiles = [];

function pill(kind, text) { return `<span class="pill ${kind}">${esc(text)}</span>`; }

window.EF.renderStudio = function () {
  const tabs = [['koneksi', 'Koneksi & hemat'], ['media', 'Gambar/video (ComfyUI)'], ['berkas', 'Berkas'], ['offline', 'Editor offline']];
  $('#view').innerHTML = `<div class="pad"><div class="eyebrow">STUDIO &amp; PENGATURAN</div><h1>Ruang kerja pribadi</h1>
  <div class="tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div><div id="tabbody"></div></div>`;
  $$('[data-tab]').forEach(b => { b.onclick = () => { S.tab = b.dataset.tab; window.EF.renderStudio(); }; });
  ({ koneksi: tabKoneksi, media: tabMedia, berkas: tabBerkas, offline: tabOffline })[S.tab]();
};

/* ---------------- Koneksi & hemat ---------------- */
function tabKoneksi() {
  const c = cfg(); const mem = navigator.deviceMemory, cores = navigator.hardwareConcurrency;
  let rec = 'qwen2.5:1.5b', presetRec = 'hemat';
  if (mem && mem <= 2) { rec = 'qwen2.5:0.5b'; presetRec = 'super'; } else if (mem && mem <= 4) { rec = 'qwen2.5:1.5b'; presetRec = 'super'; } else if (mem && mem >= 8) { rec = 'llama3.2:3b'; presetRec = 'lega'; }
  const origin = location.origin === 'null' ? 'file://' : location.origin;
  $('#tabbody').innerHTML = `
  <div class="note"><strong>Perangkat ini:</strong> ${mem ? `RAM terdeteksi ± ${mem} GB (browser membulatkan, maksimum 8)` : 'RAM tidak terdeteksi oleh browser ini'}${cores ? `, ${cores} thread CPU` : ''}. Saran awal: model <code>${rec}</code> dengan profil <strong>${PRESETS[presetRec].label}</strong>.</div>

  <h2>1. Profil hemat sumber daya</h2>
  <p class="hint">Mengatur panjang konteks, panjang jawaban, jumlah riwayat yang dikirim, dan lama model bertahan di RAM. Angka lebih kecil = lebih cepat dan hemat RAM.</p>
  <div class="chips">${Object.entries(PRESETS).map(([k, p]) => `<button class="b ${c.preset === k ? 'p' : ''}" data-preset="${k}">${p.label}</button>`).join('')}</div>
  <div class="grid">
   <label class="f"><span>Konteks (token)</span><input id="c-ctx" type="number" min="512" max="32768" step="256" value="${c.ctx}"></label>
   <label class="f"><span>Maks. panjang jawaban (0 = bebas)</span><input id="c-out" type="number" min="0" max="8192" step="50" value="${c.maxOut}"></label>
   <label class="f"><span>Riwayat dikirim (pesan)</span><input id="c-hist" type="number" min="0" max="40" value="${c.histN}"></label>
   <label class="f"><span>Thread CPU (0 = otomatis; dual core: 2)</span><input id="c-thr" type="number" min="0" max="64" value="${c.numThread || 0}"></label>
   <label class="f"><span>Model tetap di RAM</span><input id="c-keep" type="text" value="${esc(c.keepAlive)}"></label>
   <label class="f"><span>Batas isi berkas teks (karakter)</span><input id="c-cap" type="number" min="1000" max="500000" step="1000" value="${c.fileCap}"></label>
  </div>

  <h2>2. Ollama (model di komputermu)</h2>
  ${window.EF.IS_APP ? `<div class="note warn"><strong>Di HP:</strong> Ollama tidak bisa dipasang di HP, dan alamat <code>localhost</code> berarti HP itu sendiri. Pilihan: (1) pakai <strong>Gemini online</strong> (bagian 3), atau (2) jalankan Ollama di komputer pada Wi-Fi yang sama lalu isi alamat di bawah dengan IP komputer, contoh <code>http://192.168.1.5:11434</code>. Di komputer, atur dulu <code>OLLAMA_HOST=0.0.0.0</code> dan <code>OLLAMA_ORIGINS=*</code>, mulai ulang Ollama, dan izinkan port 11434 di firewall.</div>` : ''}
  <div class="card"><div class="row"><label class="f" style="flex:1;margin:0"><span>Alamat Ollama</span><input id="c-ol" type="text" value="${esc(c.ollamaUrl)}"></label><button class="b p" id="t-ol">Uji koneksi</button> <span id="s-ol">${pill(status.ollama[0], status.ollama[1])}</span></div>
   <div id="models" class="hint" style="margin-top:8px"></div>
   <label class="f"><span>Unduh model baru</span></label>
   <div class="row"><input id="pull-name" type="text" placeholder="contoh: ${rec}" style="flex:1;min-width:200px"><button class="b p" id="pull-go">Unduh</button><button class="b d" id="pull-stop" hidden>Batal</button></div>
   <div class="bar" id="pull-bar" hidden><i></i></div><div class="hint" id="pull-txt"></div>
   <table><thead><tr><th>Model</th><th>Ukuran</th><th>RAM</th><th>Catatan</th><th></th></tr></thead><tbody>${RECS.map(r => `<tr><td><code>${r[0]}</code></td><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td><td><button class="b" data-pull="${r[0]}">Unduh</button></td></tr>`).join('')}</tbody></table>
   <p class="hint">Ukuran dan kebutuhan RAM hanya perkiraan. Belum memasang Ollama? Unduh di ollama.com, lalu kembali ke sini.</p></div>

  <h2>3. Gemini online (opsional)</h2>
  <div class="card"><label class="f"><span>Nama model Gemini</span><input id="c-gm" type="text" value="${esc(c.geminiModel)}"></label>
   <p class="hint">API key dimasukkan di kotak chat atau Studio konten/video; ${window.EF.IS_APP ? 'tersimpan di HP ini (penyimpanan privat aplikasi)' : 'hanya tersimpan di memori tab'} dan dikirim langsung ke Google. Batas gratis ditentukan Google dan dapat berubah.</p></div>

  <h2>4. ComfyUI (opsional, butuh GPU kuat)</h2>
  <div class="card"><div class="row"><label class="f" style="flex:1;margin:0"><span>Alamat ComfyUI</span><input id="c-cf" type="text" value="${esc(c.comfyUrl)}"></label><button class="b p" id="t-cf">Uji koneksi</button> <span id="s-cf">${pill(status.comfy[0], status.comfy[1])}</span></div>
   <p class="hint">Untuk video dari gambar tanpa GPU, pakai menu <strong>Studio video</strong>. ComfyUI hanya untuk video hasil generasi AI dan butuh GPU kuat.</p></div>

  <div class="note warn"><strong>Jika koneksi gagal:</strong> buka EFAST lewat <code>JALANKAN.bat</code> (alamat <code>http://localhost:3000</code>). Bila tetap gagal, izinkan origin ini di Ollama: <code>OLLAMA_ORIGINS=${esc(origin)}</code> (atau <code>*</code> khusus untuk pemakaian lokal), lalu mulai ulang Ollama. Untuk ComfyUI tambahkan argumen <code>--enable-cors-header ${esc(origin)}</code>.</div>`;

  const num = (id, key, min) => { $(id).onchange = e => { const v = Math.max(min, +e.target.value || 0); cfg()[key] = v; cfg().preset = 'kustom'; saveCfg(); }; };
  num('#c-ctx', 'ctx', 512); num('#c-thr', 'numThread', 0); num('#c-out', 'maxOut', 0); num('#c-hist', 'histN', 0); num('#c-cap', 'fileCap', 1000);
  $('#c-keep').onchange = e => { cfg().keepAlive = e.target.value.trim() || '5m'; cfg().preset = 'kustom'; saveCfg(); };
  $$('[data-preset]').forEach(b => { b.onclick = () => { const p = PRESETS[b.dataset.preset]; Object.assign(cfg(), { preset: b.dataset.preset, ctx: p.ctx, maxOut: p.maxOut, histN: p.histN, keepAlive: p.keepAlive, fileCap: p.fileCap }); saveCfg(); tabKoneksi(); toast(`Profil: ${p.label}`); }; });
  $('#c-ol').onchange = e => { cfg().ollamaUrl = e.target.value.trim(); saveCfg(); };
  $('#c-cf').onchange = e => { cfg().comfyUrl = e.target.value.trim(); saveCfg(); };
  $('#c-gm').onchange = e => { cfg().geminiModel = e.target.value.trim() || 'gemini-3.5-flash-lite'; saveCfg(); };
  $('#t-ol').onclick = testOllama; $('#t-cf').onclick = testComfy;
  $('#pull-go').onclick = () => pull($('#pull-name').value.trim());
  $('#pull-stop').onclick = () => pullAbort && pullAbort.abort();
  $$('[data-pull]').forEach(b => { b.onclick = () => { $('#pull-name').value = b.dataset.pull; pull(b.dataset.pull); }; });
  if (S.models.length) listModels();
}
function listModels() {
  const el = $('#models'); if (!el) return;
  el.innerHTML = S.models.length ? `<strong>Model terpasang:</strong><div class="chips" style="margin-top:6px">${S.models.map(m => `<span class="pill ${m.name === cfg().model ? 'ok' : ''}">${esc(m.name)}${m.name === cfg().model ? ' · dipakai' : ` <a href="#" data-usemodel="${esc(m.name)}">pakai</a>`} · <a href="#" data-delmodel="${esc(m.name)}">hapus</a></span>`).join('')}</div>` : 'Belum ada model terpasang.';
  $$('[data-usemodel]', el).forEach(a => { a.onclick = e => { e.preventDefault(); cfg().model = a.dataset.usemodel; saveCfg(); window.EF.renderShell(); listModels(); }; });
  $$('[data-delmodel]', el).forEach(a => { a.onclick = async e => {
    e.preventDefault(); if (!confirm(`Hapus model ${a.dataset.delmodel} dari komputer?`)) return;
    try { const r = await fetch(normUrl(cfg().ollamaUrl, OLLAMA) + '/api/delete', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: a.dataset.delmodel }) }); if (!r.ok) throw await httpErr(r, 'Ollama'); await testOllama(); toast('Model dihapus.'); } catch (err) { toast(friendly(err, 'Ollama')); }
  }; });
}
async function testOllama() {
  const s = $('#s-ol'); if (s) s.innerHTML = pill('', 'Menghubungkan…');
  try {
    const r = await fetch(normUrl(cfg().ollamaUrl, OLLAMA) + '/api/tags', { signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw await httpErr(r, 'Ollama');
    const j = await r.json(); S.models = Array.isArray(j.models) ? j.models : [];
    if (S.models.length && !S.models.some(m => m.name === cfg().model)) { cfg().model = S.models[0].name; saveCfg(); }
    status.ollama = ['ok', S.models.length ? `Aktif · ${S.models.length} model` : 'Aktif · belum ada model'];
  } catch (e) { status.ollama = ['bad', friendly(e, 'Ollama')]; }
  const s2 = $('#s-ol'); if (s2) s2.innerHTML = pill(status.ollama[0], status.ollama[1]);
  listModels(); window.EF.renderShell();
}
async function pull(name) {
  if (!name) return toast('Tulis nama model, mis. qwen2.5:0.5b');
  const bar = $('#pull-bar'), txt = $('#pull-txt'), stop = $('#pull-stop'), go = $('#pull-go');
  bar.hidden = false; stop.hidden = false; go.disabled = true; txt.textContent = 'Menghubungkan…';
  const ac = new AbortController(); pullAbort = ac;
  try {
    const r = await fetch(normUrl(cfg().ollamaUrl, OLLAMA) + '/api/pull', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: name, stream: true }), signal: ac.signal });
    if (!r.ok) throw await httpErr(r, 'Ollama');
    const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '';
    for (;;) {
      const { done, value } = await rd.read(); if (done) break; buf += dec.decode(value, { stream: true }); let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue;
        let j; try { j = JSON.parse(line); } catch { continue; }
        if (j.error) throw new Error('Ollama: ' + j.error);
        const b = $('#pull-bar i'), t = $('#pull-txt'); if (!b || !t) continue;
        if (j.total) { const pct = Math.round((j.completed || 0) / j.total * 100); b.style.width = pct + '%'; t.textContent = `${j.status} · ${pct}% (${((j.completed || 0) / 1e6).toFixed(0)} / ${(j.total / 1e6).toFixed(0)} MB)`; }
        else t.textContent = j.status;
      }
    }
    toast(`Model ${name} siap dipakai.`); if (!cfg().model) { cfg().model = name; saveCfg(); }
    await testOllama();
  } catch (e) { const t = $('#pull-txt'); if (t) t.textContent = e.name === 'AbortError' ? 'Unduhan dibatalkan.' : friendly(e, 'Ollama'); }
  finally { const g = $('#pull-go'), s = $('#pull-stop'); if (g) g.disabled = false; if (s) s.hidden = true; pullAbort = null; }
}
async function testComfy() {
  const s = $('#s-cf'); if (s) s.innerHTML = pill('', 'Menghubungkan…');
  try {
    const r = await fetch(normUrl(cfg().comfyUrl, COMFY) + '/system_stats', { signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw await httpErr(r, 'ComfyUI');
    const j = await r.json(); status.comfy = ['ok', 'Aktif' + (j.devices && j.devices[0] ? ' · ' + j.devices[0].name : '')];
  } catch (e) { status.comfy = ['bad', friendly(e, 'ComfyUI')]; }
  const s2 = $('#s-cf'); if (s2) s2.innerHTML = pill(status.comfy[0], status.comfy[1]);
}

/* ---------------- Media (ComfyUI) ---------------- */
function wfTargets(imageOnly) {
  if (!wf) return [];
  return Object.entries(wf).flatMap(([id, n]) => Object.entries(n.inputs).filter(([f, v]) => typeof v === 'string' && (!imageOnly || /image/i.test(f) || /loadimage/i.test(n.class_type))).map(([f]) => ({ v: `${id}::${f}`, l: `${n.class_type} · node ${id} · ${f}` })));
}
function tabMedia() {
  const pt = wfTargets(false), it = wfTargets(true);
  $('#tabbody').innerHTML = `<div class="note">Butuh ComfyUI yang sudah berjalan lengkap dengan model dan node-nya. Fitur ini tidak mengunduh model dan tidak menyediakan komputasi cloud.</div>
  <div class="card"><h3>1. Workflow (format API)</h3><p class="hint">Di ComfyUI: Workflow → Export (API), lalu pilih file JSON-nya.</p><input type="file" id="wf-file" accept=".json,application/json"> <p id="wf-info" class="hint">${wf ? `${esc(wfName)} · ${Object.keys(wf).length} node terbaca` : 'Belum ada workflow.'}</p></div>
  ${wf ? `<div class="card" style="margin-top:12px"><h3>2. Prompt &amp; input</h3>
   <label class="f"><span>Field prompt</span><select id="wf-pt">${pt.map(x => `<option value="${esc(x.v)}">${esc(x.l)}</option>`).join('')}</select></label>
   <textarea id="wf-prompt" rows="3" placeholder="Deskripsi gambar/video…"></textarea>
   <label class="f"><span>Gambar input (opsional)</span><input type="file" id="wf-img" accept="image/png,image/jpeg,image/webp"></label>
   <label class="f"><span>Field gambar</span><select id="wf-it"><option value="">— tidak dipakai —</option>${it.map(x => `<option value="${esc(x.v)}">${esc(x.l)}</option>`).join('')}</select></label>
   <button class="b p" id="wf-run">Jalankan</button> <span id="wf-job" class="hint">${esc(jobText)}</span></div>` : ''}
  <div class="res" id="wf-res">${results.map(r => `<div class="card">${r.video ? `<video src="${esc(r.url)}" controls preload="metadata"></video>` : `<img src="${esc(r.url)}" alt="${esc(r.name)}" loading="lazy">`}<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.name)}</a></div>`).join('')}</div>`;
  $('#wf-file').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 5 * 1024 * 1024) return toast('Workflow dibatasi 5 MB.');
    try {
      const j = JSON.parse(await f.text());
      const nodes = Object.entries(j).filter(([, v]) => v && typeof v === 'object' && typeof v.class_type === 'string' && v.inputs && typeof v.inputs === 'object');
      if (!nodes.length) throw new Error('Tidak ada node API. Ekspor workflow dalam format API.');
      wf = Object.fromEntries(nodes); wfName = f.name; results = []; tabMedia();
    } catch (err) { toast(err.message || 'Workflow tidak dapat dibaca.'); }
  };
  if (wf) $('#wf-run').onclick = runWorkflow;
}
async function runWorkflow() {
  const prompt = $('#wf-prompt').value, pt = $('#wf-pt').value, it = $('#wf-it').value, img = $('#wf-img').files[0];
  const job = $('#wf-job'); const say = t => { jobText = t; if (job) job.textContent = t; };
  if (!pt) return toast('Pilih field prompt.');
  const btn = $('#wf-run'); btn.disabled = true; results = [];
  try {
    const base = normUrl(cfg().comfyUrl, COMFY); const copy = JSON.parse(JSON.stringify(wf));
    const [pn, pf] = pt.split('::'); copy[pn].inputs[pf] = prompt;
    if (img) {
      if (!it) throw new Error('Pilih field gambar untuk memakai gambar input.');
      say('Mengunggah gambar…'); const fd = new FormData(); fd.append('image', img, img.name); fd.append('type', 'input'); fd.append('overwrite', 'true');
      const up = await fetch(base + '/upload/image', { method: 'POST', body: fd }); if (!up.ok) throw await httpErr(up, 'ComfyUI');
      const uj = await up.json(); const [inn, inf] = it.split('::'); copy[inn].inputs[inf] = uj.name;
    }
    say('Mengantrekan workflow…');
    const q = await fetch(base + '/prompt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: copy }) }); if (!q.ok) throw await httpErr(q, 'ComfyUI');
    const qj = await q.json(); if (!qj.prompt_id) throw new Error('ComfyUI tidak menerima workflow.');
    say('Berjalan di komputer Anda…'); let hist = null;
    for (let i = 0; i < 300; i++) {
      await new Promise(r => setTimeout(r, 2000));
      const h = await fetch(`${base}/history/${encodeURIComponent(qj.prompt_id)}`); if (!h.ok) throw await httpErr(h, 'ComfyUI');
      hist = (await h.json())[qj.prompt_id];
      if (hist && hist.status && hist.status.status_str === 'error') throw new Error('Workflow gagal di ComfyUI.');
      if (hist && hist.status && hist.status.completed) break;
    }
    if (!hist || !hist.status || !hist.status.completed) throw new Error('Waktu tunggu 10 menit habis.');
    const outs = []; for (const o of Object.values(hist.outputs || {})) for (const v of Object.values(o)) if (Array.isArray(v)) for (const f of v) if (f && typeof f.filename === 'string') outs.push(f);
    if (!outs.length) throw new Error('Tidak ada berkas keluaran (cek node SaveImage/Video Combine).');
    results = outs.map(f => ({ name: f.filename, video: /\.(mp4|webm|mov|mkv|gif)$/i.test(f.filename), url: `${base}/view?filename=${encodeURIComponent(f.filename)}&subfolder=${encodeURIComponent(f.subfolder || '')}&type=${encodeURIComponent(f.type || 'output')}` }));
    say('Selesai.');
  } catch (e) { say(''); toast(friendly(e, 'ComfyUI')); }
  tabMedia();
}

/* ---------------- Berkas ---------------- */
function tabBerkas() {
  $('#tabbody').innerHTML = `<div class="note">Berkas dibuka langsung di browser dan tidak diunggah ke mana pun.</div>
  <input type="file" id="lf" multiple accept=".txt,.md,.csv,.json,.log,.png,.jpg,.jpeg,.webp"><div id="lf-list" style="margin-top:12px"></div>`;
  const draw = () => {
    $('#lf-list').innerHTML = localFiles.map((f, i) => `<div class="card" style="margin-bottom:10px"><div class="row between" style="margin:0"><strong>${esc(f.name)}</strong><span><small>${(f.size / 1024).toFixed(0)} KB</small> <button class="b d" data-rmlf="${i}">Tutup</button></span></div>${f.img ? `<img src="${f.img}" alt="" style="max-width:100%;max-height:300px;margin-top:8px">` : `<pre class="pre" style="max-height:260px;overflow:auto">${esc(f.text)}</pre>`}</div>`).join('');
    $$('[data-rmlf]').forEach(b => { b.onclick = () => { const f = localFiles[+b.dataset.rmlf]; if (f.img) URL.revokeObjectURL(f.img); localFiles.splice(+b.dataset.rmlf, 1); draw(); }; });
  };
  $('#lf').onchange = async e => {
    for (const f of [...e.target.files].slice(0, 4)) {
      if (f.size > 4 * 1024 * 1024) { toast(`${f.name} melebihi 4 MB.`); continue; }
      if (/\.(png|jpe?g|webp)$/i.test(f.name)) localFiles.push({ name: f.name, size: f.size, img: URL.createObjectURL(f) });
      else if (/\.(txt|md|csv|json|log)$/i.test(f.name)) localFiles.push({ name: f.name, size: f.size, text: (await f.text()).slice(0, 40000) });
    }
    e.target.value = ''; draw();
  };
  draw();
}

/* ---------------- Editor offline ---------------- */
function tabOffline() {
  const init = store.get(K.code, '');
  $('#tabbody').innerHTML = `<div class="note">Catatan &amp; kode tanpa AI dan tanpa jaringan. Tersimpan otomatis di browser ini; hindari menaruh kata sandi.</div>
  <div class="row"><button class="b" id="oc">Salin</button><button class="b" id="oe">Ekspor .txt</button><label class="b">Impor<input type="file" id="oi" accept=".txt,.md,.js,.ts,.py,.html,.css,.json" hidden></label><button class="b d" id="od">Hapus isi</button><small id="os"></small></div>
  <textarea id="ed" class="code" spellcheck="false" aria-label="Editor offline"></textarea>`;
  const ed = $('#ed'); ed.value = init; let t;
  ed.oninput = () => { clearTimeout(t); t = setTimeout(() => { $('#os') && ($('#os').textContent = store.set(K.code, ed.value) ? 'tersimpan' : 'penyimpanan penuh — ekspor dulu!'); }, 500); };
  $('#oc').onclick = () => window.EF.copy(ed.value);
  $('#oe').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ed.value], { type: 'text/plain;charset=utf-8' })); a.download = 'efast-catatan.txt'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
  $('#oi').onchange = async e => { const f = e.target.files[0]; if (f && f.size < 2 * 1024 * 1024) { ed.value = await f.text(); ed.oninput(); } e.target.value = ''; };
  $('#od').onclick = () => { if (confirm('Hapus seluruh isi editor?')) { ed.value = ''; ed.oninput(); } };
}
})();
