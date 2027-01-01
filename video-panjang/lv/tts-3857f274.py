import asyncio, os, re
from .util import log, run, duration

def normalize_for_speech(text, pron):
    t = text
    def usd(m):
        num, unit = m.group(1), (m.group(2) or "")
        return ("%s %s dolar Amerika Serikat" % (num, unit)).replace("  ", " ")
    t = re.sub(r"US\$\s?([\d.,]+)\s?(miliar|juta|triliun|ribu)?", usd, t)
    t = re.sub(r"Rp\.?\s?([\d.,]+)\s?(miliar|juta|triliun|ribu)?", lambda m: ("%s %s rupiah" % (m.group(1), m.group(2) or "")).replace("  ", " "), t)
    t = re.sub(r"(\d)\s?%", r"\1 persen", t)
    for k, v in (pron or {}).items():
        t = re.sub(r"(?<![A-Za-z])%s(?![A-Za-z])" % re.escape(k), v, t)
    return t

async def _edge(text, voice, rate, pitch, out):
    import edge_tts
    com = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch)
    await com.save(out)

def _run_async(coro):
    """Jalankan coroutine di thread terpisah supaya aman walau sudah ada event loop
    yang berjalan (mis. sisa Playwright dari tahap naskah)."""
    import threading
    box = {}
    def worker():
        try:
            box["r"] = asyncio.run(coro)
        except BaseException as e:
            box["e"] = e
    t = threading.Thread(target=worker)
    t.start(); t.join()
    if "e" in box:
        raise box["e"]
    return box.get("r")

def synth(text, cfg, out, mock=False):
    spoken = normalize_for_speech(text, cfg.get("pronounce"))
    if mock:
        words = len(text.split())
        run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono",
             "-t", "%.2f" % max(2.0, words * 0.38), "-q:a", "9", out])
        return duration(out)
    v = cfg.get("voice", {})
    last = None
    for attempt in range(4):
        try:
            _run_async(_edge(spoken, v.get("voice", "id-ID-ArdiNeural"), v.get("rate", "+0%"), v.get("pitch", "+0Hz"), out))
            d = duration(out)
            if d > 0.5:
                return d
        except Exception as e:
            last = e
            log.info("  suara gagal (percobaan %d): %s", attempt + 1, str(e)[:120])
            import time; time.sleep(2 + attempt * 3)
    raise RuntimeError("Gagal membuat suara: %s" % last)
