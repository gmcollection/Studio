"""Susun video di Google Vids: voiceover + gambar per klip, transisi, unduh MP4.
Tanpa campur tangan manual: tiap langkah dicoba lewat beberapa jalur dengan pemulihan otomatis. Bila tetap gagal, buktinya
(tangkapan layar + daftar tombol) disimpan di projects/_debug dan masalahnya dicatat di self.masalah; program TIDAK menunggu ENTER
kecuali config vids.bantuan_manual: true."""
import base64, json, os, re, time
from .util import log

CREATE_URL = "https://docs.google.com/videos/create"
TRANSISI = "Pudar|Lebur|Memudar|Larut|Fade|Dissolve"
# Nama tombol yang dicoba berurutan (Indonesia/Inggris). Bila tampilan Vids berubah, cukup tambah nama di sini atau di config.yaml -> vids.nama_*.
NAMA_VIDEO_AI = r"^(Video AI|AI video|Video dengan AI|Video with AI)$"      # sengaja TIDAK memuat 'Help me create'/Veo: itu membuat video sendiri
NAMA_SUARA = r"^(Voiceover|Voice over|Voiceover AI|AI voiceover|Pengisi suara|Narasi)$"
NAMA_TUTUP = r"^(Lewati|Skip|Nanti saja|Not now|Mengerti|Got it|Tutup|Close|Tidak, terima kasih|No thanks|Lain kali)$"

def rx(p): return re.compile(p, re.I)

class Vids:
    def __init__(self, W, cfg):
        self.W, self.cfg = W, cfg
        self.v = cfg.get("vids") or {}
        self.manual = bool(self.v.get("bantuan_manual", False))
        self.pg = W.page("vids")
        self.masalah = []
        self.gagal_transisi = 0

    # ------------------------------------------------------------------ alat bantu
    def _bukti(self, nama):
        base = self.W.snap(self.pg, "vids_" + nama)
        try:
            el = self.pg.evaluate("""() => [...document.querySelectorAll('button,[role],input,textarea,[aria-label]')]
                .filter(e => e.getClientRects().length).map(e => ({tag:e.tagName, id:e.id, role:e.getAttribute('role'),
                aria:/^(Akun Google|Google Account)/.test(e.getAttribute('aria-label')||'') ? '(disamarkan)' : e.getAttribute('aria-label'),
                teks:(e.innerText||'').slice(0,60)}))""")
            with open((base or os.path.join(self.W.debug_dir, "vids_" + nama))[:-4] + ".json", "w", encoding="utf-8") as f:
                json.dump(el, f, ensure_ascii=False, indent=1)
        except Exception: pass

    def gagal(self, nama, pesan):
        """Catat kegagalan + bukti. Mengembalikan False (atau True bila Anda memilih bantuan manual dan sudah menyelesaikannya)."""
        self._bukti(nama); self.masalah.append(pesan)
        log.info("  GAGAL otomatis: %s", pesan)
        if self.manual:
            self.pg.bring_to_front()
            input("\n>> BANTUAN: %s\n   Kerjakan di browser, lalu tekan ENTER... " % pesan)
            return True
        return False

    def _ada(self, loc):
        try: return loc.count() > 0 and loc.first.is_visible()
        except Exception: return False

    def bersih(self):
        for _ in range(2):
            try: self.pg.keyboard.press("Escape")
            except Exception: pass
            time.sleep(0.4)

    # ------------------------------------------------------------------ pintu masuk Vids -> Video AI -> Voiceover
    def _klik_nama(self, pola, roles=("button", "tab", "menuitem", "link", "radio"), batas=3000, cadangan=True):
        """Klik elemen pertama yang tampak dengan nama cocok pola. True bila ada yang diklik."""
        pg = self.pg
        for role in roles:
            try:
                loc = pg.get_by_role(role, name=rx(pola))
                for i in range(min(loc.count(), 4)):
                    e = loc.nth(i)
                    if e.is_visible():
                        e.click(timeout=batas); return True
            except Exception: continue
        if not cadangan: return False
        try:                                                        # cadangan: elemen apa pun berlabel/berteks sama
            e = pg.locator("[aria-label], [data-tooltip]").filter(has_text=rx(pola)).first
            if e.count() and e.is_visible(): e.click(timeout=batas); return True
        except Exception: pass
        return False

    def lewati_dialog_awal(self):
        """Tutup jendela sambutan/promo/tur yang muncul di atas editor Vids (menghalangi klik berikutnya)."""
        for _ in range(3):
            if not self._klik_nama(NAMA_TUTUP, roles=("button",), batas=2000, cadangan=False): break
            time.sleep(0.8)
        self.bersih()

    def masuk_video_ai(self):
        """Dari layar awal Vids, klik 'Video AI' (menu pembuatan video dengan AI) agar alat AI termasuk Voiceover terbuka.
        Tidak fatal: editor yang sudah langsung menampilkan Voiceover tidak punya tombol ini."""
        pola = (self.v.get("nama_video_ai") or NAMA_VIDEO_AI)
        if self._klik_nama(pola):
            log.info("  Video AI dibuka"); time.sleep(2); return True
        return False

    # ------------------------------------------------------------------ dokumen
    def buka(self, judul):
        pg = self.pg; pg.bring_to_front()
        pg.goto(self.v.get("create_url", CREATE_URL), wait_until="domcontentloaded")
        try: pg.wait_for_selector("#newSceneButton", timeout=90000)
        except Exception:
            self._bukti("buka")
            raise SystemExit("Editor Google Vids tidak terbuka (belum login atau akun tidak punya akses Vids). "
                             "Pilih menu 3 (Login sekali), pastikan Vids terbuka di akun yang sama, lalu Lanjutkan.")
        self.lewati_dialog_awal()
        self.masuk_video_ai()
        try:
            t = pg.locator("input[aria-label='Ganti nama'], input[aria-label='Rename']").first
            t.click(timeout=8000); pg.keyboard.press("Control+A")
            pg.keyboard.insert_text(judul[:100]); pg.keyboard.press("Enter")
        except Exception: log.info("  judul tidak diganti")

    def buka_lagi(self, url):
        """Lanjutkan video Vids yang sama (setelah program berhenti di tengah jalan)."""
        pg = self.pg; pg.bring_to_front()
        pg.goto(url, wait_until="domcontentloaded")
        try: pg.wait_for_selector("#newSceneButton", timeout=90000)
        except Exception:
            self._bukti("buka_lagi")
            raise SystemExit("Video Vids tidak bisa dibuka lagi: %s\nPeriksa login (menu 3) atau apakah videonya terhapus." % url)
        time.sleep(3)
        self.lewati_dialog_awal()

    def pastikan_16x9(self):
        pg = self.pg
        try:
            box = pg.locator("#aspectRatioSelect").first
            if "16:9" in (box.locator("input").first.input_value(timeout=5000) or ""): return
            box.click(timeout=5000); time.sleep(1)
            pg.get_by_role("option", name=rx("16:9")).first.click(timeout=5000)
            log.info("  ukuran video diubah ke 16:9")
        except Exception as e:
            log.info("  ukuran video tidak bisa dipastikan otomatis (%s)", str(e).splitlines()[0][:80])

    def _total(self):
        label = self.pg.locator("[aria-label^='Halaman '], [aria-label^='Page ']").evaluate_all(
            "a => a.map(e => e.getAttribute('aria-label'))")
        return max([int(m.group(1)) for x in label for m in [re.search(r"(?:dari|of) (\d+)", x)] if m] or [0])

    def pilih_scene(self, no):
        try:
            self.pg.locator("[aria-label^='Halaman %d '], [aria-label^='Page %d ']" % (no, no)).first.click(timeout=6000, force=True)
            time.sleep(1.5); return True
        except Exception:
            log.info("  scene %d tidak bisa dipilih otomatis", no); return False

    def scene_baru(self, no):
        self.pg.bring_to_front()
        for coba in range(3):
            try:
                self.bersih()
                n = self._total()
                self.pg.locator("#newSceneButton").click(timeout=8000)
                for _ in range(15):
                    time.sleep(1)
                    if self._total() > n: time.sleep(1.5); return True
            except Exception as e:
                log.info("  scene baru percobaan %d: %s", coba + 1, str(e).splitlines()[0][:100])
        return self.gagal("scene_%s" % no, "scene baru untuk klip %s tidak bisa ditambahkan" % no)

    # ------------------------------------------------------------------ voiceover
    PANEL_SUARA = ("[role=complementary][aria-label='Voiceover AI'], [role=complementary][aria-label='AI voiceover'], "
                   "[role=complementary][aria-label*='oiceover']")

    def _panel_suara(self):
        """Buka panel Voiceover. Jalur berurutan: (1) panel sudah terbuka, (2) ikon rail Voiceover, (3) tombol bernama Voiceover,
        (4) masuk dulu lewat 'Video AI' lalu ulangi, (5) menu 'Lainnya' pada rail. Berhenti di jalur pertama yang berhasil."""
        pg = self.pg
        panel = pg.locator(self.PANEL_SUARA)
        def terbuka(t=10000):
            try: panel.first.wait_for(state="visible", timeout=t); return True
            except Exception: return False
        if self._ada(panel): return True
        def lewat_rail():
            for sel in ("#content-library-rail-voiceovers-element", "button[aria-label='Buat voiceover']", "button[aria-label='Create voiceover']",
                        "[id*='rail'][id*='voiceover']", "[aria-label='Voiceover']"):
                try:
                    pg.locator(sel).first.click(timeout=5000)
                    if terbuka(): return True
                except Exception: continue
            return False
        def lewat_nama():
            return self._klik_nama(self.v.get("nama_suara") or NAMA_SUARA, roles=("button", "tab", "menuitem", "link")) and terbuka()
        def lewat_lainnya():
            if not self._klik_nama(r"^(Lainnya|More|Lebih banyak|More options|Opsi lainnya)$", roles=("button",)): return False
            time.sleep(1); return lewat_nama()
        for jalur in (lewat_rail, lewat_nama, "video_ai", lewat_rail, lewat_nama, lewat_lainnya):
            try:
                if jalur == "video_ai":
                    self.lewati_dialog_awal(); self.masuk_video_ai(); continue
                if jalur(): return True
            except Exception: continue
        return False

    def mulai_suara(self, no, teks):
        """Isi skrip scene yang sedang dipilih lalu klik Sisipkan voiceover. Proses pembuatan suara berjalan di Vids.
        Mengembalikan jumlah klip audio sebelum disisipkan (untuk menunggu), atau None bila gagal."""
        pg = self.pg; pg.bring_to_front()
        for coba in range(3):
            try:
                if coba: self.bersih(); time.sleep(2); self.lewati_dialog_awal(); self.masuk_video_ai()
                if not self._panel_suara(): raise RuntimeError("panel Voiceover tidak terbuka")
                try: pg.get_by_role("tab", name=rx(r"^(Adegan saat ini|Current scene)$")).first.click(timeout=3000)
                except Exception: pass
                kotak = pg.locator("[role=form][aria-label='Skrip'], [role=form][aria-label='Script'], "
                                   "[role=complementary] [contenteditable][aria-label*='krip'], [role=complementary] [contenteditable][aria-label*='cript'], "
                                   "[role=complementary] textarea").first
                kotak.click(timeout=15000)
                pg.keyboard.press("Control+A"); pg.keyboard.press("Delete")
                pg.keyboard.insert_text(teks); time.sleep(1.5)
                n0 = pg.locator("#audio-clip").count()
                pg.get_by_role("button", name=rx(r"^(Sisipkan|Perbarui|Insert|Update) voiceover$")).first.click(timeout=10000)
                return n0
            except Exception as e:
                log.info("  voiceover klip %s percobaan %d: %s", no, coba + 1, str(e).splitlines()[0][:110])
        self.gagal("suara_%s" % no, "voiceover klip %s tidak bisa disisipkan" % no)
        return None

    def tunggu_suara(self, no, n0, batas=300):
        end = time.time() + batas
        while time.time() < end:
            if self.pg.locator("#audio-clip").count() > n0: return True
            time.sleep(2)
        return self.gagal("tunggu_%s" % no, "voiceover klip %s tidak selesai dalam %d detik" % (no, batas))

    # ------------------------------------------------------------------ gambar
    def _gambar_terpilih(self):
        return self._ada(self.pg.locator("#replaceImageMenu, #cropImageButton"))

    def _tunggu_gambar(self, detik=30):
        end = time.time() + detik
        while time.time() < end:
            if self._gambar_terpilih(): return True
            time.sleep(1)
        return False

    def _via_menu(self, file):
        pg = self.pg
        with pg.expect_file_chooser(timeout=25000) as fc:
            pg.locator("#docs-insert-menu").click(timeout=6000)
            pg.get_by_role("menuitem", name=rx(r"^(Gambar|Image)")).first.click(timeout=6000)
            time.sleep(1.2)
            pg.get_by_role("menuitem", name=rx(r"(Unggah|Upload)")).first.click(timeout=6000)
        fc.value.set_files(os.path.abspath(file))

    def _via_aset(self, file):
        pg = self.pg
        pg.locator("#content-library-rail-my-media-element").click(timeout=8000); time.sleep(2)
        with pg.expect_file_chooser(timeout=15000) as fc:
            pg.locator("button, [role=button]").filter(has_text=rx(r"(Unggah|Upload)")).first.click(timeout=6000)
        fc.value.set_files(os.path.abspath(file)); time.sleep(8)
        pg.locator("[role=complementary] img").first.click(timeout=6000)           # media terbaru -> masuk ke scene

    def _via_seret(self, file):
        with open(file, "rb") as f: b64 = base64.b64encode(f.read()).decode()
        mime = "image/jpeg" if file.lower().endswith((".jpg", ".jpeg")) else "image/png"
        self.pg.evaluate("""([b64, nama, mime]) => {
            const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
            const dt = new DataTransfer(); dt.items.add(new File([u], nama, {type: mime}));
            const x = innerWidth * 0.38, y = innerHeight * 0.45, el = document.elementFromPoint(x, y) || document.body;
            for (const t of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(t, {bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y}));
        }""", [b64, os.path.basename(file), mime])

    def pasang_gambar(self, no, file):
        """Masukkan gambar ke scene yang sedang dipilih. Tiga jalur berurutan; berhasil bila gambar tampak terpilih di scene."""
        self.pg.bring_to_front()
        jalur = (("menu Sisipkan", self._via_menu), ("panel Aset", self._via_aset), ("seret-lepas", self._via_seret))
        for nama, fn in jalur:
            for coba in range(2 if nama == "menu Sisipkan" else 1):
                try:
                    self.bersih()
                    fn(file)
                    if self._tunggu_gambar(): return True
                    log.info("  gambar klip %s lewat %s belum tampak di scene", no, nama)
                except Exception as e:
                    log.info("  gambar klip %s lewat %s: %s", no, nama, str(e).splitlines()[0][:100])
        return self.gagal("gambar_%s" % no, "gambar klip %s (%s) tidak bisa dipasang" % (no, os.path.basename(file)))

    # ------------------------------------------------------------------ transisi & unduh
    TOMBOL_TRANSISI = "[aria-label^='Tambahkan transisi'], [aria-label^='Add transition']"

    SEMUA_SAMBUNGAN = ("[aria-label*='ransisi'][aria-label*='antara'], "
                       "[aria-label*='ransition'][aria-label*='between']")
    _JS_DURASI = r"""() => {
        for (const e of document.querySelectorAll('body *')) {
            if (e.children.length || !/^\s*(Durasi|Duration)\s*$/i.test(e.textContent)) continue;
            for (let p = e.parentElement, i = 0; p && i < 4; p = p.parentElement, i++) {
                const x = Array.from(p.querySelectorAll('input:not([type=range])')).find(n => n.offsetParent && /^\s*\d+([.,]\d+)?/.test(n.value));
                if (x) { document.querySelectorAll('[data-lvs-durasi]').forEach(n => n.removeAttribute('data-lvs-durasi'));
                         x.setAttribute('data-lvs-durasi', '1'); return true; }
            }
        }
        return false;
    }"""

    def _durasi_minimum(self):
        """Isi kotak 'Durasi' dengan nilai sekecil mungkin, lalu BACA ULANG. Transisi membuat dua scene tumpang tindih
        selama durasi itu, jadi 1,5 dtk = dua voiceover terdengar bersamaan 1,5 dtk."""
        pg = self.pg; maks = float(self.v.get("maks_transisi_detik", 0.5))
        try:
            if not pg.evaluate(self._JS_DURASI): return False
            kotak = pg.locator("[data-lvs-durasi]").first
            for isi in ("0,1", "0.1"):                                # Vids bahasa Indonesia memakai koma
                kotak.click(click_count=3, timeout=4000); pg.keyboard.press("Control+A")
                pg.keyboard.type(isi); pg.keyboard.press("Enter"); pg.keyboard.press("Tab"); time.sleep(1)
                m = re.match(r"\s*(\d+(?:[.,]\d+)?)", kotak.input_value())
                if m and float(m.group(1).replace(",", ".")) <= maks:
                    log.info("  durasi transisi: %s detik", m.group(1)); return True
        except Exception as e:
            log.info("  durasi transisi: %s", (str(e).splitlines() or [""])[0][:80])
        return False

    def _satu_transisi(self, sambungan):
        pg = self.pg
        nama = [n.strip() for n in str(self.v.get("transisi", TRANSISI)).split("|") if n.strip()]
        try:
            sambungan.click(timeout=6000, force=True); time.sleep(1.5)
            for n in nama:                                        # urutan di config = urutan pilihan (Pudar dulu)
                r = pg.locator("[role=radio]").filter(has_text=rx("^\\s*%s\\s*$" % n))
                if r.count(): r.first.click(timeout=6000); break
            else: raise RuntimeError("pilihan transisi %s tidak ada di panel" % "/".join(nama))
            time.sleep(1)
        except Exception as e:
            log.info("  transisi: %s", str(e).splitlines()[0][:90]); self._bukti("transisi"); self.bersih(); return False
        if self._durasi_minimum():
            self.bersih(); return True
        self._bukti("durasi_transisi")
        try: pg.locator("[role=radio]").filter(has_text=rx("^\\s*(Tidak ada|None)\\s*$")).first.click(timeout=5000); time.sleep(1)
        except Exception: pg.keyboard.press("Control+Z")
        self.bersih()
        self.masalah.append("durasi transisi tidak bisa dipendekkan, sambungan dibuat potong langsung agar suara tidak bertumpuk")
        return False

    def transisi_sambungan(self):
        """Transisi pada sambungan TERBARU (scene sebelumnya -> scene terakhir)."""
        if self.gagal_transisi >= 2: return False
        self.pg.bring_to_front(); self.bersih()
        t = self.pg.locator(self.TOMBOL_TRANSISI)
        if not t.count(): return False
        ok = self._satu_transisi(t.last)
        self.gagal_transisi = 0 if ok else self.gagal_transisi + 1
        return ok

    def transisi(self):
        """Lengkapi sambungan yang belum punya transisi, satu per satu (tanpa 'Terapkan ke semua', agar durasinya tetap pendek).
        Kosmetik: bila gagal, video tetap lanjut."""
        pg = self.pg; pg.bring_to_front(); self.bersih()
        labels = pg.locator(self.SEMUA_SAMBUNGAN).evaluate_all("a => a.map(e => e.getAttribute('aria-label'))")
        for lab in dict.fromkeys(x for x in labels if x):
            if self.gagal_transisi >= 2:
                self.masalah.append("sebagian transisi belum dirapikan: cek Durasi tiap sambungan di Vids"); return False
            sambungan = pg.locator("[aria-label='%s']" % lab.replace("'", "\\'"))
            if not sambungan.count(): continue
            self.gagal_transisi = 0 if self._satu_transisi(sambungan.first) else self.gagal_transisi + 1
        return True

    def jumlah_suara(self):
        try: return self.pg.locator("#audio-clip").count()
        except Exception: return 0

    def durasi_total(self):
        try:
            t = self.pg.locator("[role=timer]").first.inner_text(timeout=4000)
            m = re.search(r"/\s*(\d+):(\d+)", t)
            return int(m.group(1)) * 60 + int(m.group(2))
        except Exception: return None

    def unduh(self, hasil):
        pg = self.pg; pg.bring_to_front(); self.bersih()
        for coba in range(3):
            try:
                with pg.expect_download(timeout=1800000) as dl:
                    pg.locator("#docs-file-menu").click(timeout=8000)
                    induk = pg.get_by_role("menuitem", name=rx(r"^(Download|Unduh)")).first
                    induk.hover(timeout=8000); time.sleep(1)
                    mp4 = pg.get_by_role("menuitem", name=rx("MP4")).first
                    if not self._ada(mp4): induk.click(timeout=5000); time.sleep(1)
                    mp4.click(timeout=8000)
                    time.sleep(6)
                    try: pg.get_by_role("button", name=rx(r"^(Download|Unduh|Ekspor|Export)$")).first.click(timeout=3000)
                    except Exception: pass
                dl.value.save_as(hasil)
                return True
            except Exception as e:
                log.info("  unduh MP4 percobaan %d: %s", coba + 1, str(e).splitlines()[0][:110])
                self.bersih(); time.sleep(3)
        self.gagal("unduh", "unduh MP4 otomatis gagal (File > Download > MP4)")
        return os.path.exists(hasil)
