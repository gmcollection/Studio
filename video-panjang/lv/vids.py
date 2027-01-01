"""Profil browser permanen: login SEKALI (manual), riwayat login dipakai ulang selamanya, tidak terikat folder program."""
import os, sys, time, json, shutil, re
from .util import log

VIDS_URL = "https://docs.google.com/videos/u/0/"

def _cfg(cfg):
    v = dict(profile_dir="", browser="chromium", url=VIDS_URL)
    v.update(cfg.get("vids") or {})
    return v

def _pw():
    try:
        from playwright.sync_api import sync_playwright
        return sync_playwright
    except ImportError:
        raise SystemExit("Playwright belum terpasang. Jalankan: python -m pip install playwright  (cukup sekali; memakai Google Chrome yang sudah ada)")

def base_dir(cfg):
    """Lokasi tetap di komputer (bukan di folder program), jadi ekstrak ulang/pindah folder tidak menghapus login."""
    d = (_cfg(cfg).get("profile_dir") or "").strip()
    if d in ("", "vids_profile"):                       # kosong / nilai lama -> lokasi tetap
        root = os.environ.get("LOCALAPPDATA") or os.path.join(os.path.expanduser("~"), ".local", "share")
        d = os.path.join(root, "LongVideoFactory")
    return os.path.abspath(os.path.expanduser(d))

def profile_path(cfg, browser=None, role="ai"):
    """role 'ai' = profil untuk Gemini/ChatGPT (akun Google mana saja); role 'sosmed' = profil khusus akun media sosial."""
    return os.path.join(base_dir(cfg), "profil_" + (browser or _cfg(cfg)["browser"]) + ("" if role == "ai" else "_" + role))

def _cookie_file(cfg, role="ai"):
    return os.path.join(base_dir(cfg), "sesi_cookie.json" if role == "ai" else "sesi_cookie_%s.json" % role)

def gemini_url_file(cfg):
    return os.path.join(base_dir(cfg), "gemini_url.txt")

def saved_gemini_url(cfg):
    try:
        u = open(gemini_url_file(cfg), encoding="utf-8").read().strip()
        return u if u.startswith("https://gemini.google.com/") else ""
    except Exception:
        return ""

def _migrate(cfg):
    """Pindahkan profil lama (folder vids_profile di sebelah program) ke lokasi tetap, sekali saja."""
    new = profile_path(cfg)
    if os.path.exists(new): return
    for old in (os.path.abspath("vids_profile"), os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "vids_profile")):
        if os.path.isdir(old):
            try:
                os.makedirs(os.path.dirname(new), exist_ok=True)
                shutil.copytree(old, new, ignore=shutil.ignore_patterns("Singleton*", "lockfile", "*.lock"))
                print("Profil login lama dipindahkan ke:", new)
                return
            except Exception as e:
                log.info("  gagal memindahkan profil lama: %s", str(e)[:100])

def _restore_cookies(ctx, cfg, role="ai"):
    f = _cookie_file(cfg, role)
    if not os.path.exists(f): return
    try:
        cookies = json.load(open(f, encoding="utf-8"))
        if cookies: ctx.add_cookies(cookies)
    except Exception as e:
        log.info("  cookie sesi tidak bisa dipulihkan: %s", str(e)[:100])

def save_session(ctx, cfg):
    """Simpan juga cookie 'sesi' yang biasanya hilang saat browser ditutup (penyebab login diminta ulang)."""
    try:
        cookies = ctx.storage_state().get("cookies", [])
        if not cookies: return
        os.makedirs(base_dir(cfg), exist_ok=True)
        role = getattr(ctx, "_lvf_role", "ai")
        tmp = _cookie_file(cfg, role) + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f: json.dump(cookies, f)
        os.replace(tmp, _cookie_file(cfg, role))
    except Exception as e:
        log.info("  gagal menyimpan cookie sesi: %s", str(e)[:100])

def close_context(ctx, cfg):
    save_session(ctx, cfg)
    try: ctx.close()
    except Exception: pass

def open_context(p, cfg, headless=False, role="ai"):
    """Buka browser dengan profil permanen. browser: chromium (bawaan, Chromium milik Playwright) | chrome | msedge.
    Bila browser: chromium, HANYA Chromium yang dipakai (tidak pindah diam-diam ke Chrome/Edge)."""
    c = _cfg(cfg)
    if role == "ai": _migrate(cfg)
    order = [c["browser"]] if c["browser"] == "chromium" else [c["browser"]] + [b for b in ("chrome", "msedge") if b != c["browser"]]
    last = None
    for br in order:
        path = profile_path(cfg, br, role); os.makedirs(path, exist_ok=True)
        kw = dict(user_data_dir=path, headless=headless, viewport={"width": 1440, "height": 900}, locale="id-ID",
                  args=[])
        if br in ("chrome", "msedge"): kw["channel"] = br
        try:
            ctx = p.chromium.launch_persistent_context(**kw)
            ctx._lvf_role = role
            _restore_cookies(ctx, cfg, role)
            if br != c["browser"]: print("Catatan: memakai %s (login di profil ini terpisah dari %s)." % (br, c["browser"]))
            return ctx
        except Exception as e:
            msg = str(e); last = msg
            if any(k in msg for k in ("ProcessSingleton", "already in use", "user data directory", "Target page, context or browser has been closed")):
                raise SystemExit("Profil sedang dipakai jendela Chromium lain dari program ini. Tutup semua jendela Chromium otomatis (atau program yang masih berjalan), lalu ulangi.")
            if "Executable doesn't exist" in msg or "playwright install" in msg:
                raise SystemExit("Chromium belum terpasang. Jalankan sekali:  python -m playwright install chromium")
    raise SystemExit("Tidak bisa membuka browser: %s" % (last or "")[:200])

def logged_in(page):
    u = page.url
    return "docs.google.com/videos" in u and "accounts.google.com" not in u

def vids_url(cfg):
    """Alamat Vids mengikuti akun Google yang dipakai Gemini (login_gemini.bat), mis. gemini.google.com/u/1/ -> videos/u/1/."""
    c = _cfg(cfg)
    if (c.get("url") or VIDS_URL) != VIDS_URL: return c["url"]          # dikunci manual di config.yaml
    m = re.search(r"/u/(\d+)/", saved_gemini_url(cfg) or "")
    return "https://docs.google.com/videos/u/%s/" % (m.group(1) if m else "0")

def _choose_account(page):
    """Halaman 'Pilih akun' Google: klik akun yang sudah tersimpan di profil Chromium (tanpa mengetik sandi)."""
    for sel in ("div[data-identifier]", "li[data-identifier]", "[data-email]"):
        try:
            loc = page.locator(sel).first
            if loc.count() and loc.is_visible():
                loc.click(timeout=5000); return True
        except Exception: pass
    return False

def ensure(ctx, cfg, wait=300, say=print):
    """Buka Google Vids memakai sesi login Chromium yang SUDAH ADA (profil 'ai', sama dengan Gemini).
    Masuk otomatis; bila Google menampilkan pilihan akun, akun dipilih otomatis. Hanya bila memang belum login,
    jendela menunggu Anda login sekali (maks `wait` detik). Mengembalikan halaman Vids, atau None bila gagal."""
    pg = ctx.new_page()
    try: pg.goto(vids_url(cfg), wait_until="domcontentloaded")
    except Exception: pass
    t0, picked, told = time.time(), False, False
    while time.time() - t0 < wait:
        time.sleep(2)
        try:
            if logged_in(pg):
                time.sleep(2)
                if logged_in(pg): return pg
            elif "accounts.google.com" in pg.url:
                if not picked and _choose_account(pg):
                    picked = True; continue
                if not told:
                    say("Google Vids meminta login. Login sekali di jendela Chromium yang terbuka (akun yang sama dengan Gemini); setelah itu otomatis.")
                    told = True
        except Exception: pass
    return None

def login(cfg):
    """Login Vids lewat profil Chromium 'ai' (satu profil dengan Gemini). Biasanya sudah otomatis tanpa mengetik apa pun."""
    with _pw()() as p:
        ctx = open_context(p, cfg)
        pg = ensure(ctx, cfg, wait=600)
        close_context(ctx, cfg)
        if pg is None: raise SystemExit("Waktu habis sebelum Vids terbuka. Jalankan lagi.")
        print("Google Vids terbuka dengan login Chromium. Sesi tersimpan di:", base_dir(cfg))

def check(cfg):
    with _pw()() as p:
        ctx = open_context(p, cfg)
        pg = ensure(ctx, cfg, wait=60)
        ok = pg is not None
        print("Sesi Google Vids:", "AKTIF (masuk otomatis dari login Chromium)" if ok else "BELUM login -> jalankan login_ai.bat atau login_vids.bat")
        close_context(ctx, cfg)
        return ok
