CHATGPT_SELECTORS = [
    "#prompt-textarea",
    'div.ProseMirror[contenteditable="true"]',
    'div[contenteditable="true"][data-placeholder]',
    'textarea[data-id="root"]',
    'textarea[placeholder*="Message"]',
    'textarea[placeholder*="Pesan"]',
    "form textarea",
]

"""Otomasi lewat browser (TANPA API / kunci): ChatGPT & Gemini web, gambar Gemini, unggah YouTube Studio & TikTok Studio.
Memakai profil Chrome yang sudah login (login_web.bat). Semua alamat elemen ada di tabel SITES: bila tampilan situs berubah,
cukup ubah satu baris di sana (atau timpa lewat config.yaml -> web.sites)."""
import os, time, base64, re
from .util import log, parse_json_text
from . import vids

class LoginNeeded(Exception): pass
class AccountRestricted(LoginNeeded): pass
class WrongAccount(Exception): pass

SOSMED_KEYS = {"youtube", "instagram", "facebook", "tiktok", "akun"}     # halaman-halaman ini memakai profil 'sosmed'
DEFAULT_EMAIL = "info.kpbb2026@gmail.com"

def sosmed_email(cfg):
    return ((cfg.get("akun") or {}).get("sosmed_email") or DEFAULT_EMAIL).strip()

SITES = {
    "chatgpt": dict(url="https://chatgpt.com/",
                    # Selector berlapis: UI ChatGPT dapat berganti antara textarea dan ProseMirror.
                    # Selector generik dibatasi ke area main/form agar tidak memilih kotak pencarian.
                    box=[
                        '#prompt-textarea',
                        'textarea#prompt-textarea',
                        '[data-testid="prompt-textarea"]',
                        'main form [contenteditable="true"]',
                        'main [data-testid*="composer"] [contenteditable="true"]',
                        'main [contenteditable="true"][role="textbox"]',
                        'main div.ProseMirror[contenteditable="true"]',
                        'main textarea[placeholder*="Message" i]',
                        'main textarea[placeholder*="Ask" i]',
                        'main textarea[placeholder*="Pesan" i]',
                        'form textarea',
                    ],
                    send=['button[data-testid="send-button"]', 'button[aria-label*="Send"]', 'button[aria-label*="Kirim"]'],
                    reply='[data-message-author-role="assistant"]',
                    stop=['button[data-testid="stop-button"]', 'button[aria-label*="Stop"]', 'button[aria-label*="Berhenti"]'],
                    done=['[data-testid="copy-turn-action-button"]', 'button[aria-label*="Copy"]', 'button[aria-label*="Salin"]']),
    "gemini": dict(url="https://gemini.google.com/app",
                   box=['rich-textarea div[contenteditable="true"]', 'div[contenteditable="true"][role="textbox"]', 'div.ql-editor', 'textarea'],
                   send=['button[aria-label*="Send"]', 'button[aria-label*="Kirim"]'],
                   reply='model-response',
                   stop=['button[aria-label*="Stop"]', 'button[aria-label*="Berhenti"]'],
                   done=['button[aria-label*="Copy"]', 'button[aria-label*="Salin"]', 'copy-button'],
                   images='img'),                  # hanya gambar BARU >= 400 px yang diambil
}

# Membaca jawaban tanpa bergantung pada nama elemen Gemini: ambil teks yang muncul SESUDAH gelembung pertanyaan.
_JS_JAWABAN = r"""(awal) => {
    const rapi = t => (t || '').replace(/\s+/g, ' ').trim();
    const isian = 'textarea, rich-textarea, [contenteditable="true"]';
    let tanya = null;
    for (const e of document.body.querySelectorAll('*')) {          // urutan dokumen: yang terakhir = paling dalam & terbaru
        if (e.closest(isian + ', script, style, nav')) continue;
        if (rapi(e.textContent).startsWith(awal)) tanya = e;
    }
    if (!tanya) return '';
    for (let el = tanya; el && el !== document.body; el = el.parentElement) {
        const bagian = [];
        let mentok = false;                                          // sampai di kotak ketik = batas area percakapan
        for (let n = el.nextElementSibling; n; n = n.nextElementSibling) {
            if (n.matches(isian) || n.querySelector(isian)) { mentok = true; break; }
            if (n.matches('button, nav, footer, script, style') || /bisa melakukan kesalahan|dapat membuat kesalahan|can make mistakes/i.test(n.textContent)) continue;
            let t = n.innerText || '';
            for (const b of n.querySelectorAll('button, [role=button], mat-icon')) {
                const x = (b.innerText || '').trim(); if (x) t = t.replace(x, '');
            }
            if (t.trim()) bagian.push(t.trim());
        }
        if (bagian.length) return bagian.join('\n');
        if (mentok) return '';
    }
    return '';
}"""

BATAS_GAMBAR = re.compile(r"limit resets|create more images as soon|Batas tercapai|reached your (image |daily )?limit|mencapai batas", re.I)
TUTUP_POPUP = r"^\s*(Selesai|Done|Nanti saja|Lain kali|Not now|No thanks|Tidak, terima kasih|Tutup|Close)\s*$"

class Web:
    def __init__(self, cfg, headless=False):
        self.cfg = cfg
        w = cfg.get("web") or {}
        self.sites = {k: dict(v, **((w.get("sites") or {}).get(k) or {})) for k, v in SITES.items()}
        gu = vids.saved_gemini_url(cfg)                     # akun Gemini yang dipilih lewat login_gemini.bat
        if gu and not ((w.get("sites") or {}).get("gemini") or {}).get("url"):
            self.sites["gemini"]["url"] = gu
        self.pause = float(w.get("pause", 0.4))
        self.image_delay = float(w.get("image_delay", 6))
        self._p = vids._pw()().start()
        self.headless = headless
        self._ctx = {}                  # role -> context, dibuka saat pertama dipakai
        self.pages = {}
        self._acc_ok = False
        self.debug_dir = os.path.join(cfg.get("projects_dir", "projects"), "_debug"); os.makedirs(self.debug_dir, exist_ok=True)

    def context(self, role):
        if role not in self._ctx:
            self._ctx[role] = vids.open_context(self._p, self.cfg, self.headless, role=role)
        return self._ctx[role]

    @property
    def ctx(self): return self.context("ai")

    def close(self):
        for c in list(self._ctx.values()):
            try: vids.close_context(c, self.cfg)
            except Exception: pass
        try: self._p.stop()
        except Exception: pass

    def page(self, key):
        pg = self.pages.get(key)
        if pg is None or pg.is_closed():
            pg = self.context("sosmed" if key in SOSMED_KEYS else "ai").new_page(); self.pages[key] = pg
        return pg

    def vids_page(self):
        """Halaman Google Vids yang sudah login memakai profil Chromium 'ai' (otomatis, tanpa login terpisah)."""
        pg = self.pages.get("vids")
        if pg is None or pg.is_closed():
            pg = vids.ensure(self.ctx, self.cfg, wait=120)
            if pg is None:
                raise LoginNeeded("Google Vids belum login di profil Chromium 'ai'. Jalankan login_ai.bat (sekali), lalu ulangi perintah yang sama.")
            self.pages["vids"] = pg
        return pg

    def verify_account(self):
        """Pastikan profil media sosial memang login sebagai akun Google yang benar (info.kpbb2026@gmail.com) sebelum mengunggah."""
        if self._acc_ok or not (self.cfg.get("akun") or {}).get("verify_google", True): return True
        email = sosmed_email(self.cfg); pg = self.page("akun")
        pg.goto("https://myaccount.google.com/personal-info", wait_until="domcontentloaded"); time.sleep(4)
        if "accounts.google.com" in pg.url:
            raise LoginNeeded("Profil media sosial belum login Google. Jalankan login_sosmed.bat (login sebagai %s)." % email)
        if email.lower() not in pg.content().lower():
            self.snap(pg, "akun")
            raise WrongAccount("Profil media sosial BUKAN akun %s, jadi unggahan dihentikan agar tidak salah akun. "
                               "Jalankan login_sosmed.bat dan login hanya dengan akun itu (keluar dari akun lain di jendela itu)." % email)
        self._acc_ok = True
        log.info("  akun media sosial terverifikasi: %s", email)
        return True

    def click_any(self, pg, names, timeout=20, role="button"):
        """Klik tombol/teks berdasarkan nama (Inggris/Indonesia). names: daftar regex string."""
        end = time.time() + timeout
        pat = re.compile(r"^\s*(%s)\s*$" % "|".join(names), re.I)
        while time.time() < end:
            for loc in (pg.get_by_role(role, name=pat), pg.get_by_text(pat)):
                try:
                    l = loc.last
                    if l.count() and l.is_visible() and l.is_enabled():
                        l.click(); return True
                except Exception: pass
            time.sleep(0.5)
        return False

    def has_any(self, pg, names):
        pat = re.compile(r"^\s*(%s)\s*$" % "|".join(names), re.I)
        for loc in (pg.get_by_role("button", name=pat), pg.get_by_text(pat)):
            try:
                if loc.count() and loc.last.is_visible(): return True
            except Exception: pass
        return False

    def snap(self, pg, name):
        path = os.path.join(self.debug_dir, "%s_%d.png" % (name, int(time.time())))
        try: pg.screenshot(path=path); return path
        except Exception: return ""

    def guard(self, pg):
        u = pg.url
        if "myaccount.google.com/restrictions" in u:
            raise AccountRestricted("Akun Google yang dipakai Gemini DIBATASI oleh Google (halaman 'Tinjau pembatasan layanan'). Jalankan login_gemini.bat untuk memakai akun Google lain, lalu ulangi perintah yang sama.")
        if "instagram.com/accounts/login" in u or "facebook.com/login" in u or "facebook.com/checkpoint" in u:
            raise LoginNeeded("Instagram/Facebook belum login di profil media sosial. Jalankan login_sosmed.bat lalu ulangi perintah yang sama.")
        if "auth.openai.com" in u or "chatgpt.com/auth" in u or "chatgpt.com/login" in u:
            raise LoginNeeded("ChatGPT belum login atau sesi berakhir. Login ChatGPT secara manual pada profil Chromium yang dipakai STUDIO, lalu pilih 2 (Lanjutkan).")
        if "accounts.google.com" in u or "/auth/login" in u or "tiktok.com/login" in u:
            raise LoginNeeded("Sesi login habis. Jalankan login_ai.bat (untuk Gemini) atau login_sosmed.bat (untuk YouTube/Instagram/Facebook), lalu ulangi perintah yang sama (tahap selesai dilewati).")

    def first(self, pg, sels, timeout=20):
        """Pilih elemen pertama yang terlihat dan dapat dipakai; jangan tertipu elemen tersembunyi."""
        end = time.time() + timeout
        terakhir = ""
        while time.time() < end:
            for s in sels:
                try:
                    matches = pg.locator(s)
                    total = min(matches.count(), 8)
                    for i in range(total):
                        loc = matches.nth(i)
                        if loc.is_visible() and loc.is_enabled():
                            return loc
                except Exception as e:
                    terakhir = str(e)[:100]
            time.sleep(0.4)
        # Beri diagnosis yang lebih berguna daripada hanya selector pertama.
        try:
            status = pg.locator("body").inner_text(timeout=2000)[:260].replace("\\n", " ")
        except Exception:
            status = ""
        if "accounts.google.com" in pg.url or "auth" in pg.url.lower():
            sebab = "Halaman login/verifikasi terbuka; jalankan login_ai.bat dan pastikan akun ChatGPT sudah login."
        elif "chatgpt.com" in pg.url and any(x in status.lower() for x in ("verify", "captcha", "verifikasi", "checking your browser")):
            sebab = "Halaman pemeriksaan keamanan menghalangi kotak prompt; selesaikan pemeriksaan di browser."
        else:
            sebab = "UI ChatGPT berubah atau kotak prompt belum termuat."
        raise RuntimeError("Kotak prompt tidak ditemukan/aktif. %s URL=%s; teks halaman=%r; detail=%s" %
                           (sebab, pg.url, status, terakhir))

    def visible(self, pg, sels):
        for s in sels:
            try:
                loc = pg.locator(s).first
                if loc.count() and loc.is_visible(): return True
            except Exception: pass
        return False

    def _tutup_popup(self, pg):
        """Tutup jendela promo yang menghalangi kotak ketik (tidak pernah menekan Setuju/Hubungkan/Mulai)."""
        try:
            d = pg.locator("[role=dialog]").last
            if d.count() and d.is_visible():
                d.get_by_role("button", name=re.compile(TUTUP_POPUP, re.I)).first.click(timeout=3000); time.sleep(1)
        except Exception: pass

    def _jawaban(self, pg, c, prompt):
        """Teks jawaban terbaru. Cara 1: elemen yang dikenal. Cara 2: apa pun yang muncul sesudah pertanyaan."""
        try:
            l = pg.locator(c["reply"])
            if l.count():
                t = l.last.inner_text()
                if t.strip(): return t
        except Exception: pass
        try: return pg.evaluate(_JS_JAWABAN, " ".join(prompt.split())[:60]) or ""
        except Exception: return ""

    def _send(self, pg, c, text):
        self._tutup_popup(pg)
        box = self.first(pg, c["box"], 35)
        try:
            box.click(timeout=10000)
            box.fill(text, timeout=15000)       # mendukung textarea dan contenteditable di Playwright
        except Exception as e:
            self.snap(pg, "kotak_prompt")
            try:
                box.click(force=True, timeout=5000)
                pg.keyboard.press("Control+A")
                pg.keyboard.insert_text(text)
            except Exception as e2:
                raise RuntimeError("Kotak prompt ditemukan tetapi tidak bisa diisi: %s / %s" % (e, e2))
        time.sleep(self.pause)
        # Tombol kirim lebih andal daripada Enter (Enter dapat membuat baris baru).
        tombol = c.get("send") or []
        for sel in tombol:
            try:
                loc = pg.locator(sel).last
                if loc.count() and loc.is_visible() and loc.is_enabled():
                    loc.click(timeout=5000)
                    return
            except Exception:
                pass
        pg.keyboard.press("Enter")

    def _count(self, pg, sels):
        n = 0
        for s in sels or []:
            try: n = max(n, pg.locator(s).count())
            except Exception: pass
        return n

    def _clean(self, txt):
        from .planner import clean_script                      # buang 'Gemini berkata', saran 'Langkah lanjutan', tooltip
        return clean_script(txt)

    def _wait_reply(self, pg, c, n0, timeout, prompt):
        end = time.time() + timeout
        t0 = time.time()
        last, same, beat = "", 0, time.time()
        while time.time() < end:
            time.sleep(1.5)
            txt = self._clean(self._jawaban(pg, c, prompt))
            busy = self.visible(pg, c["stop"])
            if not txt:
                if time.time() - t0 > 12 and self.visible(pg, c["send"]):
                    try: self.first(pg, c["send"], 2).click()
                    except Exception: pass
                if not busy and time.time() - t0 > min(timeout, 120):
                    raise RuntimeError("Tidak ada jawaban terbaca dari %s dalam 2 menit (lihat tangkapan layar)" % c["url"])
                continue
            if txt != last: last, same = txt, 0
            else: same += 1
            if "HANYA JSON" in prompt and same < 20:                 # jangan ambil JSON yang masih setengah ditulis
                try: parse_json_text(txt)
                except ValueError: continue
            if same >= 2 and self._count(pg, c.get("done")) > 0 and not busy: return txt      # tombol Salin muncul = selesai
            if same >= 4 and not busy: return txt                                             # teks diam
            if same >= 20:
                log.info("  jawaban tidak berubah 30 detik, dianggap selesai (%d karakter)", len(txt)); return txt
            if time.time() - beat > 30:
                beat = time.time(); log.info("  menunggu jawaban... %d karakter%s", len(txt), " (sedang menulis)" if busy else "")
        raise RuntimeError("Jawaban tidak selesai tepat waktu")

    def chat(self, site, prompt, timeout=420):
        c = self.sites[site]; pg = self.page(site)
        err = None
        for attempt in range(3):
            try:
                pg.goto(c["url"], wait_until="domcontentloaded"); time.sleep(2); self.guard(pg)
                n0 = pg.locator(c["reply"]).count()
                self._send(pg, c, prompt)
                return self._wait_reply(pg, c, n0, timeout, prompt)
            except LoginNeeded: raise
            except Exception as e:
                err = e; log.info("  [%s] percobaan %d gagal: %s", site, attempt + 1, str(e)[:150]); self.snap(pg, site); time.sleep(4)
        raise RuntimeError("Chat %s gagal 3x (%s). Tangkapan layar ada di %s" % (site, err, self.debug_dir))

    # ---------------- gambar (Gemini web)
    def _imgs(self, pg, sel):
        return pg.evaluate("""(sel) => Array.from(document.querySelectorAll(sel)).filter(i => i.naturalWidth >= 400).map(i => i.src)""", sel)

    def _fetch(self, pg, src, sel=None):
        """Ambil byte gambar. Urutan: (1) permintaan lewat konteks browser (memakai cookie login, tanpa batas CORS),
        (2) fetch di dalam halaman (untuk blob:/data:), (3) tangkapan layar elemen gambar."""
        if src.startswith("http"):
            cands = [src]
            if "googleusercontent.com" in src:
                big = re.sub(r"=[sw]\d+[^/]*$", "=s0", src)           # minta ukuran asli
                if big != src: cands.insert(0, big)
            for u in cands:
                try:
                    r = pg.context.request.get(u, timeout=60000, headers={"Referer": "https://gemini.google.com/"})
                    if r.ok:
                        b = r.body()
                        if len(b) > 5000: return b
                except Exception as e:
                    log.info("  ambil gambar lewat konteks gagal: %s", str(e)[:100])
        try:
            b64 = pg.evaluate("""async (src) => { const r = await fetch(src, {credentials: 'include'}); const u = new Uint8Array(await r.arrayBuffer());
                let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); }""", src)
            return base64.b64decode(b64)
        except Exception as e:
            log.info("  fetch di halaman gagal: %s", str(e)[:100])
        if sel:
            try:
                els = pg.locator(sel)
                for k in range(els.count() - 1, -1, -1):
                    if els.nth(k).get_attribute("src") == src:
                        return els.nth(k).screenshot(type="png")
            except Exception as e:
                log.info("  tangkapan elemen gagal: %s", str(e)[:100])
        if sel:                                                       # cadangan terakhir: tombol Download milik Gemini
            try:
                pg.locator(sel).last.hover(timeout=5000)
                tombol = pg.locator("button[aria-label*='Download' i], button[aria-label*='Unduh' i], [role=button][aria-label*='Download' i]").last
                with pg.expect_download(timeout=30000) as dl: tombol.click(timeout=5000)
                with open(dl.value.path(), "rb") as f: return f.read()
            except Exception as e:
                log.info("  tombol unduh Gemini gagal: %s", str(e)[:100])
        return None

    def _batas(self, pg):
        try:
            if BATAS_GAMBAR.search(pg.inner_text("body", timeout=5000)):
                self.gambar_habis = True
                log.info("  kuota gambar Gemini habis: sisa klip memakai foto bebas hak cipta")
                return True
        except Exception: pass
        return False

    def gemini_image(self, prompt, timeout=240):
        c = self.sites["gemini"]; pg = self.page("gemini")
        pg.goto(c["url"], wait_until="domcontentloaded"); time.sleep(2); self.guard(pg)
        if self._batas(pg): return None
        before = set(self._imgs(pg, c["images"]))
        self._send(pg, c, "Buatkan gambar (format lanskap 16:9): " + prompt)
        end = time.time() + timeout
        while time.time() < end:
            time.sleep(3)
            new = [s for s in self._imgs(pg, c["images"]) if s not in before]
            if new:
                time.sleep(2)
                return self._fetch(pg, new[-1], c["images"])
            if self._batas(pg): return None
        self.snap(pg, "gemini_gambar"); return None

class WebLLM:
    """Antarmuka sama dengan LLMChain (complete/json) tetapi lewat halaman web, tanpa API."""
    def __init__(self, web, cfg):
        self.web = web; self.site = (cfg.get("web") or {}).get("chat", "chatgpt")
        self.cadangan = bool((cfg.get("web") or {}).get("chat_cadangan_gemini", False))
    def complete(self, prompt, system="", json_mode=False):
        full = (system + "\n\n" + prompt) if system else prompt
        try:
            return self.web.chat(self.site, full)
        except LoginNeeded: raise
        except RuntimeError as e:
            if self.site == "gemini" or not self.cadangan:
                raise RuntimeError("%s Buka menu 3, pastikan %s sudah login dan bisa membalas, lalu pilih 2 (Lanjutkan)." % (e, self.site))
            log.info("  %s tidak menjawab (%s). Memakai Gemini web sebagai cadangan.", self.site, str(e)[:100])
            return self.web.chat("gemini", full)
    def json(self, prompt, system=""):
        last = None
        for _ in range(3):
            txt = self.complete(prompt + "\n\nBalas HANYA JSON valid.", system, True)
            try: return parse_json_text(txt)
            except Exception as e:
                last = e
                with open(os.path.join(getattr(self.web, "debug_dir", "."), "jawaban_%d.txt" % int(time.time())), "w", encoding="utf-8") as f: f.write(txt)
                prompt += "\n\nPENTING: balas HANYA JSON valid, tanpa teks lain."
        raise RuntimeError("Jawaban bukan JSON valid: %s" % last)

class WebImageChain:
    def __init__(self, web, cfg): self.web = web
    def generate(self, prompt, seed=0):
        if getattr(self.web, "gambar_habis", False): return None
        time.sleep(self.web.image_delay)
        for _ in range(2):
            try:
                d = self.web.gemini_image(prompt)
                if d: return d
                if getattr(self.web, "gambar_habis", False): break
            except LoginNeeded: raise
            except Exception as e: log.info("  gambar Gemini web gagal: %s", str(e)[:150])
        return None

# ---------------- unggah (dibuat bertahap & aman: default privat / berhenti sebelum kirim)
def _manual(msg):
    print("\n>>> %s\n    Selesaikan langkah itu sendiri di jendela Chrome, lalu tekan ENTER di sini." % msg)
    input()

def upload_youtube(web, video, meta, kirim=False):
    y = meta["youtube"]; web.verify_account(); pg = web.page("youtube")
    pg.goto("https://studio.youtube.com/", wait_until="domcontentloaded"); time.sleep(4); web.guard(pg)
    try:
        web.first(pg, ['#create-icon', 'ytcp-button#create-icon', 'button[aria-label*="Create"]', 'button[aria-label*="Buat"]']).click()
        web.first(pg, ['#text-item-0', 'tp-yt-paper-item:has-text("Upload")', 'tp-yt-paper-item:has-text("Unggah")']).click()
        time.sleep(2)
        pg.locator('input[type="file"]').first.set_input_files(os.path.abspath(video))
        t = web.first(pg, ['#title-textarea #textbox', 'ytcp-social-suggestions-textbox#title-textarea [contenteditable]'], 60)
        t.click(); pg.keyboard.press("Control+A"); t.fill(y["judul"][0][:100])
        d = web.first(pg, ['#description-textarea #textbox', 'ytcp-social-suggestions-textbox#description-textarea [contenteditable]'])
        d.click(); pg.keyboard.press("Control+A"); d.fill(y["deskripsi"])
        web.first(pg, ['tp-yt-paper-radio-button[name="VIDEO_MADE_FOR_KIDS_NOT_MADE_FOR_KIDS"]']).click()
        for _ in range(3):
            web.first(pg, ['#next-button']).click(); time.sleep(1.5)
        web.first(pg, ['tp-yt-paper-radio-button[name="%s"]' % ("PUBLIC" if kirim else "PRIVATE")]).click()
        print("YouTube: menunggu unggahan selesai...")
        end = time.time() + 3600
        while time.time() < end:
            done = pg.locator('#done-button').first
            if done.count() and done.get_attribute("aria-disabled") in (None, "false"): break
            time.sleep(5)
        if kirim: pg.locator('#done-button').first.click(); time.sleep(3)
        else: _manual("YouTube siap (visibilitas PRIVAT). Periksa lalu klik Simpan/Selesai sendiri; atur label konten AI bila diminta.")
        return True
    except LoginNeeded: raise
    except Exception as e:
        web.snap(pg, "youtube"); _manual("Langkah YouTube otomatis macet (%s)." % str(e)[:120]); return False

def upload_tiktok(web, part_file, caption, kirim=False):
    pg = web.page("tiktok")
    pg.goto("https://www.tiktok.com/tiktokstudio/upload", wait_until="domcontentloaded"); time.sleep(4); web.guard(pg)
    try:
        pg.locator('input[type="file"]').first.set_input_files(os.path.abspath(part_file))
        box = web.first(pg, ['div[contenteditable="true"]'], 90)
        box.click(); pg.keyboard.press("Control+A"); pg.keyboard.press("Delete")
        pg.keyboard.type(caption + " ", delay=15)
        btn = ['button:has-text("Post")', 'button:has-text("Posting")', 'button:has-text("Kirim")', 'button[data-e2e="post_video_button"]']
        end = time.time() + 900
        while time.time() < end:
            b = web.first(pg, btn, 30)
            if b.is_enabled(): break
            time.sleep(3)
        if kirim:
            b.click(); time.sleep(6)
        else:
            _manual("TikTok siap (%s). Aktifkan label 'konten AI' bila perlu, lalu klik Posting sendiri." % os.path.basename(part_file))
        return True
    except LoginNeeded: raise
    except Exception as e:
        web.snap(pg, "tiktok"); _manual("Langkah TikTok otomatis macet (%s)." % str(e)[:120]); return False

def upload_instagram(web, part_file, caption, kirim=False):
    """Instagram Reels lewat web (desktop). Berhenti sebelum 'Bagikan' kecuali kirim=True."""
    web.verify_account()
    pg = web.page("instagram")
    pg.goto("https://www.instagram.com/", wait_until="domcontentloaded"); time.sleep(5); web.guard(pg)
    try:
        for sel in ('svg[aria-label="New post"]', 'svg[aria-label="Postingan baru"]', 'svg[aria-label="Buat"]', 'svg[aria-label="Create"]'):
            l = pg.locator(sel).first
            if l.count() and l.is_visible(): l.click(); break
        else:
            if not web.click_any(pg, ["Create", "Buat", "New post", "Postingan baru"], 10, "link"):
                raise RuntimeError("tombol Buat/Postingan baru tidak ditemukan")
        time.sleep(1.5)
        web.click_any(pg, ["Post", "Postingan", "Posting"], 6, "link") or web.click_any(pg, ["Post", "Postingan", "Posting"], 3)
        time.sleep(1.5)
        pg.locator('input[type="file"]').first.set_input_files(os.path.abspath(part_file))
        time.sleep(4)
        web.click_any(pg, ["OK", "Ok"], 6)                                   # pemberitahuan 'video dibagikan sebagai Reels'
        for _ in range(2):                                                   # pangkas -> edit
            if not web.click_any(pg, ["Next", "Berikutnya", "Lanjut", "Selanjutnya"], 40): raise RuntimeError("tombol Berikutnya tidak muncul")
            time.sleep(2)
        box = web.first(pg, ['div[aria-label*="caption" i][contenteditable="true"]', 'div[aria-label*="keterangan" i][contenteditable="true"]',
                             'div[role="dialog"] div[contenteditable="true"]'], 30)
        box.click(); pg.keyboard.type(caption[:2100], delay=8)
        if kirim:
            if not web.click_any(pg, ["Share", "Bagikan"], 20): raise RuntimeError("tombol Bagikan tidak ditemukan")
            end = time.time() + 600
            while time.time() < end:
                if pg.get_by_text(re.compile(r"(has been shared|telah dibagikan|sedang dibagikan|shared)", re.I)).count(): break
                time.sleep(3)
            time.sleep(3)
        else:
            _manual("Instagram siap (%s). Periksa lalu klik Bagikan sendiri." % os.path.basename(part_file))
        return True
    except (LoginNeeded, WrongAccount): raise
    except Exception as e:
        web.snap(pg, "instagram"); _manual("Langkah Instagram otomatis macet (%s)." % str(e)[:120]); return False

def upload_facebook(web, part_file, caption, kirim=False):
    """Facebook Reels lewat web. Berhenti sebelum 'Publikasikan' kecuali kirim=True."""
    web.verify_account()
    pg = web.page("facebook")
    pg.goto("https://www.facebook.com/reel/create", wait_until="domcontentloaded"); time.sleep(6); web.guard(pg)
    try:
        pg.locator('input[type="file"]').first.set_input_files(os.path.abspath(part_file))
        time.sleep(5)
        PUB = ["Publish", "Publikasikan", "Posting", "Bagikan", "Share now", "Bagikan sekarang"]
        for i in range(4):                                                   # lewati layar 'Berikutnya' sampai ada kolom deskripsi/Publikasikan
            if web.has_any(pg, PUB) and pg.locator('div[role="textbox"][contenteditable="true"]').count(): break
            if not web.click_any(pg, ["Next", "Berikutnya", "Lanjut", "Selanjutnya"], 25) and i >= 1: break
            time.sleep(2)
        box = web.first(pg, ['div[role="textbox"][contenteditable="true"]', 'div[contenteditable="true"]'], 40)
        box.click(); pg.keyboard.type(caption[:2000], delay=8)
        if kirim:
            if not web.click_any(pg, PUB, 20): raise RuntimeError("tombol Publikasikan tidak ditemukan")
            time.sleep(15)
        else:
            _manual("Facebook siap (%s). Periksa lalu klik Publikasikan sendiri." % os.path.basename(part_file))
        return True
    except (LoginNeeded, WrongAccount): raise
    except Exception as e:
        web.snap(pg, "facebook"); _manual("Langkah Facebook otomatis macet (%s)." % str(e)[:120]); return False

def login_all(cfg, role="semua"):
    if role == "semua":
        login_all(cfg, "ai"); login_all(cfg, "sosmed"); return
    email = sosmed_email(cfg)
    c = vids._cfg(cfg)
    with vids._pw()() as p:
        ctx = vids.open_context(p, cfg, role=role)
        if role == "ai":
            urls = [vids.saved_gemini_url(cfg) or "https://gemini.google.com/app", vids.vids_url(cfg), "https://chatgpt.com/"]
            note = "Profil AI: login Gemini dengan akun Google MANA SAJA yang Anda punya (ChatGPT opsional). Google Vids ikut terbuka dengan login yang sama."
        else:
            urls = ["https://accounts.google.com/ServiceLogin?Email=%s&continue=https://studio.youtube.com/" % email,
                    "https://www.instagram.com/", "https://www.facebook.com/", "https://www.tiktok.com/tiktokstudio/upload"]
            note = "Profil media sosial: login HANYA dengan akun %s (YouTube lewat Google; Instagram dan Facebook dengan akun yang sama/milik kanal itu)." % email
        for i, u in enumerate(urls):
            pg = ctx.pages[0] if (i == 0 and ctx.pages) else ctx.new_page()
            try: pg.goto(u)
            except Exception: pass
        print("\n" + note)
        print("Sandi diketik langsung di browser; program ini tidak melihatnya.")
        input("Kalau semua tab sudah login, tekan ENTER di sini untuk menyimpan... ")
        if role == "sosmed":
            try:
                pg = ctx.new_page(); pg.goto("https://myaccount.google.com/personal-info", wait_until="domcontentloaded"); time.sleep(4)
                print("Pemeriksaan akun Google:", "OK, %s" % email if email.lower() in pg.content().lower() else "PERINGATAN: %s tidak terdeteksi di profil ini" % email)
            except Exception: pass
        if role == "ai":
            ok = vids.ensure(ctx, cfg, wait=30) is not None
            print("Google Vids:", "OK, masuk otomatis dari login ini" if ok else "BELUM masuk (login Google di tab Vids lalu jalankan lagi login_vids.bat)")
        vids.close_context(ctx, cfg)
        print("Login tersimpan permanen di:", vids.base_dir(cfg), "\nSelanjutnya tidak perlu login lagi (kecuali situs memintanya).")

# ---------------- uji mandiri: tunjukkan langkah mana yang gagal di situs mana
_DUMP_JS = """() => {
  const vis = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const b = Array.from(document.querySelectorAll('button,[role=button]')).filter(vis).slice(0, 60).map(e => ({tag: e.tagName, aria: e.getAttribute('aria-label') || '', testid: e.getAttribute('data-testid') || '', teks: (e.innerText || '').trim().slice(0, 30)}));
  const c = Array.from(document.querySelectorAll('[contenteditable=true],textarea,input[type=file]')).map(e => ({tag: e.tagName, role: e.getAttribute('role') || '', id: e.id || '', kelas: String(e.className || '').slice(0, 60), terlihat: vis(e)}));
  return {url: location.href, tombol: b, isian: c};
}"""

def _dump_ui(pg, c=None):
    out = []
    try:
        d = pg.evaluate(_DUMP_JS)
        out.append("  URL: %s" % d["url"])
        if c:
            for k in ("box", "send", "stop", "done"):
                for s in c.get(k, []):
                    try: out.append("  selektor %s %-48s -> %d elemen" % (k, s, pg.locator(s).count()))
                    except Exception: pass
            try: out.append("  selektor reply %-45s -> %d elemen" % (c["reply"], pg.locator(c["reply"]).count()))
            except Exception: pass
        out.append("  isian: " + "; ".join("%s role=%s id=%s vis=%s" % (x["tag"], x["role"], x["id"], x["terlihat"]) for x in d["isian"][:12]))
        out.append("  tombol terlihat: " + " | ".join(("%s/%s/%s" % (x["aria"], x["testid"], x["teks"])).strip("/") for x in d["tombol"][:40]))
    except Exception as e:
        out.append("  (gagal membaca isi halaman: %s)" % str(e)[:100])
    return "\n".join(out)

def selftest(cfg, W=None):
    import zipfile
    own = W is None
    W = W or Web(cfg)
    rows, files = [], []
    def step(name, fn, site=None):
        t0 = time.time()
        try:
            r = fn(); rows.append("[OK]    %-34s %s (%.0f dtk)" % (name, str(r)[:140], time.time() - t0))
        except LoginNeeded as e:
            rows.append("[LOGIN] %-34s %s" % (name, e))
        except Exception as e:
            rows.append("[GAGAL] %-34s %s" % (name, str(e)[:260]))
            pg = W.pages.get(site) if site else None
            if pg is not None:
                f = W.snap(pg, "tes_" + name.split()[0].lower())
                if f: files.append(f)
                rows.append(_dump_ui(pg, W.sites.get(site)))
    def chat_ok(site):
        r = W.chat(site, "Balas hanya dengan satu kata: OK", timeout=120)
        if "ok" not in r.lower(): raise RuntimeError("jawaban tak terduga: %r" % r[:80])
        return "jawaban=%r" % r[:30]
    def img():
        d = W.gemini_image("sebuah apel merah di atas meja kayu, ilustrasi sederhana", timeout=180)
        if not d or len(d) < 5000: raise RuntimeError("tidak ada gambar yang terambil dari Gemini")
        f = os.path.join(W.debug_dir, "tes_gambar.png"); open(f, "wb").write(d); files.append(f)
        return "%d byte" % len(d)
    def yt():
        pg = W.page("youtube"); pg.goto("https://studio.youtube.com/", wait_until="domcontentloaded"); time.sleep(4); W.guard(pg)
        W.first(pg, ['#create-icon', 'ytcp-button#create-icon', 'button[aria-label*="Create"]', 'button[aria-label*="Buat"]'], 20); return "tombol Buat ditemukan"
    def tt():
        pg = W.page("tiktok"); pg.goto("https://www.tiktok.com/tiktokstudio/upload", wait_until="domcontentloaded"); time.sleep(5); W.guard(pg)
        end = time.time() + 20
        while time.time() < end and pg.locator('input[type="file"]').count() == 0: time.sleep(1)
        if pg.locator('input[type="file"]').count() == 0: raise RuntimeError("kolom unggah file tidak ada")
        return "kolom unggah ditemukan"
    def ig():
        pg = W.page("instagram"); pg.goto("https://www.instagram.com/", wait_until="domcontentloaded"); time.sleep(5); W.guard(pg)
        for sel in ('svg[aria-label="New post"]', 'svg[aria-label="Postingan baru"]', 'svg[aria-label="Buat"]', 'svg[aria-label="Create"]'):
            if pg.locator(sel).count(): return "tombol Buat ditemukan"
        raise RuntimeError("tombol Postingan baru tidak ditemukan (belum login?)")
    def fb():
        pg = W.page("facebook"); pg.goto("https://www.facebook.com/reel/create", wait_until="domcontentloaded"); time.sleep(6); W.guard(pg)
        end = time.time() + 20
        while time.time() < end and pg.locator('input[type="file"]').count() == 0: time.sleep(1)
        if pg.locator('input[type="file"]').count() == 0: raise RuntimeError("kolom unggah file tidak ada")
        return "kolom unggah ditemukan"
    try:
        step("1 Gemini: kirim & baca jawaban", lambda: chat_ok("gemini"), "gemini")
        step("2 Gemini: buat & ambil gambar", img, "gemini")
        step("3 Akun media sosial = %s" % sosmed_email(cfg), lambda: (W.verify_account(), "akun cocok")[1], "akun")
        step("4 YouTube Studio: tombol Buat", yt, "youtube")
        step("5 Instagram: tombol Buat", ig, "instagram")
        step("6 Facebook: kolom unggah Reels", fb, "facebook")
        if (cfg.get("web") or {}).get("chat") == "chatgpt":
            step("7 ChatGPT: kirim & baca jawaban", lambda: chat_ok("chatgpt"), "chatgpt")
        if (cfg.get("web") or {}).get("tiktok"):
            step("8 TikTok Studio: kolom unggah", tt, "tiktok")
    finally:
        if own: W.close()
    laporan = os.path.join(W.debug_dir, "laporan_tes.txt")
    with open(laporan, "w", encoding="utf-8") as f: f.write("\n".join(rows) + "\n")
    z = os.path.join(W.debug_dir, "laporan_tes.zip")
    with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.write(laporan, "laporan_tes.txt")
        for x in files:
            if os.path.exists(x): zf.write(x, os.path.basename(x))
    print("\n".join(rows)); print("\nLaporan lengkap: %s\nBerkas untuk dikirim: %s" % (laporan, z))
    return rows


def gemini_account(cfg):
    """Pilih akun Google lain khusus untuk Gemini (akun lain di profil yang sama tidak terganggu)."""
    import re
    from urllib.parse import urlsplit
    with vids._pw()() as p:
        ctx = vids.open_context(p, cfg)
        pg = ctx.new_page()
        pg.goto("https://accounts.google.com/AddSession?continue=https%3A%2F%2Fgemini.google.com%2Fapp")
        print("\nDi jendela Chrome: login dengan akun Google LAIN (bukan yang dibatasi).")
        print("Setelah halaman Gemini terbuka dan Anda bisa mengetik, pastikan akun yang aktif adalah akun baru")
        print("(klik foto profil di kanan atas untuk memilih akun baru bila perlu).")
        for _ in range(4):
            input("Kalau Gemini sudah terbuka dengan akun baru, tekan ENTER di sini... ")
            u = pg.url
            if "myaccount.google.com/restrictions" in u:
                print("Halaman ini masih menunjukkan pembatasan: pilih akun lain lewat foto profil, lalu ENTER lagi."); continue
            m = re.match(r"https://gemini\.google\.com/((?:u/\d+/)?app)", u)
            if m:
                keep = "https://gemini.google.com/" + m.group(1)
                os.makedirs(vids.base_dir(cfg), exist_ok=True)
                open(vids.gemini_url_file(cfg), "w", encoding="utf-8").write(keep)
                print("Tersimpan. Gemini akan memakai: %s\n(login tetap permanen; tidak perlu diulang)" % keep)
                break
            print("Alamat halaman bukan Gemini (%s). Buka gemini.google.com di tab ini, lalu ENTER lagi." % urlsplit(u).netloc)
        else:
            print("Belum tersimpan. Jalankan login_gemini.bat lagi.")
        vids.close_context(ctx, cfg)
