import os, textwrap
from PIL import Image, ImageDraw, ImageFont, ImageFilter

INK = (46, 42, 37); PAPER = (239, 229, 203); EDGE = (216, 198, 156); RIB = (233, 216, 166); RIB2 = (217, 192, 110)
_FONT_CACHE = {}

def _find_font(bold, custom=""):
    cands = [custom] if custom else []
    if bold:
        cands += ["C:/Windows/Fonts/segoeuib.ttf", "C:/Windows/Fonts/arialbd.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
                  "/System/Library/Fonts/Supplemental/Arial Bold.ttf"]
    else:
        cands += ["C:/Windows/Fonts/segoeui.ttf", "C:/Windows/Fonts/arial.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
                  "/System/Library/Fonts/Supplemental/Arial.ttf"]
    for c in cands:
        if c and os.path.exists(c):
            return c
    return None

def font(size, bold=False, custom=""):
    k = (size, bold, custom)
    if k not in _FONT_CACHE:
        p = _find_font(bold, custom)
        _FONT_CACHE[k] = ImageFont.truetype(p, size) if p else ImageFont.load_default()
    return _FONT_CACHE[k]

def wrap(d, text, f, maxw):
    lines, cur = [], ""
    for w in text.split():
        t = (cur + " " + w).strip()
        if d.textlength(t, font=f) <= maxw:
            cur = t
        else:
            if cur: lines.append(cur)
            cur = w
    if cur: lines.append(cur)
    return lines

def _paper(W, H):
    im = Image.new("RGB", (W, H), PAPER)
    d = ImageDraw.Draw(im)
    d.rectangle([14, 14, W - 15, H - 15], outline=INK, width=3)
    d.rectangle([26, 26, W - 27, H - 27], outline=EDGE, width=2)
    return im, d

def _ribbon(d, W, y, h, text, f, fontsize_fit=True):
    x0, x1 = 170, W - 170
    d.polygon([(x0 - 60, y + 14), (x0, y + 14), (x0, y + h + 14), (x0 - 60, y + h + 14), (x0 - 36, y + h / 2 + 14)], fill=RIB2, outline=INK)
    d.polygon([(x1 + 60, y + 14), (x1, y + 14), (x1, y + h + 14), (x1 + 60, y + h + 14), (x1 + 36, y + h / 2 + 14)], fill=RIB2, outline=INK)
    d.rectangle([x0, y, x1, y + h], fill=RIB, outline=INK, width=4)
    tw = d.textlength(text, font=f)
    d.text(((x0 + x1) / 2 - tw / 2, y + h / 2 - f.size * 0.62), text, font=f, fill=INK)

def title_card(path, title, subtitle="", W=1920, H=1080, custom=""):
    im, d = _paper(W, H)
    f = font(78, True, custom)
    lines = wrap(d, title.upper(), f, W - 520)[:4]
    h = 60 + len(lines) * 96
    y = H // 2 - h // 2 - 40
    d.rectangle([170, y, W - 170, y + h], fill=RIB, outline=INK, width=5)
    for i, ln in enumerate(lines):
        tw = d.textlength(ln, font=f)
        d.text((W / 2 - tw / 2, y + 30 + i * 96), ln, font=f, fill=INK)
    if subtitle:
        fs = font(40, False, custom)
        for i, ln in enumerate(wrap(d, subtitle, fs, W - 400)[:3]):
            tw = d.textlength(ln, font=fs)
            d.text((W / 2 - tw / 2, y + h + 50 + i * 56), ln, font=fs, fill=INK)
    im.save(path)

def section_card(path, number, title, W=1920, H=1080, custom=""):
    im, d = _paper(W, H)
    fn = font(44, False, custom)
    s = "BAGIAN %d" % number
    d.text((W / 2 - d.textlength(s, font=fn) / 2, H / 2 - 170), s, font=fn, fill=(120, 110, 95))
    f = font(84, True, custom)
    for i, ln in enumerate(wrap(d, title.upper(), f, W - 400)[:3]):
        d.text((W / 2 - d.textlength(ln, font=f) / 2, H / 2 - 90 + i * 100), ln, font=f, fill=INK)
    d.line([W / 2 - 160, H / 2 + 230, W / 2 + 160, H / 2 + 230], fill=INK, width=4)
    im.save(path)

def slide_card(path, title, points, W=1920, H=1080, custom=""):
    im, d = _paper(W, H)
    _ribbon(d, W, 70, 110, ("RINGKASAN: " + title).upper()[:60], font(46, True, custom))
    f = font(54, False, custom)
    y = 290
    for p in points[:4]:
        lines = wrap(d, p, f, W - 460)[:2]
        d.ellipse([190, y + 20, 214, y + 44], fill=RIB2, outline=INK, width=3)
        for j, ln in enumerate(lines):
            d.text((250, y + j * 64), ln, font=f, fill=INK)
        y += 64 * len(lines) + 54
    im.save(path)

def outro_card(path, closing, channel="", W=1920, H=1080, custom=""):
    im, d = _paper(W, H)
    f = font(64, True, custom)
    lines = wrap(d, closing, f, W - 450)[:5]
    y = H // 2 - len(lines) * 40 - 60
    for i, ln in enumerate(lines):
        d.text((W / 2 - d.textlength(ln, font=f) / 2, y + i * 84), ln, font=f, fill=INK)
    t = "Terima kasih telah menonton"
    f2 = font(46, False, custom)
    d.text((W / 2 - d.textlength(t, font=f2) / 2, H - 330), t, font=f2, fill=INK)
    if channel:
        f3 = font(52, True, custom)
        d.text((W / 2 - d.textlength(channel, font=f3) / 2, H - 250), channel, font=f3, fill=(150, 90, 60))
    im.save(path)

def placeholder(path, text, W=2400, H=1350, custom=""):
    """Gambar pengganti bila semua penyedia gambar gagal (agar video tetap selesai)."""
    im, d = _paper(W, H)
    f = font(56, False, custom)
    lines = wrap(d, text, f, W - 500)[:8]
    y = H // 2 - len(lines) * 36
    for i, ln in enumerate(lines):
        d.text((W / 2 - d.textlength(ln, font=f) / 2, y + i * 72), ln, font=f, fill=(110, 100, 85))
    im.save(path)

def overlay(path, section="", fact="", W=1920, H=1080, custom=""):
    """Teks akurat dari kode (bukan dari AI gambar): tag bagian + angka kunci."""
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if section:
        f = font(32, True, custom)
        tw = d.textlength(section, font=f)
        d.rounded_rectangle([50, 44, 50 + tw + 44, 44 + 58], radius=10, fill=(239, 229, 203, 225), outline=INK, width=2)
        d.text((72, 52), section, font=f, fill=INK)
    if fact:
        f = font(62, True, custom)
        tw = d.textlength(fact, font=f)
        x0 = 80; y0 = H - 230
        d.rounded_rectangle([x0, y0, x0 + tw + 70, y0 + 118], radius=14, fill=(239, 229, 203, 235), outline=INK, width=4)
        d.rectangle([x0, y0, x0 + 14, y0 + 118], fill=RIB2)
        d.text((x0 + 38, y0 + 22), fact, font=f, fill=INK)
    im.save(path)

def fit_image(src_path, dst_path, W=2400, H=1350):
    im = Image.open(src_path).convert("RGB")
    r = W / H
    w, h = im.size
    if w / h > r:
        nw = int(h * r); im = im.crop(((w - nw) // 2, 0, (w - nw) // 2 + nw, h))
    else:
        nh = int(w / r); im = im.crop((0, (h - nh) // 2, w, (h - nh) // 2 + nh))
    im = im.resize((W, H), Image.LANCZOS)
    im.save(dst_path)
