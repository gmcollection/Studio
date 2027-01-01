(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = (d) => `<svg viewBox="0 0 24 24">${d}</svg>`;
const I = {
  home: ic('<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>'),
  film: ic('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>'),
  bolt: ic('<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>'),
  term: ic('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M13 15h4"/>'),
  gear: ic('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 01-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 010-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 014 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 010 4h-.1a1.7 1.7 0 00-1.5 1z"/>'),
  scissors: ic('<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12"/>'),
  users: ic('<circle cx="9" cy="8" r="3.5"/><path d="M2 21a7 7 0 0114 0M16 4.5a3.5 3.5 0 010 7M22 21a6 6 0 00-4-5.6"/>'),
  server: ic('<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>'),
  globe: ic('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/>'),
  play: ic('<path d="M7 4l13 8-13 8z"/>'),
};

// ------------------------------------------------------------------ util
async function api(path, opt = {}) {
  try {
    const r = await fetch(path, { ...opt, headers: { 'Content-Type': 'application/json' }, body: opt.body ? JSON.stringify(opt.body) : undefined });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + r.status));
    return d;
  } catch (e) { toast(e.message, true); throw e; }
}
function toast(msg, bad) {
  const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = msg; $('#toasts').append(t);
  setTimeout(() => { t.style.opacity = 0; t.style.transition = '.4s'; setTimeout(() => t.remove(), 450); }, bad ? 6000 : 3200);
}
const ago = (ms) => { if (!ms) return '-'; const s = Math.max(0, (Date.now() - ms) / 1000); if (s < 60) return 'baru saja'; if (s < 3600) return Math.floor(s / 60) + ' mnt lalu'; if (s < 86400) return Math.floor(s / 3600) + ' jam lalu'; return Math.floor(s / 86400) + ' hari lalu'; };
const dur = (a, b) => { const s = Math.round(((b || Date.now()) - a) / 1000); return s < 60 ? s + ' dtk' : Math.floor(s / 60) + ' mnt ' + (s % 60) + ' dtk'; };
function countUp(el, to) {
  const from = Number(el.dataset.v || 0); el.dataset.v = to; if (from === to) { el.textContent = to; return; }
  const t0 = performance.now(), D = 700;
  const step = (t) => { const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3); el.textContent = Math.round(from + (to - from) * e); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

// ------------------------------------------------------------------ navigasi
const PAGES = [
  { id: 'home', label: 'Beranda', icon: I.home, sub: 'Ringkasan semua mesin' },
  { id: 'vp', label: 'Video Panjang', icon: I.film, sub: 'Topik → naskah → Google Vids → YouTube' },
  { id: 'esbv', label: 'ESBV Studio', icon: I.bolt, sub: 'Video AI pendek, klip, riset kompetitor' },
  { id: 'con', label: 'Konsol', icon: I.term, sub: 'Log langsung semua proses' },
  { id: 'set', label: 'Pengaturan', icon: I.gear, sub: 'Konfigurasi & kesiapan sistem' },
];
let page = 'home', ov = null;
$('#nav').innerHTML = PAGES.map((p, i) => `<button data-p="${p.id}">${p.icon}<span>${p.label}</span><span class="badge" id="bd-${p.id}" hidden></span></button>`).join('');
function go(id, push = true) {
  if (!PAGES.some((p) => p.id === id)) id = 'home'; page = id;
  $$('.page').forEach((el) => el.classList.toggle('on', el.id === 'p-' + id));
  $$('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.p === id));
  const p = PAGES.find((x) => x.id === id); $('#title').textContent = p.label; $('#sub').textContent = p.sub;
  if (push) history.replaceState(null, '', '#' + id);
  $('#side').classList.remove('on');
  if (id === 'vp') loadProjects(); if (id === 'esbv') renderEsbv(true); if (id === 'con') renderJobList(); if (id === 'set') loadCfg();
}
document.addEventListener('click', (e) => {
  const n = e.target.closest('[data-p]'); if (n) return go(n.dataset.p);
  const g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); go(g.dataset.go); }
});
$('#menuBtn').onclick = () => $('#side').classList.toggle('on');

// ------------------------------------------------------------------ kartu: sorot mengikuti kursor
document.addEventListener('pointermove', (e) => {
  const c = e.target.closest?.('.card'); if (!c) return; const r = c.getBoundingClientRect();
  c.style.setProperty('--mx', e.clientX - r.left + 'px'); c.style.setProperty('--my', e.clientY - r.top + 'px');
});

// ------------------------------------------------------------------ latar partikel neon
(function fx() {
  const cv = $('#fx'), ctx = cv.getContext('2d'); if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let W, H, P = [], mouse = { x: -999, y: -999 };
  const resize = () => { W = cv.width = innerWidth; H = cv.height = innerHeight; P = Array.from({ length: Math.min(90, Math.floor(W * H / 20000)) }, () => ({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - .5) * .25, vy: (Math.random() - .5) * .25, r: Math.random() * 1.6 + .6 })); };
  addEventListener('resize', resize); addEventListener('pointermove', (e) => { mouse = { x: e.clientX, y: e.clientY }; }); resize();
  (function loop() {
    if (!document.hidden) {
      ctx.clearRect(0, 0, W, H);
      for (const p of P) {
        p.x += p.vx; p.y += p.vy; if (p.x < 0 || p.x > W) p.vx *= -1; if (p.y < 0 || p.y > H) p.vy *= -1;
        const dm = Math.hypot(p.x - mouse.x, p.y - mouse.y); if (dm < 140) { p.x += (p.x - mouse.x) * .004; p.y += (p.y - mouse.y) * .004; }
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fillStyle = 'rgba(80,200,255,.75)'; ctx.shadowColor = '#22d3ff'; ctx.shadowBlur = 10; ctx.fill();
      }
      ctx.shadowBlur = 0;
      for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
        const d = Math.hypot(P[i].x - P[j].x, P[i].y - P[j].y);
        if (d < 130) { ctx.strokeStyle = `rgba(59,130,255,${(1 - d / 130) * .35})`; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(P[i].x, P[i].y); ctx.lineTo(P[j].x, P[j].y); ctx.stroke(); }
      }
      for (const p of P) { const d = Math.hypot(p.x - mouse.x, p.y - mouse.y); if (d < 160) { ctx.strokeStyle = `rgba(34,211,255,${(1 - d / 160) * .6})`; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(mouse.x, mouse.y); ctx.stroke(); } }
    }
    requestAnimationFrame(loop);
  })();
})();
setInterval(() => { $('#clock').textContent = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); }, 1000);

// ------------------------------------------------------------------ ringkasan (poll)
async function poll() {
  if (document.hidden) return;
  try { const r = await fetch('/api/overview'); ov = await r.json(); renderOverview(); $('#sideinfo').textContent = 'Terhubung'; }
  catch { $('#sideinfo').textContent = 'Dashboard terputus'; }
}
function pill(label, cls, title = '') { return `<span class="pill ${cls}" title="${esc(title)}"><i></i>${esc(label)}</span>`; }
function renderOverview() {
  const o = ov, b = o.services.bridge, w = o.services.web, t = o.tools;
  $('#pills').innerHTML = pill('Bridge ' + (b.up ? 'aktif' : 'mati'), b.up ? 'up' : 'down', 'port ' + b.port)
    + pill('Python ' + (t.python ? 'siap' : 'belum'), t.python ? 'up' : 'down', t.python || 'Pasang dari python.org')
    + pill('Node ' + t.node, 'up') + pill('FFmpeg ' + (t.ffmpeg ? 'siap' : 'belum'), t.ffmpeg ? 'up' : 'warn', t.ffmpeg || 'winget install Gyan.FFmpeg');
  const run = o.jobs.filter((j) => j.status === 'running').length;
  const bd = $('#bd-con'); bd.hidden = !run; bd.textContent = run;

  // statistik
  const vp = o.vp, gr = o.esbv.growth, fo = o.esbv.failover;
  const followToday = gr ? Object.values(gr.today || {}).reduce((a, x) => a + (x.done || 0), 0) : 0;
  const stat = [
    ['Video panjang', vp.total, `${vp.done} selesai · ${vp.active} berjalan`],
    ['Job video AI', o.esbv.videoJobs.length, o.esbv.videoJobs.filter((j) => j.parked).length + ' diparkir'],
    ['Klip pendek', o.esbv.clips.length, 'AI Clip Studio'],
    ['Follow hari ini', followToday, gr ? 'riset kompetitor' : 'bridge belum aktif'],
  ];
  if (!$('#stats').children.length) $('#stats').innerHTML = stat.map((s, i) => `<div class="card stat"><div class="l">${s[0]}</div><div class="v" id="sv${i}">0</div><div class="t" id="st${i}"></div></div>`).join('');
  stat.forEach((s, i) => { countUp($('#sv' + i), s[1]); $('#st' + i).textContent = s[2]; });

  // layanan
  const svc = [
    { k: 'bridge', n: 'ESBV Bridge', d: b.up && b.legacy ? 'VERSI LAMA masih berjalan: jalankan esbv\\TUTUP-BRIDGE-LAMA.bat lalu nyalakan lagi' : b.up ? `v${b.version || '?'} · port ${b.port} · ${(b.targets || []).join(', ')}` : 'Mengendalikan Gemini/ChatGPT/Claude/Grok lewat browser tersimpan', up: b.up, icon: I.server, managed: b.managed },
    { k: 'web', n: 'ESBV Web', d: w.up ? `tampilan ESBV · port ${w.port}` : 'Tampilan ESBV (disajikan oleh dashboard)', up: w.up, icon: I.globe, managed: true, builtin: true },
    { k: 'vp', n: 'Video Panjang', d: t.python ? (t.vpReady ? 'Python siap · pustaka terpasang' : 'Python siap · belum ada pemeriksaan awal') : 'Python belum terpasang', up: !!t.python, icon: I.film, managed: true, builtin: true },
  ];
  $('#svcNote').textContent = svc.filter((s) => s.up).length + '/' + svc.length + ' aktif';
  $('#svcList').innerHTML = svc.map((s) => `<div class="svc ${s.up ? 'up' : ''}"><div class="ic">${s.icon}</div><div><div class="n">${s.n} <span class="tag ${s.up ? 'ok' : 'bad'}">${s.up ? 'aktif' : 'mati'}</span></div><div class="d">${esc(s.d)}</div></div>
    <div class="b">${s.builtin ? '' : (s.up ? `<button class="btn sm bad" data-svc="${s.k}" data-do="stop">Matikan</button>` : `<button class="btn sm pri" data-svc="${s.k}" data-do="start">Nyalakan</button>`)}</div></div>`).join('');

  // proyek terbaru
  $('#homeProj').innerHTML = vp.recent.length ? vp.recent.map(projCard).join('') : '<div class="empty">Belum ada video panjang. Mulai dari menu Video Panjang.</div>';
  // provider
  const pr = o.esbv.providers;
  $('#provNote').textContent = pr.length ? pr.filter((p) => p.available).length + '/' + pr.length + ' tersedia' : '';
  $('#prov').innerHTML = pr.length ? pr.map((p) => `<div class="${p.available ? '' : 'off'}"><b><i></i>${esc(p.label || p.name)}</b><small>${p.available ? 'siap dipakai' : esc(p.why || 'istirahat')}</small></div>`).join('') : '<div class="empty" style="grid-column:1/-1">Nyalakan ESBV Bridge untuk melihat mesin video AI.</div>';
  const parked = fo?.parked?.length || 0;
  $('#esbvExtra').innerHTML = fo ? `<span class="tag ${parked ? 'warn' : 'ok'}">Failover: ${parked ? parked + ' job diparkir' : 'normal'}</span> <span class="tag">Diposting otomatis: ${fo.stats?.posted ?? 0}</span>` : '';
  // aktivitas
  $('#homeJobs').innerHTML = jobRows(o.jobs.slice(0, 6)) || '<div class="empty">Belum ada proses yang dijalankan dari dashboard.</div>';
  if (page === 'con') renderJobList();
  if (page === 'esbv') renderEsbv(false);
}
function tagFor(s) { return { running: ['run', 'berjalan'], done: ['ok', 'selesai'], failed: ['bad', 'gagal'], stopped: ['warn', 'dihentikan'] }[s] || ['', s]; }
function jobRows(list) {
  return list.map((j) => { const [c, l] = tagFor(j.status); return `<div class="svc"><div><div class="n">${esc(j.title)}</div><div class="d">#${j.id} · ${ago(j.start)} · ${dur(j.start, j.end)}</div></div><div class="b"><span class="tag ${c}">${l}</span><button class="btn sm" data-job="${j.id}">Log</button></div></div>`; }).join('');
}
document.addEventListener('click', async (e) => {
  const s = e.target.closest('[data-svc]'); if (s) { try { await api(`/api/service/${s.dataset.svc}/${s.dataset.do}`, { method: 'POST' }); toast(s.dataset.do === 'start' ? 'Menyalakan layanan… (lihat Konsol)' : 'Layanan dimatikan'); setTimeout(poll, 1500); setTimeout(poll, 5000); } catch {} return; }
  const j = e.target.closest('[data-job]'); if (j) { selectJob(j.dataset.job); go('con'); }
});
$('#startAll').onclick = async () => {
  if (ov && !ov.services.bridge.up) { try { await api('/api/service/bridge/start', { method: 'POST' }); toast('ESBV Bridge dinyalakan'); } catch {} }
  toast('Semua layanan siap: dashboard sudah menyajikan ESBV Web'); setTimeout(poll, 2500);
};

// ------------------------------------------------------------------ mulai cepat
$('#tiles').innerHTML = [
  ['Video panjang', 'film', 'Topik jadi video bernarasi', () => { go('vp'); setTimeout(() => $('#vpTopik').focus(), 80); }],
  ['Satu Perintah', 'bolt', 'Konten & video AI via ESBV', () => esbvOpen('index.html')],
  ['AI Clip Studio', 'scissors', 'Potong video jadi klip', () => esbvOpen('repurpose.html')],
  ['Riset & Follow', 'users', 'Cari akun sejenis, follow', () => esbvOpen('growth.html')],
].map((t, i) => `<button class="tile" data-tile="${i}">${I[t[1]]}<b>${t[0]}</b><span>${t[2]}</span></button>`).join('');
const TILE_ACT = [() => { go('vp'); setTimeout(() => $('#vpTopik').focus(), 80); }, () => esbvOpen('index.html'), () => esbvOpen('repurpose.html'), () => esbvOpen('growth.html')];
$$('.tile').forEach((b) => b.onclick = TILE_ACT[b.dataset.tile]);

// ------------------------------------------------------------------ video panjang
let seg = { vpUnggah: 'privat' };
function bindSeg(id, onchange) { const el = $('#' + id); el.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; $$('button', el).forEach((x) => x.classList.toggle('on', x === b)); onchange?.(b.dataset.v); }; }
bindSeg('vpUnggah', (v) => { seg.vpUnggah = v; });
$('#vpMenit').oninput = (e) => { $('#vpMenitV').textContent = e.target.value; };
$('#vpGo').onclick = async () => {
  const topik = $('#vpTopik').value.trim(); if (!topik) { toast('Isi topik video dulu', true); return $('#vpTopik').focus(); }
  if (seg.vpUnggah === 'publik' && !confirm('Video akan LANGSUNG PUBLIK di YouTube setelah jadi. Lanjutkan?')) return;
  try { const d = await api('/api/vp/new', { method: 'POST', body: { topik, menit: +$('#vpMenit').value, unggah: seg.vpUnggah, naskah: $('#vpNaskah').value.trim() } });
    toast('Produksi dimulai'); selectJob(d.job.id); go('con'); poll(); } catch {}
};
for (const [id, path, msg] of [['vpLogin', '/api/vp/login', 'Jendela login dibuka'], ['vpTest', '/api/vp/test', 'Uji dimulai'], ['vpSetup', '/api/vp/setup', 'Pemeriksaan awal dimulai']])
  $('#' + id).onclick = async () => { try { const d = await api(path, { method: 'POST' }); toast(msg); selectJob(d.job.id); go('con'); poll(); } catch {} };

function projCard(p) {
  const pipe = p.steps.map((s) => `<span class="st ${s.ok ? 'ok' : (s.part > 0 ? 'part' : '')}">${s.ok ? '✓' : (s.part > 0 ? Math.round(s.part * 100) + '%' : '○')} ${s.label}</span>`).join('');
  return `<div class="proj"><div class="hd"><div><b>${esc(p.title)}</b><small>${esc(p.label)} · ${ago(p.mtime)}${p.minutes ? ' · ' + p.minutes + ' mnt' : ''}</small></div>
    <div class="r">${p.running ? '<span class="tag run">berjalan</span>' : ''}</div></div>
    <div class="bar"><i style="width:${p.pct || 2}%"></i></div><div class="pipe">${pipe}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" data-detail="${esc(p.name)}">Detail</button>${p.pct < 100 ? `<button class="btn sm pri" data-resume="${esc(p.name)}" ${p.running ? 'disabled' : ''}>Lanjutkan</button>` : ''}${p.mp4 ? `<button class="btn sm" data-play="${esc(p.name)}|${esc(p.mp4)}">▶ Putar</button>` : ''}</div></div>`;
}
let projTimer = null;
async function loadProjects() {
  try { const d = await (await fetch('/api/projects')).json(); $('#vpCount').textContent = d.projects.length + ' proyek';
    $('#vpList').innerHTML = d.projects.length ? d.projects.map(projCard).join('') : '<div class="empty" style="grid-column:1/-1">Belum ada proyek. Isi form di atas lalu tekan Mulai produksi.</div>'; } catch {}
  clearTimeout(projTimer); if (page === 'vp') projTimer = setTimeout(loadProjects, 5000);
}
document.addEventListener('click', async (e) => {
  const r = e.target.closest('[data-resume]'); if (r) { const unggah = seg.vpUnggah; try { const d = await api('/api/vp/resume', { method: 'POST', body: { project: r.dataset.resume } }); toast('Dilanjutkan'); selectJob(d.job.id); go('con'); poll(); } catch {} return; }
  const dt = e.target.closest('[data-detail]'); if (dt) return openDetail(dt.dataset.detail);
  const pl = e.target.closest('[data-play]'); if (pl) { const [n, f] = pl.dataset.play.split('|'); openDrawer(n, `<video controls autoplay src="/media/${encodeURIComponent(n)}/${encodeURIComponent(f)}"></video>`); }
});

// ------------------------------------------------------------------ drawer
function openDrawer(title, html) { $('#drTitle').textContent = title; $('#drBody').innerHTML = html; $('#drawer').classList.add('on'); $('#scrim').classList.add('on'); }
function closeDrawer() { $('#drawer').classList.remove('on'); $('#scrim').classList.remove('on'); $('#drBody').innerHTML = ''; }
$('#drClose').onclick = closeDrawer; $('#scrim').onclick = () => { closeDrawer(); closePal(); };
async function openDetail(name) {
  try {
    const { project: p } = await (await fetch('/api/projects/' + encodeURIComponent(name))).json();
    const mp4 = p.files.find((f) => f.path.toLowerCase().endsWith('.mp4') && !f.path.includes('/'));
    const sc = p.scenes.map((s) => `<div class="scene"><small>SCENE ${esc(s.id)}${s.section ? ' · ' + esc(s.section) : ''}</small> <b>${esc(s.title)}</b><p>${esc(s.narration.slice(0, 420))}${s.narration.length > 420 ? '…' : ''}</p></div>`).join('');
    const yt = p.social?.youtube;
    openDrawer(p.title, `${mp4 ? `<video controls src="/media/${encodeURIComponent(p.name)}/${encodeURIComponent(mp4.path)}"></video>` : ''}
      <dl class="kv"><dt>Status</dt><dd>${esc(p.status.label)}</dd><dt>Topik</dt><dd>${esc(p.topic || '-')}</dd><dt>Durasi target</dt><dd>${p.minutes || '-'} menit</dd><dt>Folder</dt><dd><code>projects\\${esc(p.name)}</code></dd></dl>
      ${yt ? `<h3 style="margin:18px 0 8px;color:var(--neon)">Metadata YouTube</h3><div class="scene"><b>${esc(yt.judul || yt.title || '')}</b><p style="white-space:pre-wrap">${esc((yt.deskripsi || '').slice(0, 700))}</p></div>` : ''}
      ${p.plan ? `<h3 style="margin:18px 0 8px;color:var(--neon)">Rencana (periksa dulu)</h3><div class="scene"><pre class="plain">${esc(p.plan.slice(0, 2500))}</pre></div>` : ''}
      <h3 style="margin:18px 0 8px;color:var(--neon)">Scene (${p.scenes.length})</h3>${sc || '<div class="empty">Belum ada scene.</div>'}`);
  } catch { toast('Gagal membuka detail', true); }
}

// ------------------------------------------------------------------ ESBV (disajikan dashboard, tema ikut neon)
const ESBV_TABS = [['Satu Perintah', 'index.html'], ['AI Clip Studio', 'repurpose.html'], ['Riset & Follow', 'growth.html']];
let esbvFile = 'index.html', esbvKey = '';
function esbvBase() { return ov && ov.services.web.up && ov.services.web.shared ? `${location.protocol}//${location.hostname}:${ov.services.web.port}/` : '/esbv/'; }
function esbvOpen(file) { esbvFile = file; go('esbv'); const f = $('#esbvFrame'); if (f) f.src = esbvBase() + file; }
function renderEsbv(force) {
  const key = (ov ? ov.services.bridge.up : 'x') + '|' + esbvBase();
  if (!$('#esbvTabs').children.length || force) {
    $('#esbvTabs').innerHTML = ESBV_TABS.map(([l, f]) => `<button class="btn sm ${f === esbvFile ? 'pri' : ''}" data-ef="${f}">${l}</button>`).join('')
      + '<span style="flex:1"></span><span id="esbvBr"></span><button class="btn sm" id="esbvOut">Buka di tab baru ↗</button>';
    $('#esbvTabs').onclick = (e) => { const b = e.target.closest('[data-ef]'); if (b) { esbvFile = b.dataset.ef; renderEsbv(true); $('#esbvFrame').src = esbvBase() + esbvFile; } };
    $('#esbvOut').onclick = () => window.open(esbvBase() + esbvFile, '_blank', 'noopener');
  }
  $$('#esbvTabs [data-ef]').forEach((b) => b.classList.toggle('pri', b.dataset.ef === esbvFile));
  const up = ov?.services.bridge.up;
  $('#esbvBr').innerHTML = up ? '<span class="tag ok">Bridge aktif</span>' : '<button class="btn sm pri" data-svc="bridge" data-do="start">Nyalakan Bridge</button>';
  if (!$('#esbvFrame')) { $('#esbvBody').innerHTML = `<iframe id="esbvFrame" title="ESBV" src="${esbvBase()}${esbvFile}"></iframe>`; esbvKey = key; }
}

// ------------------------------------------------------------------ konsol
let curJob = null, es = null;
function renderJobList() {
  const list = ov?.jobs || [];
  $('#jobList').innerHTML = list.length ? list.map((j) => { const [c, l] = tagFor(j.status); return `<div class="job ${j.id === curJob ? 'on' : ''}" data-job2="${j.id}"><b>${esc(j.title)}</b><small>#${j.id} · ${ago(j.start)} · </small><span class="tag ${c}">${l}</span></div>`; }).join('') : '<div class="empty">Belum ada proses.<br>Mulai video atau nyalakan layanan.</div>';
}
$('#jobList').onclick = (e) => { const j = e.target.closest('[data-job2]'); if (j) selectJob(j.dataset.job2); };
function logLine(e) {
  const d = document.createElement('div'); const cls = e.s === 'err' ? 'e' : e.s === 'sys' ? 's' : e.s === 'in' ? 'i' : '';
  d.innerHTML = `<span class="t">${new Date(e.t).toLocaleTimeString('id-ID')}</span><span class="${cls}">${esc(e.l)}</span>`;
  const L = $('#log'); const stick = L.scrollTop + L.clientHeight > L.scrollHeight - 40; L.append(d); if (L.children.length > 1500) L.firstChild.remove(); if (stick) L.scrollTop = L.scrollHeight;
}
function selectJob(id) {
  curJob = id; es?.close(); $('#log').innerHTML = ''; renderJobList();
  const j = ov?.jobs.find((x) => x.id === id);
  $('#conTitle').textContent = j ? j.title : 'Proses #' + id; $('#conStop').hidden = false;
  es = new EventSource(`/api/jobs/${id}/stream`);
  es.onmessage = (m) => logLine(JSON.parse(m.data));
  es.addEventListener('end', (m) => { const d = JSON.parse(m.data); const [c, l] = tagFor(d.status); $('#conTag').innerHTML = `<span class="tag ${c}">${l}</span>`; $('#conStop').hidden = true; es.close(); poll(); });
  $('#conTag').innerHTML = '<span class="tag run">berjalan</span>';
}
$('#conStop').onclick = async () => { if (curJob) try { await api(`/api/jobs/${curJob}/stop`, { method: 'POST' }); toast('Menghentikan…'); } catch {} };
$('#conForm').onsubmit = async (e) => { e.preventDefault(); if (!curJob) return; const v = $('#conIn').value; $('#conIn').value = ''; try { await api(`/api/jobs/${curJob}/input`, { method: 'POST', body: { text: v } }); } catch {} };

// ------------------------------------------------------------------ pengaturan
let cfgState = {};
bindSeg('cfgMode', (v) => { cfgState.mode = v; }); bindSeg('cfgAfter', (v) => { cfgState.setelah_selesai = v; });
$('#cfgMenit').oninput = (e) => { $('#cfgMenitV').textContent = e.target.value; };
async function loadCfg() {
  const { cfg } = await (await fetch('/api/config')).json(); cfgState = { mode: cfg.mode, setelah_selesai: String(cfg.setelah_selesai) };
  $$('#cfgMode button').forEach((b) => b.classList.toggle('on', b.dataset.v === cfg.mode)); $$('#cfgAfter button').forEach((b) => b.classList.toggle('on', b.dataset.v === String(cfg.setelah_selesai)));
  $('#cfgMenit').value = cfg.default_menit; $('#cfgMenitV').textContent = cfg.default_menit; $('#cfgPeriksa').checked = !!cfg.periksa_naskah;
  if (ov) { const t = ov.tools; const row = (n, ok, d) => `<div class="svc"><div><div class="n">${n}</div><div class="d">${esc(d)}</div></div><div class="b"><span class="tag ${ok ? 'ok' : 'bad'}">${ok ? 'siap' : 'belum'}</span></div></div>`;
    $('#toolList').innerHTML = row('Node.js', true, t.node) + row('Python', !!t.python, t.python || 'python.org, centang Add to PATH') + row('FFmpeg', !!t.ffmpeg, t.ffmpeg || 'winget install Gyan.FFmpeg') + row('Pustaka ESBV Bridge', t.bridgeDeps, t.bridgeDeps ? 'terpasang' : 'dipasang otomatis saat Bridge pertama dinyalakan') + row('Pemeriksaan awal Video Panjang', t.vpReady, t.vpReady ? 'selesai' : 'jalankan "Pasang pustaka" di menu Video Panjang'); }
}
$('#cfgSave').onclick = async () => { try { await api('/api/config', { method: 'POST', body: { ...cfgState, default_menit: +$('#cfgMenit').value, periksa_naskah: $('#cfgPeriksa').checked } }); toast('Pengaturan tersimpan'); poll(); } catch {} };

// ------------------------------------------------------------------ palet perintah
const CMDS = [
  ...PAGES.map((p, i) => ({ l: 'Buka ' + p.label, k: String(i + 1), f: () => go(p.id) })),
  { l: 'Buat video panjang baru', k: '', f: () => { go('vp'); setTimeout(() => $('#vpTopik').focus(), 80); } },
  { l: 'ESBV · Satu Perintah', k: '', f: () => esbvOpen('index.html') }, { l: 'ESBV · AI Clip Studio', k: '', f: () => esbvOpen('repurpose.html') }, { l: 'ESBV · Riset Kompetitor & Follow', k: '', f: () => esbvOpen('growth.html') },
  { l: 'Nyalakan ESBV Bridge', k: '', f: () => api('/api/service/bridge/start', { method: 'POST' }).then(() => { toast('Bridge dinyalakan'); poll(); }) },
  { l: 'Login akun video panjang', k: '', f: () => $('#vpLogin').click() }, { l: 'Cek masalah (uji otomatis)', k: '', f: () => $('#vpTest').click() },
];
let palSel = 0, palList = CMDS;
function renderPal() { $('#palList').innerHTML = palList.map((c, i) => `<li class="${i === palSel ? 'on' : ''}" data-i="${i}">${esc(c.l)}<small>${c.k ? '<span class="kbd">' + c.k + '</span>' : ''}</small></li>`).join('') || '<li>Tidak ada hasil</li>'; }
function openPal() { $('#pal').classList.add('on'); $('#scrim').classList.add('on'); $('#palIn').value = ''; palList = CMDS; palSel = 0; renderPal(); $('#palIn').focus(); }
function closePal() { $('#pal').classList.remove('on'); if (!$('#drawer').classList.contains('on')) $('#scrim').classList.remove('on'); }
$('#palIn').oninput = (e) => { const q = e.target.value.toLowerCase(); palList = CMDS.filter((c) => c.l.toLowerCase().includes(q)); palSel = 0; renderPal(); };
$('#palIn').onkeydown = (e) => {
  if (e.key === 'ArrowDown') { palSel = Math.min(palList.length - 1, palSel + 1); renderPal(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { palSel = Math.max(0, palSel - 1); renderPal(); e.preventDefault(); }
  else if (e.key === 'Enter') { const c = palList[palSel]; closePal(); c?.f(); }
};
$('#palList').onclick = (e) => { const li = e.target.closest('[data-i]'); if (li) { const c = palList[+li.dataset.i]; closePal(); c.f(); } };
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#pal').classList.contains('on') ? closePal() : openPal(); return; }
  if (e.key === 'Escape') { closePal(); closeDrawer(); return; }
  if (/^[1-5]$/.test(e.key) && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !e.ctrlKey && !e.metaKey && !e.altKey) go(PAGES[+e.key - 1].id);
});

// ------------------------------------------------------------------ mulai
addEventListener('hashchange', () => go(location.hash.slice(1), false));
go(location.hash.slice(1) || 'home', false);
poll(); setInterval(poll, 3500);
document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
})();
