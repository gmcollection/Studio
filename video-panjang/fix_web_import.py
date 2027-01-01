import shutil
from pathlib import Path

targets = [
    Path(r"C:\Users\ASUS\Downloads\BlackFriday\STUDIO\video-panjang\lv\web.py"),
    Path(r"C:\bf\STUDIO\video-panjang\lv\web-e0ee7570.py"),
]

helper = (
    "CHATGPT_SELECTORS = [\n"
    '    "#prompt-textarea",\n'
    '    \'div.ProseMirror[contenteditable="true"]\',\n'
    '    \'div[contenteditable="true"][data-placeholder]\',\n'
    '    \'textarea[data-id="root"]\',\n'
    '    \'textarea[placeholder*="Message"]\',\n'
    '    \'textarea[placeholder*="Pesan"]\',\n'
    '    "form textarea",\n'
    "]\n\n"
)

for p in targets:
    if not p.exists():
        print("[SKIP]", p)
        continue
    bak = p.with_suffix(p.suffix + ".bak")
    if bak.exists():
        shutil.copy2(bak, p)
        print("[RESTORED]", p, "<-", bak.name)
    src = p.read_text(encoding="utf-8", errors="replace")
    # Hapus blok CHATGPT_SELECTORS lama jika sempat terselip di tengah
    src = src.replace(helper, "")
    # Taruh definisi di bagian paling atas sebelum baris pertama yang memakai CHATGPT_SELECTORS[0]
    src = helper + src.replace('"#prompt-textarea"', "CHATGPT_SELECTORS[0]")
    p.write_text(src, encoding="utf-8")
    print("[FIXED]", p)
