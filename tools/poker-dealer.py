#!/usr/bin/env python3
"""The dealer's ten poses (Dylan's picture sheet, 20 Dec 2026) into img/poker/dealer/*.webp, and where each goes.
Run from the repo root:  python3 tools/poker-dealer.py   (CHECK=<folder> also saves PNGs to look at)

The sheet isn't in the repository (keep it as tools/poker-art/dealer.jpg). Its ten panels (403 x 194 each, two across, five
down) were each made four times bigger with ESRGAN (UpscalerJS's esrgan-thick model, run in Node) and cut out of their
background with IMG.LY's background-removal model (run locally); those cut-outs are tools/poker-art/dealer/c1.png .. c10.png
(1604 wide). This script tidies them: what's on the table but not in her hands goes (the ghost of a chip stack), the faint
edge the model leaves along the table's rail goes, and each pose is cropped to itself.

In the panels she stands behind the table's far rail, whose outer edge is at row RAIL (in the 4x pixels); her lower half is
behind it. In the app that line sits on our table's far rail, so her forearms and hands lie over it as in the pictures."""
import os, json
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "tools", "poker-art", "dealer")
OUT = os.path.join(ROOT, "img", "poker", "dealer")
CHECK = os.environ.get("CHECK")
NAMES = ["idle", "shuffle", "deal", "flop", "win", "collect", "count", "think", "clear", "luck"]
RAIL = [638, 638, 638, 638, 635, 635, 635, 635, 638, 638]     # the rail's outer edge in each panel (rows 3 and 4 are a row shorter)
SCALE = 0.6                                                  # of the 4x pixels: plenty for a phone
# In two panels (good luck, and announcing the winner) her hands are off the table, so she stops where the sheet's own plank
# starts, about 30 rows above RAIL, and sand would show between her and our rail. There she carries on straight down to RAIL
# (as if behind the rail): the last solid row of her, a little darker towards the rail. (The sheet can't give that strip: its
# plank is in front of her there.)
MEND = ("luck", "win")
os.makedirs(OUT, exist_ok=True)

def grow(m):
    p = np.pad(m, 1); return p[1:-1, 1:-1] | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
def connected(mask, seed):
    """the part of mask joined to seed (worked out at a quarter of the size, then grown back)"""
    small = mask[::4, ::4]; reach = np.zeros_like(small); reach[seed[1] // 4, seed[0] // 4] = True; n0 = -1
    while True:
        reach = grow(reach) & small; n = int(reach.sum())
        if n == n0: break
        n0 = n
    big = np.repeat(np.repeat(reach, 4, 0), 4, 1)[:mask.shape[0], :mask.shape[1]]
    for _ in range(4): big = grow(big)
    return big & mask

boxes = {}
for k, name in enumerate(NAMES):
    im = np.asarray(Image.open(os.path.join(SRC, f"c{k + 1}.png")).convert("RGBA")).astype(np.float32)
    a = im[..., 3] / 255; H, W = a.shape; YY = np.mgrid[0:H, 0:W][0]
    rail = RAIL[k]
    if name in MEND:
        top = next(y for y in range(rail, rail - 90, -1)        # the lowest row that's still all her (a few rows above the cut)
                   if (a[y] > 0.5).sum() > 300 and np.median(a[y][a[y] > 0.5]) > 0.99) - 3
        n = rail + 2 - top
        shade = np.linspace(1, 0.78, n)[:, None, None]
        im[top:rail + 2, :, :3] = im[top, :, :3][None] * shade
        a[top:rail + 2] = a[top][None, :]
        print("  %s carried on down from row %d to the rail (%d rows)" % (name, top, n))
    # below the rail the model leaves a faint ghost of the table and of things on it: only what's solid stays
    low = YY > rail - 6
    a = np.where(low, np.clip((a - 0.45) / 0.4, 0, 1), a)
    # only what's joined to her (from her face down): a stack of chips standing on its own goes
    ys, xs = np.where(a > 0.5); top = ys.min(); cx = int(xs[ys < top + 40].mean())
    keep = connected(a > 0.3, (cx, top + 60))
    a = a * keep
    ys, xs = np.where(a > 0.02)
    x0, x1, y0, y1 = max(0, xs.min() - 3), min(W, xs.max() + 4), max(0, ys.min() - 3), min(H, ys.max() + 4)
    rgba = np.dstack([im[..., :3], a * 255]).clip(0, 255).astype(np.uint8)[y0:y1, x0:x1]
    out = Image.fromarray(rgba, "RGBA")
    out = out.resize((round(out.width * SCALE), round(out.height * SCALE)), Image.LANCZOS)
    # the model keeps a hair of the sheet's pale background outside her ink outline: one pixel off the edge takes it away
    o = np.asarray(out).copy(); al = np.pad(o[..., 3], 1, mode="edge")
    o[..., 3] = np.minimum.reduce([al[1:-1, 1:-1], al[:-2, 1:-1], al[2:, 1:-1], al[1:-1, :-2], al[1:-1, 2:]])
    out = Image.fromarray(o, "RGBA")
    path = os.path.join(OUT, name + ".webp")
    out.save(path, "WEBP", quality=80, method=6)
    if CHECK:
        bg = Image.new("RGBA", out.size, (255, 0, 255, 255)); bg.alpha_composite(out); bg.save(os.path.join(CHECK, name + ".png"))
    # where it goes, in the 4x pixels: from the middle of the panel (x) and from the rail (y)
    boxes[name] = [int(x0 - W // 2), int(y0 - rail), int(x1 - x0), int(y1 - y0)]
    print("img/poker/dealer/%-12s %4dx%-4d %6.1f KB" % (name + ".webp", out.width, out.height, os.path.getsize(path) / 1024))
print("PK_DLR_BOX =", json.dumps(boxes, separators=(",", ":")))
