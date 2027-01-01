/* ESBV — review isi tiap adegan SEBELUM klip dirakit menjadi video final.
   Alasan: QC otomatis hanya memeriksa file (bukan layar hitam, bukan beku). Ia tidak bisa tahu apakah
   isi klip sesuai prompt. Mata manusia adalah satu-satunya pemeriksa isi, jadi pemeriksaan itu dipindah
   ke SEBELUM perakitan: adegan yang salah bisa diulang satu per satu tanpa mengulang semuanya. */
(() => {
'use strict';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
window.EF = window.EF || {};

/**
 * @param host     elemen penampung
 * @param opts     { API, id, job, onChange }   onChange() dipanggil setelah aksi agar pemanggil memulai polling lagi
 */
window.EF.renderSceneReview = function (host, { API, id, job, onChange }) {
  const t = Date.now();
  const must = job.scenes.filter(s => s.needsReview).map(s => s.n);
  host.innerHTML = `<div style="margin-top:.9rem">
    <h3 style="margin:0 0 .3rem;font-size:1rem">Periksa isi tiap adegan</h3>
    <p style="font-size:.85rem;opacity:.85;margin:0 0 .6rem">Putar klip dan cocokkan dengan prompt. Klip yang salah (bukan Raja/lokasi yang dimaksud, video contoh, dll.) → klik <b>Ulangi adegan</b>. Hanya adegan itu yang dibuat ulang; klip yang sama persis tidak akan terpilih lagi.</p>
    ${must.length ? `<div style="font-size:.82rem;color:#b45309;margin-bottom:.6rem">Adegan ${must.join(', ')}: hasilnya tidak bisa dicocokkan otomatis dengan prompt. Wajib dilihat dulu.</div>` : ''}
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:.8rem">
    ${job.scenes.map(s => `<div style="border:1px solid var(--border,#2a3a3a);border-radius:10px;padding:.55rem;${s.needsReview ? 'border-color:#b45309;' : ''}">
      <div style="font-size:.82rem;margin-bottom:.3rem"><b>Adegan ${s.n}</b>${s.title ? ' · ' + esc(s.title) : ''} · ${esc(String(s.sec))} dtk · ${esc(s.provider || '')}
        <span style="padding:1px 6px;border-radius:99px;font-size:.7rem;background:${s.verified === 'prompt-echo' ? '#065f46' : '#92400e'};color:#fff">${s.verified === 'prompt-echo' ? 'cocok prompt' : 'belum terverifikasi'}</span></div>
      ${s.hasClip ? `<video controls playsinline preload="metadata" style="width:100%;max-height:340px;background:#000;border-radius:8px" src="${API}/video/${id}/scene/${s.n}/clip?t=${t}"></video>` : '<div style="opacity:.6">klip tidak tersedia</div>'}
      ${s.note ? `<div style="font-size:.76rem;opacity:.8;margin-top:.25rem">${esc(s.note)}</div>` : ''}
      <details style="margin-top:.3rem;font-size:.76rem"><summary>Prompt yang dikirim ke provider</summary><pre style="white-space:pre-wrap;margin:.3rem 0 0">${esc(s.sentPrompt || '')}</pre></details>
      <div style="display:flex;gap:.5rem;align-items:center;margin-top:.4rem;flex-wrap:wrap">
        ${s.needsReview ? `<label style="font-size:.78rem"><input type="checkbox" class="sr-seen" data-n="${s.n}"> sudah saya periksa</label>` : ''}
        <button class="b d sr-redo" data-n="${s.n}" style="margin-left:auto">↻ Ulangi adegan</button>
      </div></div>`).join('')}
    </div>
    <div style="margin-top:.8rem;display:flex;gap:.6rem;align-items:center;flex-wrap:wrap">
      <button class="b-primary b p" id="sr-approve">✓ Semua klip sesuai — rakit video</button>
      <span id="sr-msg" style="font-size:.82rem"></span>
    </div></div>`;
  const msg = host.querySelector('#sr-msg'), approve = host.querySelector('#sr-approve');
  const gate = () => { const left = must.filter(n => !host.querySelector(`.sr-seen[data-n="${n}"]`)?.checked); approve.disabled = left.length > 0; msg.textContent = left.length ? `Centang dulu adegan ${left.join(', ')}.` : ''; };
  host.querySelectorAll('.sr-seen').forEach(c => { c.onchange = gate; }); gate();
  const post = async (path, body) => { const r = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }); const j = await r.json().catch(() => ({})); if (!r.ok || j.ok === false) throw new Error(j.error || 'HTTP ' + r.status); return j; };
  host.querySelectorAll('.sr-redo').forEach(b => { b.onclick = async () => {
    const reason = prompt(`Kenapa adegan ${b.dataset.n} salah? (opsional, untuk catatan)`, 'isi tidak sesuai prompt');
    if (reason === null) return;
    b.disabled = true;
    try { await post(`/video/${id}/scene/${b.dataset.n}/redo`, { reason }); host.innerHTML = '<p style="font-size:.85rem">Adegan dibuat ulang…</p>'; onChange && onChange(); }
    catch (e) { msg.textContent = 'Gagal: ' + e.message; b.disabled = false; }
  }; });
  approve.onclick = async () => {
    approve.disabled = true; msg.textContent = 'Merakit video…';
    try { await post(`/video/${id}/scenes/approve`); host.innerHTML = '<p style="font-size:.85rem">Merakit video final…</p>'; onChange && onChange(); }
    catch (e) { msg.textContent = 'Gagal: ' + e.message; approve.disabled = false; }
  };
};
})();
