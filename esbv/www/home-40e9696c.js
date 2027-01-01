/* EFAST v2 — Home / Satu Perintah
   Default: TANPA API KEY (Ollama atau Bridge ke ChatGPT/Gemini/Claude/Grok)
*/
(() => {
'use strict';
const EF = window.EF;
const { $, $$, esc, toast, store } = EF;

const EXAMPLES = [
  'buatkan 5 konten cerita rakyat dengan judul lutung kasarung',
  'buatkan 3 video edukasi tips jualan online untuk UMKM',
  'buatkan 4 konten affiliate produk skincare lokal, engine kling',
  'buatkan 2 cerita rakyat roro jonggrang untuk TikTok 30 detik',
  'buatkan 5 ide konten fashion OOTD UMKM batik',
];

let abortCtrl = null;
let bridgeResolver = null; // active bridge wait

function renderHome() {
  const view = $('#view');
  if (!view) return;

  view.innerHTML = `
<div class="orch">
  <div class="orch-hero">
    <div class="eyebrow">SATU PERINTAH · TANPA API KEY</div>
    <h1>Tulis perintah, AI mengerjakan sisanya</h1>
    <p>Tanpa API key: pakai <strong>Ollama lokal</strong> atau mode <strong>Bridge</strong> (buka ChatGPT / Gemini / Claude / Grok gratis, tempel balik). Key opsional hanya mempercepat.</p>
  </div>

  <div class="orch-box">
    <textarea id="orch-in" placeholder="Contoh: buatkan 5 konten cerita rakyat dengan judul lutung kasarung"></textarea>
    <div id="att-list" class="att-list" aria-live="polite"></div>
    <input type="file" id="att-file" multiple hidden>
    <div class="orch-actions">
      <button class="b-primary" id="orch-run">Jalankan</button>
      <button type="button" class="b" id="att-btn" title="Bisa juga seret file ke sini atau tempel dengan Ctrl+V">📎 Lampirkan foto / file</button>
      <button class="b" id="orch-stop" hidden>Hentikan</button>
      <select id="bridge-target" title="AI gratis untuk mode Bridge" style="font-size:.82rem;padding:.35rem .5rem;border-radius:8px;border:1px solid var(--border,#2a3a3a);background:transparent;color:inherit">
        <option value="ollama">Ollama lokal (offline)</option>
        <option value="gemini">Bridge → Gemini</option>
        <option value="chatgpt">Bridge → ChatGPT</option>
        <option value="claude">Bridge → Claude</option>
        <option value="grok">Bridge → Grok</option>
        <option value="perplexity">Bridge → Perplexity</option>
      </select>
    </div>
  </div>

  <div class="orch-examples" id="orch-ex">
    ${EXAMPLES.map(e => `<button type="button" data-ex="${esc(e)}">${esc(e)}</button>`).join('')}
  </div>

  <!-- Bridge paste-back panel -->
  <div id="bridge-panel" class="orch-box" style="margin-top:1rem;display:none;border-color:#0d9488">
    <div style="font-size:.85rem;margin-bottom:.5rem">
      <strong id="bridge-title">Mode Bridge</strong>
      <span id="bridge-note" style="opacity:.75;display:block;margin-top:.25rem"></span>
    </div>
    <p style="font-size:.8rem;opacity:.7;margin:.25rem 0">Prompt sudah disalin ke clipboard & tab AI dibuka. Tempel di sana, kirim, lalu tempel <em>jawaban</em> di bawah:</p>
    <textarea id="bridge-answer" placeholder="Tempel jawaban dari ChatGPT / Gemini / Claude / Grok di sini…" style="min-height:120px;width:100%;border:1px solid var(--border,#2a3a3a);border-radius:8px;padding:.5rem;background:transparent;color:inherit;font:inherit"></textarea>
    <div class="orch-actions">
      <button class="b-primary" id="bridge-submit">Lanjut dengan jawaban ini</button>
      <button class="b" id="bridge-reopen">Buka lagi tab AI</button>
      <button class="b" id="bridge-cancel">Batal</button>
    </div>
  </div>

  <div class="orch-status" id="orch-status" hidden>
    <div class="prov" id="orch-prov">—</div>
    <ul class="orch-steps" id="orch-steps"></ul>
    <div class="orch-log" id="orch-log"></div>
  </div>

  <div class="orch-result" id="orch-result" hidden>
    <div class="bar">
      <button class="b-primary" id="btn-copy">Salin semua</button>
      <button class="b" id="btn-dl">Unduh .md</button>
    </div>
    <pre id="orch-out"></pre>
  </div>

  <div class="orch-box" id="vid-panel" style="margin-top:1.25rem;display:none;border-color:#7c3aed">
    <h3 style="margin:0 0 .5rem;font-size:1rem">Video otomatis (Provider alternatif)</h3>
    <p style="font-size:.85rem;opacity:.8;margin:0 0 .75rem">ESBV membuat klip tiap adegan lewat bridge, mencoba provider lain yang diizinkan saat provider terbatasi, mengecek tiap klip, merakit, lalu menunggu QC kamu.</p>
    <div style="display:flex;gap:.5rem;flex-wrap:wrap;margin-bottom:.6rem">
      <select id="vid-varian" style="padding:.35rem;border-radius:8px"></select>
      <select id="vid-aspect" style="padding:.35rem;border-radius:8px"><option value="9:16">9:16 (TikTok/Shorts/Reels)</option><option value="16:9">16:9</option><option value="1:1">1:1</option></select>
      </div>
    <div class="orch-actions"><button class="b-primary" id="vid-start">Buat video otomatis</button><button class="b" id="vid-retry" hidden>Coba lagi adegan yang belum selesai</button></div>
    <div id="vid-scenes" style="font-size:.82rem;margin-top:.6rem"></div>
    <div id="vid-scene-review"></div>
    <pre id="vid-log" style="font-size:.75rem;max-height:160px;overflow:auto;margin:.6rem 0 0;white-space:pre-wrap"></pre>
    <div id="vid-review" hidden style="margin-top:.9rem">
      <div id="vid-warn" style="font-size:.82rem;color:#b45309;margin-bottom:.5rem"></div>
      <div style="display:flex;gap:.75rem;flex-wrap:wrap;align-items:flex-start">
        <video id="vid-player" controls style="max-height:420px;max-width:100%;border-radius:10px;background:#000"></video>
        <img id="vid-cover" alt="cover" style="max-height:420px;border-radius:10px">
      </div>
      <p style="font-size:.85rem;margin:.75rem 0 .4rem"><strong>QC kamu:</strong> kalau video sudah sesuai, pilih platform lalu klik Setujui &amp; Upload.</p>
      <div style="display:flex;gap:1rem;flex-wrap:wrap;font-size:.85rem;margin-bottom:.5rem">
        <label><input type="checkbox" class="vid-pf" value="youtube" checked> YouTube Shorts</label>
        <label><input type="checkbox" class="vid-pf" value="tiktok" checked> TikTok</label>
        <label><input type="checkbox" class="vid-pf" value="instagram"> Instagram Reels</label>
        <label><input type="checkbox" id="vid-autopub"> klik Publish/Post otomatis</label>
      </div>
      <button class="b-primary" id="vid-approve">Setujui &amp; Upload</button>
      <div id="vid-up" style="font-size:.82rem;margin-top:.5rem"></div>
    </div>
  </div>

  <div class="orch-box" id="qc-panel" style="margin-top:1.25rem;display:none;border-color:#059669">
    <h3 style="margin:0 0 .5rem;font-size:1rem">Upload manual (jika sudah punya MP4 sendiri)</h3>
    <p style="font-size:.85rem;opacity:.8;margin:0 0 .75rem">Periksa hasil di atas. Jika OK, pilih platform — bridge otomatis membuka studio upload (login tersimpan) dan mengisi judul/caption.</p>
    <label style="font-size:.82rem;display:block;margin-bottom:.35rem">Judul post</label>
    <input id="qc-title" style="width:100%;padding:.4rem .55rem;border-radius:8px;border:1px solid var(--border,#2a3a3a);background:transparent;color:inherit;margin-bottom:.5rem">
    <label style="font-size:.82rem;display:block;margin-bottom:.35rem">Caption / deskripsi</label>
    <textarea id="qc-desc" style="width:100%;min-height:72px;padding:.4rem .55rem;border-radius:8px;border:1px solid var(--border,#2a3a3a);background:transparent;color:inherit;font:inherit;margin-bottom:.5rem"></textarea>
    <label style="font-size:.82rem;display:block;margin-bottom:.35rem">Path file video lokal (opsional, isi jika sudah ada MP4)</label>
    <input id="qc-file" placeholder="C:\\Videos\\lutung.mp4 atau /home/…/video.mp4" style="width:100%;padding:.4rem .55rem;border-radius:8px;border:1px solid var(--border,#2a3a3a);background:transparent;color:inherit;margin-bottom:.75rem">
    <div class="orch-actions">
      <button class="b-primary" id="up-yt">Upload YouTube Shorts</button>
      <button class="b-primary" id="up-tt">Upload TikTok</button>
      <button class="b" id="up-ig">Upload Instagram</button>
    </div>
    <div id="up-status" style="font-size:.82rem;margin-top:.6rem;opacity:.85"></div>
  </div>

  <div class="keys-panel">
    <h3>Jalur tanpa API key — fully otomatis</h3>
    <div id="zero-status" style="font-size:.85rem;margin-bottom:.75rem;opacity:.85">Mengecek Ollama & Bridge…</div>
    <div id="session-history" style="font-size:.82rem;margin:.5rem 0 1rem;padding:.65rem;border:1px solid var(--border,#2a3a3a);border-radius:9px">Riwayat sesi provider akan tampil saat Bridge aktif.</div>
    <div style="font-size:.82rem;opacity:.75;margin-bottom:1rem;line-height:1.45">
      <strong>1. Bridge otomatis (disarankan)</strong> — di folder <code>bridge/</code> jalankan <code>START.bat</code> atau <code>./START.sh</code>. Login manual pada profil browser persisten; status sesi dicatat dan diperiksa ulang bila diperlukan. Setelah itu ESBV mengontrol ChatGPT/Gemini/Claude/Grok sendiri, tanpa salin-tempel.<br>
      <strong>2. Ollama</strong> — <code>ollama run llama3.2</code> di komputer. Fully lokal, tanpa akun web.<br>
      <strong>3. Cadangan manual</strong> — jika worker belum jalan, mode salin-tempel masih ada.
    </div>
    <h3 style="margin-top:1rem">Key opsional (mempercepat, tidak wajib)</h3>
    <p style="font-size:.82rem;opacity:.75;margin:0 0 .75rem">Kalau punya key gratis, tempel di sini. Sistem otomatis pakai & rotate. Tanpa key pun tetap jalan lewat Ollama/Bridge.</p>
    <div class="keys-grid" id="keys-grid"></div>
  </div>
</div>`;

  $('#orch-ex').onclick = e => {
    const b = e.target.closest('[data-ex]');
    if (!b) return;
    $('#orch-in').value = b.getAttribute('data-ex');
    $('#orch-in').focus();
  };

  $('#orch-run').onclick = () => startJob();
  $('#orch-stop').onclick = () => { if (abortCtrl) abortCtrl.abort(); };
  $('#orch-in').onkeydown = e => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); startJob(); }
  };

  // persist bridge target
  const bt = $('#bridge-target');
  const saved = store.get('efast-bridge-target', 'gemini');
  if (bt) {
    bt.value = saved;
    bt.onchange = () => {
      store.set('efast-bridge-target', bt.value);
      if (EF.cfg && bt.value !== 'ollama') { EF.cfg.bridgeTarget = bt.value; EF.saveCfg && EF.saveCfg(); }
    };
    if (EF.cfg && bt.value !== 'ollama') EF.cfg.bridgeTarget = bt.value;
  }

  EF.Attach && EF.Attach.mount();
  renderKeys();
  probeZero();
  setTimeout(() => { const ta = $('#orch-in'); if (ta) ta.focus(); }, 60);
}

async function probeZero() {
  const el = $('#zero-status');
  if (!el || !EF.Provider) return;
  const o = await EF.Provider.probeOllama();
  let bridgeAuto = false;
  try {
    const h = await fetch('http://127.0.0.1:3921/health', { signal: AbortSignal.timeout(1200) });
    bridgeAuto = h.ok;
  } catch {}
  const parts = [];
  if (bridgeAuto) parts.push('<span style="color:#059669">● Bridge otomatis AKTIF</span> (Playwright)');
  else parts.push('<span style="color:#d97706">○ Bridge otomatis off</span> — jalankan folder bridge/ START');
  if (o.ok) parts.push('<span style="color:#059669">● Ollama aktif</span>');
  else parts.push('<span style="opacity:.6">○ Ollama off</span>');
  el.innerHTML = parts.join(' · ');
}

async function renderSessionHistory() {
  const el = $('#session-history');
  if (!el) return;
  try {
    const r = await fetch('http://127.0.0.1:3921/chat/accounts', { signal: AbortSignal.timeout(1800) });
    const d = await r.json();
    if (!r.ok || !d.ok) throw new Error('status sesi tidak tersedia');
    const rows = Object.entries(d.accounts || {}).map(([provider, list]) => {
      const a = list.find(x => x.selected) || list[0];
      if (!a) return '';
      const when = a.lastVerifiedAt ? new Date(a.lastVerifiedAt).toLocaleString('id-ID') : 'belum tercatat';
      const state = a.kind === 'login' ? 'perlu login manual' : a.kind === 'quota' ? 'kuota habis (menunggu reset resmi)' : a.lastVerifiedAt ? 'sesi terakhir terverifikasi' : 'belum diverifikasi';
      return `<div style="display:flex;gap:.5rem;justify-content:space-between;flex-wrap:wrap;padding:.2rem 0"><strong>${esc(provider)}</strong><span>${esc(state)} · verifikasi: ${esc(when)}</span></div>`;
    }).join('');
    let videoRows = ''; let videoLoginProviders = [];
    try {
      const vr = await fetch('http://127.0.0.1:3921/video/providers', { signal: AbortSignal.timeout(1200) });
      const vd = await vr.json();
      videoLoginProviders = (vd.providers || []).filter(x => x.kind === 'login');
      videoRows = (vd.providers || []).map(x => {
        const state = x.kind === 'login' ? 'perlu login manual' : x.kind === 'quota' ? 'kuota habis (menunggu reset resmi)' : x.lastVerifiedAt ? 'pernah berhasil digunakan' : x.available ? 'tersedia' : 'sedang jeda';
        const when = x.lastVerifiedAt ? new Date(x.lastVerifiedAt).toLocaleString('id-ID') : 'belum tercatat';
        return `<div style="display:flex;gap:.5rem;justify-content:space-between;flex-wrap:wrap;padding:.2rem 0"><strong>Video · ${esc(x.label || x.name)}</strong><span>${esc(state)} · berhasil: ${esc(when)}</span></div>`;
      }).join('');
    } catch {}
    const needsLogin = Object.values(d.accounts || {}).some(list => list.some(a => a.selected && a.kind === 'login'));
    el.innerHTML = `<strong>Riwayat sesi login (metadata lokal)</strong>${rows || '<p>Belum ada sesi chat.</p>'}${videoRows ? `<hr style="opacity:.2;margin:.5rem 0">${videoRows}` : ''}<p style="opacity:.7;margin:.45rem 0 0">Tidak menyimpan kata sandi atau cookie. Profil browser persisten menyimpan sesi sesuai mekanisme browser.</p>${needsLogin ? '<button type="button" class="b" id="session-retry" style="margin-top:.5rem">Saya sudah login manual — verifikasi ulang Chat</button>' : ''}${videoLoginProviders.length ? '<button type="button" class="b" id="video-session-retry" style="margin:.5rem 0 0">Saya sudah login manual — verifikasi ulang Video</button>' : ''}`;
    const videoRetry = $('#video-session-retry');
    if (videoRetry) videoRetry.onclick = async () => {
      videoRetry.disabled = true; videoRetry.textContent = 'Menyiapkan verifikasi…';
      try {
        for (const x of videoLoginProviders) {
          const rr = await fetch('http://127.0.0.1:3921/video/providers/reset', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ provider: x.name })
          });
          const jj = await rr.json(); if (!rr.ok || !jj.ok) throw new Error(jj.error || 'gagal mengaktifkan ulang provider');
        }
        toast('Provider Video diaktifkan untuk pemeriksaan sesi berikutnya.');
        renderSessionHistory();
      } catch (e) { toast(e.message); videoRetry.disabled = false; videoRetry.textContent = 'Coba lagi'; }
    };
    const retry = $('#session-retry');
    if (retry) retry.onclick = async () => {
      retry.disabled = true; retry.textContent = 'Menyiapkan verifikasi…';
      try {
        const x = await fetch('http://127.0.0.1:3921/chat/accounts/retry', { method: 'POST' });
        const j = await x.json(); if (!x.ok || !j.ok) throw new Error(j.error || 'gagal mengaktifkan ulang');
        toast('Status login dibuka untuk verifikasi pada pekerjaan berikutnya.');
        renderSessionHistory();
      } catch (e) { toast(e.message); retry.disabled = false; retry.textContent = 'Coba lagi'; }
    };
  } catch {
    el.textContent = 'Bridge belum aktif atau status sesi belum tersedia.';
  }
}

function renderKeys() {
  const grid = $('#keys-grid');
  if (!grid || !EF.Provider) return;
  const cat = EF.Provider.CATALOG;
  const order = ['gemini', 'groq', 'openrouter', 'deepseek', 'together'];
  grid.innerHTML = order.map(p => {
    const c = cat[p];
    const keys = EF.Provider.listKeys(p);
    return `<div class="key-card" data-p="${p}">
      <h4>${esc(c.label)} <a href="${c.keyHelp}" target="_blank" rel="noopener" style="font-weight:400;font-size:.72rem">ambil key</a></h4>
      <input type="password" placeholder="Opsional — tempel key lalu Enter" data-add="${p}" autocomplete="off">
      <div class="key-list">${keys.length ? keys.map(k => `<span class="${k.dead ? 'dead' : ''}">${esc(k.short)}</span>`).join('') : '<span style="opacity:.5">tanpa key — pakai Bridge/Ollama</span>'}</div>
    </div>`;
  }).join('');

  grid.querySelectorAll('input[data-add]').forEach(inp => {
    inp.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      const p = inp.getAttribute('data-add');
      if (EF.Provider.addKey(p, inp.value)) {
        inp.value = '';
        toast('Key ditambahkan');
        renderKeys();
      }
    });
  });
}

function showBridgePanel(info) {
  const panel = $('#bridge-panel');
  if (!panel) return;
  panel.style.display = 'block';
  $('#bridge-title').textContent = 'Bridge → ' + info.label;
  $('#bridge-note').textContent = info.note;
  $('#bridge-answer').value = '';
  $('#bridge-answer').focus();

  bridgeResolver = info;

  $('#bridge-submit').onclick = () => {
    const ans = $('#bridge-answer').value;
    if (bridgeResolver) bridgeResolver.submit(ans);
    panel.style.display = 'none';
    bridgeResolver = null;
  };
  $('#bridge-cancel').onclick = () => {
    if (bridgeResolver) bridgeResolver.cancel();
    panel.style.display = 'none';
    bridgeResolver = null;
  };
  $('#bridge-reopen').onclick = () => {
    window.open(info.url, '_blank', 'noopener');
    try { navigator.clipboard.writeText(info.prompt); } catch {}
    toast('Prompt disalin lagi · tab dibuka');
  };
}

function hideBridgePanel() {
  const panel = $('#bridge-panel');
  if (panel) panel.style.display = 'none';
  bridgeResolver = null;
}

async function startJob() {
  if (EF.Attach?.busy()) { toast('Lampiran masih diproses, tunggu sebentar'); return; }
  const attachments = EF.Attach ? EF.Attach.list() : [];
  const raw = ($('#orch-in')?.value || '').trim() || (attachments.length ? 'buatkan 1 konten tentang objek pada lampiran' : '');
  if (!raw) { toast('Tulis perintah dulu'); return; }
  if (!EF.Orchestrator || !EF.Provider) { toast('Modul belum siap, muat ulang'); return; }

  abortCtrl = new AbortController();
  hideBridgePanel();

  const status = $('#orch-status');
  const stepsEl = $('#orch-steps');
  const logEl = $('#orch-log');
  const result = $('#orch-result');
  const out = $('#orch-out');
  const runBtn = $('#orch-run');
  const stopBtn = $('#orch-stop');

  status.hidden = false;
  result.hidden = true;
  stepsEl.innerHTML = '';
  logEl.textContent = '';
  runBtn.disabled = true;
  stopBtn.hidden = false;

  // set preferred bridge target into cfg
  const bt = $('#bridge-target')?.value || 'gemini';
  if (EF.cfg) {
    // Pilihan dropdown dihormati: "Bridge → X" memakai bridge dulu; "Ollama lokal" memakai Ollama dulu.
    if (bt === 'ollama') {
      EF.cfg.providerOrder = ['ollama', 'bridge-auto', 'bridge', 'gemini', 'groq', 'openrouter', 'deepseek', 'together'];
    } else {
      EF.cfg.bridgeTarget = bt;
      EF.cfg.providerOrder = ['bridge-auto', 'ollama', 'bridge', 'gemini', 'groq', 'openrouter', 'deepseek', 'together'];
    }
  }

  const job = await EF.Orchestrator.run(raw, {
    signal: abortCtrl.signal,
    allowBridge: true,
    attachments,
    onLog: msg => {
      logEl.textContent += msg + '\n';
      logEl.scrollTop = logEl.scrollHeight;
    },
    onProvider: (prov, model) => {
      const el = $('#orch-prov');
      if (!el) return;
      if (prov === 'bridge') el.textContent = `Mode Bridge → ${model} (tanpa API key)`;
      else if (prov === 'ollama') el.textContent = `Ollama lokal · ${model}`;
      else el.textContent = `Provider: ${prov} · ${model}`;
    },
    onStep: j => {
      stepsEl.innerHTML = j.steps.map(s =>
        `<li class="${s.status}"><span class="dot"></span><div><strong>${esc(s.name)}</strong> <span style="opacity:.6">${s.status}</span></div></li>`
      ).join('');
    },
    onBridge: (info) => showBridgePanel(info),
  });

  hideBridgePanel();
  runBtn.disabled = false;
  stopBtn.hidden = true;

  if (job.status === 'done' && job.results.package) {
    result.hidden = false;
    out.textContent = job.results.package;
    $('#btn-copy').onclick = async () => {
      try { await navigator.clipboard.writeText(job.results.package); toast('Disalin'); }
      catch { toast('Salin manual dari kotak'); }
    };
    $('#btn-dl').onclick = () => {
      const blob = new Blob([job.results.package], { type: 'text/markdown;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `esbv-${(job.intent.title || 'konten').replace(/\s+/g, '-').slice(0, 40)}.md`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };
    // QC panel
    const qc = $('#qc-panel');
    if (qc) {
      qc.style.display = 'block';
      const titleGuess = job.intent?.title || job.results?.plan?.judul_utama || 'Konten ESBV';
      const descGuess = (job.results?.plan?.sinopsis_pendek || '') + '\n\n#ceritarakyat #umkm #esbv';
      $('#qc-title').value = titleGuess;
      $('#qc-desc').value = descGuess.trim();
      const st = $('#up-status');
      const doUpload = async (platform) => {
        st.textContent = 'Menghubungi bridge untuk ' + platform + '…';
        try {
          const r = await fetch('http://127.0.0.1:3921/upload', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              platform,
              title: $('#qc-title').value.trim(),
              description: $('#qc-desc').value.trim(),
              filePath: $('#qc-file').value.trim() || undefined,
            }),
          });
          const j = await r.json();
          if (!j.ok) throw new Error(j.error || j.hint || 'gagal');
          st.textContent = '✓ ' + (j.note || (platform + ' disiapkan di browser bridge. Selesaikan Publish jika diminta.'));
          toast('Upload disiapkan di ' + platform);
        } catch (e) {
          st.textContent = 'Gagal: ' + e.message + ' — pastikan bridge (folder bridge) berjalan & sudah login ke platform.';
          toast('Upload gagal — cek bridge');
        }
      };
      $('#up-yt').onclick = () => doUpload('youtube');
      $('#up-tt').onclick = () => doUpload('tiktok');
      $('#up-ig').onclick = () => doUpload('instagram');
    }

    setupVideoPanel(job);
  } else if (job.status === 'error') {
    toast('Gagal: ' + (job.error || 'unknown'));
  } else if (job.status === 'cancelled') {
    toast('Dibatalkan');
  }
}


const BR = 'http://127.0.0.1:3921';

/* Parsing storyboard + pemadatan prompt dilakukan di bridge (bridge/promptkit.mjs) agar satu sumber kebenaran. */

function setupVideoPanel(job) {
  const panel = $('#vid-panel');
  const boards = job.results?.storyboards || [];
  if (!panel || !boards.length) return;
  panel.style.display = 'block';
  $('#vid-varian').innerHTML = boards.map((b, i) => `<option value="${i}">Varian ${esc(String(b.id))}: ${esc((b.judul || '').slice(0, 40))}</option>`).join('') + (boards.length > 1 ? '<option value="all">SEMUA episode berurutan → 1 video panjang</option>' : '');
  let jobId = null, timer = null;
  const logEl = $('#vid-log');

  const poll = async () => {
    try {
      const r = await fetch(`${BR}/video/${jobId}`); const j = (await r.json()).job;
      $('#vid-scenes').innerHTML = j.scenes.map(s => `Adegan ${s.n}: <strong>${esc(s.status)}</strong>${s.provider ? ' · ' + esc(s.provider) : ''}${s.note ? ' — ' + esc(s.note) : ''}`).join('<br>');
      logEl.textContent = j.log.join('\n'); logEl.scrollTop = logEl.scrollHeight;
      $('#vid-retry').hidden = j.status !== 'needs_attention';
      if (j.parked) $('#vid-scenes').innerHTML += `<br><strong>⏸ Dihentikan otomatis:</strong> ${esc(j.parked.why)}. Bridge mengerjakan pekerjaan lain (posting/follow) — ${j.parked.retryAt ? 'dicoba lagi pukul ' + new Date(j.parked.retryAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : 'tidak dicoba otomatis lagi, klik Coba lagi setelah cek login/kredit'}.`;
      if (j.status !== 'waiting_scene_review') $('#vid-scene-review').innerHTML = '';
      const retrySoon = j.status === 'needs_attention' && j.parked && j.parked.retryAt;   // job akan dilanjutkan sendiri: tetap pantau
      if (!retrySoon && ['waiting_scene_review', 'waiting_qc', 'needs_attention', 'error'].includes(j.status)) {
        clearInterval(timer); $('#vid-start').disabled = false;
        if (j.status === 'waiting_scene_review' && EF.renderSceneReview) {
          EF.renderSceneReview($('#vid-scene-review'), { API: BR, id: jobId, job: j, onChange: () => { clearInterval(timer); timer = setInterval(poll, 3000); poll(); } });
        }
        if (j.status === 'waiting_qc') {
          $('#vid-review').hidden = false;
          $('#vid-player').src = `${BR}/video/${jobId}/final?t=${Date.now()}`;
          $('#vid-warn').textContent = (j.warnings || []).join(' ');
          panel._job = j;
        }
      }
    } catch (e) { logEl.textContent += '\n(poll gagal: ' + e.message + ')'; }
  };

  $('#vid-start').onclick = async () => {
    const sel = $('#vid-varian').value;
    const chosen = sel === 'all' ? boards : [boards[Number(sel)]].filter(Boolean);
    const boardTexts = chosen.map(b => b.board || '');
    if (!boardTexts.some(t => /PROMPT\s+ADEGAN/i.test(t))) { toast('Prompt adegan tidak ditemukan di storyboard'); return; }
    const targetTotal = (job.intent?.duration || 0) * chosen.length;
    $('#vid-start').disabled = true; $('#vid-review').hidden = true; logEl.textContent = 'Menghubungi bridge…';
    try {
      const r = await fetch(`${BR}/video/start`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        refImage: job.refImage, title: job.intent?.title || 'Konten ESBV', boards: boardTexts, targetTotal, aspect: $('#vid-aspect').value, english: true, reviewScenes: false,
        chatTarget: (($('#bridge-target')?.value || 'gemini') === 'ollama' ? 'gemini' : ($('#bridge-target')?.value || 'gemini')) }) });
      const j = await r.json(); if (!j.ok) throw new Error(j.error);
      (j.warnings || []).forEach(w => { logEl.textContent += '\nPERHATIAN: ' + w; });
      jobId = j.id; clearInterval(timer); timer = setInterval(poll, 3000); poll();
    } catch (e) { logEl.textContent = 'Gagal: ' + e.message + ' — pastikan bridge berjalan dan ffmpeg terpasang.'; $('#vid-start').disabled = false; }
  };
  $('#vid-retry').onclick = async () => {
    await fetch(`${BR}/video/retry`, { method: 'POST', body: JSON.stringify({ id: jobId }) });
    $('#vid-start').disabled = true; clearInterval(timer); timer = setInterval(poll, 3000); poll();
  };
  $('#vid-approve').onclick = async () => {
    const pfs = [...document.querySelectorAll('.vid-pf:checked')].map(x => x.value);
    const up = $('#vid-up');
    if (!pfs.length) { up.textContent = 'Pilih minimal satu platform.'; return; }
    up.textContent = 'Menyetujui QC dan membuat cover serta metadata…';
    try {
      const qa = await fetch(`${BR}/video/${jobId}/approve`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({approved:true, topic:job.intent?.title}) });
      const qj = await qa.json(); if (!qj.ok) throw new Error(qj.error || 'QC gagal');
      up.textContent = 'Mengunggah ke platform…';
      const r = await fetch(`${BR}/video/${jobId}/publish`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({platforms:pfs, autoPublish:$('#vid-autopub').checked}) });
      const u = await r.json(); if (!u.ok) throw new Error(u.error || 'Upload gagal');
      up.textContent = JSON.stringify(u.uploads, null, 2);
    } catch (e) { up.textContent = 'Gagal: ' + e.message; }
  };
}

EF.renderHome = renderHome;

const prevGo = EF.go;
EF.go = function (view) {
  if (view === 'home') {
    EF.S.view = 'home';
    $$('.nav button').forEach(b => b.classList.toggle('on', b.getAttribute('data-view') === 'home'));
    const crumb = $('#crumb'); if (crumb) crumb.textContent = 'Satu Perintah';
    const chip = $('#chip'); if (chip) chip.textContent = 'tanpa API key · Ollama / Bridge';
    renderHome();
    const side = $('#side'); if (side) side.classList.remove('open');
    const scrim = $('#scrim'); if (scrim) scrim.hidden = true;
    return;
  }
  if (typeof prevGo === 'function') return prevGo(view);
};

function bootHome() {
  if (!EF.Provider || !EF.Orchestrator || !EF.S) {
    setTimeout(bootHome, 40);
    return;
  }
  EF.go('home');
}
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => setTimeout(bootHome, 60));
} else {
  setTimeout(bootHome, 60);
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-view="home"]');
  if (b) { e.preventDefault(); e.stopPropagation(); EF.go('home'); }
}, true);

})();
