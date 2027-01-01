"""Tahap media sosial: metadata YouTube + TikTok otomatis (AI) dan ekspor vertikal TikTok (potong otomatis)."""
import os, re, shutil, hashlib
from .util import log, run, load_json, save_json, slugify

# ---------------------------------------------------------------- umum
def _ts(t):
    t = int(t); h, m, s = t // 3600, t % 3600 // 60, t % 60
    return "%d:%02d:%02d" % (h, m, s) if h else "%02d:%02d" % (m, s)

def clean_tags(lst, n):
    out, seen = [], set()
    for t in lst or []:
        t = re.sub(r"[^\w]", "", str(t), flags=re.U)
        if t and t.lower() not in seen:
            seen.add(t.lower()); out.append("#" + t)
    return out[:n]

def _soc(cfg):
    return cfg.get("social") or {}

def _vcfg(cfg):
    v = dict(width=1080, height=1920, mode="blur", captions=True, min_seconds=45, target_seconds=75, max_seconds=110)
    v.update(_soc(cfg).get("vertical") or {})
    return v

# ---------------------------------------------------------------- bagian (potongan) vertikal
def plan_parts(tl, cfg):
    """Potong timeline menjadi bagian ±target detik, SELALU di batas scene/kartu, dan di awal bagian baru bila memungkinkan."""
    v = _vcfg(cfg)
    mn, tg, mx = v["min_seconds"], v["target_seconds"], v["max_seconds"]
    parts, cur = [], None
    for it in tl["items"]:
        end = it["start"] + it["dur"]
        if cur is None:
            cur = dict(start=it["start"], end=end, items=[it]); continue
        L = cur["end"] - cur["start"]
        if L >= mn and (L >= tg or L + it["dur"] > mx or it["tag"] == "section"):
            parts.append(cur); cur = dict(start=it["start"], end=end, items=[it])
        else:
            cur["end"] = end; cur["items"].append(it)
    if cur:
        if parts and cur["end"] - cur["start"] < mn * 0.5:
            parts[-1]["end"] = cur["end"]; parts[-1]["items"] += cur["items"]
        else:
            parts.append(cur)
    for i, p in enumerate(parts):
        p["no"] = i + 1
        p["section"] = next((x["sec"] for x in p["items"] if x["sec"]), "")
        p["text"] = " ".join(x["text"] for x in p["items"] if x["text"])
    return parts

# ---------------------------------------------------------------- metadata
META_SYS = ("Kamu pengelola kanal YouTube/TikTok berbahasa Indonesia yang ahli judul dan deskripsi. "
            "Gunakan HANYA fakta yang ada di naskah. Dilarang mengarang angka, tanggal, nama, atau janji palsu. "
            "Judul menarik tetapi jujur (bukan umpan klik yang menyesatkan). Balas HANYA JSON valid.")

def _chapters(tl):
    ch, seen = [(0, "Pembukaan")], set()
    for it in tl["items"]:
        if it["tag"] in ("section", "scene") and it["sec"] and it["sec"] not in seen:
            seen.add(it["sec"])
            if it["start"] - ch[-1][0] >= 10:
                ch.append((it["start"], it["sec"]))
            elif len(ch) == 1:
                ch[0] = (0, it["sec"])          # bagian pertama mulai tak lama setelah kartu judul: pakai namanya di 00:00
    return ch if len(ch) >= 3 else []

def _yt_ai(d, tl, llm):
    script = (d.get("script") or "")[:7000]
    secs = ", ".join(s["title"] for s in d.get("sections", []))
    prompt = f"""Judul kerja video: {d['title']}
Durasi: {_ts(tl['total'])}
Bagian: {secs}

Naskah (ringkas):
{script}

Buat paket metadata YouTube yang rapi dan profesional. JSON:
{{"titles":["3 pilihan judul, maks 70 karakter, yang pertama paling kuat"],
"intro":"1 paragraf pembuka (maks 280 karakter): hook yang jelas + apa yang dibahas. Kalimat utuh, tanpa hashtag, tanpa emoji, tanpa tanda seru berlebihan",
"poin":["3-5 poin isi video, tiap poin 1 kalimat singkat (maks 90 karakter) yang benar-benar dibahas di naskah"],
"penutup":"1 kalimat ajakan menonton sampai akhir dan berlangganan, maks 140 karakter",
"tags":["12-18 kata kunci pencarian, huruf biasa, boleh frasa 2-3 kata"],
"hashtags":["3-5 hashtag tanpa tanda #, tanpa spasi"],
"thumbnail_text":["3 pilihan teks thumbnail, maks 4 kata, HURUF BESAR"],
"pinned_comment":"1 komentar sematan yang memancing diskusi, maks 200 karakter"}}"""
    return llm.json(prompt, META_SYS)

def _kalimat_rapi(t, maks):
    """Rapikan teks AI untuk deskripsi: satu baris, tanpa markdown/emoji berantai/tanda seru ganda, tanpa < > (dilarang YouTube)."""
    t = re.sub(r"[*_`#<>]", "", str(t or ""))
    t = re.sub(r"[\U0001F300-\U0001FAFF\u2600-\u27BF]+", "", t)
    t = re.sub(r"!{2,}", "!", t); t = re.sub(r"\s+", " ", t).strip(" -\u2022")
    return t[:maks].rstrip() if len(t) <= maks else t[:maks].rsplit(" ", 1)[0].rstrip(",;:") + "..."

def susun_deskripsi_youtube(judul, yt, chap, soc, hashtags):
    """Deskripsi YouTube berstruktur: pembuka -> isi video -> bab -> catatan AI -> hashtag. (Blok SUMBER & KREDIT disisipkan kemudian oleh lvs.tambah_kredit.)"""
    b = []
    intro = _kalimat_rapi(yt.get("intro"), 300) or ("Di video ini kita membahas %s secara runtut, dari latar belakang sampai pelajaran yang bisa dipakai." % judul)
    b.append(intro)
    poin = [_kalimat_rapi(x, 95) for x in (yt.get("poin") or []) if _kalimat_rapi(x, 95)][:5]
    if poin: b.append("DI VIDEO INI\n" + "\n".join("- " + x for x in poin))
    if chap: b.append("BAB VIDEO\n" + "\n".join("%s %s" % (_ts(t), _kalimat_rapi(n, 60)) for t, n in chap))
    b.append(_kalimat_rapi(yt.get("penutup"), 150) or "Tonton sampai akhir dan tulis pendapat Anda di kolom komentar.")
    if soc.get("ai_note", True):
        b.append(soc.get("ai_note_text") or "Narasi, suara, dan ilustrasi video ini dibuat dengan bantuan AI.")
    if hashtags: b.append(" ".join(hashtags[:5]))
    return "\n\n".join(b)[:4900]

def _tt_ai(d, parts, llm):
    out = {}
    B = 8
    for i in range(0, len(parts), B):
        batch = parts[i:i + B]
        body = "\n".join("[%d/%d] bagian \"%s\": %s" % (p["no"], len(parts), p["section"], p["text"][:450]) for p in batch)
        prompt = f"""Video: {d['title']}
Ini potongan vertikal TikTok (urut). Untuk tiap potongan tulis:
- hook: kalimat pembuka menarik, maks 70 karakter, HANYA fakta dari teksnya
- caption: maks 140 karakter, Bahasa Indonesia; bila bukan potongan terakhir ajak lihat bagian berikutnya
- hashtags: 4-5 hashtag tanpa #, tanpa spasi, relevan dan bervariasi

{body}

JSON: {{"parts":[{{"no":1,"hook":"","caption":"","hashtags":[""]}}]}}"""
        data = llm.json(prompt, META_SYS)
        for x in data.get("parts", []):
            try: out[int(x["no"])] = x
            except Exception: pass
    return out

def make_meta(proj, cfg, llm=None):
    d = proj.data
    tl = load_json(os.path.join(proj.root, "timeline.json"))
    if not tl:
        raise SystemExit("Belum ada timeline.json. Jalankan tahap build dulu.")
    soc = _soc(cfg)
    parts = plan_parts(tl, cfg)
    base_tags = soc.get("base_hashtags") or []
    yt = {}
    if llm:
        try: yt = _yt_ai(d, tl, llm)
        except Exception as e: log.info("  metadata YouTube dari AI gagal (%s), pakai cadangan", str(e)[:120])
    titles = [str(t).strip() for t in yt.get("titles", []) if str(t).strip()] or [d["title"]]
    titles = [t[:95] for t in titles]
    hashtags = clean_tags(list(yt.get("hashtags", [])) + list(base_tags), 5) or clean_tags(base_tags + [slugify(d["title"]).replace("-", "")], 5)
    chap = _chapters(tl)
    desc = susun_deskripsi_youtube(d["title"], yt, chap, soc, hashtags)
    tags, total = [], 0
    for t in yt.get("tags", []):
        t = str(t).strip().replace(",", " ")
        if t and total + len(t) + 1 <= 480:
            tags.append(t); total += len(t) + 1
    audience = dict(
        untuk_anak="Tidak, video ini BUKAN dibuat untuk anak-anak",
        batas_usia="Tidak perlu (tanpa batasan 18+)",
        konten_ai="Ya - centang pengungkapan konten buatan/AI (narasi & ilustrasi AI)" if soc.get("ai_note", True) else "Sesuai kebijakan",
        kategori=soc.get("youtube_category", "Pendidikan"),
        bahasa=soc.get("language", "Indonesia"),
        komentar=soc.get("comments", "Izinkan semua komentar"),
        promosi_berbayar="Tidak")
    # ---- TikTok per bagian
    tt = {}
    if llm:
        try: tt = _tt_ai(d, parts, llm)
        except Exception as e: log.info("  caption TikTok dari AI gagal (%s), pakai cadangan", str(e)[:120])
    tparts = []
    for p in parts:
        g = tt.get(p["no"], {})
        tags_p = clean_tags(list(g.get("hashtags", [])) + list(base_tags), 5) or clean_tags(base_tags, 5)
        hook = (g.get("hook") or p["section"] or d["title"]).strip()[:80]
        cap = (g.get("caption") or ("%s (bagian %d/%d)" % (d["title"], p["no"], len(parts)))).strip()[:150]
        hook = _kalimat_rapi(hook, 80); cap = _kalimat_rapi(cap, 150)
        kanal = (cfg.get("channel_name") or "").strip()
        ajak = ("Video lengkapnya ada di YouTube %s." % kanal) if kanal else "Video lengkapnya ada di YouTube."
        isi = cap if cap.lower().startswith(hook.lower()[:25]) else hook + "\n\n" + cap
        tparts.append(dict(no=p["no"], file="part_%02d.mp4" % p["no"], mulai=_ts(p["start"]), selesai=_ts(p["end"]),
                           hook=hook, caption=cap, hashtags=tags_p,
                           posting=("%s %s" % (cap, " ".join(tags_p[:5]))).strip(),                                  # TikTok: singkat
                           posting_instagram=(isi + "\n\n" + ajak + "\n\n" + " ".join(tags_p[:5])).strip()[:2100],    # IG: hook, isi, ajakan, tagar
                           posting_facebook=(isi + "\n\n" + ajak + "\n\n" + " ".join(tags_p[:3])).strip()[:2000]))    # FB: tagar sedikit
    tiktok_settings = dict(
        siapa_bisa_lihat=soc.get("tiktok_privacy", "Semua orang"),
        konten_ai="Aktif (label 'Konten buatan AI')" if soc.get("ai_note", True) else "Sesuai kebijakan",
        komentar="Izinkan", duet_stitch=soc.get("tiktok_duet_stitch", "Izinkan"),
        konten_komersial="Tidak (kecuali Anda menautkan produk)")
    meta = dict(youtube=dict(judul=titles, deskripsi=desc, tag=tags, hashtag=hashtags,
                             teks_thumbnail=yt.get("thumbnail_text", []), komentar_sematan=yt.get("pinned_comment", ""),
                             pengaturan=audience), tiktok=dict(pengaturan=tiktok_settings, bagian=tparts))
    sd = os.path.join(proj.root, "SOSIAL"); os.makedirs(sd, exist_ok=True)
    save_json(os.path.join(sd, "social.json"), meta)
    y = meta["youtube"]
    with open(os.path.join(sd, "youtube.txt"), "w", encoding="utf-8") as f:
        f.write("=== JUDUL (pilih satu, nomor 1 disarankan) ===\n" + "\n".join("%d. %s" % (i + 1, t) for i, t in enumerate(y["judul"])))
        f.write("\n\n=== DESKRIPSI (salin semuanya) ===\n" + y["deskripsi"])
        f.write("\n\n=== TAG (kolom Tag di YouTube Studio, salin baris ini) ===\n" + ", ".join(y["tag"]))
        if y["teks_thumbnail"]: f.write("\n\n=== IDE TEKS THUMBNAIL ===\n" + "\n".join("- %s" % t for t in y["teks_thumbnail"]))
        if y["komentar_sematan"]: f.write("\n\n=== KOMENTAR YANG DISEMATKAN ===\n" + y["komentar_sematan"])
        f.write("\n\n=== PENGATURAN PENONTON & KEBIJAKAN ===\n" + "\n".join("- %s: %s" % (k.replace("_", " "), v) for k, v in y["pengaturan"].items()))
        f.write("\n\nSubtitle: unggah subtitle.srt di tab Subtitle (bahasa Indonesia).\n")
    with open(os.path.join(sd, "tiktok.txt"), "w", encoding="utf-8") as f:
        f.write("=== PENGATURAN TIKTOK (sama untuk semua bagian) ===\n" + "\n".join("- %s: %s" % (k.replace("_", " "), v) for k, v in tiktok_settings.items()))
        for t in tparts:
            f.write("\n\n--- BAGIAN %d/%d | %s | menit %s - %s ---\nHook layar: %s\n[TikTok] Caption (salin):\n%s\n\n[Instagram] Caption (salin):\n%s\n\n[Facebook] Caption (salin):\n%s" % (t["no"], len(tparts), t["file"], t["mulai"], t["selesai"], t["hook"], t["posting"], t["posting_instagram"], t["posting_facebook"]))
    return meta

# ---------------------------------------------------------------- vertikal
def _parse_srt(path):
    cues = []
    if not os.path.exists(path): return cues
    raw = open(path, encoding="utf-8").read().replace("\r", "")
    for blk in re.split(r"\n\s*\n", raw.strip()):
        ln = blk.split("\n")
        if len(ln) < 3: continue
        m = re.match(r"(\d+):(\d+):(\d+)[,.](\d+) --> (\d+):(\d+):(\d+)[,.](\d+)", ln[1])
        if not m: continue
        g = [int(x) for x in m.groups()]
        cues.append((g[0] * 3600 + g[1] * 60 + g[2] + g[3] / 1000, g[4] * 3600 + g[5] * 60 + g[6] + g[7] / 1000, " ".join(ln[2:])))
    return cues

def _fmt(t):
    t = max(0.0, t); ms = int(round(t * 1000))
    return "%02d:%02d:%02d,%03d" % (ms // 3600000, ms // 60000 % 60, ms // 1000 % 60, ms % 1000)

def _part_srt(cues, a, b, path):
    n = 0
    with open(path, "w", encoding="utf-8") as f:
        for s, e, txt in cues:
            if e <= a or s >= b: continue
            n += 1
            f.write("%d\n%s --> %s\n%s\n\n" % (n, _fmt(max(s, a) - a), _fmt(min(e, b) - a), re.sub(r"(.{1,30})(\s+|$)", r"\1\n", txt).strip()))
    return n

def build_vertical(proj, cfg, video):
    tl = load_json(os.path.join(proj.root, "timeline.json"))
    if not tl or not os.path.exists(video):
        raise SystemExit("Video utama belum ada. Jalankan tahap build dulu.")
    v = _vcfg(cfg); W, H = int(v["width"]), int(v["height"])
    vv = cfg.get("video", {})
    parts = plan_parts(tl, cfg)
    out_dir = os.path.join(proj.root, "SOSIAL", "tiktok"); os.makedirs(out_dir, exist_ok=True)
    work = os.path.join(proj.root, "SOSIAL", "_tmp"); os.makedirs(work, exist_ok=True)
    cues = _parse_srt(os.path.join(proj.root, "subtitle.srt")) if v.get("captions", True) else []
    man_path = os.path.join(proj.root, "SOSIAL", "vertical.json"); man = load_json(man_path, {})
    vstat = os.stat(video); vsig = "%d" % vstat.st_size                # ukuran saja: mux ulang isi yang sama tidak memicu render ulang
    for p in parts:
        out = os.path.join(out_dir, "part_%02d.mp4" % p["no"])
        sig = hashlib.sha1(("v2|%s|%s|%s|%s|%s|%s" % (vsig, p["start"], p["end"], W, H, v["mode"]) + str(v.get("captions"))).encode()).hexdigest()[:16]
        if os.path.exists(out) and man.get(str(p["no"])) == sig:
            continue
        log.info("  TikTok bagian %d/%d (%s - %s)", p["no"], len(parts), _ts(p["start"]), _ts(p["end"]))
        dur = p["end"] - p["start"]
        if v["mode"] == "crop":
            core = f"[0:v]crop=ih*{W}/{H}:ih,scale={W}:{H},setsar=1[v0]"
        else:
            core = (f"[0:v]split=2[a][b];[a]scale=-2:480,crop=270:480,boxblur=8:2,scale={W}:{H},eq=brightness=-0.10[bg];"
                    f"[b]scale={W}:-2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1[v0]")
        fc, last = core, "v0"
        n = 0
        if cues:
            n = _part_srt(cues, p["start"], p["end"], os.path.join(work, "p.srt"))
        if n:
            # satuan force_style = skala 288 tinggi (otomatis diskalakan FFmpeg ke tinggi video). Jangan pakai original_size: subtitle jadi hilang.
            style = "FontName=Arial,Fontsize=8.5,Bold=1,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,Outline=1,Shadow=0,Alignment=2,MarginV=45,MarginL=25,MarginR=25"
            fc += f";[v0]subtitles=p.srt:force_style='{style}'[v1]"; last = "v1"
        tmp = out + ".tmp.mp4"
        run(["ffmpeg", "-y", "-v", "error", "-ss", "%.3f" % p["start"], "-t", "%.3f" % dur, "-i", os.path.abspath(video),
             "-filter_complex", fc, "-map", "[%s]" % last, "-map", "0:a:0", "-sn",
             "-c:v", "libx264", "-preset", vv.get("preset", "veryfast"), "-crf", str(vv.get("crf", 23)), "-pix_fmt", "yuv420p", "-r", str(vv.get("fps", 30)),
             "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", os.path.abspath(tmp)], cwd=work)
        os.replace(tmp, out)
        man[str(p["no"])] = sig; save_json(man_path, man)
    for f in os.listdir(out_dir):                                     # bersihkan bagian sisa
        m = re.match(r"part_(\d+)\.mp4$", f)
        if m and int(m.group(1)) > len(parts):
            os.remove(os.path.join(out_dir, f))
    shutil.rmtree(work, ignore_errors=True)
    return out_dir, len(parts)
