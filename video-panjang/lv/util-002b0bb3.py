import json, os, re, subprocess, time, logging, unicodedata
log = logging.getLogger("lv")

def setup_logging():
    logging.basicConfig(level=logging.INFO, format="%(asctime)s  %(message)s", datefmt="%H:%M:%S")

def slugify(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    s = re.sub(r"[^a-zA-Z0-9]+", "-", s).strip("-").lower()
    return s[:50] or "proyek"

def run(cmd, check=True, cwd=None):
    p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, errors="replace", cwd=cwd)
    if check and p.returncode != 0:
        raise RuntimeError("Perintah gagal: %s\n%s" % (" ".join(map(str, cmd[:6])) + " ...", p.stderr[-1500:]))
    return p

def duration(path):
    p = run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path])
    return float(p.stdout.strip())

def load_json(path, default=None):
    if not os.path.exists(path):
        return default
    with open(path, encoding="utf-8") as f:
        return json.load(f)

def save_json(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)

def parse_json_text(text):
    """Baca JSON dari jawaban AI: abaikan teks pembuka/penutup, label blok kode, koma berlebih, dan baris baru di dalam teks."""
    t = (text or "").strip()
    mulai = [i for i in (t.find("{"), t.find("[")) if i >= 0]
    if mulai:
        t = t[min(mulai):]
        rapi = re.sub(r",\s*([}\]])", r"\1", t)
        kutip = rapi.replace("\u201c", '"').replace("\u201d", '"')
        for calon in (t, rapi, kutip):                      # kutip keriting diganti hanya bila cara lain gagal
            try: return json.JSONDecoder(strict=False).raw_decode(calon)[0]
            except ValueError: pass
    raise ValueError("Jawaban AI bukan JSON valid")

def check_tools():
    for t in ("ffmpeg", "ffprobe"):
        try:
            run([t, "-version"])
        except Exception:
            raise SystemExit("FFmpeg belum terpasang / tidak ada di PATH. Lihat README.md bagian Instalasi.")
