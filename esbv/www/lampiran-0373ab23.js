/* ESBV — Lampiran foto/file untuk "Satu Perintah" (disimpan di memori, tidak masuk riwayat) */
(() => {
'use strict';
const EF = window.EF;
const { esc, toast } = EF;

const MAX_FILES = 4;
const MAX_BYTES = 12 * 1024 * 1024;
const TEXT_RE = /\.(txt|md|csv|json|html?|srt)$/i;
const ACCEPT = 'image/*,.pdf,.docx,.txt,.md,.csv,.json,.html,.htm,.srt';
let items = [];
let pending = 0;

const readAsDataUrl = f => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result);
  r.onerror = () => rej(new Error('tidak bisa dibaca'));
  r.readAsDataURL(f);
});

/** Perkecil foto ke maks 1600px JPEG agar cepat diunggah ke AI. */
async function shrinkImage(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.88);
}

/** Ambil teks dari .docx (ZIP) tanpa pustaka tambahan. */
async function docxText(file) {
  const buf = await file.arrayBuffer();
  const v = new DataView(buf);
  let end = buf.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('docx rusak');
  let p = v.getUint32(end + 16, true);
  for (let i = 0; i < v.getUint16(end + 10, true); i++) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), local = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nameLen));
    if (name === 'word/document.xml') {
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      let blob = new Blob([new Uint8Array(buf, start, size)]);
      if (method === 8) blob = await new Response(blob.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
      const xml = (await blob.text()).replace(/<\/w:p>/g, '\n').replace(/<w:tab\/>/g, '\t').replace(/<[^>]+>/g, '');
      const t = document.createElement('textarea'); t.innerHTML = xml;
      return t.value.trim();
    }
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  throw new Error('isi docx tidak ditemukan');
}

async function toItem(f) {
  if (/^image\//.test(f.type)) {
    const dataUrl = await shrinkImage(f);
    return { name: (f.name || 'foto').replace(/\.\w+$/, '') + '.jpg', kind: 'image', mime: 'image/jpeg', data: dataUrl.split(',')[1], thumb: dataUrl };
  }
  if (/\.docx$/i.test(f.name)) return { name: f.name, kind: 'text', text: await docxText(f) };
  if (TEXT_RE.test(f.name)) return { name: f.name, kind: 'text', text: await f.text() };
  if (/\.pdf$/i.test(f.name)) return { name: f.name, kind: 'pdf', mime: 'application/pdf', data: (await readAsDataUrl(f)).split(',')[1] };
  throw new Error('jenis file belum didukung (Excel: simpan dulu sebagai CSV)');
}

async function add(files) {
  for (const f of Array.from(files || [])) {
    if (items.length + pending >= MAX_FILES) { toast(`Maksimal ${MAX_FILES} lampiran`); break; }
    if (f.size > MAX_BYTES) { toast(`${f.name}: lebih dari 12 MB`); continue; }
    pending++;
    try { items.push(await toItem(f)); }
    catch (e) { toast(`${f.name}: ${e.message}`); }
    finally { pending--; }
  }
  draw();
}

function draw() {
  const box = document.getElementById('att-list');
  if (!box) return;
  box.innerHTML = items.map((a, i) => `<span class="att-chip">
    ${a.thumb ? `<img src="${a.thumb}" alt="">` : '<span aria-hidden="true">📄</span>'}
    <span class="att-name">${esc(a.name)}</span>
    <button type="button" data-rm="${i}" aria-label="Hapus ${esc(a.name)}">✕</button></span>`).join('');
}

/** Pasang tombol, daftar lampiran, seret-lepas, dan tempel (Ctrl+V). */
function mount() {
  const input = document.getElementById('att-file');
  const btn = document.getElementById('att-btn');
  const box = btn && btn.closest('.orch-box');
  if (!input || !box) return;
  input.accept = ACCEPT;
  btn.onclick = () => input.click();
  input.onchange = () => { add(input.files).then(() => { input.value = ''; }); };
  box.ondragover = e => { e.preventDefault(); box.classList.add('att-drag'); };
  box.ondragleave = e => { if (!box.contains(e.relatedTarget)) box.classList.remove('att-drag'); };
  box.ondrop = e => { e.preventDefault(); box.classList.remove('att-drag'); add(e.dataTransfer.files); };
  box.onpaste = e => { const f = e.clipboardData?.files; if (f?.length) { e.preventDefault(); add(f); } };
  document.getElementById('att-list').onclick = e => {
    const b = e.target.closest('[data-rm]');
    if (b) { items.splice(Number(b.dataset.rm), 1); draw(); }
  };
  draw();
}

EF.Attach = { mount, add, list: () => items.slice(), busy: () => pending > 0 };
})();
