#!/usr/bin/env python3
"""Long Video Factory - dari topik/naskah sampai video panjang bernarasi, otomatis."""
import argparse, os, sys, time
from lv import config as C
from lv.util import setup_logging, log, check_tools, save_json, duration
from lv.project import Project, h
from lv import planner, tts, imagegen, cards, compose, social
from lv.util import slugify, load_json
from lv.llm import LLMChain

def cmd_new(a, cfg):
    p = Project.create(cfg.get("projects_dir", "projects"), a.title)
    p.data["title"] = a.title
    p.data["subtitle"] = a.subtitle or ""
    p.data["topic"] = a.topic or a.title
    p.data["minutes"] = a.minutes
    if a.script:
        with open(a.script, encoding="utf-8") as f:
            p.data["script"] = f.read()
    p.save()
    print("Proyek dibuat:", p.root)
    return p

def load(a, cfg):
    root = a.project if os.path.isdir(a.project) else os.path.join(cfg.get("projects_dir", "projects"), a.project)
    if not os.path.exists(os.path.join(root, "project.json")):
        raise SystemExit("Proyek tidak ditemukan: %s" % a.project)
    return Project(root)

def cmd_plan(a, cfg, p, llm=None):
    mock = a.mock
    if llm is None and not mock: llm = LLMChain(cfg)
    if mock: llm = None
    d = p.data
    if d.get("script"):
        bersih = planner.clean_script(d["script"])
        if bersih != d["script"]:
            log.info("Naskah dibersihkan dari teks antarmuka AI (label 'Gemini berkata', saran 'Langkah lanjutan', dsb): %d -> %d karakter", len(d["script"]), len(bersih))
            d["script"] = bersih; p.save()
    if not d.get("script"):
        if mock: raise SystemExit("Mode contoh butuh --script")
        log.info("Menulis naskah dari topik: %s (±%s menit)", d["topic"], d["minutes"])
        # Topik marketplace: kumpulkan data dari DataPintar / Kalodata / sumber umum dulu (sekali per proyek, gagal pun lanjut)
        if not mock and not d.get("riset_dicoba"):
            from lv import riset
            try: d["riset"] = riset.kumpulkan(d["topic"], cfg, getattr(llm, "web", None))
            except Exception as e: log.info("  riset data dilewati (%s)", str(e)[:100]); d["riset"] = {}
            d["riset_dicoba"] = True; p.save()
        from lv import riset as _r
        d["script"] = planner.clean_script(planner.write_script_from_topic(d["topic"], d["minutes"], llm, _r.blok_prompt(d.get("riset"))))
        p.save()
    sc = cfg.get("scene", {})
    narr = planner.group_scenes(d["script"], sc.get("min_chars", 150), sc.get("max_chars", 380))
    log.info("Naskah dipecah menjadi %d scene", len(narr))
    d["scenes"] = planner.plan_scenes(narr, d["topic"], llm, mock)
    d["sections"] = planner.plan_slides(d["scenes"], llm, mock) if cfg["video"].get("slides", True) else planner.sections_of(d["scenes"])
    d["closing"] = d.get("closing") or ""
    p.save()
    out = os.path.join(p.root, "RENCANA_periksa_dulu.txt")
    with open(out, "w", encoding="utf-8") as f:
        if (d.get("riset") or {}).get("sumber"):
            f.write("SUMBER DATA RISET (periksa angka di naskah terhadap sumber ini):\n" + "\n".join("- %s (%s) %s" % (x["judul"], x["situs"], x["url"]) for x in d["riset"]["sumber"]) + "\n\n")
        for s in d["scenes"]:
            f.write("[%03d] BAGIAN: %s | JUDUL: %s | ANGKA: %s\nNARASI: %s\nGAMBAR: %s\n\n" % (s["id"], s["section"], s["title"], s.get("overlay", ""), s["narration"], s["visual"]))
    print("\nRencana tersimpan. PERIKSA dulu (terutama angka/tanggal), boleh edit project.json:\n  ", out)

def cmd_voice(a, cfg, p):
    scenes = p.data["scenes"]
    todo = 0
    for s in scenes:
        path = os.path.join(p.root, "audio", "scene_%03d.mp3" % s["id"])
        hh = h(s["narration"] + str(cfg.get("voice")) + str(cfg.get("pronounce")))
        if os.path.exists(path) and s.get("audio_hash") == hh and s.get("audio_dur"):
            continue
        todo += 1
        log.info("  suara scene %d/%d", s["id"], len(scenes))
        s["audio_dur"] = tts.synth(s["narration"], cfg, path, a.mock)
        s["audio_hash"] = hh
        p.save()
    tot = sum(s["audio_dur"] for s in scenes)
    print("Suara selesai (%d dibuat baru). Total narasi: %.1f menit" % (todo, tot / 60))

def cmd_images(a, cfg, p):
    scenes = p.data["scenes"]
    redo = set(int(x) for x in a.redo.split(",")) if a.redo else set()
    chain = cfg.get("_webimg") or imagegen.ImageChain(cfg, a.mock)
    style = cfg.get("style", "")
    font = cfg.get("font", "")
    fails = 0
    for s in scenes:
        final = os.path.join(p.root, "img", "scene_%03d.png" % s["id"])
        if os.path.exists(final) and s["id"] not in redo and not (a.retry_placeholders and s.get("placeholder")):
            continue
        log.info("  gambar scene %d/%d: %s", s["id"], len(scenes), s["title"])
        prompt = "%s. Style: %s. Wide 16:9 landscape composition." % (s["visual"], " ".join(str(style).split()))
        ok_img = None
        for attempt in range(1 + (cfg.get("vision_qc", {}).get("max_retries", 2) if cfg.get("vision_qc", {}).get("enabled") else 0)):
            data = chain.generate(prompt, seed=s["id"] * 7 + attempt * 101)
            if not data: break
            raw = os.path.join(p.root, "img", "raw_%03d.png" % s["id"])
            with open(raw, "wb") as f: f.write(data)
            cards.fit_image(raw, final)
            if cfg.get("vision_qc", {}).get("enabled"):
                ok, why = imagegen.vision_check(cfg, final, s["narration"])
                if not ok:
                    log.info("    QC menolak (%s), ulang", why); continue
            ok_img = True; break
        if not ok_img and not (data and os.path.exists(final) and not cfg.get("vision_qc", {}).get("enabled")):
            if not data:
                cards.placeholder(final, s["title"] + " - " + s["visual"][:140], custom=font)
                s["placeholder"] = True; fails += 1
        else:
            s["placeholder"] = False
        p.save()
    print("Gambar selesai.%s" % ((" %d scene memakai kartu pengganti (jalankan: images --retry-placeholders besok/setelah kuota pulih)" % fails) if fails else ""))

def cmd_build(a, cfg, p):
    missing = [s["id"] for s in p.data["scenes"] if not os.path.exists(os.path.join(p.root, "img", "scene_%03d.png" % s["id"])) or not s.get("audio_dur")]
    if missing:
        raise SystemExit("Belum lengkap (suara/gambar) untuk scene: %s" % missing[:20])
    t0 = time.time()
    out, items = compose.build(p, cfg)
    tot = sum(i["frames"] for i in items) / cfg["video"]["fps"]
    print("\nSELESAI: %s\nDurasi video: %.1f menit | waktu render: %.1f menit" % (out, tot / 60, (time.time() - t0) / 60))

def video_path(p):
    return os.path.join(p.root, slugify(p.data["title"]) + ".mp4")

def cmd_meta(a, cfg, p, llm=None):
    if llm is None: llm = None if a.mock else LLMChain(cfg)
    m = social.make_meta(p, cfg, llm)
    print("\nMetadata siap di folder SOSIAL:\n  %s\n  %s" % (os.path.join(p.root, "SOSIAL", "youtube.txt"), os.path.join(p.root, "SOSIAL", "tiktok.txt")))
    print("Judul YouTube disarankan:", m["youtube"]["judul"][0])

def cmd_vertical(a, cfg, p):
    d, n = social.build_vertical(p, cfg, video_path(p))
    print("\nTikTok vertikal selesai: %d bagian di %s" % (n, d))

def cmd_buat(a, cfg):
    """SATU PERINTAH: topik -> naskah -> rencana -> suara -> gambar -> video -> metadata -> TikTok -> (opsional) unggah. Semua lewat browser, tanpa API."""
    import argparse
    from lv import web
    topik = a.topik.strip()
    title = a.judul or (topik[0].upper() + topik[1:])
    p = Project.create(cfg.get("projects_dir", "projects"), title)
    p.data.setdefault("topic", topik); p.data.setdefault("minutes", a.menit); p.data.setdefault("subtitle", ""); p.data.setdefault("done", [])
    if a.naskah and not p.data.get("script"):
        with open(a.naskah, encoding="utf-8") as f: p.data["script"] = f.read()
        print("Memakai naskah sendiri:", a.naskah)
    p.save()
    cfg["vision_qc"] = {"enabled": False}
    va = argparse.Namespace(**vars(a)); va.mock = a.mock_suara; va.redo = ""; va.retry_placeholders = False
    ba = argparse.Namespace(**vars(a)); ba.mock = False; ba.redo = ""; ba.retry_placeholders = False
    W = web.Web(cfg)
    try:
        llm = web.WebLLM(W, cfg); cfg["_webimg"] = web.WebImageChain(W, cfg)
        def todo(n): return n not in p.data["done"]
        def ok(n): p.data["done"].append(n); p.save()
        print("Proyek: %s  (folder %s)" % (title, p.root))
        if todo("rencana"):
            print("\n=== 1/7 Naskah & rencana (ChatGPT/Gemini web)"); cmd_plan(ba, cfg, p, llm); ok("rencana")
            if a.periksa:
                input("\nPeriksa RENCANA_periksa_dulu.txt (edit project.json bila perlu), lalu tekan ENTER... ")
                p = Project(p.root)
        if todo("suara"):
            print("\n=== 2/7 Suara"); cmd_voice(va, cfg, p); ok("suara")
        if todo("gambar"):
            print("\n=== 3/7 Gambar (Gemini web)"); cmd_images(ba, cfg, p); ok("gambar")
        if todo("video"):
            print("\n=== 4/7 Menyusun video"); cmd_build(ba, cfg, p); ok("video")
        if todo("metadata"):
            print("\n=== 5/7 Judul, deskripsi, tagar, aturan tontonan"); cmd_meta(ba, cfg, p, llm); ok("metadata")
        if todo("tiktok"):
            print("\n=== 6/7 TikTok vertikal"); cmd_vertical(ba, cfg, p); ok("tiktok")
        if a.unggah:
            targets = [t for t in a.target.split(",") if t]
            print("\n=== 7/7 Unggah ke: %s (akun %s)" % (", ".join(targets), web.sosmed_email(cfg)))
            meta = load_json(os.path.join(p.root, "SOSIAL", "social.json"))
            if "youtube" in targets and todo("unggah_youtube"):
                if web.upload_youtube(W, video_path(p), meta, a.kirim): ok("unggah_youtube")
            for name, fn in (("instagram", web.upload_instagram), ("facebook", web.upload_facebook), ("tiktok", web.upload_tiktok)):
                if name not in targets: continue
                for t in meta["tiktok"]["bagian"]:
                    key = "unggah_%s_%02d" % (name, t["no"])
                    if not todo(key): continue
                    print("  %s bagian %d/%d" % (name, t["no"], len(meta["tiktok"]["bagian"])))
                    if fn(W, os.path.join(p.root, "SOSIAL", "tiktok", t["file"]), t.get("posting_" + name) or t["posting"], a.kirim): ok(key)
        print("\nSELESAI. Hasil: %s\n  Video: %s\n  Metadata: %s" % (p.root, video_path(p), os.path.join(p.root, "SOSIAL")))
    except (web.LoginNeeded, web.WrongAccount) as e:
        raise SystemExit(str(e))
    finally:
        W.close()

def cmd_status(a, cfg, p):
    sc = p.data.get("scenes", [])
    print("Judul:", p.data.get("title"), "| scene:", len(sc))
    print("Suara :", sum(1 for s in sc if s.get("audio_dur")), "/", len(sc))
    print("Gambar:", sum(1 for s in sc if os.path.exists(os.path.join(p.root, "img", "scene_%03d.png" % s["id"]))), "/", len(sc),
          "| kartu pengganti:", sum(1 for s in sc if s.get("placeholder")))

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    if len(sys.argv) > 1 and sys.argv[1] == "web-gemini-akun":
        from lv import web
        web.gemini_account(C.load("config.yaml")); return
    if len(sys.argv) > 1 and sys.argv[1] == "web-tes":
        from lv import web
        web.selftest(C.load("config.yaml")); return
    if len(sys.argv) > 1 and sys.argv[1] == "web-login":
        from lv import web
        role = sys.argv[2] if len(sys.argv) > 2 else "semua"
        if role not in ("ai", "sosmed", "semua"): raise SystemExit("Pakai: python run.py web-login [ai|sosmed|semua]")
        web.login_all(C.load("config.yaml"), role); return
    if len(sys.argv) > 1 and sys.argv[1] == "buat":
        b = argparse.ArgumentParser(prog="run.py buat"); b.add_argument("topik"); b.add_argument("--judul"); b.add_argument("--menit", default=None, help="angka menit (boleh ditulis '15 menit')")
        b.add_argument("--jawab-unggah", default="", help=argparse.SUPPRESS)
        b.add_argument("--naskah", default="", help="file .txt naskah sendiri (kosong = AI menulis lewat Gemini web)")
        b.add_argument("--target", default=None, help="tujuan unggah, pisah koma: youtube,instagram,facebook,tiktok atau 'semua' (= youtube,instagram,facebook)")
        b.add_argument("--unggah", action="store_true", help="unggah ke media sosial lewat browser (akun di profil sosmed)")
        b.add_argument("--kirim", action="store_true", help="dengan --unggah: publikasikan sendiri (tanpa ini: YouTube privat, TikTok berhenti sebelum Posting)")
        b.add_argument("--periksa", action="store_true", help="jeda untuk memeriksa naskah sebelum lanjut")
        b.add_argument("--mock-suara", action="store_true", help=argparse.SUPPRESS)
        a = b.parse_args(sys.argv[2:]); setup_logging(); check_tools(); a.mock = False
        import re
        topik = a.topik.strip()
        pola = r"\s*(?:selama|durasi|sekitar|kira-kira)?\s*(\d+)\s*menit\b"
        m = re.search(pola, topik, re.I)
        f = re.search(r"\d+", str(a.menit or ""))
        menit = int(f.group()) if f else (int(m.group(1)) if m else 15)
        if f and m and int(m.group(1)) != menit:
            print("Catatan: topik menyebut %s menit, kolom durasi %d menit -> memakai %d menit." % (m.group(1), menit, menit))
        a.menit = max(1, menit)
        a.topik = re.sub(pola, "", topik, flags=re.I).strip() or topik
        j = (a.jawab_unggah or a.target or "").lower().strip()
        if a.target or a.unggah or (j and j not in ("n", "no", "t", "tidak", "tdk", "0")):
            found = []
            for name, pats in (("youtube", r"youtube|\byt\b"), ("instagram", r"instagram|\big\b"), ("facebook", r"facebook|\bfb\b"), ("tiktok", r"tiktok|\btt\b")):
                if re.search(pats, j): found.append(name)
            a.target = ",".join(found) if found else "youtube,instagram,facebook"
        a.unggah = bool(a.target)
        cmd_buat(a, C.load("config.yaml")); return
    if len(sys.argv) > 1 and sys.argv[1] in ("vids-login", "vids-check"):
        from lv import vids
        cfg = C.load("config.yaml")
        vids.login(cfg) if sys.argv[1] == "vids-login" else vids.check(cfg)
        return
    ap.add_argument("--config", default="config.yaml")
    ap.add_argument("--mock", action="store_true", help="uji alur tanpa AI/internet (suara hening, gambar kartu)")
    sub = ap.add_subparsers(dest="cmd", required=True)
    n = sub.add_parser("new"); n.add_argument("title"); n.add_argument("--topic"); n.add_argument("--script"); n.add_argument("--subtitle"); n.add_argument("--minutes", type=int, default=15)
    for name in ("plan", "voice", "images", "build", "meta", "vertical", "status", "all"):
        s = sub.add_parser(name); s.add_argument("project")
        if name in ("images", "all"):
            s.add_argument("--redo", default=""); s.add_argument("--retry-placeholders", action="store_true")
        if name == "all":
            s.add_argument("--yes", action="store_true", help="lewati jeda periksa naskah")
            s.add_argument("--no-social", action="store_true", help="jangan buat metadata & potongan TikTok")
    a = ap.parse_args()
    setup_logging(); check_tools()
    cfg = C.load(a.config)
    if a.cmd == "new":
        cmd_new(a, cfg); return
    p = load(a, cfg)
    if a.cmd == "plan": cmd_plan(a, cfg, p)
    elif a.cmd == "voice": cmd_voice(a, cfg, p)
    elif a.cmd == "images": cmd_images(a, cfg, p)
    elif a.cmd == "build": cmd_build(a, cfg, p)
    elif a.cmd == "meta": cmd_meta(a, cfg, p)
    elif a.cmd == "vertical": cmd_vertical(a, cfg, p)
    elif a.cmd == "status": cmd_status(a, cfg, p)
    elif a.cmd == "all":
        if not p.data.get("scenes"): cmd_plan(a, cfg, p)
        if not a.yes:
            input("\nPeriksa RENCANA_periksa_dulu.txt (edit project.json bila perlu), lalu tekan ENTER untuk lanjut... ")
            p = load(a, cfg)
        cmd_voice(a, cfg, p); cmd_images(a, cfg, p); cmd_build(a, cfg, p)
        if not a.no_social:
            for fn in (cmd_meta, cmd_vertical):
                try: fn(a, cfg, p)
                except (Exception, SystemExit) as e: print("PERINGATAN tahap sosial dilewati (%s): %s" % (fn.__name__, e))

if __name__ == "__main__":
    main()
