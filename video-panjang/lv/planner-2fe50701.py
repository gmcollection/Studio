import re
from .util import log

ABBR = ["Tbk.", "PT.", "Rp.", "dll.", "dsb.", "dst.", "No.", "Hj.", "H.", "Dr.", "Prof.", "Ir.", "vs.", "s.d.", "a.n."]


# ---- pembersih naskah: buang teks antarmuka AI yang ikut tersalin (tidak boleh terbaca oleh suara) ----
_LABEL = re.compile(r"^\s*(gemini|chatgpt|claude|anda|kamu|you)\s+(berkata|said|says|menjawab)\s*:?\s*$", re.I)
_SARAN = re.compile(r"^\s*(langkah lanjutan|untuk melanjutkan|langkah selanjutnya|selanjutnya,? (anda|kamu)|saran lanjutan|"
                    r"next steps?|want me to|mau saya|apakah (anda|kamu) ingin|saya bisa (juga )?(bantu|lanjut)).*:\s*$", re.I)
_TOOLTIP = ("Tanya ChatGPT", "Tampilkan draf lainnya", "Bagikan & ekspor", "Salin", "Copy code")

def clean_script(text):
    """Hapus label 'Gemini berkata'/'ChatGPT said', blok saran 'Langkah lanjutan ...' beserta butir-butirnya,
    dan sisa tooltip. Isi naskah selebihnya TIDAK diubah."""
    text = re.sub(r"(?im)^[ \t]*(gemini|chatgpt)[ \t]+(berkata|said|says|menjawab)\b[ \t]*:?[ \t]*", "", text)
    for t in _TOOLTIP[:2]:
        text = text.replace(t, "")
    lines = text.replace("\r\n", "\n").split("\n")
    out, i = [], 0
    while i < len(lines):
        ln = lines[i]
        if _LABEL.match(ln):
            i += 1; continue
        if _SARAN.match(ln):                                  # buang judul saran + butir pendek di bawahnya (tanpa tanda baca akhir)
            i += 1
            while i < len(lines) and lines[i].strip() and not re.search(r"[.!?\"”]\s*$", lines[i].strip()):
                i += 1
            continue
        out.append(ln); i += 1
    t = "\n".join(out)
    t = re.sub(r"\n{3,}", "\n\n", t)
    return t.strip()

def split_sentences(text):
    t = re.sub(r"\s+", " ", text.strip())
    keep = {}
    for i, a in enumerate(ABBR):
        ph = "§%d§" % i
        keep[ph] = a
        t = t.replace(a + " ", ph + " ").replace(a, ph)
    t = re.sub(r"(?<=\d)\.(?=\d)", "§D§", t)
    parts = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9\"“‘(])", t)
    out = []
    for p in parts:
        p = p.replace("§D§", ".")
        for ph, a in keep.items():
            p = p.replace(ph, a)
        if p.strip():
            out.append(p.strip())
    return out

def _split_long(s, maxc):
    if len(s) <= maxc * 1.3:
        return [s]
    chunks, cur = [], ""
    for piece in re.split(r"(?<=,)\s+", s):
        if cur and len(cur) + len(piece) > maxc:
            chunks.append(cur.strip()); cur = piece
        else:
            cur = (cur + " " + piece).strip()
    if cur: chunks.append(cur)
    return chunks

def group_scenes(text, min_c, max_c):
    """Pecah naskah menjadi scene. Narasi dipertahankan VERBATIM (tidak diubah AI)."""
    sents = []
    for s in split_sentences(text):
        sents += _split_long(s, max_c)
    scenes, cur = [], ""
    for s in sents:
        if cur and len(cur) + len(s) + 1 > max_c and len(cur) >= min_c:
            scenes.append(cur); cur = s
        else:
            cur = (cur + " " + s).strip()
    if cur:
        if scenes and len(cur) < min_c * 0.5:
            scenes[-1] += " " + cur
        else:
            scenes.append(cur)
    return scenes

PLAN_SYS = ("Kamu sutradara video dokumenter berbahasa Indonesia. Tugasmu membuat rencana visual per scene. "
            "Balas HANYA JSON valid.")

def _plan_prompt(batch, prev_section, topic):
    items = "\n".join("%d. %s" % (s["id"], s["narration"]) for s in batch)
    return f"""Topik video: {topic}
Bagian terakhir sebelumnya: "{prev_section or '-'}"

Untuk SETIAP scene di bawah, buat objek JSON dengan field:
- id: nomor scene
- section: judul bagian (maks 6 kata, Bahasa Indonesia). Pakai ulang judul bagian sebelumnya bila topiknya masih sama; ganti hanya bila pokok bahasan benar-benar berpindah.
- title: judul pendek scene (maks 6 kata)
- visual: deskripsi gambar dalam BAHASA INGGRIS (maks 45 kata): objek, suasana, aksi, latar yang MENGGAMBARKAN isi narasi scene itu secara akurat. Tanpa teks/huruf dalam gambar, tanpa wajah tokoh nyata (pakai siluet/sosok generik).
- overlay: SATU fakta kunci pendek (maks 28 karakter, contoh "1966" atau "US$1,28 miliar") yang PERSIS tertulis di narasi; kosongkan "" jika tidak ada angka/tanggal penting.

Scene:
{items}

Format: {{"scenes":[{{"id":1,"section":"...","title":"...","visual":"...","overlay":""}}]}}"""

def plan_scenes(narrations, topic, llm, mock=False):
    scenes = [{"id": i + 1, "narration": n} for i, n in enumerate(narrations)]
    if mock or llm is None:
        sec = 0
        for i, s in enumerate(scenes):
            if i % 8 == 0: sec += 1
            words = s["narration"].split()
            s.update(section="Bagian %d" % sec, title=" ".join(words[:4]),
                     visual="Illustration of: " + " ".join(words[:25]), overlay="")
        return scenes
    prev, B = "", 12
    for i in range(0, len(scenes), B):
        batch = scenes[i:i + B]
        log.info("  merencanakan visual scene %d-%d dari %d", batch[0]["id"], batch[-1]["id"], len(scenes))
        try: data = llm.json(_plan_prompt(batch, prev, topic), PLAN_SYS)
        except RuntimeError as e:
            log.info("  rencana visual tidak terbaca (%s), memakai rencana sederhana", str(e)[:80]); data = {}
        got = {int(x["id"]): x for x in data.get("scenes", data if isinstance(data, list) else [])}
        for s in batch:
            g = got.get(s["id"], {})
            s["section"] = (g.get("section") or prev or "Pembahasan").strip()
            s["title"] = (g.get("title") or "").strip()
            s["visual"] = (g.get("visual") or "Documentary illustration related to: " + s["narration"][:120]).strip()
            ov = (g.get("overlay") or "").strip()
            s["overlay"] = ov if ov and ov.lower() in s["narration"].lower().replace("us$ ", "us$") and len(ov) <= 30 else ""
            prev = s["section"]
    return scenes

def sections_of(scenes):
    out = []
    for s in scenes:
        if not out or out[-1]["title"] != s["section"]:
            out.append({"title": s["section"], "ids": [], "points": []})
        out[-1]["ids"].append(s["id"])
    return out

def plan_slides(scenes, llm, mock=False):
    secs = sections_of(scenes)
    if mock or llm is None:
        for sec in secs:
            sec["points"] = ["Poin kunci %d" % (k + 1) for k in range(3)]
        return secs
    txt = ""
    for k, sec in enumerate(secs):
        body = " ".join(s["narration"] for s in scenes if s["id"] in sec["ids"])
        txt += "[%d] %s: %s\n" % (k + 1, sec["title"], body[:1200])
    prompt = ("Untuk tiap bagian di bawah, tulis 3-4 poin kunci ringkas (maks 9 kata per poin, Bahasa Indonesia) "
              "yang HANYA berisi fakta yang ada di teks bagian itu. Balas JSON: "
              '{"bagian":[{"no":1,"poin":["...","..."]}]}\n\n' + txt)
    try: data = llm.json(prompt, PLAN_SYS)
    except RuntimeError as e:
        log.info("  poin slide tidak terbaca (%s), dilanjutkan tanpa poin", str(e)[:80]); return secs
    if not isinstance(data, dict): return secs
    for item in data.get("bagian", []):
        k = int(item.get("no", 0)) - 1
        if 0 <= k < len(secs):
            secs[k]["points"] = [str(p)[:90] for p in item.get("poin", [])][:4]
    return secs

TOPIC_SYS = ("Kamu penulis naskah dokumenter ekonomi/bisnis berbahasa Indonesia yang naratif, aktif, dan menarik. "
             "Gunakan HANYA fakta yang kamu yakini benar; bila ragu tulis dengan kata hati-hati (sekitar, dilaporkan) atau lewati. "
             "Jangan mengarang angka, tanggal, atau nama.")

def write_script_from_topic(topic, minutes, llm, data_riset=""):
    n = max(6, min(16, int(minutes / 1.8)))
    wpm = 150
    per = int(minutes * wpm / n)
    log.info("  menyusun kerangka %d bagian...", n)
    outline = llm.json(f"""Buat kerangka video dokumenter berdurasi ±{minutes} menit dengan topik: "{topic}".
Tepat {n} bagian berurutan (pembukaan sampai penutup). JSON:
{{"bagian":[{{"judul":"...","isi":"poin-poin fakta yang dibahas, 1-2 kalimat"}}]}}{data_riset}""", TOPIC_SYS)
    parts = []
    for i, b in enumerate(outline["bagian"][:n]):
        log.info("  menulis bagian %d/%d: %s", i + 1, n, b["judul"])
        txt = llm.complete(f"""Tulis narasi voice over untuk bagian {i+1} dari {n} video "{topic}".
Judul bagian: {b['judul']}
Poin: {b['isi']}
Panjang ±{per} kata. Gaya naratif, mengalir, kalimat pendek-menengah, tanpa judul, tanpa poin-poin, tanpa tanda markdown.
{'Awali dengan pembuka yang memikat.' if i == 0 else 'Lanjutkan alami dari bagian sebelumnya.'}
{'Akhiri dengan penutup berisi pelajaran penting.' if i == n - 1 else ''}{data_riset}""", TOPIC_SYS)
        parts.append(re.sub(r"[*#_`]", "", txt).strip())
    return "\n\n".join(parts)
