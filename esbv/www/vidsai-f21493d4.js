/* ESBV — Video AI Google Vids: foto -> ChatGPT (prompt) -> Google Vids -> video mulus >10 dtk */
(() => {
'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const API = 'http://127.0.0.1:3921';
const ST = { id: localStorage.getItem('esbv_vids_job') || '', photos: [], timer: null };
const req = async (p, d) => {
  const r = await fetch(API + p, d ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) } : {});
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || 'Bridge HTTP ' + r.status);
  return j;
};
const LABEL = { prompting: 'ChatGPT menulis prompt…', queued: 'Antre', generating: 'Google Vids membuat klip…', assembling: 'Menyambung klip…', waiting_qc: 'Selesai — periksa hasilnya', needs_attention: 'Perlu perhatian', error: 'Error', approved_ready_to_publish: 'Disetujui' };

function render() {
  $('#view').innerHTML = `<div class="pad">
   <div class="eyebrow">ESBV · GOOGLE VIDS VIDEO AI</div><h1>Video AI dari foto (Google Vids)</h1>
   <p class="lead"><strong>Satu perintah:</strong> lampirkan 1–2 foto, tulis perintah, lalu semuanya dikerjakan otomatis — ChatGPT membaca foto &amp; menulis prompt, Google Vids membuat klip (rasio otomatis dari foto 1), klip disambung, dan sambungan diperiksa. Di atas 10 detik, klip dibuat berantai: frame terakhir PERSIS klip sebelumnya menjadi <code>@Gambar1</code> klip berikutnya, dengan orang, pakaian, latar, dan musik dikunci. Klip yang berisi potongan adegan atau tidak menyambung dibuat ulang otomatis.</p>
   <div class="note warn"><strong>Syarat:</strong> bridge menyala, sudah login ChatGPT dan profil Google yang punya Google Vids. Kuota Video AI mengikuti akun Anda.</div>
   <div class="card"><h2>1. Foto &amp; perintah</h2>
    <div class="grid3">
     <label class="f"><span>Foto 1 — acuan utama (menentukan rasio)</span><input id="vd-file" type="file" accept="image/png,image/jpeg,image/webp"></label>
     <label class="f"><span>Foto 2 — opsional (produk/detail/orang kedua)</span><input id="vd-file2" type="file" accept="image/png,image/jpeg,image/webp"></label>
    </div>
    <div id="vd-prev" class="hint" style="margin:8px 0"></div>
    <label class="f"><span>Perintah (ChatGPT &amp; Vids mengerjakan sisanya; boleh menyebut durasi, mis. "25 detik")</span><textarea id="vd-note" rows="3" maxlength="800" placeholder="Contoh: video 25 detik, anak memperagakan celana tactical berjalan pelan lalu berputar, suasana camping, musik santai"></textarea></label>
    <div class="grid3">
     <label class="f"><span>Durasi total (detik) — kosong = ambil dari perintah, bila tidak ada 10 dtk</span><input id="vd-sec" type="number" min="3" max="180" placeholder="otomatis"></label>
     <label class="f"><span>Suara</span><select id="vd-audio"><option value="klip">Suara dari tiap klip Vids</option><option value="musik">Satu musik tanpa putus (file lokal)</option></select></label>
     <label class="f"><span>Bahasa prompt</span><select id="vd-lang"><option value="id">Indonesia</option><option value="en">Inggris</option></select></label>
    </div>
    <label class="f" id="vd-musicrow" hidden><span>Path file musik (mp3/m4a/wav) di komputer ini</span><input id="vd-music" type="text" placeholder="C:\\musik\\latar.mp3"></label>
    <label class="f"><span><input id="vd-anchor" type="checkbox"> Kunci identitas: sertakan foto asli di tiap klip lanjutan (untuk 1 foto; bila Anda memakai 2 foto selalu aktif)</span></label>
    <label class="f"><span>Profil Google yang dipakai untuk pekerjaan ini. Isi satu alamat Gmail atau nomor akun yang ingin dipakai dari <code>bridge/akun-google.json</code>. Satu profil dipakai per pekerjaan. Jika kuota habis, pekerjaan disimpan dan provider alternatif yang diizinkan dapat dicoba; tidak ada rotasi akun untuk melewati batas gratis. Login manual tersimpan pada profil browser persisten.</span><input id="vd-user" type="text" value="" placeholder="pilih satu akun dari akun-google.json"></label><div id="vd-acc" class="hint"></div>
    <div class="row"><button class="b p" id="vd-go">▶ Buat video</button><span id="vd-msg" class="hint"></span></div></div>
   <div class="card" style="margin-top:12px"><h2>2. Proses</h2><div id="vd-job" class="hint">Belum ada pekerjaan.</div></div></div>`;
  $('#vd-audio').onchange = e => { $('#vd-musicrow').hidden = e.target.value !== 'musik'; };
  const asp = (w, h) => (w / h > 1.2 ? 'Lanskap 16:9' : w / h < 0.85 ? 'Potret 9:16' : 'Persegi 1:1');
  const pick = i => e => {
    const f = e.target.files[0]; if (!f) { ST.photos[i] = ''; return paint(); }
    const rd = new FileReader();
    rd.onload = () => { const im = new Image(); im.onload = () => { ST.photos[i] = rd.result; ST.dims = ST.dims || []; ST.dims[i] = [im.width, im.height]; paint(); }; im.src = rd.result; };
    rd.readAsDataURL(f);
  };
  const paint = () => {
    $('#vd-prev').innerHTML = [0, 1].filter(i => ST.photos[i]).map(i => `<img src="${ST.photos[i]}" style="max-height:120px;border-radius:8px;vertical-align:middle;margin-right:6px"> Foto ${i + 1}: ${ST.dims[i][0]}×${ST.dims[i][1]}${i === 0 ? ' → rasio ' + asp(...ST.dims[0]) + ' (otomatis)' : ''}`).join('<br>');
  };
  $('#vd-file').onchange = pick(0); $('#vd-file2').onchange = pick(1);
  req('/video/vids/accounts').then(r => { $('#vd-acc').innerHTML = r.accounts?.length ? 'Profil terdaftar: ' + r.accounts.map(a => `<code>${esc(a.id)}</code> ${a.available ? '✓' : '⏸ istirahat' + (a.until ? ' s.d. ' + new Date(a.until).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '')}`).join(' · ') : ''; }).catch(() => {});
  $('#vd-go').onclick = start;
  if (ST.id) poll();
}
async function start() {
  if (!ST.photos[0]) return ($('#vd-msg').textContent = 'Pilih foto 1 dulu.');
  $('#vd-go').disabled = true; $('#vd-msg').textContent = 'Mengirim ke bridge…';
  try {
    const r = await req('/video/vids/start', { photos: ST.photos.filter(Boolean), command: $('#vd-note').value.trim(), totalSec: +$('#vd-sec').value || 0, anchor: $('#vd-anchor').checked, lang: $('#vd-lang').value,
      audioMode: $('#vd-audio').value, musicFile: $('#vd-music').value.trim(), accounts: $('#vd-user').value.split(/[\s,;]+/).filter(Boolean) });
    ST.id = r.id; localStorage.setItem('esbv_vids_job', r.id);
    $('#vd-msg').textContent = `${r.photos} foto · rasio ${r.aspect} · ${r.totalSec} dtk (dari ${r.durationFrom}) · ${r.segments.length} klip (${r.segments.join('+')} dtk).`;
    poll();
  } catch (e) { $('#vd-msg').textContent = 'Gagal: ' + e.message + ' (bridge menyala?)'; }
  $('#vd-go').disabled = false;
}
function poll() { clearInterval(ST.timer); refresh(); ST.timer = setInterval(refresh, 4000); }
async function refresh() {
  const box = $('#vd-job'); if (!box) return clearInterval(ST.timer);
  try {
    const j = (await req('/video/' + ST.id)).job;
    const seamTxt = s => !s.seam ? '' : s.seam.ok ? ` · <span style="color:#3ddc97">sambungan baik${s.seam.diff != null ? ' (selisih ' + (s.seam.diff * 100).toFixed(1) + '%)' : ''}</span>` : ` · <span style="color:#ffb347">sambungan kurang mulus${s.seam.redos ? ', sudah diulang ' + s.seam.redos + 'x' : ''}</span>`;
    const sc = j.scenes.map(s => `<li><strong>Klip ${s.n}</strong> (${s.sec} dtk) — ${esc(s.status)}${seamTxt(s)}${s.note ? ' · ' + esc(s.note) : ''}<details><summary>prompt</summary><pre style="white-space:pre-wrap">${esc(s.prompt)}</pre></details></li>`).join('');
    const warn = (j.warnings || []).map(w => `<p class="note warn">${esc(w)}</p>`).join('');
    let end = '';
    if (j.status === 'waiting_qc' || j.status === 'approved_ready_to_publish') { end = `<video controls style="max-width:100%;max-height:480px" src="${API}/video/${j.id}/final?t=${Date.now()}"></video><p><a class="b" href="${API}/video/${j.id}/final" download="video-vids.mp4">⬇ Unduh MP4</a></p>`; clearInterval(ST.timer); }
    else if (['needs_attention', 'error'].includes(j.status)) { end = `<p class="note warn">${esc(j.parked?.why || j.error || 'Gagal')}. Bukti layar ada di folder bridge/video-jobs/${j.id}.</p><button class="b p" id="vd-retry">Coba lagi klip yang belum jadi</button>`; }
    box.innerHTML = `<p><strong>${esc(LABEL[j.status] || j.status)}</strong> · rasio ${esc(j.aspect)}${(j.vidsUsers || []).length > 1 ? ` · profil Google ${j.vidsUser} (daftar ${esc(j.vidsUsers.join('→'))}${j.accountSwitches ? ', pindah ' + j.accountSwitches + 'x' : ''})` : ''}</p>${warn}<ol>${sc}</ol>${end}<details><summary>Log</summary><pre style="white-space:pre-wrap;max-height:220px;overflow:auto">${esc((j.log || []).slice(-25).join('\n'))}</pre></details>`;
    const rb = $('#vd-retry'); if (rb) rb.onclick = async () => { await req('/video/retry', { id: j.id }); poll(); };
  } catch (e) { box.textContent = 'Menunggu bridge… ' + e.message; }
}
window.EF = window.EF || {};
window.EF.renderVidsAi = render;
})();
