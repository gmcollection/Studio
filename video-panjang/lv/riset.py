"""Riset data untuk topik marketplace/e-commerce (Shopee, Tokopedia, TikTok Shop, omset, dst.).

Urutan sumber data (bisa diubah di config.yaml -> riset.sumber):
  1. datapintar : data pasar/penjualan marketplace Indonesia
  2. kalodata   : analitik TikTok Shop / produk terlaris
  3. umum       : sumber umum (berita, laporan, situs resmi) dari pencarian web biasa
Tiap sumber dicari lewat pencarian web (DuckDuckGo versi HTML, SafeSearch tidak ikut campur), lalu halaman teratas dibaca.
Situs berbayar/login (mis. Kalodata) hanya dibaca bagian publiknya; ringkasan hasil pencarian tetap dipakai.

PRINSIP: angka dalam naskah HANYA boleh berasal dari data ini. Bila data tidak ada, naskah memakai bahasa umum
(tanpa angka karangan). Riset gagal TIDAK PERNAH menghentikan pembuatan video.
"""
import html, re, time
from urllib.parse import quote_plus, urlparse, parse_qs, unquote
from .util import log

MARKETPLACE = re.compile(r"shop+e+|shopi|tokopedia|toko ?pedia|lazada|bukalapak|blibli|tiktok ?shop|marketplace|e-?commerce|"
                         r"omz?et|jualan online|toko online|seller|penjual online|flash ?sale|live ?shopping|affiliate|afiliasi", re.I)

# kata kunci domain tiap sumber (DataPintar sengaja dicocokkan lewat nama, karena alamat situsnya bisa berubah)
SUMBER_STD = {
    "datapintar": dict(nama="DataPintar", cocok=("datapintar",), kueri="datapintar"),
    "kalodata": dict(nama="Kalodata", cocok=("kalodata",), kueri="kalodata"),
    "umum": dict(nama="Sumber umum", cocok=(), kueri=""),
}
BLOK_UMUM = ("pinterest", "facebook", "instagram", "tiktok.com", "youtube", "quora", "scribd", "slideshare", "togel", "judi")


def topik_marketplace(topik):
    return bool(MARKETPLACE.search(topik or ""))


def _teks(h):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", h or ""))).strip()


def _domain(url):
    try: return urlparse(url).netloc.lower().replace("www.", "")
    except Exception: return ""


def parse_hasil_ddg(raw):
    """Baca halaman html.duckduckgo.com -> [{judul, url, cuplikan}]."""
    out = []
    for m in re.finditer(r'<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>(.*?)</a>(.*?)(?=<a[^>]+class="result__a"|$)', raw or "", re.S):
        href, judul, sisa = m.group(1), _teks(m.group(2)), m.group(3)
        u = parse_qs(urlparse(html.unescape(href)).query).get("uddg")
        url = unquote(u[0]) if u else html.unescape(href)
        if url.startswith("//"): url = "https:" + url
        s = re.search(r'class="result__snippet"[^>]*>(.*?)</a>', sisa, re.S)
        if url.startswith("http") and judul: out.append(dict(judul=judul, url=url, cuplikan=_teks(s.group(1)) if s else ""))
    return out


def _cari(W, kueri, n=8):
    """Pencarian web. Memakai browser Chromium yang sama bila ada, selain itu requests biasa."""
    url = "https://html.duckduckgo.com/html/?kl=id-id&kp=-2&q=" + quote_plus(kueri)
    raw = ""
    if W is not None:
        pg = W.page("riset"); pg.goto(url, wait_until="domcontentloaded", timeout=45000); time.sleep(1.5)
        raw = pg.content()
    else:
        import requests
        raw = requests.get(url, headers={"User-Agent": "Mozilla/5.0"}, timeout=30).text
    return parse_hasil_ddg(raw)[:n]


def _baca_halaman(W, url, maks=2200):
    """Teks publik halaman (tanpa login). Bila situs meminta login, kembalikan ''."""
    try:
        if W is not None:
            pg = W.page("riset"); pg.goto(url, wait_until="domcontentloaded", timeout=45000); time.sleep(2.5)
            t = pg.inner_text("body", timeout=8000)
        else:
            import requests
            t = _teks(requests.get(url, headers={"User-Agent": "Mozilla/5.0"}, timeout=30).text)
    except Exception as e:
        log.info("  riset: halaman %s tidak terbaca (%s)", _domain(url), (str(e).splitlines() or [""])[0][:70]); return ""
    t = re.sub(r"\s+", " ", t or "").strip()
    if re.search(r"\b(log ?in|masuk|sign ?in|daftar)\b.{0,40}\b(untuk melihat|to view|to continue|untuk melanjutkan)\b", t[:600], re.I): return ""
    return t[:maks]


def kumpulkan(topik, cfg, W=None):
    """Kembalikan dict(ringkas=teks data bernomor, sumber=[{judul, situs, url}], dipakai=[nama sumber]). Tidak pernah melempar kesalahan."""
    rc = cfg.get("riset") or {}
    if str(rc.get("aktif", "auto")).lower() in ("tidak", "false", "no", "off"): return {}
    if str(rc.get("aktif", "auto")).lower() == "auto" and not topik_marketplace(topik): return {}
    inti = re.sub(r"\b(trik|tips?|cara|rahasia|strategi)\b", " ", topik, flags=re.I)
    inti = " ".join(inti.split()) or topik
    urutan = [str(x).lower() for x in (rc.get("sumber") or ["datapintar", "kalodata", "umum"])]
    per_sumber = int(rc.get("hasil_per_sumber", 2))
    catatan, sumber, dipakai = [], [], []
    for kode in urutan:
        std = SUMBER_STD.get(kode) or dict(nama=kode, cocok=(kode,), kueri=kode)
        try: hasil = _cari(W, ("%s %s" % (inti, std["kueri"])).strip())
        except Exception as e:
            log.info("  riset %s: pencarian gagal (%s)", std["nama"], (str(e).splitlines() or [""])[0][:80]); continue
        if std["cocok"]: hasil = [h for h in hasil if any(c in _domain(h["url"]) for c in std["cocok"])]
        else: hasil = [h for h in hasil if not any(b in _domain(h["url"]) for b in BLOK_UMUM)]
        if not hasil:
            log.info("  riset %s: tidak ada hasil yang cocok", std["nama"]); continue
        dipakai.append(std["nama"])
        for h in hasil[:per_sumber]:
            isi = _baca_halaman(W, h["url"]) or h["cuplikan"]
            if len(isi) < 40: continue
            sumber.append(dict(judul=h["judul"][:140], situs=std["nama"] if std["cocok"] else _domain(h["url"]), url=h["url"]))
            catatan.append("[S%d] %s (%s)\n%s" % (len(sumber), h["judul"][:120], sumber[-1]["situs"], isi))
    if not sumber:
        log.info("  riset data: tidak ada sumber terbaca; naskah memakai bahasa umum tanpa angka")
        return {}
    log.info("  riset data: %d sumber (%s)", len(sumber), ", ".join(dipakai))
    return dict(ringkas="\n\n".join(catatan)[:int(rc.get("maks_huruf", 7000))], sumber=sumber, dipakai=dipakai, topik=topik)


def blok_prompt(data):
    """Teks yang ditempelkan ke prompt penulisan naskah."""
    if not data or not data.get("ringkas"): return ""
    return ("\n\nDATA RISET (sumber terbaca hari ini):\n" + data["ringkas"] +
            "\n\nATURAN DATA: angka, persentase, peringkat, dan nama produk HANYA boleh diambil dari DATA RISET di atas. "
            "Sebut sumbernya secara lisan secukupnya (misalnya 'menurut DataPintar' atau 'berdasarkan data Kalodata'), tanpa nomor [S1]. "
            "Bila data tidak memuat angkanya, tulis dengan bahasa umum dan JANGAN mengarang angka. "
            "Bila dua sumber berbeda, tulis 'sekitar' atau sebut keduanya.")
