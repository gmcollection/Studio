"""Regresi selector kotak prompt ChatGPT. Jalankan: python tests/uji_chatgpt_composer.py
Tes lokal tanpa membuka internet atau mengirim prompt sungguhan.
"""
import os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from playwright.sync_api import sync_playwright
from lv import web

CASES = [
    ('<main><form><textarea id="prompt-textarea"></textarea></form></main>', "textarea lama"),
    ('<main><form><div contenteditable="true" role="textbox" class="ProseMirror"></div></form></main>', "ProseMirror"),
    ('<main><div data-testid="composer"><div contenteditable="true"></div></div></main>', "composer contenteditable"),
    ('<main><form><textarea placeholder="Message ChatGPT"></textarea></form></main>', "placeholder"),
]

def main():
    failed = 0
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page()
        obj = object.__new__(web.Web)
        for html, label in CASES:
            page.set_content(html)
            try:
                found = obj.first(page, web.SITES["chatgpt"]["box"], timeout=1)
                ok = found.is_visible() and found.is_enabled()
            except Exception as exc:
                ok = False
                print("[GAGAL]", label, str(exc)[:180])
            print(("[OK] " if ok else "[GAGAL] ") + label)
            failed += not ok
        # Pastikan elemen tersembunyi tidak dipilih bila ada composer aktif.
        page.set_content('<main><textarea id="prompt-textarea" style="display:none"></textarea><form><div contenteditable="true" role="textbox"></div></form></main>')
        try:
            found = obj.first(page, web.SITES["chatgpt"]["box"], timeout=1)
            ok = found.is_visible()
        except Exception:
            ok = False
        print(("[OK] " if ok else "[GAGAL] ") + "melewati selector tersembunyi")
        failed += not ok
        browser.close()
    print("HASIL:", "LULUS" if not failed else "%d TES GAGAL" % failed)
    return 1 if failed else 0

if __name__ == "__main__":
    sys.exit(main())
