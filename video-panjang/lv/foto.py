"""Foto nyata untuk video faktual (tokoh, merek, toko, produk, tempat).
Urutan sumber: (1) Wikimedia Commons: semua berlisensi bebas, lengkap dengan data penulis dan lisensi untuk kredit;
(2) Google Gambar lewat browser, dengan filter hak guna "bebas digunakan" (lisensi: bebas) atau tanpa filter (lisensi: semua).
Gagal mencari tidak pernah menghentikan proses: pemanggil akan memakai Gemini atau kartu pengganti.

v10 - FOTO HARUS COCOK DENGAN NARASI: setiap kandidat dinilai dari keterangan aslinya (judul/alt, deskripsi, nama file, alamat halaman),
bukan dari kata kunci yang kita ketik. Kandidat yang tidak memuat nama subjek ("wajib") atau tidak menyentuh isi narasi dibuang; bila
ragu, AI teks memilih dari daftar judul. Foto yang tampil di Google dipakai langsung dari hasil pencarian (pratinjau) bila situs
sumbernya menolak diunduh, jadi tidak perlu masuk ke situs aslinya."""
import base64, hashlib, html, io, re, time, unicodedata
from urllib.parse import quote_plus, urlparse, parse_qs, unquote
import requests
from PIL import Image, ImageEnhance, ImageFilter
from .util import log

UA = "LongVideoStudio/1.0 (pembuat video edukasi; Wikimedia API client)"
MIME_OK = ("image/jpeg", "image/png", "image/webp")
SKIP = re.compile(r"logo|icon|flag|bendera|\bmap\b|peta|diagram|signature|coat of arms|\.svg|\.pdf|\.tiff?|\.gif|\.ogv|\.webm", re.I)


def _teks(h):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", h or ""))).strip()

def variasi(query):
    """Kata kunci dari yang paling spesifik ke yang lebih umum."""
    k = rapikan_query(query)
    kata = k.split()
    out = [k]
    if len(kata) > 3: out.append(" ".join(kata[:3]))
    if len(kata) > 2: out.append(" ".join(kata[:2]))
    return list(dict.fromkeys(x for x in out if x))

# ------------------------------------------------------------------ pembersih kata kunci
# Salah ketik yang sering terjadi pada judul/topik. Google otomatis "mengoreksi" kata kunci yang salah eja
# dan hasilnya bisa kosong, jadi kata kunci dirapikan dulu sebelum dicari.
_EJAAN = [
    (r"\bsho+pe+\b", "Shopee"), (r"\bsho?pi+e?\b", "Shopee"), (r"\btokopedi+a\b", "Tokopedia"), (r"\btoko pedia\b", "Tokopedia"),
    (r"\blazad+a\b", "Lazada"), (r"\bbuka ?lapak\b", "Bukalapak"), (r"\btik ?tok\b", "TikTok"),
    (r"\bomzet\b", "omset"), (r"\bmenaikan\b", "menaikkan"), (r"\bmeningkatan\b", "meningkatkan"),
]
# kata bingkai judul yang tidak berguna untuk mencari foto
_KATA_JUDUL = re.compile(r"\b(trik|tips?|cara|strategi|rahasia|yang|wajib|dicoba|tahun|2\d{3}|menaikkan|meningkatkan|naikkan|tingkatkan|panduan|lengkap)\b", re.I)

def rapikan_query(q, buang_kata_judul=False):
    k = " ".join(str(q or "").split())
    for pola, ganti in _EJAAN:
        k = re.sub(pola, ganti, k, flags=re.I)
    if buang_kata_judul:
        sisa = " ".join(_KATA_JUDUL.sub(" ", k).split())
        if len(sisa.split()) >= 2: k = sisa
    return k

_SAFESEARCH = re.compile(r"disembunyikan oleh SafeSearch|hidden by SafeSearch|SafeSearch (disetel|is set|is locked|dikunci)|"
                         r"results? (are )?hidden.{0,40}SafeSearch|Hasil penelusuran disembunyikan", re.I)

def safesearch_menghalangi(pg):
    """True bila halaman hasil menampilkan pesan 'Hasil penelusuran disembunyikan oleh SafeSearch'.
    Pesan 'disetel oleh administrator browser, perangkat, atau jaringan' berarti SafeSearch dikunci dari luar
    (DNS/ISP/router/akun) sehingga TIDAK bisa dimatikan dari program: sumber lain dipakai."""
    try: return bool(_SAFESEARCH.search(pg.inner_text("body", timeout=4000) or ""))
    except Exception: return False


# ------------------------------------------------------------------ Wikimedia Commons
def commons_cari(query, n=10, min_lebar=900, sesi=None):
    r = (sesi or requests).get("https://commons.wikimedia.org/w/api.php", headers={"User-Agent": UA}, timeout=25, params=dict(
        action="query", format="json", generator="search", gsrnamespace=6, gsrsearch=query, gsrlimit=n,
        prop="imageinfo", iiprop="url|size|mime|extmetadata", iiurlwidth=1920))
    r.raise_for_status()
    hasil = []
    halaman = (r.json().get("query") or {}).get("pages") or {}
    for pg in sorted(halaman.values(), key=lambda x: x.get("index", 99)):
        ii = (pg.get("imageinfo") or [{}])[0]
        if ii.get("mime") not in MIME_OK or SKIP.search(pg.get("title", "")) or ii.get("width", 0) < min_lebar: continue
        em = ii.get("extmetadata") or {}
        judul = re.sub(r"\.(jpe?g|png|webp)$", "", re.sub(r"^(File|Berkas):", "", pg.get("title", "")), flags=re.I)
        desk = " ".join(x for x in (_teks((em.get("ImageDescription") or {}).get("value", "")), _teks((em.get("Categories") or {}).get("value", "")).replace("|", " ")) if x)[:400]
        hasil.append(dict(url=ii.get("thumburl") or ii.get("url"), lebar=ii.get("width"), tinggi=ii.get("height"), judul=judul, deskripsi=desk,
                          lisensi=_teks((em.get("LicenseShortName") or {}).get("value", "")), penulis=_teks((em.get("Artist") or {}).get("value", "")),
                          halaman=ii.get("descriptionurl", ""), sumber="Wikimedia Commons"))
    return hasil


# ------------------------------------------------------------------ Openverse (arsip terbuka CC / domain publik, tanpa kunci)
_jeda = set()        # sumber yang sedang menolak (batas harian): dilewati sampai program dibuka lagi

def openverse_cari(query, n=10, min_lebar=900, sesi=None):
    r = (sesi or requests).get("https://api.openverse.org/v1/images/", headers={"User-Agent": UA}, timeout=25,
                               params=dict(q=query, license_type="commercial,modification", page_size=n))
    if getattr(r, "status_code", 200) in (401, 403, 429):
        _jeda.add("openverse"); log.info("  Openverse mencapai batas, dilewati"); return []
    r.raise_for_status()
    hasil = []
    for x in r.json().get("results") or []:
        if not x.get("url") or SKIP.search(x.get("title") or "") or (x.get("width") and x["width"] < min_lebar): continue
        lis = ("%s %s" % (x.get("license", ""), x.get("license_version") or "")).strip().upper()
        tag = " ".join(str(t.get("name", "")) for t in (x.get("tags") or []) if isinstance(t, dict))[:300]
        hasil.append(dict(url=x["url"], judul=x.get("title") or "", deskripsi=tag, lisensi=lis if lis.startswith(("CC0", "PDM")) else "CC " + lis,
                          penulis=x.get("creator") or "", halaman=x.get("foreign_landing_url") or "", sumber="Openverse"))
    return hasil


# ------------------------------------------------------------------ Google Gambar (browser)
# Tiap hasil dibaca LENGKAP dengan keterangan aslinya (alt/judul) supaya bisa dinilai cocok-tidaknya dengan narasi.
_JS_THUMB = """() => [...document.querySelectorAll('img')].filter(i => (i.src.startsWith('data:image') || i.src.includes('encrypted-tbn'))
    && i.naturalWidth >= 80 && i.getBoundingClientRect().width >= 80 && i.getBoundingClientRect().top > 100)
    .slice(0, 14).map(i => { const r = i.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, (i.alt || '').slice(0, 220), i.src]; })"""
# gambar besar di PANEL PRATINJAU (sisi kanan), diurutkan menurut luas tampil: bukan gambar "terkait" di daftar kiri
_JS_BESAR = """() => [...document.querySelectorAll('img')].filter(i => /^https?:/.test(i.src) && !i.src.includes('encrypted-tbn')
    && !i.src.includes('gstatic.com') && i.naturalWidth >= 300 && i.getBoundingClientRect().left > innerWidth * 0.25)
    .sort((a, b) => b.getBoundingClientRect().width * b.getBoundingClientRect().height - a.getBoundingClientRect().width * a.getBoundingClientRect().height)
    .map(i => [i.src, (i.alt || '').slice(0, 220)])"""
# pratinjau Google yang tampil sesudah klik (sering sudah gambar asli); dipakai sebagai cadangan bila situs sumber menolak unduhan
_JS_PRATINJAU = """() => { const k = [...document.querySelectorAll('img')].filter(i => (i.src.startsWith('data:image') || /^https?:/.test(i.src))
    && i.naturalWidth >= 200 && i.getBoundingClientRect().left > innerWidth * 0.25 && i.getBoundingClientRect().width > 200)
    .sort((a, b) => b.naturalWidth - a.naturalWidth)[0]; return k ? k.src : ''; }"""

_JS_SUMBER = """() => { const bagus = a => a && /^https?:/.test(a.href) && !/(google\\.|gstatic\\.|googleusercontent\\.)/.test(a.hostname);
    const kandidat = [...document.querySelectorAll('a[href]')].filter(a => bagus(a) && a.getBoundingClientRect().width > 0
        && a.getBoundingClientRect().left > innerWidth * 0.3 && a.getBoundingClientRect().top > 100);
    const k = kandidat[0]; return k ? [k.href, (k.getAttribute('aria-label') || k.title || k.innerText || '').replace(/\\s+/g, ' ').slice(0, 220)] : ['', '']; }"""

def google_cari(W, query, lisensi="bebas", n=8):
    """Google Gambar lewat browser. Bila SafeSearch menyembunyikan hasil (biasanya dikunci jaringan/ISP), sumber ini
    dimatikan untuk sisa sesi dan pemanggil pindah ke Bing/DuckDuckGo.
    Yang tampil di halaman hasil Google sudah publik: gambar diambil dari pratinjau Google; situs sumber tidak perlu dibuka."""
    if "google" in _jeda: return []
    pg = W.page("foto"); pg.bring_to_front()
    tbs = "isz:l" + (",sur:fmc" if lisensi != "semua" else "")
    # nfpr=1: jangan "dikoreksi" otomatis (kata salah eja seperti 'Shoopee' membuat hasil kosong); safe=off: minta SafeSearch mati
    pg.goto("https://www.google.com/search?tbm=isch&hl=id&nfpr=1&safe=off&q=%s&tbs=%s" % (quote_plus(query), tbs), wait_until="domcontentloaded", timeout=45000)
    time.sleep(2.5)
    for nama in ("Tolak semua", "Reject all", "Terima semua", "Accept all"):
        try: pg.get_by_role("button", name=re.compile(nama, re.I)).first.click(timeout=1500); time.sleep(1); break
        except Exception: pass
    if safesearch_menghalangi(pg):
        _jeda.add("google")
        log.info("  Google Gambar disembunyikan SafeSearch (dikunci oleh jaringan/perangkat): pindah ke Bing/DuckDuckGo")
        return []
    hasil = []
    for x, y, alt, tsrc in (pg.evaluate(_JS_THUMB) or [])[:n]:
        try:
            pg.mouse.click(x, y); time.sleep(1.6)
            besar = pg.evaluate(_JS_BESAR) or []
            asal, judul_p = "", ""
            try: asal, judul_p = (pg.evaluate(_JS_SUMBER) or ["", ""])[:2]
            except Exception: pass
            pra = ""
            try: pra = pg.evaluate(_JS_PRATINJAU) or ""
            except Exception: pass
            judul = _teks(judul_p) or _teks(alt) or _teks(besar[0][1] if besar else "")
            if not besar and not pra and not tsrc: continue
            hasil.append(dict(url=(besar[0][0] if besar else (pra if str(pra).startswith("http") else "")), alternatif=[b[0] for b in besar[1:3]],
                              cadangan=pra or tsrc, judul=judul, alt=_teks(alt), lisensi="cek hak guna", penulis="", halaman=asal, sumber="Google Gambar"))
        except Exception: continue
    return hasil


def bing_cari(W, query, lisensi="bebas", n=14):
    """Bing Gambar: alamat gambar asli, halaman sumber, dan JUDUL sudah ada di atribut hasil (tanpa klik satu per satu).
    adlt=off meminta SafeSearch longgar; filter lisensi 'bebas dibagikan & dipakai komersial' bila lisensi: bebas."""
    if "bing" in _jeda: return []
    pg = W.page("foto"); pg.bring_to_front()
    qft = "+filterui:imagesize-large" + ("+filterui:licenseType-ShareCommercially" if lisensi != "semua" else "")
    pg.goto("https://www.bing.com/images/search?q=%s&qft=%s&adlt=off&form=IRFLTR&first=1" % (quote_plus(query), quote_plus(qft, safe="+:")),
            wait_until="domcontentloaded", timeout=45000)
    time.sleep(3)
    if safesearch_menghalangi(pg):
        _jeda.add("bing"); log.info("  Bing Gambar dikunci SafeSearch: dilewati"); return []
    data = pg.evaluate("""() => [...document.querySelectorAll('a.iusc[m]')].slice(0, 30).map(a => { try { const m = JSON.parse(a.getAttribute('m')); return [m.murl, m.purl, m.t || '', m.desc || '']; } catch (e) { return null; } }).filter(Boolean)""") or []
    out = []
    for it in data[:n]:
        u, h, t, d = (list(it) + ["", "", "", ""])[:4]
        if u: out.append(dict(url=u, judul=_teks(t), deskripsi=_teks(d)[:300], lisensi="cek hak guna" if lisensi == "semua" else "bebas dibagikan (filter Bing)",
                              penulis="", halaman=h or "", sumber="Bing Gambar"))
    return out


def ddg_cari(W, query, lisensi="bebas", n=14):
    """DuckDuckGo Gambar (kp=-2 = SafeSearch mati). Alamat gambar asli dibaca dari parameter 'u' pada gambar kecil yang diproksi DuckDuckGo;
    judul diambil dari alt/teks kartu hasil."""
    if "duckduckgo" in _jeda: return []
    pg = W.page("foto"); pg.bring_to_front()
    lic = "&iaf=license%3AShareCommercially" if lisensi != "semua" else ""
    pg.goto("https://duckduckgo.com/?q=%s&iax=images&ia=images&kp=-2%s" % (quote_plus(query), lic), wait_until="domcontentloaded", timeout=45000)
    time.sleep(4)
    srcs = pg.evaluate("""() => [...document.querySelectorAll('img')].filter(i => i.src.includes('external-content.duckduckgo.com'))
        .map(i => [i.src, (i.alt || (i.closest('.tile') ? i.closest('.tile').innerText : '') || '').replace(/\\s+/g, ' ').slice(0, 220)])""") or []
    hasil = []
    for item in srcs[:n * 2]:
        s_, alt = (item + [""])[:2] if isinstance(item, list) else (item, "")
        u = unquote((parse_qs(urlparse(s_).query).get("u") or [""])[0])
        if u.startswith("http"): hasil.append(dict(url=u, judul=_teks(alt), lisensi="cek hak guna" if lisensi == "semua" else "bebas dibagikan (filter DuckDuckGo)",
                                                   penulis="", halaman="", sumber="DuckDuckGo Gambar"))
        if len(hasil) >= n: break
    return hasil


# ------------------------------------------------------------------ PENILAIAN KECOCOKAN (inti perbaikan v10)
_STOP = set("""yang dan di ke dari untuk dengan pada itu ini atau adalah sebagai oleh dalam akan juga tidak ada saat ketika sebuah para sang nya lebih
sudah telah bisa agar hingga karena namun tetapi serta the of and in a to for at on with by from foto gambar photo image images hd jpg jpeg png
webp www com co id net org http https html php asp aspx index""".split())
_BURUK = re.compile(r"\b(vector|vektor|clipart|clip art|mockup|template|meme|wallpaper|infographic|infografis|thumbnail)\b", re.I)
_SKIP_KATA = re.compile(r"\b(logo|icon|ikon|flag|bendera|peta|map|diagram|signature|tanda tangan|coat of arms|lambang)\b", re.I)
_SKIP_EKS = re.compile(r"\.(svg|pdf|gif|tiff?|ogv|webm)(\?|$)", re.I)
_WATERMARK = re.compile(r"(shutterstock|istockphoto|alamy|dreamstime|depositphotos|123rf|gettyimages|adobestock|vecteezy|freepik|pngtree|pngwing|stockvault)\.", re.I)

def _norm(t):
    t = unicodedata.normalize("NFKD", str(t or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", t).strip()

def _token(t):
    return [w for w in _norm(t).split() if len(w) > 1 and w not in _STOP and not (w.isdigit() and len(w) != 4) and len(w) <= 24]

def _teks_url(u, situs=True):
    """Kata-kata dari alamat: (nama situs +) nama file + potongan alamat (sering berisi judul artikel/foto)."""
    try: p = urlparse(str(u or ""))
    except Exception: return ""
    jalan = unquote(p.path or "").rsplit(".", 1)[0]
    return ("%s %s" % (((p.netloc or "").replace("www.", "") if situs else ""), re.sub(r"[-_/+.]+", " ", jalan)))[:300]

def teks_kandidat(c):
    """Semua keterangan ASLI foto itu. Kata kunci pencarian kita sendiri TIDAK ikut (kalau ikut, semua foto akan tampak cocok)."""
    return " ".join(x for x in (c.get("judul"), c.get("alt"), c.get("deskripsi"), _teks_url(c.get("halaman")), _teks_url(c.get("url"))) if x)

def _ada(term, token_set):
    ww = _norm(term).split()
    if not ww: return True
    return all(w in token_set or (len(w) >= 5 and any(x.startswith(w) for x in token_set)) for w in ww)

def nilai(c, wajib=None, query="", longgar=False):
    """Nilai satu kandidat. Mengembalikan dict(ok, kuat, skor, alasan).
    - semua kata 'wajib' (nama subjek) HARUS ada pada keterangan foto;
    - selain nama subjek, isi kata kunci (objek/tempat/peristiwa dari narasi) minimal sebagian harus ada (mode ketat: >= 1; kuat: >= separuh);
    - foto tanpa keterangan sama sekali tidak bisa dibuktikan cocok -> ditolak; vektor/clipart/stok berwatermark ditolak.
    longgar=True: hanya nama subjek yang dituntut (dipakai bila Gemini habis)."""
    teks = teks_kandidat(c)
    if _BURUK.search(teks) or _WATERMARK.search("%s %s" % (c.get("halaman") or "", c.get("url") or "")) or _SKIP_KATA.search(_norm(c.get("judul") or "") + " " + _norm(_teks_url(c.get("url")))) or _SKIP_EKS.search(str(c.get("url") or "")):
        return dict(ok=False, kuat=False, skor=0, alasan="vektor/clipart/logo/stok berwatermark")
    toks = set(_token(teks))
    # keterangan sungguhan = judul/alt/deskripsi/potongan alamat; nama situs dan nama file acak saja tidak membuktikan apa pun
    ket = " ".join(x for x in (c.get("judul"), c.get("alt"), c.get("deskripsi"), _teks_url(c.get("halaman"), False), _teks_url(c.get("url"), False)) if x)
    if len(set(_token(ket))) < 2: return dict(ok=False, kuat=False, skor=0, alasan="tanpa keterangan")
    w = [x for x in (wajib or []) if _norm(x)]
    kena_w = [x for x in w if _ada(x, toks)]
    wn = {t for x in w for t in _norm(x).split()}
    qt = [t for t in dict.fromkeys(_token(query)) if t not in wn]
    kena_q = [t for t in qt if _ada(t, toks)]
    rw = (len(kena_w) / len(w)) if w else 1.0
    rq = (len(kena_q) / len(qt)) if qt else 1.0
    skor = round(3 * rw + rq, 2)
    if w and rw < 1: return dict(ok=False, kuat=False, skor=skor, alasan="nama subjek tidak ada pada keterangan foto: %s" % ", ".join(x for x in w if x not in kena_w))
    if longgar: ok = bool(w) or rq > 0
    else: ok = (rq >= 0.5) if not w else (rq > 0 or not qt)
    if not ok: return dict(ok=False, kuat=False, skor=skor, alasan="isi foto tidak menyentuh narasi (kata cocok %d dari %d)" % (len(kena_q), len(qt)))
    return dict(ok=True, kuat=(rq >= 0.5 and (bool(w) or len(kena_q) >= 2)), skor=skor, alasan="cocok: %s" % ", ".join(kena_w + kena_q))

def entitas(narasi, inti=""):
    """Cadangan bila AI tidak memberi 'wajib' (nama subjek yang harus ada pada keterangan foto).
    Urutan: nama diri pada inti topik yang juga disebut di narasi -> nama diri pertama di narasi -> inti topik."""
    narasi = str(narasi or ""); inti = " ".join(str(inti or "").split())
    tok_narasi = set(_token(narasi))
    kap = [w for w in re.findall(r"[A-Za-z][A-Za-z0-9&'-]*", inti) if (w[0].isupper() or w.isupper()) and _norm(w) not in _STOP and len(w) > 2]
    ada = [w for w in kap if _norm(w) in tok_narasi]
    if ada: return [" ".join(ada)]
    t = re.findall(r"[A-Za-z][A-Za-z0-9&'-]*|[.!?]", narasi)
    umum = {"indonesia", "januari", "februari", "maret", "april", "mei", "juni", "juli", "agustus", "september", "oktober", "november", "desember", "ai", "dia", "mereka", "kita", "saya"}
    nama, cur, awal = [], [], True
    for i, w in enumerate(t + ["."]):
        if w in (".", "!", "?"):
            if cur: nama.append(" ".join(cur)); cur = []
            awal = True; continue
        lanjut = i + 1 < len(t) and t[i + 1][:1].isupper()
        if w[:1].isupper() and (not awal or lanjut or w.isupper()) and _norm(w) not in _STOP and _norm(w) not in umum and len(w) > 1:
            cur.append(w)
        elif cur: nama.append(" ".join(cur)); cur = []
        awal = False
    if nama: return [nama[0]]
    return [inti] if inti else []

def _pilih_ai(llm, narasi, layak, maks=6):
    """Bila kandidat terbaik belum meyakinkan, AI teks memilih dari daftar judul. Daftar kosong = tidak ada yang cocok."""
    ch = layak[:maks]
    daftar = "\n".join("%d. %s  (%s)" % (i + 1, (c.get("judul") or c.get("alt") or c.get("deskripsi") or "-")[:120], _domain(c.get("halaman") or c.get("url")) or "?") for i, c in enumerate(ch))
    prompt = ('Narasi yang sedang diucapkan di video: "%s"\n\nKandidat foto (judul dan situs sumber):\n%s\n\n'
              'Pilih HANYA foto yang isinya benar-benar menggambarkan narasi itu (subjek DAN situasinya sama). Foto yang hanya sama topik tetapi beda isi jangan dipilih. '
              'Balas HANYA JSON: {"urut": [nomor terbaik lebih dulu]}; bila tidak ada yang cocok: {"urut": []}') % (str(narasi)[:300], daftar)
    try: d = llm.json(prompt)
    except Exception as e:
        log.info("  pemeriksaan AI foto dilewati: %s", str(e)[:80]); return layak
    urut = d.get("urut") if isinstance(d, dict) else None
    if not isinstance(urut, list): return layak
    idx = [int(x) - 1 for x in urut if str(x).strip().isdigit() and 1 <= int(x) <= len(ch)]
    return [ch[i] for i in dict.fromkeys(idx)]


# ------------------------------------------------------------------ unduh & olah
def _unduh(url, W=None, referer=""):
    if W is not None and "wikimedia.org" not in url:
        r = W.page("foto").context.request.get(url, timeout=40000, headers={"Referer": referer or "https://www.google.com/"})
        if not r.ok: raise ValueError("HTTP %s" % r.status)
        return r.body()
    r = requests.get(url, headers={"User-Agent": UA}, timeout=60); r.raise_for_status()
    if not r.headers.get("content-type", "").startswith("image/"): raise ValueError("bukan gambar")
    return r.content

def _valid(data, min_lebar):
    try:
        im = Image.open(io.BytesIO(data)); im.load()
        return im.width >= min_lebar and im.height >= min_lebar * 0.45
    except Exception: return False

def _cover(im, W, H):
    s = max(W / im.width, H / im.height); im = im.resize((max(W, round(im.width * s)), max(H, round(im.height * s))), Image.LANCZOS)
    x, y = (im.width - W) // 2, (im.height - H) // 2
    return im.crop((x, y, x + W, y + H))

def fit_foto(data, out, W=1920, H=1080):
    """Taruh foto utuh di bingkai 16:9: hampir 16:9 = dipotong halus; selain itu foto utuh di tengah dengan latar buram dari foto yang sama
    (wajah/objek tidak terpotong, tidak ada bidang kosong)."""
    im = Image.open(io.BytesIO(data)).convert("RGB")
    if abs(im.width / im.height - W / H) < 0.12: _cover(im, W, H).save(out); return out
    bg = ImageEnhance.Brightness(_cover(im, W, H).filter(ImageFilter.GaussianBlur(28))).enhance(0.55)
    s = min(W / im.width, H / im.height); fg = im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.LANCZOS)
    bg.paste(fg, ((W - fg.width) // 2, (H - fg.height) // 2)); bg.save(out)
    return out

_MESIN = ("Google Gambar", "Bing Gambar", "DuckDuckGo Gambar")

def _bersih_penulis(t):
    t = re.sub(r"https?://\S+", "", t or "")
    t = re.sub(r"\b(own work|karya sendiri|unknown author|anonymous)\b", "", t, flags=re.I)
    t = re.sub(r"\s+", " ", t).strip(" -/|,;:")
    return t[:60]

def _domain(url):
    try: return urlparse(url).netloc.lower().replace("www.", "")
    except Exception: return ""

def kredit_teks(c):
    """Satu baris kredit yang pendek. Tautan pencarian Google/Bing TIDAK dimasukkan (panjang, tidak berguna bagi penonton)."""
    penulis = _bersih_penulis(c.get("penulis"))
    sumber = c.get("sumber") or ""
    lis = (c.get("lisensi") or "").strip()
    h = c.get("halaman") or ""
    if sumber in _MESIN:
        d = _domain(h) or _domain(c.get("url"))
        if d and not re.search(r"(google|gstatic|googleusercontent|bing|duckduckgo|pratinjau)", d): return "Foto: %s (via %s)" % (d, sumber)
        return "Foto: sumber web umum (via %s)" % sumber
    bagian = [x for x in (penulis, sumber, lis if lis != "cek hak guna" else "") if x]
    tautan = h if h and len(h) <= 110 else ""
    return "Foto: " + " / ".join(bagian) + ((" - " + tautan) if tautan else "")

_URL_MESIN = re.compile(r"\s*-\s*https?://(www\.)?(google|bing|duckduckgo)\.[^\s]+", re.I)

def kredit_lama_rapi(t):
    """Kredit versi lama ('cek hak guna - https://www.google.com/search?...') -> 'sumber web umum (via Google Gambar)'."""
    t = str(t or "")
    if _URL_MESIN.search(t) or "cek hak guna" in t:
        mesin = "Bing Gambar" if "bing." in t.lower() else "DuckDuckGo Gambar" if "duckduckgo" in t.lower() else "Google Gambar"
        return "Foto: sumber web umum (via %s)" % mesin
    return t

def kredit_blok(baris, maks=8):
    """Susun kredit untuk deskripsi YouTube: yang punya penulis/lisensi dulu (wajib CC BY), sisanya diringkas jadi satu kalimat."""
    isi = [kredit_lama_rapi(b).replace("Foto: ", "", 1).strip() for b in baris if b]
    isi = list(dict.fromkeys(isi))
    pasti = [b for b in isi if "(via " not in b]
    umum = [b for b in isi if "(via " in b]
    out = ["- " + b for b in pasti[:maks]]
    if len(pasti) > maks: out.append("- dan %d foto lain dari Wikimedia Commons/Openverse (rincian ada di kredit_gambar.txt)" % (len(pasti) - maks))
    if umum: out.append("- Foto pendukung lain diambil dari web umum; hak cipta tetap milik pemiliknya masing-masing.")
    return "\n".join(out)


# ------------------------------------------------------------------ pintu utama
def _unduh_pratinjau(src, W):
    """Gambar pratinjau yang sudah tampil di hasil pencarian (data: atau alamat Google). Situs sumber TIDAK dibuka."""
    if str(src).startswith("data:image"):
        return base64.b64decode(str(src).split(",", 1)[1])
    r = W.page("foto").context.request.get(src, timeout=30000, headers={"Referer": "https://www.google.com/"})
    if not r.ok: raise ValueError("HTTP %s" % r.status)
    return r.body()

def _ambil(c, W, sumber, min_lebar, min_cad):
    """Unduh gambar kandidat. Urutan: gambar asli -> gambar asli alternatif -> pratinjau di hasil pencarian (ukuran minimal lebih kecil)."""
    for u in [c.get("url")] + list(c.get("alternatif") or []):
        if not u: continue
        try: data = _unduh(u, None if sumber in ("commons", "openverse") else W, c.get("halaman", ""))
        except Exception: continue
        if _valid(data, min_lebar): c["url"] = u; return data
    pra = c.get("cadangan")
    if pra and W is not None:
        try: data = _unduh_pratinjau(pra, W)
        except Exception: return None
        if _valid(data, min_cad):
            c["catatan"] = "pratinjau hasil pencarian (situs sumber tidak dibuka)"
            c["url"] = c.get("url") or ("pratinjau:" + hashlib.md5(str(pra)[:3000].encode("utf-8", "ignore")).hexdigest()[:16])
            return data
    return None

def cari_foto(query, cfg, W=None, dipakai=None, wajib=None, longgar=False, llm=None, narasi=""):
    """Kembalikan (bytes_gambar, info) atau None. info memuat judul asli foto, skor, alasan, sumber.
    wajib = nama subjek yang harus ada pada keterangan foto. longgar = hanya nama subjek yang dituntut.
    dipakai = kumpulan URL yang sudah terpakai (tidak diulang). Foto yang TIDAK lolos penilaian tidak pernah dipakai."""
    gc = cfg.get("gambar") or {}
    min_lebar = int(gc.get("min_lebar", 900)); min_cad = int(gc.get("min_lebar_cadangan", 480)); lisensi = str(gc.get("lisensi", "bebas")).lower()
    pakai_ai = bool(llm) and str(gc.get("periksa_ai", True)).lower() not in ("false", "tidak", "no", "0")
    dipakai = dipakai if dipakai is not None else set()
    for sumber in gc.get("urutan") or ["google", "bing", "duckduckgo", "commons", "openverse"]:
        if sumber in _jeda or (sumber in ("google", "bing", "duckduckgo") and W is None): continue
        qs = variasi(query)
        for q in (qs if sumber == "commons" else qs[:2]):
            if sumber in _jeda: break
            try:
                if sumber == "commons": calon = commons_cari(q, min_lebar=min_lebar)
                elif sumber == "openverse": calon = openverse_cari(q, min_lebar=min_lebar)
                elif sumber == "google": calon = google_cari(W, q, lisensi)
                elif sumber == "bing": calon = bing_cari(W, q, lisensi)
                elif sumber in ("duckduckgo", "ddg"): calon = ddg_cari(W, q, lisensi)
                else: break
            except Exception as e:
                log.info("  %s gagal untuk '%s': %s", sumber, q, (str(e).splitlines() or [""])[0][:90]); break
            layak, tolak = [], []
            for c in calon:
                if c.get("url") in dipakai: continue
                c.update(nilai(c, wajib, query, longgar))              # dinilai dari keterangan ASLI foto, bukan dari kata kunci kita
                (layak if c["ok"] else tolak).append(c)
            layak.sort(key=lambda c: -c["skor"])
            if tolak: log.info("  %s '%s': %d foto ditolak (mis. \"%s\": %s)", sumber, q, len(tolak), (tolak[0].get("judul") or "tanpa judul")[:50], tolak[0]["alasan"])
            if pakai_ai and len(layak) > 1 and not layak[0]["kuat"]: layak = _pilih_ai(llm, narasi or query, layak)
            for c in layak[:6]:
                data = _ambil(c, W, sumber, min_lebar, min_cad)
                if data: c["kueri"] = q; return data, c
    return None


