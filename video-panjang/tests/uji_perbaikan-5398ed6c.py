"""Uji perbaikan: SafeSearch, kata kunci, riset data, deskripsi rapi, kredit, tombol Vids. Tanpa browser. Jalankan: python tests/uji_perbaikan.py"""
import os, re, sys, json, tempfile
AKAR = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, AKAR); os.chdir(AKAR)
from lv import foto, riset, social, vids_susun
import lvs

GAGAL = []
def ok(cond, nama):
    print(("[OK]    " if cond else "[GAGAL] ") + nama)
    if not cond: GAGAL.append(nama)

# ---------- 1. kata kunci
ok(foto.rapikan_query("menaikan Omzet Shoopee") == "menaikkan omset Shopee", "salah eja Shoopee/menaikan/Omzet dibetulkan")
ok(foto.rapikan_query("Trik menaikan Omzet Shoopee tahun 2027", True) == "omset Shopee", "kata bingkai judul dibuang: %r" % foto.rapikan_query("Trik menaikan Omzet Shoopee tahun 2027", True))
ok(foto.rapikan_query("Bob Sadino", True) == "Bob Sadino", "nama tokoh tidak berubah")

# ---------- 2. SafeSearch
class PgTeks:
    def __init__(s, t): s.t = t; s.url = "u"
    def inner_text(s, sel, timeout=0): return s.t
ok(foto.safesearch_menghalangi(PgTeks("Hasil penelusuran disembunyikan oleh SafeSearch\nSafeSearch disetel oleh administrator browser")), "pesan SafeSearch (Indonesia) terdeteksi")
ok(foto.safesearch_menghalangi(PgTeks("Results hidden by SafeSearch")), "pesan SafeSearch (Inggris) terdeteksi")
ok(not foto.safesearch_menghalangi(PgTeks("Hasil gambar: toko online")), "halaman normal tidak dianggap terblokir")

class PgGoogle:
    url = "https://www.google.com/search"
    def __init__(s): s.gotos = []
    def bring_to_front(s): pass
    def goto(s, u, **k): s.gotos.append(u)
    def get_by_role(s, *a, **k): raise Exception("tidak ada")
    def inner_text(s, sel, timeout=0): return "Hasil penelusuran disembunyikan oleh SafeSearch"
    def evaluate(s, js): return []
class PgBing(PgGoogle):
    url = "https://www.bing.com"
    def inner_text(s, sel, timeout=0): return "Gambar"
    def evaluate(s, js): return [["https://situs.id/a.jpg", "https://situs.id/halaman", "Toko online"]] if "a.iusc" in js else []
class W:
    def __init__(s): s.g = PgGoogle(); s.b = PgBing()
    def page(s, k): return s.g if getattr(s, "pakai_g", True) else s.b
foto._jeda.clear()
w = W()
ok(foto.google_cari(w, "omset Shopee") == [] and "google" in foto._jeda, "Google disembunyikan SafeSearch -> kosong + dimatikan untuk sesi")
n0 = len(w.g.gotos); foto.google_cari(w, "omset Shopee")
ok(len(w.g.gotos) == n0, "Google tidak dicoba lagi setelah terblokir")
ok("nfpr=1" in w.g.gotos[0] and "safe=off" in w.g.gotos[0], "alamat Google memakai nfpr=1 (tanpa koreksi otomatis) dan safe=off")
w.pakai_g = False
b = foto.bing_cari(w, "omset Shopee")
ok(len(b) == 1 and b[0]["url"] == "https://situs.id/a.jpg" and b[0]["halaman"] == "https://situs.id/halaman", "Bing: alamat gambar + halaman sumber terbaca")
ok("adlt=off" in w.b.gotos[0] and "licenseType-ShareCommercially" in w.b.gotos[0].replace("%2B", "+").replace("%3A", ":"), "alamat Bing memakai adlt=off dan filter lisensi")

# urutan: Google terblokir -> Bing dipakai
foto._jeda.clear(); foto._jeda.add("google")
dipanggil = []
asli = (foto.commons_cari, foto.openverse_cari, foto.bing_cari, foto.ddg_cari, foto._unduh, foto._valid)
foto.commons_cari = lambda *a, **k: []
foto.openverse_cari = lambda *a, **k: []
foto.bing_cari = lambda W_, q, l="bebas", **k: (dipanggil.append("bing") or [dict(url="https://x/1.jpg", judul=q, lisensi="bebas dibagikan (filter Bing)", penulis="", halaman="https://x/p", sumber="Bing Gambar")])
foto.ddg_cari = lambda *a, **k: dipanggil.append("ddg") or []
foto._unduh = lambda *a, **k: b"data"; foto._valid = lambda *a, **k: True
hit = foto.cari_foto("omset Shopee", {"gambar": {}}, object())
ok(hit is not None and hit[1]["sumber"] == "Bing Gambar" and dipanggil == ["bing"], "urutan bawaan: Commons -> Openverse -> Bing (Google dilewati karena SafeSearch)")
foto.commons_cari, foto.openverse_cari, foto.bing_cari, foto.ddg_cari, foto._unduh, foto._valid = asli
foto._jeda.clear()

# ---------- 3. kredit rapi
k_google = foto.kredit_teks(dict(sumber="Google Gambar", lisensi="cek hak guna", penulis="", halaman="https://www.google.com/search?hl=id&q=Iklan+Shopee&tbs=isz:l,sur:fmc"))
ok("google.com" not in k_google and "http" not in k_google, "kredit Google tidak memuat tautan pencarian: %r" % k_google)
k_asal = foto.kredit_teks(dict(sumber="Bing Gambar", lisensi="bebas", penulis="", halaman="https://www.blog-toko.id/artikel/x"))
ok("blog-toko.id" in k_asal and "(via Bing Gambar)" in k_asal, "kredit memakai domain sumber asli: %r" % k_asal)
k_wiki = foto.kredit_teks(dict(sumber="Wikimedia Commons", lisensi="CC BY-SA 4.0", penulis="Lhzss8", halaman="https://commons.wikimedia.org/wiki/File:Shopee_Shenzhen.jpg"))
ok(k_wiki.startswith("Foto: Lhzss8 / Wikimedia Commons / CC BY-SA 4.0") and "File:Shopee" in k_wiki, "kredit Commons tetap lengkap (penulis, lisensi, tautan)")
lama = ["Foto: Google Gambar / cek hak guna - https://www.google.com/search?hl=id&q=Video+promosi&tbs=isz:l,sur:fmc&udm=2&sv=CAMS" + "x" * 200,
        "Foto: Google Gambar / cek hak guna - https://www.google.com/search?hl=id&q=Customer+service&tbs=isz:l"]
blok = foto.kredit_blok(lama + [k_wiki])
ok("google.com" not in blok and blok.count("web umum") == 1 and "Lhzss8" in blok, "blok kredit: tautan Google hilang, foto umum diringkas satu kalimat")
ok(len(blok.splitlines()) <= 3, "blok kredit ringkas (%d baris)" % len(blok.splitlines()))

# ---------- 4. riset data
raw = '''<a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.kalodata.com%2Fblog%2Fshopee&amp;rut=1">Tren penjualan &amp; produk terlaris</a>
<a class="result__snippet" href="x">Produk fashion tumbuh di TikTok Shop Indonesia.</a>
<a rel="nofollow" class="result__a" href="https://berita.id/omset">Omset UMKM naik</a><a class="result__snippet" href="x">Cuplikan berita.</a>'''
h = riset.parse_hasil_ddg(raw)
ok(len(h) == 2 and h[0]["url"] == "https://www.kalodata.com/blog/shopee" and h[0]["judul"] == "Tren penjualan & produk terlaris" and "TikTok Shop" in h[0]["cuplikan"], "hasil pencarian terbaca (tautan asli, judul, cuplikan)")
ok(riset.topik_marketplace("Trik menaikan Omzet Shoopee tahun 2027") and riset.topik_marketplace("Jualan di TikTok Shop") and not riset.topik_marketplace("Kisah Bob Sadino"), "topik marketplace terdeteksi, topik tokoh tidak")
asli_cari, asli_baca = riset._cari, riset._baca_halaman
dikueri = []
def cari_palsu(W_, q, n=8):
    dikueri.append(q)
    if "datapintar" in q: return [dict(judul="Data penjualan kategori fashion", url="https://datapintar.example/data", cuplikan="Fashion menyumbang 22% transaksi pada triwulan itu. " * 2)]
    if "kalodata" in q: return [dict(judul="Produk terlaris Indonesia", url="https://www.kalodata.com/top", cuplikan="")]
    return [dict(judul="Laporan e-commerce", url="https://pinterest.com/x", cuplikan="x" * 80), dict(judul="Laporan e-commerce 2026", url="https://kontan.co.id/laporan", cuplikan="Nilai transaksi e-commerce Indonesia dilaporkan tumbuh. " * 2)]
riset._cari = cari_palsu
riset._baca_halaman = lambda W_, u, maks=2200: "Isi publik halaman." * 5 if "kalodata" in u else ""
r = riset.kumpulkan("Trik menaikan Omzet Shoopee tahun 2027", {}, None)
ok([x["situs"] for x in r["sumber"]] == ["DataPintar", "Kalodata", "kontan.co.id"], "sumber berurutan DataPintar -> Kalodata -> umum (pinterest dibuang): %s" % [x["situs"] for x in r["sumber"]])
ok(all("omset" in q.lower() or "omzet" in q.lower() for q in dikueri) and not any("trik" in q.lower() for q in dikueri), "kata 'trik' tidak ikut kueri riset")
pb = riset.blok_prompt(r)
ok("DATA RISET" in pb and "JANGAN mengarang angka" in pb and "22%" in pb, "prompt naskah memuat data + larangan mengarang angka")
ok(riset.kumpulkan("Kisah Bob Sadino", {}, None) == {}, "topik non-marketplace: riset dilewati")
riset._cari = lambda *a, **k: (_ for _ in ()).throw(RuntimeError("jaringan mati"))
ok(riset.kumpulkan("omset Shopee", {}, None) == {}, "pencarian gagal -> {} tanpa error (video tetap jalan)")
riset._cari, riset._baca_halaman = asli_cari, asli_baca

# ---------- 5. deskripsi YouTube rapi
yt = dict(intro="**Ingin omset Shopee naik?!!** Video ini membahas langkah <praktis> yang bisa dicoba.", poin=["Optimalkan judul & foto produk", "Gunakan voucher toko", "Pantau data penjualan mingguan"],
          penutup="Tonton sampai akhir dan berlangganan!!")
chap = [(0, "Pembukaan"), (65, "Judul dan foto"), (150, "Voucher dan promo")]
d = social.susun_deskripsi_youtube("Cara Meningkatkan Omzet Shopee", yt, chap, {"ai_note": True}, ["#Shopee", "#Omset", "#UMKM"])
ok("<" not in d and ">" not in d and "**" not in d and "!!" not in d, "deskripsi bersih dari < >, markdown, tanda seru ganda")
bag = d.split("\n\n")
ok(bag[0].startswith("Ingin omset") and bag[1].startswith("DI VIDEO INI") and bag[2].startswith("BAB VIDEO") and bag[-1] == "#Shopee #Omset #UMKM" and "bantuan AI" in bag[-2], "urutan: pembuka, isi video, bab, penutup, catatan AI, hashtag")
ok("00:00 Pembukaan" in d and "01:05 Judul dan foto" in d, "bab bertimestamp")
d_kosong = social.susun_deskripsi_youtube("Judul X", {}, [], {"ai_note": False}, [])
ok("Judul X" in d_kosong and "bantuan AI" not in d_kosong, "tanpa balasan AI tetap ada deskripsi cadangan yang layak")

# ---------- 6. kredit disisipkan di tempat yang benar (sebelum catatan AI & hashtag)
from lv.project import Project
tmp = tempfile.mkdtemp()
p = Project.create(tmp, "Uji Kredit")
p.data["vids"] = {"klip": [dict(id=1, kredit=k_wiki), dict(id=2, kredit=lama[0])]}
p.data["riset"] = dict(sumber=[dict(judul="Data penjualan kategori fashion", situs="DataPintar", url="https://datapintar.example/data")])
sd = os.path.join(p.root, "SOSIAL"); os.makedirs(sd, exist_ok=True)
from lv.util import save_json
save_json(os.path.join(sd, "social.json"), {"youtube": {"deskripsi": d}})
open(os.path.join(sd, "youtube.txt"), "w", encoding="utf-8").write("=== DESKRIPSI ===\n" + d + "\n\n=== TAG ===")
lvs.tambah_kredit(p); lvs.tambah_kredit(p)
d2 = json.load(open(os.path.join(sd, "social.json"), encoding="utf-8"))["youtube"]["deskripsi"]
bag = d2.split("\n\n")
i_sumber = next(i for i, x in enumerate(bag) if x.startswith("SUMBER & KREDIT"))
ok(d2.count("SUMBER & KREDIT") == 1 and "bantuan AI" in bag[i_sumber + 1] and bag[-1].startswith("#"), "SUMBER & KREDIT sebelum catatan AI, hashtag tetap paling akhir, tidak dobel")
ok("DataPintar" in d2 and "Lhzss8" in d2 and "google.com" not in d2, "sumber data + kredit foto muncul, tanpa tautan Google")
ok(len(d2) < 4900, "panjang deskripsi aman untuk YouTube (%d karakter)" % len(d2))

# ---------- 7. caption per platform
class Cfg(dict): pass
rows = [dict(k=0, start=0, dur=80, tag="scene", sec="Pembukaan", sid=1, text="Teks satu."), dict(k=1, start=80, dur=80, tag="scene", sec="Isi", sid=2, text="Teks dua.")]
from lv.project import Project as P2
class FP:  # proyek tiruan
    root = p.root; data = dict(title="Cara Meningkatkan Omzet Shopee", script="Teks.", sections=[{"title": "Pembukaan"}])
save_json(os.path.join(p.root, "timeline.json"), dict(total=160, items=rows))
class LLM:
    def json(s, prompt, system=""):
        if "potongan vertikal" in prompt: return {"parts": [{"no": 1, "hook": "Omset stagnan?!!", "caption": "Tiga langkah mudah.", "hashtags": ["Shopee", "UMKM"]}]}
        return yt
meta = social.make_meta(FP, {"channel_name": "GMCstore", "social": {"base_hashtags": ["Bisnis"], "vertical": {"min_seconds": 10, "target_seconds": 60, "max_seconds": 200}}}, LLM())
t0 = meta["tiktok"]["bagian"][0]
ok("GMCstore" in t0["posting_instagram"] and "GMCstore" in t0["posting_facebook"] and "!!" not in t0["posting_instagram"], "caption Instagram/Facebook memuat ajakan ke kanal, tanpa tanda seru ganda")
ok(t0["posting_facebook"].count("#") <= 3 and t0["posting"].count("#") <= 5, "jumlah tagar sesuai platform (FB<=3, TikTok<=5)")
ok("[Instagram]" in open(os.path.join(p.root, "SOSIAL", "tiktok.txt"), encoding="utf-8").read(), "tiktok.txt menampilkan caption tiap platform")

# ---------- 8. nama tombol Vids
rx = vids_susun.rx
ok(all(rx(vids_susun.NAMA_VIDEO_AI).search(x) for x in ("Video AI", "AI video")) and not rx(vids_susun.NAMA_VIDEO_AI).search("Help me create"), "tombol 'Video AI' dikenali; 'Help me create' tidak diklik")
ok(all(rx(vids_susun.NAMA_SUARA).search(x) for x in ("Voiceover", "Voice over", "AI voiceover")), "tombol Voiceover dikenali")
ok(all(rx(vids_susun.NAMA_TUTUP).search(x) for x in ("Lewati", "Got it", "Not now")) and not rx(vids_susun.NAMA_TUTUP).search("Selesai"), "tombol tutup jendela sambutan dikenali, 'Selesai' tidak diklik")

# jalur panel Voiceover: gagal di jalur 1 -> masuk lewat 'Video AI' -> berhasil
class Loc:
    def __init__(s, pg, sel): s.pg, s.sel = pg, sel
    @property
    def first(s): return s
    def count(s): return 1 if s.pg.visible(s.sel) else 0
    def is_visible(s): return s.pg.visible(s.sel)
    def click(s, timeout=0):
        if not s.pg.visible(s.sel): raise Exception("tidak ada")
        s.pg.klik.append(s.sel)
    def wait_for(s, state="visible", timeout=0):
        if not s.pg.visible(s.sel): raise Exception("timeout")
    def filter(s, **k): return s
class FPg:
    def __init__(s): s.video_ai_dibuka = False; s.klik = []
    def visible(s, sel):
        if "complementary" in sel and "oiceover" in sel: return "#content-library-rail-voiceovers-element" in s.klik and s.video_ai_dibuka
        if "content-library-rail-voiceovers" in sel: return s.video_ai_dibuka     # ikon rail baru ada setelah 'Video AI' dibuka
        return False
    def locator(s, sel): return Loc(s, sel)
    def get_by_role(s, role, name=None):
        pg = s
        class R:
            def count(s_): return 1 if (role == "button" and name.search("Video AI") and not pg.video_ai_dibuka) else 0
            def nth(s_, i):
                class E:
                    def is_visible(e): return True
                    def click(e, timeout=0): pg.video_ai_dibuka = True; pg.klik.append("Video AI")
                return E()
        return R()
    class keyboard:
        @staticmethod
        def press(k): pass
V = vids_susun.Vids.__new__(vids_susun.Vids)
V.pg = FPg(); V.v = {}; V.masalah = []
ok(V._panel_suara() and "Video AI" in V.pg.klik, "Voiceover tidak tampak -> klik 'Video AI' -> panel Voiceover terbuka")

print()
print("%d GAGAL" % len(GAGAL) if GAGAL else "SEMUA LULUS")
sys.exit(1 if GAGAL else 0)
