import base64, io, time, urllib.parse
import requests
from PIL import Image
from .config import secret
from .util import log
from .llm import QuotaError

class ImageChain:
    def __init__(self, cfg, mock=False):
        self.provs = cfg.get("images", [])
        self.cfg = cfg
        self.dead = set()
        self.mock = mock

    def generate(self, prompt, seed=1):
        """Kembalikan bytes gambar, atau None jika semua penyedia gagal."""
        if self.mock:
            return None
        for i, p in enumerate(self.provs):
            if i in self.dead:
                continue
            for attempt in range(2):
                try:
                    data = self._call(p, prompt, seed + attempt)
                    Image.open(io.BytesIO(data)).verify()
                    return data
                except QuotaError:
                    log.info("  [AI gambar] %s kuota habis, pindah", p["type"]); self.dead.add(i); break
                except Exception as e:
                    log.info("  [AI gambar] %s gagal: %s", p["type"], str(e)[:140]); time.sleep(2)
        return None

    def _call(self, p, prompt, seed):
        t = p["type"]
        if t == "gemini":
            key = secret(p)
            if not key: raise RuntimeError("kunci Gemini kosong")
            url = "https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent" % p.get("model", "gemini-2.5-flash-image")
            body = {"contents": [{"parts": [{"text": prompt}]}], "generationConfig": {"responseModalities": ["IMAGE", "TEXT"]}}
            r = requests.post(url, params={"key": key}, json=body, timeout=240)
            self._check(r)
            for part in r.json()["candidates"][0]["content"]["parts"]:
                inl = part.get("inlineData") or part.get("inline_data")
                if inl: return base64.b64decode(inl["data"])
            raise RuntimeError("Gemini tidak mengembalikan gambar")
        if t == "cloudflare":
            acc = secret(p, "account_id", "account_env"); tok = secret(p, "token", "token_env")
            if not acc or not tok: raise RuntimeError("akun/token Cloudflare kosong")
            url = "https://api.cloudflare.com/client/v4/accounts/%s/ai/run/%s" % (acc, p.get("model", "@cf/black-forest-labs/flux-1-schnell"))
            r = requests.post(url, headers={"Authorization": "Bearer " + tok}, json={"prompt": prompt[:2000], "steps": 6}, timeout=240)
            self._check(r)
            ct = r.headers.get("content-type", "")
            if "json" in ct:
                return base64.b64decode(r.json()["result"]["image"])
            return r.content
        if t == "pollinations":
            url = "https://image.pollinations.ai/prompt/" + urllib.parse.quote(prompt[:1500])
            r = requests.get(url, params={"width": 1536, "height": 864, "nologo": "true", "model": p.get("model", "flux"), "seed": seed}, timeout=300)
            self._check(r)
            return r.content
        raise RuntimeError("tipe gambar tidak dikenal: " + t)

    @staticmethod
    def _check(r):
        if r.status_code == 429 or "RESOURCE_EXHAUSTED" in r.text[:500] or (r.status_code == 403 and "quota" in r.text.lower()):
            raise QuotaError(r.text[:160])
        if r.status_code >= 400:
            raise RuntimeError("HTTP %s: %s" % (r.status_code, r.text[:160]))

def vision_check(cfg, image_path, narration):
    """Opsional: minta Gemini menilai kecocokan gambar dengan narasi. Mengembalikan (ok, alasan)."""
    g = next((p for p in cfg.get("llm", []) if p["type"] == "gemini"), None)
    key = secret(g) if g else ""
    if not key:
        return True, "tanpa kunci, QC dilewati"
    with open(image_path, "rb") as f:
        b64 = base64.b64encode(f.read()).decode()
    q = ("Apakah gambar ini cocok sebagai ilustrasi untuk narasi berikut, tanpa teks/huruf yang terbaca acak dan tanpa kesalahan fatal? "
         "Narasi: %s\nBalas JSON: {\"cocok\": true/false, \"alasan\": \"singkat\"}" % narration[:600])
    body = {"contents": [{"parts": [{"inlineData": {"mimeType": "image/png", "data": b64}}, {"text": q}]}],
            "generationConfig": {"responseMimeType": "application/json"}}
    try:
        r = requests.post("https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent" % g.get("model", "gemini-2.5-flash"),
                          params={"key": key}, json=body, timeout=120)
        if r.status_code != 200:
            return True, "QC dilewati (HTTP %s)" % r.status_code
        from .util import parse_json_text
        d = parse_json_text("".join(x.get("text", "") for x in r.json()["candidates"][0]["content"]["parts"]))
        return bool(d.get("cocok", True)), d.get("alasan", "")
    except Exception as e:
        return True, "QC dilewati: %s" % str(e)[:80]
