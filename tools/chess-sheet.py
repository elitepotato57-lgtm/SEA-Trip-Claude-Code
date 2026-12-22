#!/usr/bin/env python3
"""Packs the pictures tools/chess-art.py renders into the few small files the chess table loads (img/chess/*.webp).

  python3 tools/chess-sheet.py RENDERS [img/chess]        (needs pillow, numpy)

men.webp    6 across (pawn knight bishop rook queen king), white on top and black below, looked at from the player's side:
            each cell is 1.8 squares wide and 2.4 tall, with the middle of its square at (.5, .75)
shade.webp  their shadows on the board, 6 across: 2.4 squares by 1.8, the square's middle at (.36, .62)
flat.webp   the same twelve seen side on, for the flat board and the pieces taken
board.webp, top.webp, bar.webp, dock.webp, badge.webp, sign.webp
"""
import json, os, sys
import numpy as np
from PIL import Image

src, out = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), "..", "img", "chess"))
os.makedirs(out, exist_ok=True)
K = "pnbrqk"


def pic(n, size=None):
    i = Image.open(os.path.join(src, n + ".png")).convert("RGBA")
    if size and i.size != size:
        # (shrunk with its see-through parts taken into account, so no dark or pale rim)
        i = i.convert("RGBa").resize(size, Image.LANCZOS).convert("RGBA")
    return i


def shade(k, size):
    """a shadow on its own: the faint haze round it taken off (its edge would show as a box), and never darker than wood in shade"""
    a = np.asarray(pic("s" + k).split()[3], float) / 255
    h, w = a.shape
    haze = max(np.median(a[:12]), np.median(a[-12:]), np.median(a[:, :12]), np.median(a[:, -12:]))
    y, x = np.mgrid[0:h, 0:w]
    edge = np.clip(np.minimum.reduce([x, y, w - 1 - x, h - 1 - y]) / 45, 0, 1)
    a = np.clip((a - haze * 1.05) / (1 - haze), 0, 1) * edge * edge * (3 - 2 * edge) * .56
    out = np.zeros((h, w, 4), np.uint8); out[..., :3] = (34, 16, 6); out[..., 3] = (a * 255).round()
    return Image.fromarray(out).resize(size, Image.LANCZOS)


def soft_edge(i, d):
    """the board's shadow on the sand fades out before the picture ends"""
    p = np.asarray(i).copy(); h, w = p.shape[:2]; a = p[..., 3] / 255
    y, x = np.mgrid[0:h, 0:w]
    e = np.clip(np.minimum.reduce([x, y, w - 1 - x, h - 1 - y]) / d, 0, 1)
    p[..., 3] = (np.where(a < .97, a * e * e * (3 - 2 * e), a) * 255).round()
    return Image.fromarray(p)


# how much of its square each piece fills on the flat board, in height
TALL = dict(p=.72, n=.86, b=.9, r=.78, q=.95, k=.98)


def flat(c, k, size):
    i = pic("f" + c + k); i = i.crop(i.split()[3].point(lambda v: 255 if v > 40 else 0).getbbox())
    h = round(size * TALL[k]); w = round(i.width * h / i.height)
    if w > size * .92: w, h = round(size * .92), round(i.height * size * .92 / i.width)
    i = i.convert("RGBa").resize((w, h), Image.LANCZOS).convert("RGBA")
    o = Image.new("RGBA", (size, size)); o.paste(i, ((size - w) // 2, round(size * (.5 + TALL[k] / 2)) - h + round(size * .01)))
    return o


def save(i, n, q=86):
    p = os.path.join(out, n + ".webp")
    i.save(p, "WEBP", quality=q, alpha_quality=92, method=6)
    print(f"{n}.webp {i.width}x{i.height} {os.path.getsize(p) // 1024} KB")


def sheet(pics, cols, size):
    s = Image.new("RGBA", (cols * size[0], -(-len(pics) // cols) * size[1]))
    for n, i in enumerate(pics):
        s.paste(i, (n % cols * size[0], n // cols * size[1]))
    return s


save(sheet([pic(c + k, (264, 352)) for c in "wb" for k in K], 6, (264, 352)), "men", 88)
save(sheet([shade(k, (240, 180)) for k in K], 6, (240, 180)), "shade", 70)
save(sheet([flat(c, k, 200) for c in "wb" for k in K], 6, (200, 200)), "flat", 88)
save(soft_edge(pic("board", (1323, 1225)), 34), "board", 84)
if os.path.exists(os.path.join(src, "top.png")):
    save(pic("top", (1200, 1200)), "top", 80)
save(pic("bar"), "bar", 84)
save(pic("dock"), "dock", 84)
save(pic("badge"), "badge", 86)
save(pic("sign"), "sign", 86)
print("corners", json.load(open(os.path.join(src, "board.json")))["corners"])
