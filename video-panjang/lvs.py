#!/usr/bin/env python3
"""Long Video Studio - SATU pintu masuk.
Klik MULAI.bat (atau: python lvs.py). Alur: topik -> naskah -> Google Vids (suara + gambar + transisi) -> MP4 -> YouTube.
Bila berhenti di tengah jalan (login habis, tampilan situs berubah), buka lagi dan pilih "Lanjutkan"."""
import argparse, importlib.util, os, re, shutil, subprocess, sys, time

AKAR = os.path.dirname(os.path.abspath(__file__))
os.chdir(AKAR)                       # semua alamat relatif (config.yaml, projects) mengacu ke folder program
sys.path.insert(0, AKAR)
PENANDA = os.path.join(AKAR, ".siap")

TUJUAN = {"1": "simpan", "2": "privat", "3": "publik"}
NAMA_TUJUAN = {"simpan": "simpan saja", "privat": "unggah ke YouTube (privat)", "publik": "unggah ke YouTube (langsung publik)"}


# ------------------------------------------------------------------ pemeriksaan awal (otomatis, sekali saja)
def siap(paksa=False):
    if not paksa and os.path.exists(PENANDA): return
    print("Pemeriksaan awal (hanya sekali)...")
    if not os.path.exists("config.yaml") and os.path.exists("config.example.yaml"):
        shutil.copy("config.example.yaml", "config.yaml"); print("  config.yaml dibuat.")
    wajib = {"yaml": "pyyaml", "PIL": "pillow", "requests": "requests", "edge_tts": "edge-tts", "playwright": "playwright"}
    kurang = [pip for mod, pip in wajib.items() if importlib.util.find_spec(mod) is None]
    if kurang:
        print("  memasang pustaka:", ", ".join(kurang))
        if subprocess.call([sys.executable, "-m", "pip", "install", "-q"] + kurang) != 0:
            raise SystemExit("Gagal memasang pustaka Python. Periksa koneksi internet lalu jalankan lagi.")
    kode = ("import os,sys\nfrom playwright.sync_api import sync_playwright as s\n"
            "with s() as p: sys.exit(0 if os.path.exists(p.chromium.executable_path) else 1)")
    if subprocess.run([sys.executable, "-c", kode], capture_output=True).returncode != 0:
        print("  memasang Chromium (sekali, agak lama)...")
        subprocess.call([sys.executable, "-m", "playwright", "install", "chromium"])
    if not (shutil.which("ffmpeg") and shutil.which("ffprobe")):
        print("  CATATAN: FFmpeg belum terpasang. Mode 'vids' tetap jalan, tetapi mode 'lokal' dan potongan vertikal butuh FFmpeg:\n"
              "           winget install Gyan.FFmpeg   (lalu buka ulang program ini)")
    with open(PENANDA, "w") as f: f.write(time.strftime("%Y-%m-%d %H:%M"))
    print("Pemeriksaan awal selesai.\n")


# ------------------------------------------------------------------ bantuan kecil
def tanya(teks, default=""):
    try: v = input(teks).strip().strip('"')
    except EOFError: v = ""
    return v or default

def muat_cfg():
    from lv import config as C
    return C.load("config.yaml")

def mode_aktif(cfg):
    return "lokal" if str(cfg.get("mode", "vids")).strip().lower() in ("lokal", "local", "ffmpeg") else "vids"

def angka(teks, default):
    m = re.search(r"\d+", str(teks or ""))
    return max(1, int(m.group())) if m else default

def video_path(p):
    from lv.util import slugify
    return os.path.join(p.root, slugify(p.data["title"]) + ".mp4")

def judul_dari(topik):
    return topik[:1].upper() + topik[1:]


# ------------------------------------------------------------------ gambar & timeline untuk mode Vids
def _pakai_foto(p, cfg, W, k, final, query, longgar=False, llm=None):
    """Cari foto nyata yang COCOK dengan narasi klip. True bila berhasil (file final sudah ditulis).
    Foto hanya dipakai bila keterangan aslinya memuat nama subjek klip ('wajib') dan menyentuh isi narasinya."""
    from lv import foto
    if W is None or not query: return False
    st = p.data.setdefault("vids", {}); dipakai = set(st.setdefault("foto_dipakai", []))
    topik = p.data.get("topic") or p.data.get("title") or ""
    wajib = k.get("wajib") or foto.entitas(k.get("narration", ""), _inti(topik))
    try: hit = foto.cari_foto(query, cfg, W, dipakai, wajib=wajib, longgar=longgar, llm=llm, narasi=k.get("narration", ""))
    except Exception as e: log_info("  pencarian foto gagal: %s" % str(e)[:100]); return False
    if not hit: return False
    data, info = hit
    foto.fit_foto(data, final)
    st["foto_dipakai"].append(info["url"]); k["kredit"] = foto.kredit_teks(info); k["sumber_gambar"] = "foto"; k["placeholder"] = False
    k["foto_info"] = dict(judul=(info.get("judul") or info.get("alt") or "")[:160], sumber=info.get("sumber", ""), halaman=(info.get("halaman") or "")[:200],
                          skor=info.get("skor"), alasan=info.get("alasan", ""), kueri=info.get("kueri", query), longgar=bool(longgar), catatan=info.get("catatan", ""))
    log_info("  klip %s: foto \"%s\" (%s, %s)" % (k["id"], k["foto_info"]["judul"][:60] or "tanpa judul", info.get("sumber", ""), info.get("alasan", "")))
    p.save(); return True

def log_info(t):
    from lv.util import log; log.info(t)

def _pinjam_gambar(p, k, final):
    """Cadangan terakhir sebelum kartu: pakai ulang gambar klip TERDEKAT DI SCENE YANG SAMA (satu pokok bahasan), diperbesar sedikit.
    Gambar dari scene lain tidak dipinjam: lebih baik kartu informasi daripada gambar yang tidak nyambung dengan narasi."""
    from PIL import Image
    K = (p.data.get("vids") or {}).get("klip", [])
    calon = sorted((x for x in K if x["id"] != k["id"] and x.get("scene") == k.get("scene") and x.get("sumber_gambar") in ("foto", "gemini")),
                   key=lambda x: abs(x["id"] - k["id"]))
    for x in calon:
        asal = os.path.join(p.root, "img", "klip_%03d.png" % x["id"])
        if not os.path.exists(asal): continue
        im = Image.open(asal).convert("RGB")
        dx, dy = int(im.width * 0.06), int(im.height * 0.06)
        im.crop((dx, dy, im.width - dx, im.height - dy)).resize((1920, 1080), Image.LANCZOS).save(final)
        k["sumber_gambar"] = "pinjam"; k["placeholder"] = False
        if x.get("kredit"): k["kredit"] = x["kredit"]
        return True
    return False

_UMUM = set("""poin pelajaran penting yang bisa di ambil dari kisah sejarah berdiri hingga kehancuran raja sang merk merek
inspirasi inspiratif ambruk nya dan atau untuk dengan ke pada itu ini tahun cara trik""".split())

def _inti(teks):
    return " ".join(w for w in re.findall(r"\w+", teks or "") if w.lower() not in _UMUM)

def siapkan_gambar(p, cfg, chain, k, W=None, llm=None):
    """Gambar satu klip, TIDAK PERNAH kosong dan TIDAK PERNAH asal. Urutan:
    (1) foto nyata yang lolos penilaian kecocokan dengan narasi klip ini (nama subjek + isi narasi ada pada keterangan foto),
    (2) ilustrasi Gemini yang dibuat dari narasi klip itu sendiri,
    (3) bila Gemini habis: pencarian kedua dengan kata kunci bagian/scene (syarat tetap ketat; bisa dilonggarkan lewat gambar.syarat_cadangan: longgar,
        itupun nama subjek tetap wajib ada),
    (4) pinjam gambar klip lain DI SCENE YANG SAMA, (5) kartu informasi dari narasi.
    Foto bertopik sama tetapi tidak menyangkut isi narasi tidak lagi dipakai sebagai cadangan."""
    from lv import cards
    final = os.path.join(p.root, "img", "klip_%03d.png" % k["id"])
    if os.path.exists(final):
        if not k.get("placeholder") or k["id"] in (p.data.get("vids") or {}).get("gambar", []): return final
        os.remove(final)                                        # kartu pengganti yang belum terpasang: coba cari gambar lagi
    gc = cfg.get("gambar") or {}; sumber = str(gc.get("sumber", "campur")).lower()
    if k.get("jenis") == "foto" and sumber != "gemini" and _pakai_foto(p, cfg, W, k, final, k.get("cari"), llm=llm): return final
    style = " ".join(str(cfg.get("style", "")).split())
    data = None
    maks = int(gc.get("gemini_maks_gagal", 2))
    habis = getattr(chain, "gagal_beruntun", 0) >= maks
    if not habis and (sumber != "web" or k.get("jenis") != "foto"):
        try: data = chain.generate("%s. Style: %s. Wide 16:9 landscape composition. No text in the image." % (k["visual"], style), seed=k["id"] * 7)
        except Exception as e: log_info("  Gemini gagal untuk klip %s: %s" % (k["id"], str(e)[:90]))
        chain.gagal_beruntun = 0 if data else getattr(chain, "gagal_beruntun", 0) + 1
        if chain.gagal_beruntun == maks: log_info("  Gemini tampaknya habis kuota: klip berikutnya memakai foto yang cocok dengan narasi")
    if data:
        raw = os.path.join(p.root, "img", "raw_klip_%03d.png" % k["id"])
        with open(raw, "wb") as f: f.write(data)
        cards.fit_image(raw, final, 1920, 1080); k["placeholder"] = False; k["sumber_gambar"] = "gemini"
        p.save(); return final
    if sumber != "gemini":
        topik = p.data.get("topic") or p.data.get("title") or ""
        # bawaan: syarat TETAP ketat. Kata kunci selalu berasal dari klip/scene ini - tidak pernah nama topik saja.
        longgar = str(gc.get("syarat_cadangan", "ketat")).lower() in ("longgar", "lenient")
        for q in dict.fromkeys(_f_rapikan(x) for x in [k.get("cari"), ("%s %s" % (_inti(topik), k.get("title", ""))).strip()] if x):
            if q and _pakai_foto(p, cfg, W, k, final, q, longgar=longgar, llm=llm): return final
    if not _pinjam_gambar(p, k, final):
        cards.placeholder(final, (k.get("title") or "") + " - " + k["narration"][:140], custom=cfg.get("font", ""))
        k["placeholder"] = True; k["sumber_gambar"] = "kartu"
    p.save()
    return final

def _f_rapikan(x):
    from lv import foto as _f
    return _f.rapikan_query(x, True)


PROMPT_FOTO = """Topik video: "%s".
Di bawah ini potongan narasi bernomor (judul bagian ada di dalam kurung siku). Tentukan:
1) faktual: true bila video membahas tokoh, merek, perusahaan, produk, tempat, atau peristiwa NYATA yang gambarnya bisa dicari di internet.
2) untuk setiap nomor:
   - jenis: "foto" HANYA bila narasi itu sendiri menyebut subjek nyata yang konkret dan bisa difoto (tokoh, merek, toko, produk, gedung, tempat, peristiwa).
     Bila isinya konsep abstrak, perasaan, strategi, angka, ajakan, atau subjeknya tidak jelas: "ilustrasi".
   - cari: 2-5 kata kunci untuk menemukan foto yang MENUNJUKKAN isi narasi itu: nama subjek + objek/tempat/peristiwa yang disebut pada narasi itu
     (bukan hanya nama subjek). Jangan menulis nama yang tidak ada di narasi atau topik. Bila narasi memakai kata ganti (dia, perusahaan itu),
     pakai nama dari topik. ISI "cari" untuk SEMUA nomor, termasuk "ilustrasi" (benda/suasana nyata yang mewakili narasinya), karena dipakai sebagai cadangan.
   - wajib: 1-2 nama (tokoh/merek/tempat) yang HARUS tertulis pada keterangan foto agar foto itu benar, persis seperti dikenal publik. Bukan kata umum.
     Untuk "ilustrasi" yang tidak punya subjek nyata isi [].
Balas HANYA JSON: {"faktual": true, "klip": [{"id": 1, "jenis": "foto", "cari": "Kemchick supermarket Kemang", "wajib": ["Kemchick"]}]}

%s"""

def rencana_foto(p, cfg, llm):
    """Tandai klip 'foto' (cari foto nyata) atau 'ilustrasi' (Gemini), lengkap dengan kata kunci dan nama subjek yang wajib ada pada foto.
    Satu kali per proyek, hasilnya disimpan di project.json (proyek lama tanpa 'wajib' direncanakan ulang)."""
    from lv import foto
    gc = cfg.get("gambar") or {}
    sumber = str(gc.get("sumber", "campur")).lower(); faktual = str(gc.get("faktual", "auto")).lower()
    K = p.data["vids"]["klip"]
    if all("jenis" in k and "wajib" in k for k in K): return
    for k in K:
        if "wajib" not in k: k["jenis"] = "ilustrasi"; k["wajib"] = []
    if sumber == "gemini" or faktual in ("tidak", "no", "false"): p.save(); return
    topik = p.data.get("topic") or p.data.get("title", "")
    inti = _inti(topik)
    if sumber == "web":                                          # semua klip dicari fotonya (kata kunci = topik + judul klip)
        for k in K: k["jenis"] = "foto"; k["cari"] = ("%s %s" % (topik, k.get("title", ""))).strip(); k["wajib"] = foto.entitas(k.get("narration", ""), inti)
        p.save(); return
    ada_ai = False
    for a in range(0, len(K), 20):
        grup = K[a:a + 20]
        try: d = llm.json(PROMPT_FOTO % (topik, "\n".join("%d. [%s] %s" % (k["id"], (k.get("title") or "")[:60], k["narration"][:220]) for k in grup)))
        except Exception as e: log_info("  penilaian foto/ilustrasi gagal (%s); klip ini memakai Gemini" % str(e)[:80]); continue
        if not isinstance(d, dict): continue
        if not d.get("faktual") and faktual != "ya": continue
        ada_ai = True
        per = {int(x.get("id", 0)): x for x in (d.get("klip") or []) if isinstance(x, dict) and str(x.get("id", "")).isdigit()}
        for k in grup:
            x = per.get(k["id"])
            cari = str((x or {}).get("cari") or "").strip()[:80]
            if cari:
                k["cari"] = cari
                if str(x.get("jenis", "")).lower() == "foto": k["jenis"] = "foto"
            w = (x or {}).get("wajib")
            w = [str(t).strip()[:40] for t in (w if isinstance(w, list) else [w] if w else []) if str(t).strip()][:2]
            k["wajib"] = w or (foto.entitas(k.get("narration", ""), inti) if k["jenis"] == "foto" else [])
    n = sum(1 for k in K if k["jenis"] == "foto")
    print("  gambar: %d klip memakai foto nyata, %d klip memakai Gemini%s" % (n, len(K) - n, "" if ada_ai else " (topik dinilai tidak faktual)"))
    p.save()

def tulis_laporan_gambar(p):
    """laporan_gambar.txt: untuk tiap klip, narasi berdampingan dengan judul foto yang dipakai. Cara tercepat memeriksa foto yang tidak nyambung."""
    K = (p.data.get("vids") or {}).get("klip", [])
    if not K: return
    baris = ["LAPORAN GAMBAR - cocokkan narasi dengan foto yang terpasang (klip bertanda ?? perlu dicek manual)\n"]
    for k in K:
        fi = k.get("foto_info") or {}; sg = k.get("sumber_gambar", "-")
        tanda = "??" if (sg == "foto" and (fi.get("longgar") or fi.get("catatan"))) else "  "
        baris.append("%s Klip %d | %s | %s" % (tanda, k["id"], sg.upper(), (k.get("title") or "")[:50]))
        baris.append("     narasi : %s" % k["narration"][:160])
        if sg == "foto":
            baris.append("     foto   : %s  [%s]" % (fi.get("judul") or "(tanpa judul)", fi.get("sumber", "")))
            baris.append("     alasan : %s%s%s" % (fi.get("alasan", ""), " | syarat longgar" if fi.get("longgar") else "", (" | " + fi["catatan"]) if fi.get("catatan") else ""))
            if fi.get("halaman"): baris.append("     halaman: %s" % fi["halaman"])
        elif sg == "gemini": baris.append("     gambar : ilustrasi Gemini dari narasi klip ini")
        elif sg == "pinjam": baris.append("     gambar : memakai gambar klip tetangga di scene yang sama")
        elif sg == "kartu": baris.append("     gambar : kartu informasi (tidak ada foto/ilustrasi yang cocok)")
        baris.append("")
    try:
        with open(os.path.join(p.root, "laporan_gambar.txt"), "w", encoding="utf-8") as f: f.write("\n".join(baris))
    except Exception: pass

def tambah_kredit(p):
    """Tulis SOSIAL/kredit_gambar.txt dan tambahkan blok sumber (foto + data riset) ke deskripsi YouTube, sekali saja, dengan format rapi."""
    from lv.util import load_json, save_json
    from lv import foto
    K = (p.data.get("vids") or {}).get("klip", [])
    baris = list(dict.fromkeys(foto.kredit_lama_rapi(k["kredit"]) for k in K if k.get("kredit")))
    riset = p.data.get("riset") or {}
    sumber_data = [x for x in (riset.get("sumber") or []) if x.get("judul")]
    if not baris and not sumber_data: return
    sd = os.path.join(p.root, "SOSIAL"); os.makedirs(sd, exist_ok=True)
    with open(os.path.join(sd, "kredit_gambar.txt"), "w", encoding="utf-8") as f:
        f.write("Kredit foto (cek ulang lisensi pada tautan; untuk sumber web umum, pastikan hak guna sebelum publikasi):\n" + "\n".join("- " + b for b in baris) + "\n")
        if sumber_data:
            f.write("\nSumber data riset:\n" + "\n".join("- %s (%s)%s" % (x["judul"], x.get("situs", ""), (" - " + x["url"]) if x.get("url") else "") for x in sumber_data) + "\n")
    f = os.path.join(sd, "social.json"); meta = load_json(f, None)
    if not meta or "SUMBER & KREDIT" in meta["youtube"]["deskripsi"]: return
    lama = meta["youtube"]["deskripsi"]
    blok = ["SUMBER & KREDIT"]
    if sumber_data:
        blok.append("Data & referensi:")
        blok += ["- %s (%s)" % (x["judul"][:90], x.get("situs", "")) for x in sumber_data[:5]]
    if baris:
        blok.append("Foto:" if sumber_data else "Foto & ilustrasi:")
        blok.append(foto.kredit_blok(baris))
    teks = "\n".join(blok)
    # blok sumber disisipkan SEBELUM catatan AI (atau sebelum hashtag bila tak ada catatan AI)
    par = lama.split("\n\n")
    i = next((k for k, x in enumerate(par) if re.search(r"bantuan AI|dibuat dengan AI", x, re.I)), None)
    if i is None: i = len(par) - 1 if par and par[-1].lstrip().startswith("#") else len(par)
    baru = "\n\n".join(par[:i] + [teks] + par[i:])
    meta["youtube"]["deskripsi"] = baru[:4900]
    save_json(f, meta)
    yt = os.path.join(sd, "youtube.txt")
    if os.path.exists(yt):
        t = open(yt, encoding="utf-8").read()
        open(yt, "w", encoding="utf-8").write(t.replace(lama, meta["youtube"]["deskripsi"], 1))


# ------------------------------------------------------------------ pemecah narasi: satu gambar per potongan narasi
def pecah_narasi(teks, maks=210, min_kata=16):
    """Pecah narasi per kalimat menjadi n potongan seimbang (tiap potongan = satu voiceover + satu gambar).
    n = panjang/maks; tiap potongan minimal min_kata kata (syarat voiceover Vids: minimal 15 kata)."""
    kal = [k.strip() for k in re.split(r"(?<=[.!?])\s+", " ".join(str(teks).split())) if k.strip()]
    if not kal: return [str(teks).strip()]
    total = sum(len(k) for k in kal) + len(kal) - 1
    kata = lambda t: len(t.split())
    n = max(1, min(int(-(-total // (maks * 1.15))), sum(kata(k) for k in kal) // min_kata or 1))
    if n == 1: return [" ".join(kal)]
    if len(kal) < n:                                            # satu kalimat panjang: belah di koma terdekat tengah
        k = kal[0] if len(kal) == 1 else max(kal, key=len)
        koma = [m.end() for m in re.finditer(r",\s+|;\s+", k)]
        mid = len(k) / 2
        for pos in sorted(koma, key=lambda x: abs(x - mid)):
            a, b = k[:pos].strip(), k[pos:].strip()
            if kata(a) >= min_kata and kata(b) >= min_kata:
                idx = kal.index(k); kal[idx:idx + 1] = [a, b]; break
        if len(kal) < 2: return [" ".join(kal)]
        n = min(n, len(kal))
    target, hasil, cur = total / n, [], []
    for i, k in enumerate(kal):
        cur.append(k)
        sisa_kal, sisa_slot = len(kal) - i - 1, n - len(hasil) - 1
        if sisa_slot > 0 and sisa_kal >= sisa_slot and sum(len(x) for x in cur) + len(cur) >= target * 0.9:
            hasil.append(cur); cur = []
    if cur: hasil.append(cur)
    teks_h = [" ".join(c) for c in hasil]
    i = 0
    while i < len(teks_h):                                       # gabungkan potongan yang terlalu pendek
        if kata(teks_h[i]) < min_kata and len(teks_h) > 1:
            if i == 0: teks_h[1] = teks_h[0] + " " + teks_h[1]
            else: teks_h[i - 1] += " " + teks_h[i]
            del teks_h[i]; i = max(0, i - 1)
        else: i += 1
    return teks_h

def buat_klip(p, cfg):
    """Daftar klip (satu voiceover + satu gambar) dari scene. Disimpan di project.json agar stabil saat dilanjutkan."""
    st = p.data.setdefault("vids", {})
    if st.get("klip"): return st["klip"]
    vc = cfg.get("vids") or {}
    pecah = not (st.get("url") and not st.get("klip"))           # proyek lama yang sudah berjalan: 1 scene = 1 klip
    maks, mink = int(vc.get("max_huruf_per_gambar", 210)), int(vc.get("min_kata", 16))
    klip = []
    for s in p.data["scenes"]:
        bagian = pecah_narasi(s["narration"], maks, mink) if pecah else [s["narration"]]
        for j, teks in enumerate(bagian):
            visual = s["visual"] if len(bagian) == 1 else "%s. Show this specific moment of the narration: %s" % (s["visual"], teks[:170])
            klip.append(dict(id=len(klip) + 1, scene=s["id"], bagian=j + 1, dari=len(bagian), narration=teks, visual=visual, title=s.get("title", "")))
    st["klip"] = klip; p.save()
    return klip

def buat_timeline(p, mp4):
    """Jadwal perkiraan tiap scene (dipakai untuk bab YouTube). Durasi dibagi menurut panjang narasi, total mengikuti MP4 asli."""
    from lv.util import duration, save_json
    sc = p.data["scenes"]
    bobot = [max(len(s["narration"]), 20) for s in sc]
    try: total = duration(mp4)
    except Exception: total = sum(bobot) / 14.0
    unit, t, rows = total / sum(bobot), 0.0, []
    for k, (s, w) in enumerate(zip(sc, bobot)):
        rows.append(dict(k=k, start=round(t, 3), dur=round(w * unit, 3), tag="scene", sec=s.get("section", ""), sid=s["id"], text=s["narration"]))
        t += w * unit
    save_json(os.path.join(p.root, "timeline.json"), dict(total=round(t, 3), items=rows, perkiraan=True))


# ------------------------------------------------------------------ tahap Google Vids (bisa dilanjutkan)
def tahap_vids(p, cfg, W, chain, V=None, llm=None):
    """Voiceover Vids + gambar Gemini per klip, transisi, unduh MP4 - semua otomatis. Narasi panjang dipecah menjadi beberapa klip
    (tiap klip = satu scene Vids dengan voiceover dan gambarnya sendiri, jadi gambar pas dengan kalimat yang diucapkan).
    Kemajuan dicatat per klip; klip yang gagal diulang otomatis (2 putaran) dan, bila program berhenti, dilanjutkan di video Vids yang SAMA."""
    from lv import vids_susun
    d = p.data
    st = d.setdefault("vids", {})
    for k, v in (("url", ""), ("suara", []), ("gambar", []), ("mulai", 0), ("transisi", False), ("sambungan", [])): st.setdefault(k, v)
    K = buat_klip(p, cfg)
    if llm is not None: rencana_foto(p, cfg, llm)
    V = V or vids_susun.Vids(W, cfg)
    hasil = video_path(p)
    print("  %d scene -> %d klip (satu gambar per klip)" % (len(d["scenes"]), len(K)))
    if st["url"]:
        print("  melanjutkan video Vids yang sama")
        V.buka_lagi(st["url"])
    else:
        V.buka(d["title"])
        if "/videos/d/" in V.pg.url: st["url"] = V.pg.url; p.save()
    V.pastikan_16x9()
    if st["mulai"] and st["mulai"] not in st["suara"]:                 # suara sempat dimulai sebelum berhenti: sudah jadi?
        if V.pg.locator("#audio-clip").count() > len(st["suara"]):
            st["suara"].append(st["mulai"]); st["mulai"] = 0; p.save()
    def lengkap(k): return k["id"] in st["suara"] and k["id"] in st["gambar"]
    from lv import planner
    for k in K: k["narration"] = planner.clean_script(k["narration"])      # proyek lama yang telanjur berisi label
    pudar = bool((cfg.get("vids") or {}).get("transisi_pudar", True))
    for putaran in (1, 2):
        sisa = [k for k in K if not lengkap(k)]
        if not sisa: break
        if putaran == 2: print("  mengulang %d klip yang belum lengkap" % len(sisa))
        for i, k in enumerate(K):
            if lengkap(k): continue
            kid = k["id"]
            print("  klip %d/%d (scene %s, bagian %d/%d)" % (kid, len(K), k["scene"], k["bagian"], k["dari"]))
            total = V._total()
            if total < i + 1:
                # scene baru muncul SETELAH scene yang terpilih: pilih scene terakhir dulu agar urutan tidak teracak
                if total and V.pilih_scene(total) is False: raise SystemExit("Scene terakhir tidak bisa dipilih; dihentikan agar urutan tidak teracak (klip %d)." % kid)
                if not V.scene_baru(kid): raise SystemExit("Scene baru di Vids tidak bisa ditambahkan (klip %d). Bukti di %s" % (kid, os.path.join(cfg.get("projects_dir", "projects"), "_debug")))
            elif V.pilih_scene(i + 1) is False:
                continue                                                # jangan mengisi scene yang salah (suara bisa bertumpuk)
            n0 = None
            if kid not in st["suara"]:
                st["mulai"] = kid; p.save()
                n0 = V.mulai_suara(kid, k["narration"])                  # 1) Vids mulai membuat suara klip ini
            f = siapkan_gambar(p, cfg, chain, k, W, llm)                 # 2) sementara itu foto dicari / Gemini membuat gambarnya
            if kid not in st["gambar"] and V.pasang_gambar(kid, f):      # 3) gambar masuk ke scene yang sama
                st["gambar"].append(kid); p.save()
            if kid not in st["suara"] and n0 is not None and V.tunggu_suara(kid, n0):
                st["suara"].append(kid); st["mulai"] = 0; p.save()
            # 4) transisi langsung dipasang berurutan, setelah suara kedua scene selesai (panjang scene sudah final)
            if (pudar and i and lengkap(k) and lengkap(K[i - 1]) and kid not in st["sambungan"]
                    and V._total() == i + 1 and V.transisi_sambungan()):
                st["sambungan"].append(kid); p.save()
    tulis_laporan_gambar(p)
    belum = [k["id"] for k in K if not lengkap(k)]
    if belum:
        raise SystemExit("Klip %s belum lengkap setelah 2 putaran (suara/gambar tidak bisa dipasang otomatis). "
                         "Bukti ada di projects\\_debug. Pilih Lanjutkan untuk mencoba lagi; bila terulang, kirim bukti itu." % belum)
    if not st["transisi"]:
        if pudar: V.transisi()                                          # sisa sambungan yang belum terpasang
        st["transisi"] = True; p.save()
    ada = V.jumlah_suara()
    if ada and ada > len(K):
        V.masalah.append("ada %d klip suara untuk %d scene: kemungkinan voiceover ganda, hapus yang berlebih di Vids" % (ada, len(K)))
    dur = V.durasi_total(); perk = sum(len(k["narration"]) for k in K) / 14.0
    if dur and dur < perk * 0.6:
        print("  PERINGATAN: durasi video di Vids (%d dtk) jauh di bawah perkiraan narasi (%d dtk). Mungkin scene tidak otomatis memanjang mengikuti suara; "
              "periksa hasilnya sebelum dipublikasikan." % (dur, perk))
    V.unduh(hasil)
    if not os.path.exists(hasil):
        raise SystemExit("MP4 belum tersimpan di %s. Unduh dari Vids (File > Download > MP4) ke alamat itu lalu pilih Lanjutkan." % os.path.abspath(hasil))
    if V.masalah: print("\nCatatan (tidak menghentikan video):\n  - " + "\n  - ".join(sorted(set(V.masalah))))


# ------------------------------------------------------------------ alur lengkap
def alur_vids(o, cfg, W=None, V=None, chain=None, llm=None):
    import run as R
    from lv import web
    from lv.project import Project
    from lv.util import load_json
    p = Project.create(cfg.get("projects_dir", "projects"), o["judul"])
    d = p.data
    d.setdefault("topic", o["topik"]); d.setdefault("minutes", o["menit"]); d.setdefault("subtitle", ""); d.setdefault("done", [])
    d["opsi"] = o
    if o.get("naskah") and not d.get("script"):
        with open(o["naskah"], encoding="utf-8") as f: d["script"] = f.read()
        print("Memakai naskah sendiri:", o["naskah"])
    p.save()
    cfg["vision_qc"] = {"enabled": False}
    ba = argparse.Namespace(mock=False, redo="", retry_placeholders=False)
    own = W is None
    W = W or web.Web(cfg)
    try:
        llm = llm or web.WebLLM(W, cfg); chain = chain or web.WebImageChain(W, cfg)
        def todo(n): return n not in p.data["done"]
        def ok(n): p.data["done"].append(n); p.save()
        print("Proyek: %s  (folder %s)" % (o["judul"], p.root))
        if todo("rencana"):
            print("\n=== 1/4 Naskah & rencana scene")
            R.cmd_plan(ba, cfg, p, llm); ok("rencana")
            if cfg.get("periksa_naskah"):
                input("\nBaca %s (angka/tanggal/nama), edit project.json bila perlu, lalu tekan ENTER... " % os.path.join(p.root, "RENCANA_periksa_dulu.txt"))
                p = Project(p.root)
        if todo("vids"):
            print("\n=== 2/4 Google Vids: suara + gambar + transisi -> MP4")
            tahap_vids(p, cfg, W, chain, V, llm); ok("vids")
        if todo("metadata"):
            print("\n=== 3/4 Judul, deskripsi, tagar")
            buat_timeline(p, video_path(p)); R.cmd_meta(ba, cfg, p, llm); tambah_kredit(p); ok("metadata")
        if o["unggah"] in ("privat", "publik"):
            print("\n=== 4/4 Unggah ke YouTube (akun %s)" % web.sosmed_email(cfg))
            if todo("unggah_youtube"):
                meta = load_json(os.path.join(p.root, "SOSIAL", "social.json"))
                if web.upload_youtube(W, video_path(p), meta, o["unggah"] == "publik"): ok("unggah_youtube")
        print("\nSELESAI.\n  Video   : %s\n  Metadata: %s" % (os.path.abspath(video_path(p)), os.path.abspath(os.path.join(p.root, "SOSIAL"))))
        return p
    except (web.LoginNeeded, web.WrongAccount) as e:
        raise SystemExit(str(e))
    finally:
        if own: W.close()

def alur_lokal(o, cfg):
    import run as R
    from lv.util import check_tools
    check_tools()
    a = argparse.Namespace(topik=o["topik"], judul=o["judul"], menit=o["menit"], naskah=o.get("naskah", ""), jawab_unggah="",
                           target="youtube" if o["unggah"] != "simpan" else "", unggah=o["unggah"] != "simpan",
                           kirim=o["unggah"] == "publik", periksa=bool(cfg.get("periksa_naskah")), mock_suara=False, mock=False)
    R.cmd_buat(a, cfg)

def jalankan(o):
    from lv.util import setup_logging
    setup_logging()
    cfg = muat_cfg()
    m = mode_aktif(cfg)
    print("\nMode: %s | Topik: %s | %d menit | Setelah jadi: %s" % ("Google Vids" if m == "vids" else "lokal (FFmpeg)", o["topik"], o["menit"], NAMA_TUJUAN[o["unggah"]]))
    try:
        if m == "lokal": alur_lokal(o, cfg)
        else: alur_vids(o, cfg)
    except KeyboardInterrupt:
        print("\n\nDihentikan. Kemajuan tersimpan: buka lagi MULAI.bat lalu pilih 2 (Lanjutkan).")
    except SystemExit as e:
        if e.code not in (None, 0): print("\nBERHENTI:", e.code, "\nSetelah masalahnya beres, buka MULAI.bat lalu pilih 2 (Lanjutkan).")
    except Exception as e:
        import traceback; traceback.print_exc()
        print("\nBERHENTI karena kesalahan di atas (%s).\nKemajuan tersimpan. Buka MULAI.bat lalu pilih 2 (Lanjutkan); bila terulang, kirim tampilan layar ini." % str(e)[:120])
        raise SystemExit(1)  # jangan laporkan kode 0 bila proses sebenarnya gagal


# ------------------------------------------------------------------ menu
def opsi_baru(cfg):
    print("\n--- Video baru ---")
    topik = ""
    while not topik: topik = tanya("Topik / judul video: ")
    dm = angka(cfg.get("default_menit", 5), 5)
    m = re.search(r"\s*(?:selama|durasi|sekitar|kira-kira)?\s*(\d+)\s*menit\b", topik, re.I)
    if m: topik = re.sub(r"\s*(?:selama|durasi|sekitar|kira-kira)?\s*\d+\s*menit\b", "", topik, flags=re.I).strip() or topik; dm = int(m.group(1))
    menit = angka(tanya("Durasi kira-kira dalam menit [%d]: " % dm), dm)
    naskah = ""
    while True:
        naskah = tanya("File naskah sendiri (.txt)? Enter = AI yang menulis: ")
        if not naskah or os.path.exists(naskah): break
        print("  file tidak ditemukan, coba lagi (atau Enter untuk AI).")
    print("Setelah video jadi:\n  1 = simpan saja\n  2 = unggah ke YouTube (PRIVAT; Anda cek lalu publikasikan sendiri)\n  3 = unggah ke YouTube dan LANGSUNG PUBLIK")
    dflt = str(cfg.get("setelah_selesai", 2))
    pilih = TUJUAN.get(tanya("Pilih [%s]: " % dflt, dflt), TUJUAN.get(dflt, "privat"))
    return dict(topik=topik, judul=judul_dari(topik), menit=menit, naskah=naskah, unggah=pilih)

def daftar_proyek(cfg):
    from lv.util import load_json
    base = cfg.get("projects_dir", "projects"); out = []
    if not os.path.isdir(base): return out
    for n in os.listdir(base):
        f = os.path.join(base, n, "project.json")
        if n.startswith("_") or not os.path.exists(f): continue
        d = load_json(f, {})
        out.append((os.path.getmtime(f), n, d))
    return sorted(out, reverse=True)

def status(d):
    done = d.get("done", []); sc = d.get("scenes", [])
    if "unggah_youtube" in done: return "selesai + diunggah"
    if "metadata" in done: return "video jadi (belum diunggah)"
    if "vids" in done or "video" in done: return "video jadi, tinggal metadata"
    v = d.get("vids") or {}
    if v.get("gambar") or v.get("suara"): return "Vids: %d/%d scene" % (len(set(v.get("suara", [])) & set(v.get("gambar", []))), len(sc))
    if sc: return "naskah siap (%d scene)" % len(sc)
    return "baru dimulai"

def lanjutkan(cfg):
    ps = daftar_proyek(cfg)
    if not ps: print("\nBelum ada video. Pilih 1 untuk membuat yang baru."); return
    print("\n--- Lanjutkan video ---")
    for i, (_, n, d) in enumerate(ps[:9], 1): print("  %d. %s  [%s]" % (i, d.get("title", n), status(d)))
    k = angka(tanya("Pilih nomor [1]: ", "1"), 1)
    if not 1 <= k <= min(9, len(ps)): print("Nomor tidak ada."); return
    d = ps[k - 1][2]
    o = d.get("opsi") or dict(topik=d.get("topic") or d.get("title"), judul=d.get("title"), menit=d.get("minutes", 5), naskah="", unggah=None)
    if o.get("unggah") not in NAMA_TUJUAN:
        print("Setelah video jadi:  1 = simpan saja  2 = unggah YouTube privat  3 = unggah & langsung publik")
        dflt = str(cfg.get("setelah_selesai", 2)); o["unggah"] = TUJUAN.get(tanya("Pilih [%s]: " % dflt, dflt), "privat")
    jalankan(o)

def lanjut_proyek(cfg, nama, unggah=None):
    """Lanjutkan proyek tertentu tanpa menu (dipakai Dashboard)."""
    from lv.util import load_json
    f = os.path.join(cfg.get("projects_dir", "projects"), nama, "project.json")
    if not os.path.exists(f): raise SystemExit("Proyek tidak ditemukan: %s" % nama)
    d = load_json(f, {})
    o = d.get("opsi") or dict(topik=d.get("topic") or d.get("title"), judul=d.get("title"), menit=d.get("minutes", 5), naskah="", unggah=None)
    if unggah: o["unggah"] = unggah
    if o.get("unggah") not in NAMA_TUJUAN: o["unggah"] = TUJUAN.get(str(cfg.get("setelah_selesai", 2)), "privat")
    jalankan(o)

def login(cfg):
    from lv import web
    from lv.util import setup_logging
    setup_logging()
    print("\nJendela Chromium akan terbuka. Login SEKALI (sandi diketik langsung di browser, program tidak melihatnya):\n"
          "  1) profil AI    : Gemini + Google Vids (akun Google yang sama), ChatGPT opsional\n"
          "  2) profil sosmed: YouTube (akun %s)" % web.sosmed_email(cfg))
    web.login_all(cfg, "semua")

def uji(cfg):
    from lv import web
    from lv.util import setup_logging
    setup_logging(); web.selftest(cfg)

def ganti_gemini(cfg):
    from lv import web
    web.gemini_account(cfg)

def menu():
    while True:
        cfg = muat_cfg(); m = mode_aktif(cfg)
        print("\n==============  LONG VIDEO STUDIO  ==============")
        print(" Mode: %s   (ubah di config.yaml -> mode)" % ("Google Vids" if m == "vids" else "lokal / FFmpeg"))
        print("  1. Buat video baru")
        print("  2. Lanjutkan video yang belum selesai")
        print("  3. Login sekali (Gemini, Vids, YouTube)")
        print("  4. Cek masalah (uji otomatis)")
        print("  5. Ganti akun Gemini (bila dibatasi Google)")
        print("  0. Keluar")
        k = tanya("Pilih: ")
        if k == "1": jalankan(opsi_baru(cfg))
        elif k == "2": lanjutkan(cfg)
        elif k == "3": login(cfg)
        elif k == "4": uji(cfg)
        elif k == "5": ganti_gemini(cfg)
        elif k in ("0", "q", "keluar"): return
        else: print("Pilih angka 0-5.")

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    sub = ap.add_subparsers(dest="cmd")
    b = sub.add_parser("buat", help="buat video tanpa menu"); b.add_argument("topik"); b.add_argument("--menit", type=int, default=None)
    b.add_argument("--naskah", default=""); b.add_argument("--unggah", choices=list(NAMA_TUJUAN), default=None)
    sub.add_parser("baru")
    l = sub.add_parser("lanjut", help="lanjutkan video (tanpa --proyek: tampil daftar pilihan)"); l.add_argument("--proyek", default="", help="nama folder proyek; dipakai Dashboard")
    l.add_argument("--unggah", choices=list(NAMA_TUJUAN), default=None)
    sub.add_parser("login"); sub.add_parser("uji"); sub.add_parser("setup")
    a = ap.parse_args()
    siap(paksa=a.cmd == "setup")
    if a.cmd == "setup": return
    try:
        if a.cmd == "buat":
            cfg = muat_cfg()
            jalankan(dict(topik=a.topik, judul=judul_dari(a.topik), menit=a.menit or angka(cfg.get("default_menit", 5), 5),
                          naskah=a.naskah, unggah=a.unggah or TUJUAN.get(str(cfg.get("setelah_selesai", 2)), "privat")))
        elif a.cmd == "baru": jalankan(opsi_baru(muat_cfg()))
        elif a.cmd == "lanjut":
            cfg = muat_cfg()
            if a.proyek: lanjut_proyek(cfg, a.proyek, a.unggah)
            else: lanjutkan(cfg)
        elif a.cmd == "login": login(muat_cfg())
        elif a.cmd == "uji": uji(muat_cfg())
        else: menu()
    except KeyboardInterrupt:
        print("\nDihentikan.")

if __name__ == "__main__":
    main()
