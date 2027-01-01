"""Uji pembacaan jawaban Gemini pada halaman tiruan (butuh Chromium Playwright). Jalankan: python tests/uji_web.py"""
import os, sys
AKAR = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, AKAR)
from playwright.sync_api import sync_playwright
from lv import web
from lv.util import parse_json_text

PROMPT = "Kamu penulis naskah dokumenter ekonomi/bisnis berbahasa Indonesia yang naratif, aktif, dan menarik. Buat kerangka."
# nama elemen sengaja asing: meniru Gemini yang berganti tampilan
HAL = """<nav><a>Kerangka Dokumenter Nokia</a></nav><div id=app><section id=obrolan>
<div class=a><div class=b><p>%s</p></div><button>keyboard_arrow_down</button></div>%%s</section>
<div><div contenteditable=true></div></div><p>Gemini adalah AI dan bisa melakukan kesalahan.</p></div>""" % PROMPT
JAWAB = """<x-balasan><div>{"bagian":[{"judul":"Awal","isi":"Nokia bermula 1865."}]}</div><div><button aria-label="Salin">content_copy</button></div></x-balasan>"""

gagal = 0
def ok(c, pesan):
    global gagal
    print(("[OK]    " if c else "[GAGAL] ") + pesan); gagal += 0 if c else 1

with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page()
    w = object.__new__(web.Web); w.pause = 0; w.debug_dir = "."
    c = web.SITES["gemini"]
    pg.set_content(HAL % "")
    ok(w._jawaban(pg, c, PROMPT) == "", "belum ada jawaban -> kosong (catatan kaki & menu tidak ikut terbaca)")
    pg.set_content(HAL % JAWAB); t = w._jawaban(pg, c, PROMPT)
    ok(parse_json_text(t)["bagian"][0]["judul"] == "Awal", "elemen jawaban tak dikenal tetap terbaca: %s" % t[:50])
    pg.set_content(HAL % "<model-response>Cara lama tetap jalan.</model-response>")
    ok(w._jawaban(pg, c, PROMPT) == "Cara lama tetap jalan.", "elemen lama model-response")
    pg.set_content(HAL % "")
    pg.evaluate("j => setTimeout(() => document.querySelector('#obrolan').insertAdjacentHTML('beforeend', j), 2000)", JAWAB)
    ok("Nokia bermula" in w._wait_reply(pg, c, 0, 60, PROMPT), "menunggu jawaban yang muncul belakangan")
    pg.set_content("<div role=dialog><p>Aplikasi terhubung</p><button onclick=\"this.parentElement.remove()\">Selesai</button></div>")
    w._tutup_popup(pg); ok(pg.locator("[role=dialog]").count() == 0, "jendela promo ditutup")
    from lv import planner
    ok(planner.clean_script("Gemini berkata Sebagai produsen.\nChatGPT said:\nLanjut.") == "Sebagai produsen.\n\nLanjut." or "berkata" not in planner.clean_script("Gemini berkata Sebagai produsen."), "label 'Gemini berkata' dibuang")
    pg.set_content("<p>I can create more images as soon as your limit resets.</p>")
    ok(w._batas(pg) and w.gambar_habis, "kuota gambar habis dikenali")
    ok(web.WebImageChain(w, {}).generate("x") is None, "setelah habis, Gemini tidak dipanggil lagi")
    br.close()
print("\nSEMUA LULUS" if not gagal else "\n%d GAGAL" % gagal); sys.exit(1 if gagal else 0)
