#!/usr/bin/env python3
import sys as _s, os as _o; _s.path.insert(0, _o.path.dirname(_o.path.dirname(_o.path.abspath(__file__))))  # akar program
"""topik -> naskah (ChatGPT web) -> gambar (Gemini web) + voiceover (Google Vids) -> transisi -> MP4.
Pakai:  python buat_vids.py "topik" [--scene 6] [--tanpa-jeda]"""
import argparse, os
from lv import config as C, web, cards, vids_susun
from lv.util import setup_logging, log, slugify
from lv.project import Project

def naskah(p, llm, topik, n):
    if p.data.get("scenes"):
        log.info("Naskah sudah ada (%d scene), dipakai lagi.", len(p.data["scenes"])); return
    d = llm.json('Buat naskah video pendek media sosial berbahasa Indonesia dengan topik: "%s". Tepat %d scene. '
                 'Gunakan hanya fakta yang kamu yakini benar, jangan mengarang angka, tanggal, atau nama. Format: '
                 '{"judul":"...","scenes":[{"narasi":"1-3 kalimat voiceover","gambar":"deskripsi gambar tanpa teks"}]}'
                 % (topik, n))
    sc = [{"id": i + 1, "narration": s["narasi"].strip(), "visual": s["gambar"].strip(), "title": "", "section": ""}
          for i, s in enumerate(d["scenes"])]
    if not sc or d.get("judul") == "...": raise SystemExit("Jawaban naskah tidak valid, jalankan lagi.")
    p.data.update(title=d.get("judul") or topik, topic=topik, scenes=sc); p.save()

def gambar(p, cfg, chain, s):
    final = os.path.join(p.root, "img", "scene_%03d.png" % s["id"])
    if os.path.exists(final): return final
    log.info("  Gemini membuat gambar scene %d (voiceover diproses bersamaan)", s["id"])
    style = " ".join(str(cfg.get("style", "")).split())
    data = chain.generate("%s. Style: %s. Wide 16:9 landscape composition." % (s["visual"], style), seed=s["id"])
    if data:
        raw = os.path.join(p.root, "img", "raw_%03d.png" % s["id"])
        with open(raw, "wb") as f: f.write(data)
        cards.fit_image(raw, final, 1920, 1080)
    return final

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("topik"); ap.add_argument("--scene", default="6"); ap.add_argument("--tanpa-jeda", action="store_true")
    a = ap.parse_args(); setup_logging()
    cfg = C.load("config.yaml")
    cfg.setdefault("web", {}); cfg["web"] = dict(cfg["web"] or {}, chat="chatgpt")
    n = int(a.scene) if a.scene.strip().isdigit() else 6
    p = Project.create(cfg.get("projects_dir", "projects"), a.topik)
    W = web.Web(cfg)
    try:
        llm = web.WebLLM(W, cfg); chain = web.WebImageChain(W, cfg)
        naskah(p, llm, a.topik, n)
        V = vids_susun.Vids(W, cfg)
        V.buka(p.data["title"])
        if not a.tanpa_jeda: V.bantuan("pilih_suara", "pilih suara di panel Voiceover AI")
        for i, s in enumerate(p.data["scenes"]):
            if i: V.scene_baru(s["id"])
            n0 = V.mulai_suara(s["id"], s["narration"])        # 1) Vids memproses suara
            f = gambar(p, cfg, chain, s)                       # 2) sementara itu Gemini membuat gambar
            if not os.path.exists(f):
                V.bantuan("gemini_%d" % s["id"], "buat gambar '%s' lalu simpan sebagai %s" % (s["visual"], os.path.abspath(f)))
            V.pasang_gambar(s["id"], f)                        # 3) gambar masuk ke scene yang sama
            V.tunggu_suara(s["id"], n0)
            log.info("Scene %d/%d tersusun", i + 1, len(p.data["scenes"]))
        V.transisi()
        if not a.tanpa_jeda: V.bantuan("periksa", "periksa hasil (ukuran gambar, durasi scene, suara)")
        hasil = os.path.join(p.root, slugify(p.data["title"]) + "_vids.mp4")
        V.unduh(hasil)
        print("\nSELESAI:", os.path.abspath(hasil))
    except web.LoginNeeded as e:
        raise SystemExit(str(e))
    finally:
        W.close()

if __name__ == "__main__":
    main()
