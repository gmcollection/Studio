import sys as _s, os as _o; _s.path.insert(0, _o.path.dirname(_o.path.dirname(_o.path.abspath(__file__))))  # akar program
"""Kalibrasi Google Vids: merekam daftar tombol/isian yang terlihat di tiap layar editor Vids.
TIDAK mengubah apa pun di video Anda. Anda yang mengklik sendiri; skrip hanya 'memotret' layar + daftar elemen.
Hasilnya (folder projects\\_debug\\vids_kalibrasi) dikirim ke Claude untuk menyusun otomatisasi yang tepat."""
import os, sys, time, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lv import vids, config as C

JS = r"""() => {
  const vis = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0; };
  const sel = 'button,[role=button],[role=menuitem],[role=tab],[role=option],[role=radio],[role=switch],[role=textbox],textarea,input,[contenteditable=true],[data-tooltip],[aria-label]';
  const seen = new Set(), out = [];
  for (const e of document.querySelectorAll(sel)) {
    if (!vis(e)) continue;
    const r = e.getBoundingClientRect();
    const row = {tag: e.tagName.toLowerCase(), role: e.getAttribute('role') || '', aria: (e.getAttribute('aria-label') || '').slice(0, 80),
                 tip: (e.getAttribute('data-tooltip') || '').slice(0, 80), id: e.id || '',
                 teks: (e.innerText || e.value || '').trim().replace(/\s+/g, ' ').slice(0, 60),
                 x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height)};
    const k = JSON.stringify(row); if (seen.has(k)) continue; seen.add(k); out.push(row);
    if (out.length >= 500) break;
  }
  return {url: location.href, judul: document.title, jumlah: out.length, elemen: out};
}"""

STEPS = [
    ("01_beranda", "Beranda Google Vids (daftar video / tombol video baru)."),
    ("02_video_kosong", "Buka sebuah video BARU yang kosong, sampai editor tampil penuh."),
    ("03_panel_voiceover", "Klik 'Voiceover' di panel kanan. Ketik 1 kalimat pendek di kotak skrip (JANGAN klik Generate dulu)."),
    ("04_daftar_suara", "Buka pilihan suara/bahasa di panel Voiceover (pilih Indonesia kalau ada), daftar tampil terbuka."),
    ("05_setelah_generate", "Klik Generate/Insert voiceover sampai suaranya muncul sebagai trek audio di video."),
    ("06_dialog_unggah", "Klik Insert/Sisipkan lalu Unggah, sampai dialog pilih-gambar tampil (jangan pilih file; tutup dengan Batal setelah ENTER)."),
    ("07_transisi", "Tambah 1 scene lagi, lalu buka panel Transisi sampai daftar transisi tampil."),
    ("08_menu_unduh", "Buka menu File lalu Unduh/Download sampai pilihan MP4 tampil (JANGAN klik MP4)."),
]

def main():
    cfg = C.load("config.yaml")
    out = os.path.join(cfg.get("projects_dir", "projects"), "_debug", "vids_kalibrasi", time.strftime("%Y%m%d_%H%M%S"))
    os.makedirs(out, exist_ok=True)
    with vids._pw()() as p:
        ctx = vids.open_context(p, cfg, role="ai")
        pg = ctx.pages[0] if ctx.pages else ctx.new_page()
        pg.goto(vids.VIDS_URL)
        print("\nJendela Chromium terbuka di Google Vids. Ikuti tiap langkah di bawah, klik sendiri di jendela itu,")
        print("lalu kembali ke sini dan tekan ENTER untuk 'memotret'. Ketik 'lewati' bila langkah tidak ada/tidak bisa.\n")
        for name, how in STEPS:
            print("LANGKAH %s\n   %s" % (name, how))
            if input("   ENTER = simpan layar ini | lewati = lewati > ").strip().lower() == "lewati":
                continue
            # Vids kadang membuka editor di tab baru: pakai tab terakhir yang masih terbuka
            pages = [x for x in ctx.pages if not x.is_closed()]
            cur = pages[-1] if pages else pg
            try:
                d = cur.evaluate(JS)
                with open(os.path.join(out, name + ".json"), "w", encoding="utf-8") as f: json.dump(d, f, ensure_ascii=False, indent=1)
                cur.screenshot(path=os.path.join(out, name + ".png"))
                print("   tersimpan (%d elemen) - %s\n" % (d["jumlah"], d["url"][:90]))
            except Exception as e:
                print("   gagal memotret: %s\n" % str(e)[:120])
        vids.close_context(ctx, cfg)
    print("Selesai. Kirim isi folder ini ke Claude (semua .json dan .png):\n  ", os.path.abspath(out))
    print("Periksa dulu tangkapan layarnya; bila ada data pribadi, tutupi atau jangan kirim file itu.")

if __name__ == "__main__":
    main()
