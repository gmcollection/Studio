"""Uji logika lvs.py tanpa browser (Vids/Gemini diganti tiruan). Jalankan: python tests/uji_lvs.py"""
import io, os, sys, tempfile, shutil
AKAR = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, AKAR); os.chdir(AKAR)
import lvs
from lv import config as C
from lv.project import Project
from PIL import Image

class Loc:
    def __init__(s, n): s.n = n
    def count(s): return s.n()
class Pg:
    def __init__(s, st): s.url = "https://docs.google.com/videos/d/ABC123/edit"; s.st = st
    def locator(s, sel): return Loc(lambda: s.st["audio"])
class FakeV:
    putus = None          # (id klip, "gambar") -> lempar error sekali (program berhenti)
    gagal_sekali = set()  # id klip yang pasang_gambar-nya gagal (return False) pada putaran pertama
    gagal_selamanya = set()
    def __init__(s, st): s.st = st; s.pg = Pg(st); s.masalah = []
    def log(s, *a): s.st["log"].append(a)
    def buka(s, judul): s.log("buka", judul); s.st["scenes"] = 1
    def buka_lagi(s, url): s.log("buka_lagi", url)
    def pastikan_16x9(s): s.log("16x9")
    def _total(s): return s.st["scenes"]
    def scene_baru(s, no): s.st["scenes"] += 1; s.log("scene_baru", no); return True
    def pilih_scene(s, no): s.log("pilih", no)
    def mulai_suara(s, no, teks):
        assert len(teks.split()) >= 15, "voiceover Vids butuh minimal 15 kata"
        s.log("suara", no); s.st["audio"] += 1; return s.st["audio"] - 1
    def pasang_gambar(s, no, f):
        if FakeV.putus == (no, "gambar"): FakeV.putus = None; raise RuntimeError("putus")
        if no in FakeV.gagal_selamanya: return False
        if no in FakeV.gagal_sekali: FakeV.gagal_sekali.discard(no); return False
        assert os.path.exists(f); s.log("gambar", no); return True
    def tunggu_suara(s, no, n0): s.log("tunggu", no); return True
    def transisi(s): s.log("transisi"); return True
    def transisi_sambungan(s): s.log("sambung", s.st["scenes"]); return True
    def jumlah_suara(s): return 0
    def durasi_total(s): return None
    def unduh(s, hasil): open(hasil, "wb").write(b"mp4"); s.log("unduh"); return True

class Chain:
    def generate(s, prompt, seed=0):
        if seed == 14: return None          # klip 2 -> kartu pengganti
        b = io.BytesIO(); Image.new("RGB", (800, 450), (120, 90, 60)).save(b, "PNG"); return b.getvalue()

KAL = "Kalimat nomor %d berisi cukup banyak kata supaya memenuhi syarat minimal lima belas kata untuk voiceover di sistem."
def proyek(tmp, n=3, kal=(1, 3, 6)):
    cfg = C.load("config.yaml"); cfg["projects_dir"] = tmp
    p = Project.create(tmp, "Uji Video")
    p.data.update(topic="uji", minutes=5, subtitle="", done=["rencana"],
                  scenes=[dict(id=i, narration=" ".join(KAL % (j + 1) for j in range(kal[i - 1])), visual="gambar %d" % i, title="Judul %d" % i, section="Bagian %d" % i, overlay="") for i in range(1, n + 1)])
    p.save(); return cfg, p

def ok(c, pesan):
    print(("[OK]    " if c else "[GAGAL] ") + pesan)
    if not c: ok.gagal += 1
ok.gagal = 0

# --- pemecah narasi
for n_kal, harap in ((1, 1), (3, 2), (6, 3)):
    r = lvs.pecah_narasi(" ".join(KAL % (j + 1) for j in range(n_kal)))
    ok(len(r) == harap and all(len(x.split()) >= 15 for x in r), "pecah_narasi %d kalimat -> %d potongan (harap %d), semua >=15 kata" % (n_kal, len(r), harap))

with tempfile.TemporaryDirectory() as tmp:
    # --- 1. klip + berhenti di tengah + lanjut
    cfg, p = proyek(tmp); st = dict(log=[], scenes=0, audio=0)
    V = FakeV(st); FakeV.putus = (4, "gambar")
    try: lvs.tahap_vids(p, cfg, None, Chain(), V); ok(False, "seharusnya berhenti")
    except RuntimeError: ok(True, "berhenti di klip 4 seperti disimulasikan")
    d = Project(p.root).data["vids"]
    K = d["klip"]; ok(len(K) == 6 and [k["scene"] for k in K] == [1, 2, 2, 3, 3, 3], "3 scene -> 6 klip: %s" % [(k["scene"], k["bagian"]) for k in K])
    ok(d["suara"] == [1, 2, 3] and d["gambar"] == [1, 2, 3] and d["mulai"] == 4, "kemajuan tersimpan: %s" % {k: d[k] for k in ("suara", "gambar", "mulai")})
    ok("Show this specific moment" in K[1]["visual"] and "Show this" not in K[0]["visual"], "klip hasil pecahan punya prompt gambar sesuai potongan narasinya")
    p = Project(p.root); st["log"].clear(); V2 = FakeV(st)
    lvs.tahap_vids(p, cfg, None, Chain(), V2)
    aksi = [x[0] for x in st["log"]]
    ok(aksi[0] == "buka_lagi" and "buka" not in aksi, "video Vids yang SAMA dibuka lagi")
    ok([x[1] for x in st["log"] if x[0] == "gambar"] == [4, 5, 6], "hanya klip 4-6 dikerjakan ulang")
    ok(aksi[-1] == "unduh" and os.path.exists(lvs.video_path(p)), "transisi lalu MP4 diunduh")
    ok(p.data["vids"]["klip"][1].get("sumber_gambar") in ("pinjam", "kartu"), "gambar gagal -> kartu informasi (atau gambar tetangga di scene SAMA), bukan gambar scene lain, tidak berhenti")

    ok([x[1] for x in st["log"] if x[0] == "sambung"] == [4, 5, 6], "saat dilanjutkan, transisi dipasang berurutan per scene baru")
    ok(p.data["vids"]["sambungan"] == [2, 3, 4, 5, 6], "semua 5 sambungan tercatat: %s" % p.data["vids"]["sambungan"])

    # --- 2. klip gagal sekali -> diulang otomatis di putaran 2 (tanpa input manual)
    shutil.rmtree(p.root); cfg, p = proyek(tmp); st = dict(log=[], scenes=0, audio=0)
    FakeV.gagal_sekali = {2}
    lvs.input = lambda *a: (_ for _ in ()).throw(AssertionError("tidak boleh minta input manual"))
    lvs.tahap_vids(p, cfg, None, Chain(), FakeV(st))
    ok([x[1] for x in st["log"] if x[0] == "gambar"].count(2) == 1 and set(Project(p.root).data["vids"]["gambar"]) == set(range(1, 7)), "klip 2 gagal sekali lalu berhasil otomatis di putaran 2")

    # --- 3. gagal terus -> berhenti dengan pesan jelas, tidak mengunduh video setengah jadi
    shutil.rmtree(p.root); cfg, p = proyek(tmp); st = dict(log=[], scenes=0, audio=0)
    FakeV.gagal_selamanya = {3}
    try: lvs.tahap_vids(p, cfg, None, Chain(), FakeV(st)); ok(False, "seharusnya berhenti")
    except SystemExit as e: ok("[3]" in str(e.code) and "unduh" not in [x[0] for x in st["log"]], "gagal permanen: berhenti jelas (%s...) dan tidak mengunduh" % str(e.code)[:40])
    FakeV.gagal_selamanya = set()

    # --- 4. alur penuh
    class LLM:
        def json(s, *a, **k): raise RuntimeError("tanpa AI")
        def complete(s, *a, **k): raise RuntimeError("tanpa AI")
    class W:
        def close(s): pass
    shutil.rmtree(p.root); cfg, p = proyek(tmp); st2 = dict(log=[], scenes=0, audio=0)
    o = dict(topik="uji", judul="Uji Video", menit=5, naskah="", unggah="simpan")
    lvs.alur_vids(o, cfg, W=W(), V=FakeV(st2), chain=Chain(), llm=LLM())
    done = Project(p.root).data["done"]
    ok(done == ["rencana", "vids", "metadata"], "alur penuh selesai: %s" % done)
    ok(os.path.exists(os.path.join(p.root, "SOSIAL", "youtube.txt")) and os.path.exists(os.path.join(p.root, "timeline.json")), "metadata & timeline dibuat")

    # --- 5. menu
    def masukan(*baris):
        it = iter(baris); lvs.input = lambda t="": next(it)
    masukan("Kisah Bata 10 menit", "", "", "3")
    r = lvs.opsi_baru(cfg); ok(r["topik"] == "Kisah Bata" and r["menit"] == 10 and r["unggah"] == "publik", "pertanyaan: %s" % r)
    masukan("Topik biasa", "7", "", ""); r = lvs.opsi_baru(cfg); ok(r["menit"] == 7 and r["unggah"] == "privat", "Enter = bawaan config")
    ok(lvs.status(Project(p.root).data) == "video jadi (belum diunggah)", "status proyek terbaca")
    dipanggil = []; lvs.jalankan = lambda o: dipanggil.append(o)
    masukan("1"); lvs.lanjutkan(cfg); ok(dipanggil and dipanggil[0]["unggah"] == "simpan", "Lanjutkan memakai opsi tersimpan")
print("\nSEMUA LULUS" if not ok.gagal else "\n%d GAGAL" % ok.gagal); sys.exit(1 if ok.gagal else 0)
