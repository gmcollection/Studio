import requests
from .config import secret
from .util import log, parse_json_text

class QuotaError(Exception): pass

class LLMChain:
    def __init__(self, cfg, mock=False):
        self.provs = cfg.get("llm", [])
        self.dead = set()
        self.mock = mock

    def complete(self, prompt, system="", json_mode=False):
        last = None
        for i, p in enumerate(self.provs):
            if i in self.dead:
                continue
            try:
                return self._call(p, prompt, system, json_mode)
            except QuotaError as e:
                log.info("  [AI teks] %s kuota habis, pindah ke berikutnya", p.get("name", p["type"]))
                self.dead.add(i); last = e
            except Exception as e:
                log.info("  [AI teks] %s gagal: %s", p.get("name", p["type"]), str(e)[:160])
                last = e
        raise RuntimeError("Semua penyedia AI teks gagal/habis kuota. Terakhir: %s" % last)

    def json(self, prompt, system=""):
        last = None
        for _ in range(3):
            txt = self.complete(prompt, system, True)
            try:
                return parse_json_text(txt)
            except Exception as e:
                last = e
                prompt += "\n\nPENTING: balas HANYA JSON valid, tanpa teks lain."
        raise RuntimeError("AI tidak menghasilkan JSON valid: %s" % last)

    def _call(self, p, prompt, system, json_mode):
        t = p["type"]
        if t == "gemini":
            key = secret(p)
            if not key: raise RuntimeError("kunci Gemini kosong")
            url = "https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent" % p.get("model", "gemini-2.5-flash")
            body = {"contents": [{"role": "user", "parts": [{"text": prompt}]}],
                    "generationConfig": {"temperature": 0.7}}
            if system: body["systemInstruction"] = {"parts": [{"text": system}]}
            if json_mode: body["generationConfig"]["responseMimeType"] = "application/json"
            r = requests.post(url, params={"key": key}, json=body, timeout=180)
            self._check(r)
            d = r.json()
            return "".join(x.get("text", "") for x in d["candidates"][0]["content"]["parts"])
        if t == "openai":
            key = secret(p)
            if not key: raise RuntimeError("kunci %s kosong" % p.get("name", "openai"))
            msgs = ([{"role": "system", "content": system}] if system else []) + [{"role": "user", "content": prompt}]
            body = {"model": p["model"], "messages": msgs, "temperature": 0.7}
            if json_mode: body["response_format"] = {"type": "json_object"}
            h = {"Authorization": "Bearer " + key}
            u = p["base_url"].rstrip("/") + "/chat/completions"
            r = requests.post(u, json=body, headers=h, timeout=180)
            if r.status_code == 400 and json_mode:
                body.pop("response_format"); r = requests.post(u, json=body, headers=h, timeout=180)
            self._check(r)
            return r.json()["choices"][0]["message"]["content"]
        if t == "ollama":
            msgs = ([{"role": "system", "content": system}] if system else []) + [{"role": "user", "content": prompt}]
            body = {"model": p["model"], "messages": msgs, "stream": False}
            if json_mode: body["format"] = "json"
            r = requests.post(p.get("url", "http://localhost:11434").rstrip("/") + "/api/chat", json=body, timeout=600)
            self._check(r)
            return r.json()["message"]["content"]
        raise RuntimeError("tipe AI tidak dikenal: %s" % t)

    @staticmethod
    def _check(r):
        if r.status_code == 429 or (r.status_code == 403 and "quota" in r.text.lower()) or "RESOURCE_EXHAUSTED" in r.text:
            raise QuotaError(r.text[:200])
        if r.status_code >= 400:
            raise RuntimeError("HTTP %s: %s" % (r.status_code, r.text[:200]))
