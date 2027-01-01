import hashlib, os, re
from .util import run, log, duration
from . import cards

def _sig(*parts):
    h = hashlib.sha1()
    for p in parts:
        if isinstance(p, str) and os.path.exists(p):
            st = os.stat(p); h.update(("%s|%d|%d" % (p, st.st_size, int(st.st_mtime))).encode())
        else:
            h.update(str(p).encode())
    return h.hexdigest()[:16]

def motion(mode, idx, N):
    """(z, x, y) animasi + (z, x, y) keadaan akhir statis untuk dissolve ke scene berikutnya."""
    cy = "(ih-ih/zoom)/2"
    if mode == "none":
        return ("1.0", "(iw-iw/zoom)/2", cy), ("1.0", "(iw-iw/1.0)/2", "(ih-ih/1.0)/2")
    a = 0.06
    k = idx % 4
    if k == 0:
        return (f"1+{a}*on/{N}", "(iw-iw/zoom)/2", cy), (f"{1+a}", f"(iw-iw/{1+a})/2", f"(ih-ih/{1+a})/2")
    if k == 1:
        return ("1.10", f"(iw-iw/zoom)*on/{N}", cy), ("1.10", "(iw-iw/1.10)", "(ih-ih/1.10)/2")
    if k == 2:
        return (f"{1+a}-{a}*on/{N}", "(iw-iw/zoom)/2", cy), ("1.0", "0", "0")
    return ("1.10", f"(iw-iw/zoom)*(1-on/{N})", cy), ("1.10", "0", "(ih-ih/1.10)/2")

def _zp(W, H, fps, z, x, y, d):
    sw, sh = int(W * 1.25), int(H * 1.25)
    return (f"scale={sw}:{sh},zoompan=z='{z}':x='{x}':y='{y}':d={d}:s={W}x{H}:fps={fps},setsar=1,format=yuv420p")

def render_clip(cfg, k, items, out):
    v = cfg["video"]; W, H, fps = v["width"], v["height"], v["fps"]
    it = items[k]; prev = items[k - 1] if k > 0 else None
    N = it["frames"]; dur = N / fps
    TF = 0
    if prev and v.get("transition", 0) > 0:
        TF = max(2, min(round(v["transition"] * fps), N // 3, prev["frames"] // 3))
    mot, _ = motion(v.get("motion", "zoom"), k, N)
    cmd = ["ffmpeg", "-y", "-v", "error", "-i", it["image"]]
    fc = ["[0:v]" + _zp(W, H, fps, *mot, N) + "[b]"]
    nin = 1
    if TF:
        _, endp = motion(v.get("motion", "zoom"), k - 1, prev["frames"])
        cmd += ["-i", prev["image"]]; nin = 2
        fc.append("[1:v]" + _zp(W, H, fps, *endp, TF) + "[a]")
        fc.append(f"[a][b]xfade=transition=fade:duration={TF / fps:.3f}:offset=0[v0]")
    else:
        fade = "fade=t=in:st=0:d=0.8:color=0xEFE5CB," if k == 0 else ""
        fc.append(f"[b]{fade}null[v0]")
    last = "v0"
    if k == len(items) - 1:
        fc.append(f"[v0]fade=t=out:st={max(0, dur - 1.2):.3f}:d=1.2:color=0xEFE5CB[v1]"); last = "v1"
    if it.get("overlay"):
        cmd += ["-loop", "1", "-framerate", str(fps), "-t", f"{dur:.3f}", "-i", it["overlay"]]
        if dur > 4:
            fc.append(f"[{nin}:v]format=rgba,fade=t=in:st=0.8:d=0.6:alpha=1,fade=t=out:st={dur - 0.9:.3f}:d=0.6:alpha=1[ov]")
        else:
            fc.append(f"[{nin}:v]format=rgba[ov]")
        fc.append(f"[{last}][ov]overlay=0:0:format=auto[vf]"); last = "vf"
    cmd += ["-filter_complex", ";".join(fc), "-map", f"[{last}]", "-frames:v", str(N), "-an",
            "-c:v", "libx264", "-preset", v.get("preset", "veryfast"), "-crf", str(v.get("crf", 23)),
            "-pix_fmt", "yuv420p", "-r", str(fps), out]
    run(cmd)

def _chunks(text, maxc=76):
    sents = re.split(r"(?<=[.!?])\s+", text.strip())
    out = []
    for s in sents:
        while len(s) > maxc:
            cut = s.rfind(" ", 0, maxc)
            cut = cut if cut > 30 else maxc
            out.append(s[:cut].strip()); s = s[cut:].strip()
        if s: out.append(s)
    return out

def _fmt(t):
    h = int(t // 3600); m = int(t % 3600 // 60); s = t % 60
    return "%02d:%02d:%06.3f" % (h, m, s)

def write_srt(items, path):
    n = 0
    with open(path, "w", encoding="utf-8") as f:
        t0 = 0.0
        for it in items:
            d = it["frames"] / it["fps"]
            txt = it.get("subs")
            if txt:
                ch = _chunks(txt)
                tot = sum(len(c) for c in ch) or 1
                spoken = it["audio_dur"]
                t = t0
                for c in ch:
                    seg = spoken * len(c) / tot
                    n += 1
                    f.write("%d\n%s --> %s\n%s\n\n" % (n, _fmt(t).replace(".", ","), _fmt(t + seg - 0.05).replace(".", ","),
                            re.sub(r"(.{1,42})(\s+|$)", r"\1\n", c).strip() if len(c) > 44 else c))
                    t += seg
            t0 += d
    return n

def build_timeline(proj, cfg):
    v = cfg["video"]; W, H, fps = v["width"], v["height"], v["fps"]
    font = cfg.get("font", "")
    cdir = os.path.join(proj.root, "cards"); os.makedirs(cdir, exist_ok=True)
    items = []
    def add(image, dur, audio=None, audio_dur=0.0, overlay=None, subs=None, tag="", sec="", sid=0):
        fr = max(int(round(dur * fps)), fps)
        items.append(dict(image=image, frames=fr, fps=fps, audio=audio, audio_dur=audio_dur, overlay=overlay, subs=subs, tag=tag, sec=sec, sid=sid))
    d = proj.data
    p = os.path.join(cdir, "intro.png"); cards.title_card(p, d["title"], d.get("subtitle", ""), W, H, font)
    add(p, v.get("intro_seconds", 4), tag="intro")
    secs = d.get("sections", [])
    sec_by_title = {s["title"]: (i + 1, s) for i, s in enumerate(secs)}
    scenes = d["scenes"]
    for i, s in enumerate(scenes):
        new_sec = i == 0 or s["section"] != scenes[i - 1]["section"]
        if new_sec and v.get("section_cards", True) and s["section"] in sec_by_title:
            no, _ = sec_by_title[s["section"]]
            p = os.path.join(cdir, "sec_%02d.png" % no); cards.section_card(p, no, s["section"], W, H, font)
            add(p, 2.5, tag="section", sec=s["section"])
        ov = os.path.join(cdir, "ov_%03d.png" % s["id"])
        cards.overlay(ov, s["section"], s.get("overlay", ""), W, H, font)
        add(os.path.join(proj.root, "img", "scene_%03d.png" % s["id"]), s["audio_dur"] + v.get("pad_after", 0.45),
            audio=os.path.join(proj.root, "audio", "scene_%03d.mp3" % s["id"]), audio_dur=s["audio_dur"],
            overlay=ov, subs=s["narration"], tag="scene", sec=s["section"], sid=s["id"])
        last_in_sec = i == len(scenes) - 1 or scenes[i + 1]["section"] != s["section"]
        if last_in_sec and v.get("slides", True) and s["section"] in sec_by_title:
            no, sec = sec_by_title[s["section"]]
            if sec.get("points"):
                p = os.path.join(cdir, "slide_%02d.png" % no); cards.slide_card(p, s["section"], sec["points"], W, H, font)
                words = sum(len(x.split()) for x in sec["points"])
                add(p, max(5.0, 2.0 + 0.55 * words), tag="slide", sec=s["section"])
    p = os.path.join(cdir, "outro.png")
    cards.outro_card(p, d.get("closing", "Membangun bisnis butuh waktu panjang, tetapi kehancuran bisa jauh lebih cepat."), cfg.get("channel_name", ""), W, H, font)
    add(p, v.get("outro_seconds", 6), tag="outro")
    for it in items:
        it["frames"] = int(it["frames"])
    return items

def build(proj, cfg):
    v = cfg["video"]; fps = v["fps"]
    items = build_timeline(proj, cfg)
    cdir = os.path.join(proj.root, "clips"); os.makedirs(cdir, exist_ok=True)
    man_path = os.path.join(proj.root, "clips.json")
    from .util import load_json, save_json
    man = load_json(man_path, {})
    params = (v["width"], v["height"], fps, v.get("crf"), v.get("preset"), v.get("motion"), v.get("transition"))
    total = len(items)
    for k, it in enumerate(items):
        out = os.path.join(cdir, "clip_%03d.mp4" % k)
        sig = _sig(it["image"], items[k - 1]["image"] if k else "", it.get("overlay") or "", it["frames"], params, k, k == total - 1)
        if os.path.exists(out) and man.get(str(k)) == sig:
            continue
        log.info("  render klip %d/%d (%s)", k + 1, total, it["tag"])
        render_clip(cfg, k, items, out + ".tmp.mp4")
        os.replace(out + ".tmp.mp4", out)
        man[str(k)] = sig; save_json(man_path, man)
    for f in os.listdir(cdir):                                   # bersihkan klip sisa
        m = re.match(r"clip_(\d+)\.mp4$", f)
        if m and int(m.group(1)) >= total:
            os.remove(os.path.join(cdir, f))
    # ---- audio: tiap item dipotong/dilengkapi hening tepat sebesar durasi klipnya
    adir = os.path.join(proj.root, "audio_fit"); os.makedirs(adir, exist_ok=True)
    wavs = []
    for k, it in enumerate(items):
        dur = it["frames"] / fps
        w = os.path.join(adir, "a_%03d.wav" % k)
        if it["audio"] and os.path.exists(it["audio"]):
            run(["ffmpeg", "-y", "-v", "error", "-i", it["audio"], "-af", f"apad=whole_dur={dur:.4f},atrim=0:{dur:.4f}", "-ar", "44100", "-ac", "2", w])
        else:
            run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-t", f"{dur:.4f}", w])
        wavs.append(w)
    def listfile(path, files):
        with open(path, "w", encoding="utf-8") as f:
            for x in files:
                f.write("file '%s'\n" % os.path.abspath(x).replace("\\", "/").replace("'", "'\\''"))
    la = os.path.join(adir, "audio.txt"); listfile(la, wavs)
    narr = os.path.join(proj.root, "narasi.wav")
    run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", la, "-c", "copy", narr])
    final_a = os.path.join(proj.root, "audio_final.m4a")
    music = (cfg.get("music") or {}).get("file", "")
    if music and os.path.exists(music):
        vol = float(cfg["music"].get("volume", 0.1))
        run(["ffmpeg", "-y", "-v", "error", "-i", narr, "-stream_loop", "-1", "-i", music, "-filter_complex",
             f"[1:a]volume={vol}[m];[m][0:a]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=500[d];[0:a][d]amix=inputs=2:duration=first:normalize=0[o]",
             "-map", "[o]", "-c:a", "aac", "-b:a", "192k", final_a])
    else:
        run(["ffmpeg", "-y", "-v", "error", "-i", narr, "-c:a", "aac", "-b:a", "192k", final_a])
    lv = os.path.join(proj.root, "clips.txt"); listfile(lv, [os.path.join(cdir, "clip_%03d.mp4" % k) for k in range(total)])
    srt = os.path.join(proj.root, "subtitle.srt"); write_srt(items, srt)
    from .util import slugify
    out = os.path.join(proj.root, slugify(proj.data["title"]) + ".mp4")
    run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", lv, "-i", final_a, "-i", srt,
         "-map", "0:v", "-map", "1:a", "-map", "2:s", "-c:v", "copy", "-c:a", "copy", "-c:s", "mov_text",
         "-metadata:s:s:0", "language=ind", "-shortest", "-movflags", "+faststart", out])
    save_timeline(proj, items)
    return out, items

def save_timeline(proj, items):
    """Simpan jadwal tiap item (dipakai untuk bab YouTube, potongan vertikal TikTok, metadata)."""
    from .util import save_json
    t, rows = 0.0, []
    for k, it in enumerate(items):
        d = it["frames"] / it["fps"]
        rows.append(dict(k=k, start=round(t, 3), dur=round(d, 3), tag=it["tag"], sec=it.get("sec", ""),
                         sid=it.get("sid", 0), text=it.get("subs") or ""))
        t += d
    save_json(os.path.join(proj.root, "timeline.json"), dict(total=round(t, 3), items=rows))
