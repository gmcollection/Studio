"""Uji sumber foto nyata + campuran Gemini (tanpa internet/browser). Jalankan: python tests/uji_foto.py"""
import io, os, sys, tempfile, json
AKAR = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, AKAR); os.chdir(AKAR)
import lvs
from lv import config as C, foto
from lv.project import Project
from PIL import Image

def png(w, h, warna=(200, 60, 60)):
    b = io.BytesIO(); Image.new("RGB", (w, h), warna).save(b, "PNG"); return b.getvalue()
def ok(c, pesan):
    print(("[OK]    " if c else "[GAGAL] ") + pesan)
    if not c: ok.gagal += 1
ok.gagal = 0

# --- 1. parsing Wikimedia Commons (JSON contoh format asli)
CONTOH = {"query": {"pages": {
    "1": {"index": 2, "title": "File:Bob Sadino 2009.jpg", "imageinfo": [{"thumburl": "https://upload.wikimedia.org/a.jpg", "url": "https://upload.wikimedia.org/a_asli.jpg", "width": 3000, "height": 2000, "mime": "image/jpeg", "descriptionurl": "https://commons.wikimedia.org/wiki/File:Bob_Sadino_2009.jpg",
          "extmetadata": {"LicenseShortName": {"value": "CC BY-SA 3.0"}, "Artist": {"value": "<a href='x'>Budi Santoso</a>"}}}]},
    "2": {"index": 1, "title": "File:Logo Bata.svg", "imageinfo": [{"url": "https://x/l.svg", "width": 2000, "height": 2000, "mime": "image/svg+xml"}]},
    "3": {"index": 3, "title": "File:Kecil.jpg", "imageinfo": [{"url": "https://x/k.jpg", "width": 300, "height": 200, "mime": "image/jpeg"}]}}}}
class R:
    def __init__(s, j): s.j = j
    def raise_for_status(s): pass
    def json(s): return s.j
class Sesi:
    def get(s, url, **k): return R(CONTOH)
h = foto.commons_cari("Bob Sadino", sesi=Sesi())
ok(len(h) == 1 and h[0]["penulis"] == "Budi Santoso" and h[0]["lisensi"] == "CC BY-SA 3.0", "Commons: logo SVG & gambar kecil disaring, penulis/lisensi terbaca: %s" % [(x["judul"], x["penulis"], x["lisensi"]) for x in h])
ok(foto.kredit_teks(h[0]).startswith("Foto: Budi Santoso / Wikimedia Commons / CC BY-SA 3.0"), "teks kredit: %s" % foto.kredit_teks(h[0])[:70])
ok(foto.variasi("Bob Sadino Kemchick supermarket Jakarta") == ["Bob Sadino Kemchick supermarket Jakarta", "Bob Sadino Kemchick", "Bob Sadino"], "variasi kata kunci dari spesifik ke umum")

# --- 2. foto potret & lanskap -> selalu 1920x1080 tanpa bidang kosong
with tempfile.TemporaryDirectory() as tmp:
    out = os.path.join(tmp, "a.png"); foto.fit_foto(png(800, 1200), out); im = Image.open(out)
    ok(im.size == (1920, 1080) and im.getpixel((960, 540)) == (200, 60, 60) and im.getpixel((20, 20)) != (0, 0, 0), "potret 800x1200 -> 1920x1080: foto utuh di tengah, latar buram terisi")
    foto.fit_foto(png(1600, 900), out); ok(Image.open(out).size == (1920, 1080), "lanskap 16:9 -> 1920x1080")

    # --- 3. rencana foto/ilustrasi
    def proyek(n=4):
        cfg = C.load("config.yaml"); cfg["projects_dir"] = tmp
        p = Project.create(tmp, "Uji Foto %d" % len(os.listdir(tmp)))
        p.data.update(topic="Kisah Bob Sadino", minutes=3, done=[], scenes=[dict(id=i, narration=("Bob Sadino membuka toko Kemchick untuk pelanggan di Jakarta setiap hari kerja dengan ramah dan tekun. " * 2), visual="v%d" % i, title="T%d" % i, section="S") for i in range(1, n + 1)])
        p.save(); lvs.buat_klip(p, cfg); return cfg, p
    class LLM:
        def __init__(s, d): s.d = d
        def json(s, prompt, *a, **k):
            if isinstance(s.d, Exception): raise s.d
            return s.d
    cfg, p = proyek(); K = p.data["vids"]["klip"]
    lvs.rencana_foto(p, cfg, LLM({"faktual": True, "klip": [{"id": 1, "jenis": "foto", "cari": "Bob Sadino"}, {"id": 2, "jenis": "ilustrasi"}, {"id": 3, "jenis": "foto", "cari": "Kemchick Jakarta"}]}))
    ok([k["jenis"] for k in K] == ["foto", "ilustrasi", "foto", "ilustrasi"] and K[0]["cari"] == "Bob Sadino", "AI memilih: %s" % [(k["jenis"], k.get("cari")) for k in K])
    cfg, p = proyek(); lvs.rencana_foto(p, cfg, LLM({"faktual": False, "klip": [{"id": 1, "jenis": "foto", "cari": "x"}]}))
    ok(all(k["jenis"] == "ilustrasi" for k in p.data["vids"]["klip"]), "topik tidak faktual -> semua Gemini")
    cfg, p = proyek(); lvs.rencana_foto(p, cfg, LLM(RuntimeError("AI mati")))
    ok(all(k["jenis"] == "ilustrasi" for k in p.data["vids"]["klip"]), "AI gagal menilai -> aman: semua Gemini, tidak berhenti")
    cfg, p = proyek(); cfg["gambar"]["sumber"] = "gemini"; lvs.rencana_foto(p, cfg, LLM({"faktual": True, "klip": []}))
    ok(all(k["jenis"] == "ilustrasi" for k in p.data["vids"]["klip"]), "sumber: gemini -> foto tidak dipakai")

    # --- 4. siapkan_gambar: urutan foto -> Gemini -> foto umum -> kartu; tidak pernah kosong
    class Chain:
        def __init__(s, ada=True): s.ada = ada; s.n = 0
        def generate(s, prompt, seed=0): s.n += 1; return png(640, 360, (10, 90, 160)) if s.ada else None
    asli = foto.cari_foto
    panggil = []
    def palsu(q, cfg, W=None, dipakai=None, **kw):
        panggil.append(q)
        if q == "TIDAK ADA": return None
        return png(1000, 1500), dict(url="https://x/%s.jpg" % q, penulis="Fulan", sumber="Wikimedia Commons", lisensi="CC BY 4.0", halaman="https://c/%s" % q, judul=q)
    foto.cari_foto = palsu
    cfg, p = proyek(); K = p.data["vids"]["klip"]; K[0].update(jenis="foto", cari="Bob Sadino"); K[1].update(jenis="ilustrasi")
    c = Chain(); f1 = lvs.siapkan_gambar(p, cfg, c, K[0], W=object()); f2 = lvs.siapkan_gambar(p, cfg, c, K[1], W=object())
    ok(K[0]["sumber_gambar"] == "foto" and c.n == 1 and K[1]["sumber_gambar"] == "gemini", "klip faktual pakai foto (Gemini tidak dipanggil), klip abstrak pakai Gemini: kuota Gemini hemat 1 dari 2")
    ok("Fulan" in K[0]["kredit"] and Image.open(f1).size == (1920, 1080), "kredit tersimpan, gambar 1920x1080")
    K[2].update(jenis="foto", cari="TIDAK ADA"); c = Chain(True); lvs.siapkan_gambar(p, cfg, c, K[2], W=object())
    ok(K[2]["sumber_gambar"] == "gemini" and c.n == 1, "foto tidak ketemu -> jatuh ke Gemini")
    K[3].update(jenis="foto", cari="TIDAK ADA"); c = Chain(False)
    foto.cari_foto = lambda q, cfg, W=None, dipakai=None, **kw: palsu(q, cfg) if q != "TIDAK ADA" else None
    f4 = lvs.siapkan_gambar(p, cfg, c, K[3], W=object())
    ok(K[3]["sumber_gambar"] == "foto" and os.path.exists(f4), "Gemini gagal -> foto dengan syarat longgar dari kata kunci klip ini (%s)" % panggil[-1])
    foto.cari_foto = lambda *a, **k: None
    cfg2, p2 = proyek(2); k = p2.data["vids"]["klip"][0]; k.update(jenis="foto", cari="x"); f = lvs.siapkan_gambar(p2, cfg2, Chain(False), k, W=object())
    ok(os.path.exists(f) and k["sumber_gambar"] == "kartu" and Image.open(f).size[0] >= 1920, "semua sumber gagal -> kartu informasi dari narasi (tidak ada gambar kosong)")
    foto.cari_foto = asli

    # --- 4b. Gemini habis: berhenti memanggilnya, foto tetap mengisi semua klip
    foto.cari_foto = palsu
    cfg3, p3 = proyek(4); c = Chain(False)
    for k in p3.data["vids"]["klip"]:
        k.update(jenis="ilustrasi", cari="toko %d" % k["id"]); lvs.siapkan_gambar(p3, cfg3, c, k, W=object())
    ok(c.n == 2 and all(k["sumber_gambar"] == "foto" for k in p3.data["vids"]["klip"]), "Gemini hanya dicoba 2x, 4 klip tetap terisi foto")
    foto.cari_foto = lambda *a, **k: None
    K3 = p3.data["vids"]["klip"]; K3[3]["scene"] = K3[2]["scene"]   # klip 4 satu scene dengan klip 3
    k = p3.data["vids"]["klip"][3]; os.remove(os.path.join(p3.root, "img", "klip_004.png")); k.pop("kredit")
    lvs.siapkan_gambar(p3, cfg3, c, k, W=object())
    ok(k["sumber_gambar"] == "pinjam" and "Fulan" in k["kredit"], "tidak ada foto baru -> pinjam gambar klip tetangga di scene SAMA beserta kreditnya")
    k2 = K3[0]; os.remove(os.path.join(p3.root, "img", "klip_001.png")); k2.pop("kredit", None); K3[0]["scene"] = 99
    lvs.siapkan_gambar(p3, cfg3, c, k2, W=object())
    ok(k2["sumber_gambar"] == "kartu", "klip tanpa tetangga di scene yang sama -> kartu informasi, TIDAK meminjam gambar scene lain yang tidak nyambung")
    foto.cari_foto = asli
    class RO(R):
        status_code = 200
    class SesiO:
        def get(s, url, **kw):
            return RO({"results": [{"url": "https://x/a.jpg", "title": "Toko sepatu", "width": 1600, "license": "by", "license_version": "2.0", "creator": "Ani", "foreign_landing_url": "https://c/a"},
                                   {"url": "https://x/b.jpg", "title": "kecil", "width": 200, "license": "cc0"}]})
    o = foto.openverse_cari("toko", sesi=SesiO())
    ok(len(o) == 1 and o[0]["lisensi"] == "CC BY 2.0" and o[0]["penulis"] == "Ani", "Openverse: kredit & lisensi terbaca")

    # --- 5. kredit ke deskripsi YouTube (sekali saja)
    from lv.util import save_json
    sd = os.path.join(p.root, "SOSIAL"); os.makedirs(sd, exist_ok=True)
    save_json(os.path.join(sd, "social.json"), {"youtube": {"deskripsi": "Deskripsi awal."}})
    open(os.path.join(sd, "youtube.txt"), "w", encoding="utf-8").write("=== DESKRIPSI ===\nDeskripsi awal.\n\n=== TAG ===")
    lvs.tambah_kredit(p); lvs.tambah_kredit(p)
    d = json.load(open(os.path.join(sd, "social.json"), encoding="utf-8"))["youtube"]["deskripsi"]
    ok(d.count("SUMBER & KREDIT") == 1 and "Fulan" in d and "SUMBER & KREDIT" in open(os.path.join(sd, "youtube.txt"), encoding="utf-8").read() and os.path.exists(os.path.join(sd, "kredit_gambar.txt")), "kredit masuk deskripsi YouTube + kredit_gambar.txt, tidak dobel")

# =====================================================================================================
# 6. FOTO HARUS COCOK DENGAN NARASI (v10)
print("\n--- v10: kecocokan foto dengan narasi")
tmp = tempfile.mkdtemp()
def kand(judul="", url="https://situs.com/x.jpg", halaman="", desk=""): return dict(judul=judul, url=url, halaman=halaman, deskripsi=desk, sumber="Google Gambar")
W_ = ["Bata"]; Q_ = "Bata pabrik sepatu Bandung"
n = foto.nilai(kand("Pabrik sepatu Bata di Bandung tahun 1990"), W_, Q_)
ok(n["ok"] and n["kuat"], "foto yang memang pabrik Bata -> lolos & kuat (%s)" % n["alasan"])
n = foto.nilai(kand("Pabrik sepatu murah di Bandung"), W_, Q_)
ok(not n["ok"] and "nama subjek" in n["alasan"], "foto pabrik sepatu merek LAIN (tanpa kata Bata) -> ditolak: %s" % n["alasan"])
n = foto.nilai(kand("Batak traditional house", halaman="https://x.com/batagor-enak"), W_, Q_)
ok(not n["ok"], "'Batak' / 'batagor' bukan 'Bata' (cocok per kata utuh, bukan potongan huruf)")
n = foto.nilai(kand("Bata brand logo"), W_, Q_); ok(not n["ok"], "logo ditolak: %s" % n["alasan"])
n = foto.nilai(kand("Bata Shoe Company"), W_, Q_)
ok(not n["ok"], "foto Bata tapi tidak menyangkut pabrik/sepatu/Bandung -> ditolak pada mode ketat (%s)" % n["alasan"])
n = foto.nilai(kand("Bata Shoe Company"), W_, Q_, longgar=True); ok(n["ok"], "mode longgar (Gemini habis): nama subjek cukup")
n = foto.nilai(kand("", url="https://cdn.situs.com/a1.jpg"), W_, Q_); ok(not n["ok"] and n["alasan"] == "tanpa keterangan", "foto tanpa keterangan tidak bisa dibuktikan cocok -> ditolak")
n = foto.nilai(kand("Bata factory", url="https://www.shutterstock.com/x.jpg", halaman="https://www.shutterstock.com/image-photo/bata"), W_, "Bata factory"); ok(not n["ok"], "stok berwatermark ditolak")
n = foto.nilai(kand("Petani menanam padi di sawah"), [], "petani padi sawah"); ok(n["ok"], "kata 'petani' tidak salah dibuang sebagai 'peta'")
n = foto.nilai(kand("Kemchick supermarket Kemang Jakarta"), ["Bob Sadino"], "Bob Sadino Kemchick"); ok(not n["ok"], "nama tokoh wajib ada: 'Kemchick' saja tanpa 'Bob Sadino' -> ditolak")
n = foto.nilai(kand("Bob Sadino di Kemchick Kemang"), ["Bob Sadino"], "Bob Sadino Kemchick"); ok(n["ok"], "nama tokoh + tempat sesuai narasi -> lolos")
n = foto.nilai(kand("Bob Sadino 2009"), ["Bob Sadino"], "Bob Sadino Kemchick"); ok(not n["ok"], "tokoh benar tapi BUKAN adegan narasinya (Kemchick) -> ditolak pada mode ketat")
n = foto.nilai(kand("Bob Sadino 2009"), ["Bob Sadino"], "Bob Sadino Kemchick", longgar=True); ok(n["ok"], "...tetapi dipakai bila Gemini habis (mode longgar: tokohnya benar)")
n = foto.nilai(kand("Gerai terkenal", halaman="https://bata.co.id/tentang-kami/pabrik-sepatu-bandung"), W_, Q_); ok(n["ok"], "alamat halaman ikut dibaca sebagai keterangan")
ok(foto.entitas("Bob Sadino membuka toko Kemchick di Jakarta.", "Bob Sadino") == ["Bob Sadino"], "entitas: nama tokoh dari topik yang disebut narasi")
ok(foto.entitas("Pada tahun 1931 perusahaan itu membangun pabrik di Bandung.", "BATA") == ["Bandung"], "entitas: tanpa nama topik di narasi -> nama diri pertama pada narasi")
ok(foto.entitas("dia mulai berjualan telur di pasar.", "BATA") == ["BATA"], "entitas: tak ada nama diri -> inti topik")

# cari_foto menyaring (commons ditiru; unduhan ditiru)
asli_c, asli_u = foto.commons_cari, foto._unduh
foto.commons_cari = lambda q, n=10, min_lebar=900, sesi=None: [
    dict(url="https://upload.wikimedia.org/1.jpg", judul="Sepatu olahraga merek lain", deskripsi="", halaman="", sumber="Wikimedia Commons", lisensi="CC BY", penulis="A"),
    dict(url="https://upload.wikimedia.org/2.jpg", judul="Pabrik sepatu Bata Bandung", deskripsi="", halaman="https://commons.wikimedia.org/wiki/File:Bata_Bandung.jpg", sumber="Wikimedia Commons", lisensi="CC BY", penulis="B")]
foto._unduh = lambda url, W=None, referer="": png(1600, 900)
cfgx = {"gambar": {"urutan": ["commons"], "lisensi": "semua", "min_lebar": 900}}
h = foto.cari_foto(Q_, cfgx, None, set(), wajib=W_)
ok(h and h[1]["url"].endswith("/2.jpg") and h[1]["penulis"] == "B", "kandidat pertama TIDAK asal dipakai: dipilih yang benar-benar Bata (#2), bukan hasil teratas (#1)")
foto.commons_cari = lambda q, n=10, min_lebar=900, sesi=None: [dict(url="https://upload.wikimedia.org/1.jpg", judul="Sepatu olahraga merek lain", deskripsi="", halaman="", sumber="Wikimedia Commons", lisensi="CC BY", penulis="A")]
ok(foto.cari_foto(Q_, cfgx, None, set(), wajib=W_) is None, "semua kandidat tidak cocok -> None (tidak ada foto asal)")
foto.commons_cari = lambda q, n=10, min_lebar=900, sesi=None: [
    dict(url="https://upload.wikimedia.org/3.jpg", judul="Bata Bandung pabrik", deskripsi="", halaman="", sumber="Wikimedia Commons", lisensi="CC0", penulis=""),
    dict(url="https://upload.wikimedia.org/4.jpg", judul="Bata Bandung", deskripsi="", halaman="", sumber="Wikimedia Commons", lisensi="CC0", penulis="")]
ok(foto.cari_foto(Q_, cfgx, None, {"https://upload.wikimedia.org/3.jpg"}, wajib=W_)[1]["url"].endswith("/4.jpg"), "foto yang sudah dipakai klip lain tidak diulang")

# pemeriksaan AI: boleh memilih ulang atau menolak semua
class LLM2:
    def __init__(s, jawab): s.jawab = jawab; s.prompt = ""
    def json(s, prompt, *a, **k): s.prompt = prompt; return s.jawab
foto.commons_cari = lambda q, n=10, min_lebar=900, sesi=None: [
    dict(url="https://upload.wikimedia.org/5.jpg", judul="Bata Bandung toko", deskripsi="", halaman="", sumber="Wikimedia Commons", lisensi="CC0", penulis=""),
    dict(url="https://upload.wikimedia.org/6.jpg", judul="Bata Bandung gedung", deskripsi="", halaman="", sumber="Wikimedia Commons", lisensi="CC0", penulis="")]
cfgy = {"gambar": {"urutan": ["commons"], "lisensi": "semua", "min_lebar": 900}}
l = LLM2({"urut": [2]}); h = foto.cari_foto("Bata Bandung pabrik sepatu lama", cfgy, None, set(), wajib=["Bata"], llm=l, narasi="Pabrik Bata di Bandung berdiri puluhan tahun.")
ok(h and h[1]["url"].endswith("/6.jpg") and "Pabrik Bata di Bandung" in l.prompt, "AI memilih dari daftar judul foto (#2) dan menerima narasi klip")
l = LLM2({"urut": []}); ok(foto.cari_foto("Bata Bandung pabrik sepatu lama", cfgy, None, set(), wajib=["Bata"], llm=l, narasi="x") is None, "AI menjawab tidak ada yang cocok -> tidak ada foto dipakai")
l = LLM2(RuntimeError("AI mati")); 
class LL3(LLM2):
    def json(s, *a, **k): raise RuntimeError("AI mati")
ok(foto.cari_foto("Bata Bandung pabrik sepatu lama", cfgy, None, set(), wajib=["Bata"], llm=LL3(None), narasi="x") is not None, "AI gagal menjawab -> pakai urutan skor, proses tidak berhenti")
foto.commons_cari = asli_c

# Google: gambar asli diblokir situs -> pakai pratinjau dari hasil pencarian, situs sumber tidak dibuka
import base64 as _b64
pra = "data:image/png;base64," + _b64.b64encode(png(700, 440)).decode()
def blokir(url, W=None, referer=""): raise ValueError("HTTP 403")
foto._unduh = blokir
c = dict(url="https://situs.com/asli.jpg", alternatif=["https://situs.com/asli2.jpg"], cadangan=pra, judul="Pabrik Bata Bandung", halaman="https://situs.com/p")
class WP:
    def page(s, k): raise AssertionError("situs sumber tidak boleh dibuka")
d = foto._ambil(c, WP(), "google", 900, 480)
ok(d and c.get("catatan", "").startswith("pratinjau"), "gambar asli diblokir (403) -> pratinjau Google dipakai (700px >= 480), tanpa membuka situs sumber")
c = dict(url="https://situs.com/asli.jpg", cadangan="data:image/png;base64," + _b64.b64encode(png(300, 200)).decode(), judul="x")
ok(foto._ambil(c, WP(), "google", 900, 480) is None, "pratinjau terlalu kecil (<480) -> ditolak, bukan dipaksa")
foto._unduh = asli_u

# google_cari dengan halaman tiruan: judul/alt asli ikut terbaca, bukan kata kunci kita
class Pg:
    def __init__(s): s.mouse = s; s.url = ""
    def bring_to_front(s): pass
    def goto(s, *a, **k): pass
    def click(s, x, y): pass
    def get_by_role(s, *a, **k): raise Exception("tidak ada")
    def inner_text(s, *a, **k): return "hasil gambar"
    def evaluate(s, js):
        if js is foto._JS_THUMB: return [[10, 200, "Pabrik Bata Bandung 1950", pra], [30, 200, "", pra]]
        if js is foto._JS_BESAR: return [["https://situs.com/pabrik-bata.jpg", "Pabrik Bata"]]
        if js is foto._JS_SUMBER: return ["https://situs.com/artikel/pabrik-bata-bandung", "Sejarah pabrik Bata"]
        if js is foto._JS_PRATINJAU: return pra
        return []
class WG:
    def page(s, k): return Pg()
foto.time.sleep = lambda x: None
foto._jeda.discard("google")
g = foto.google_cari(WG(), "Bata pabrik Bandung", "semua")
ok(len(g) == 2 and g[0]["judul"] == "Sejarah pabrik Bata" and g[0]["cadangan"] == pra and g[0]["url"].endswith("pabrik-bata.jpg"),
   "google_cari membaca judul asli + alamat halaman + pratinjau: %s" % [(x["judul"], x["url"][-20:]) for x in g])
ok(g[1]["judul"] == "Sejarah pabrik Bata" or g[1]["judul"] == "", "hasil tanpa alt tetap terbawa (nilai ditentukan penilai)")
ok("Bata pabrik Bandung" not in (g[0].get("judul") or ""), "judul BUKAN kata kunci pencarian lagi (penyebab foto asal lolos sebelumnya)")

# rencana: wajib dibaca, cadangan entitas, proyek lama direncanakan ulang
cfg, p = proyek(); K = p.data["vids"]["klip"]
lvs.rencana_foto(p, cfg, LLM({"faktual": True, "klip": [{"id": 1, "jenis": "foto", "cari": "Kemchick supermarket", "wajib": ["Kemchick"]}, {"id": 2, "jenis": "foto", "cari": "toko Bob"}, {"id": 3, "jenis": "ilustrasi", "cari": "pelanggan", "wajib": []}]}))
ok(K[0]["wajib"] == ["Kemchick"] and K[1]["wajib"] and K[2]["wajib"] == [] and all("wajib" in k for k in K), "rencana: wajib dari AI; hilang -> entitas dari narasi (%s); ilustrasi -> kosong" % K[1]["wajib"])
cfg, p = proyek(); K = p.data["vids"]["klip"]
for k in K: k.update(jenis="foto", cari="lama")                       # proyek lama: ada 'jenis' tapi tanpa 'wajib'
lvs.rencana_foto(p, cfg, LLM({"faktual": True, "klip": [{"id": 1, "jenis": "foto", "cari": "baru", "wajib": ["Bob Sadino"]}]}))
ok(K[0]["cari"] == "baru" and K[0]["wajib"] == ["Bob Sadino"], "proyek lama tanpa 'wajib' direncanakan ulang dengan aturan baru")
cfg, p = proyek(); lvs.rencana_foto(p, cfg, LLM(RuntimeError("x"))); lvs.rencana_foto(p, cfg, LLM(RuntimeError("x")))
ok(all(k["wajib"] == [] and k["jenis"] == "ilustrasi" for k in p.data["vids"]["klip"]), "AI gagal -> aman, tidak berhenti")

# laporan audit
cfg, p = proyek(2); K = p.data["vids"]["klip"]
K[0].update(sumber_gambar="foto", foto_info=dict(judul="Pabrik Bata Bandung", sumber="Google Gambar", alasan="cocok: bata", longgar=False, halaman="https://s/p"))
K[1].update(sumber_gambar="foto", foto_info=dict(judul="Bata", sumber="Google Gambar", alasan="cocok: bata", longgar=True))
lvs.tulis_laporan_gambar(p); t = open(os.path.join(p.root, "laporan_gambar.txt"), encoding="utf-8").read()
ok("Pabrik Bata Bandung" in t and "?? Klip 2" in t and "syarat longgar" in t, "laporan_gambar.txt: narasi berdampingan dengan judul foto; foto syarat longgar ditandai ??")


# 7. Skenario nyata keluhan: Gemini habis + hasil pencarian hanya foto 'sama topik' -> JANGAN dipakai
print("\n--- v10: skenario Gemini habis, hasil pencarian tidak nyambung")
asli_b, asli_u2 = foto.bing_cari, foto._unduh
foto._unduh = lambda url, W=None, referer="": png(1600, 900)
foto.bing_cari = lambda W, q, lisensi="bebas", n=14: [
    dict(url="https://x.com/a.jpg", judul="Bata shoes sale discount", halaman="https://x.com/diskon", sumber="Bing Gambar", lisensi="cek hak guna", penulis=""),
    dict(url="https://x.com/b.jpg", judul="Bata Rajasthan temple", halaman="https://y.com/wisata", sumber="Bing Gambar", lisensi="cek hak guna", penulis="")]
class ChainHabis:
    gagal_beruntun = 5
    def generate(s, *a, **k): raise AssertionError("Gemini tidak boleh dipanggil lagi")
def klipx(syarat):
    cfg, p = proyek(2); cfg["gambar"] = dict(cfg.get("gambar") or {}, urutan=["bing"], lisensi="semua", syarat_cadangan=syarat, periksa_ai=False)
    k = p.data["vids"]["klip"][0]; k.update(jenis="foto", cari="Bata pabrik Bandung", wajib=["Bata"], narration="Pabrik Bata di Bandung berdiri tahun 1940 dan memproduksi sepatu.")
    return cfg, p, k
cfg, p, k = klipx("ketat"); lvs.siapkan_gambar(p, cfg, ChainHabis(), k, W=object())
ok(k["sumber_gambar"] == "kartu", "foto 'Bata' tapi isinya diskon / kuil India TIDAK dipakai untuk narasi pabrik -> kartu informasi (bukan foto asal)")
cfg, p, k = klipx("longgar"); lvs.siapkan_gambar(p, cfg, ChainHabis(), k, W=object())
ok(k["sumber_gambar"] == "foto" and k["foto_info"]["longgar"], "syarat_cadangan: longgar -> foto bernama Bata dipakai & ditandai longgar di laporan")
foto.bing_cari = lambda W, q, lisensi="bebas", n=14: [
    dict(url="https://x.com/a.jpg", judul="Bata shoes sale discount", halaman="https://x.com/diskon", sumber="Bing Gambar", lisensi="cek hak guna", penulis=""),
    dict(url="https://x.com/c.jpg", judul="Pabrik sepatu Bata Bandung tempo dulu", halaman="https://y.com/sejarah", sumber="Bing Gambar", lisensi="cek hak guna", penulis="")]
cfg, p, k = klipx("ketat"); lvs.siapkan_gambar(p, cfg, ChainHabis(), k, W=object())
ok(k["sumber_gambar"] == "foto" and k["foto_info"]["judul"].startswith("Pabrik sepatu Bata") and not k["foto_info"]["longgar"], "ada foto yang benar-benar pabrik Bata Bandung -> itu yang dipilih, bukan hasil teratas")
foto.bing_cari, foto._unduh = asli_b, asli_u2

print("\nSEMUA LULUS" if not ok.gagal else "\n%d GAGAL" % ok.gagal); sys.exit(1 if ok.gagal else 0)
