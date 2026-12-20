#!/usr/bin/env python3
"""Five Changs in an ice bucket (Dylan, 20 Dec 2026: "5 in an ice bucket top left, in line roughly with the girl's necklace").

The bottle is the right-hand one of the mockup's pair (img/poker/chang.webp, cut by tools/poker-art.py); the galvanised bucket,
its ice and the drops are drawn here. Writes img/poker/ice.webp at twice the mockup's pixels (trimmed; shown at half its size in mockup pixels).
Run from the repo root: python3 tools/poker-ice.py
"""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

S = 4                                    # drawn at 4x the stored size, then shrunk (smooth edges)
W, H = 400, 440                          # stored size (2 x the mockup pixels it's shown at)
w, h = W * S, H * S
rng = np.random.default_rng(5)

bottle = Image.open("img/poker/chang.webp").convert("RGBA").crop((66, 26, 124, 168))
canvas = Image.new("RGBA", (w, h), (0, 0, 0, 0))

# the bucket: a tapered tub, wider at the top, on the sand at the bottom of the picture
cx = w // 2
top_y, bot_y = int(h * 0.52), int(h * 0.84)
top_hw, bot_hw = int(w * 0.40), int(w * 0.31)
rim_ry = int(h * 0.055)

def steel(x_rel):
    """galvanised steel lit from the upper left: bright band, darker towards the sides"""
    t = np.clip(x_rel, -1, 1)
    base = 150 + 70 * np.exp(-((t + 0.35) / 0.28) ** 2) + 25 * np.exp(-((t - 0.55) / 0.2) ** 2) - 55 * t ** 6
    return base

# shadow on the sand
sh = Image.new("L", (w, h), 0)
ImageDraw.Draw(sh).ellipse((cx - bot_hw * 1.25, bot_y - rim_ry * 1.1, cx + bot_hw * 1.45, bot_y + rim_ry * 1.3), fill=120)
sh = sh.filter(ImageFilter.GaussianBlur(14 * S))
shadow = Image.new("RGBA", (w, h), (70, 45, 20, 0)); shadow.putalpha(sh)
canvas.alpha_composite(shadow)

# inside of the bucket (seen over the far rim)
inner = Image.new("RGBA", (w, h), (0, 0, 0, 0))
ImageDraw.Draw(inner).ellipse((cx - top_hw, top_y - rim_ry, cx + top_hw, top_y + rim_ry), fill=(88, 92, 96, 255))
canvas.alpha_composite(inner)
d0 = ImageDraw.Draw(canvas)
d0.arc((cx - top_hw - 3 * S, top_y - rim_ry - 3 * S, cx + top_hw + 3 * S, top_y + rim_ry + 3 * S), 180, 360, fill=(175, 180, 186, 255), width=6 * S)

# five bottles: three at the back, two in front, leaning out like they've been dropped in
bw = int(w * 0.215)
bh = int(bw * bottle.height / bottle.width)
spots = [(-0.52, -15, 0.30), (0.0, -2, 0.26), (0.52, 14, 0.31), (-0.25, -7, 0.40), (0.27, 8, 0.39)]   # x, lean, how far down
def put(i):
    x, lean, down = spots[i]
    b = bottle.resize((bw, bh), Image.LANCZOS).rotate(-lean, resample=Image.BICUBIC, expand=True)
    px = int(cx + x * top_hw - b.width / 2)
    py = int(top_y - bh * (1 - down) - (b.height - bh) / 2)
    canvas.alpha_composite(b, (px, max(py, 0)))
for i in range(3): put(i)

# ice: a heap of cubes level with the rim, between the rows and in front
def cube(d, x, y, s, a):
    pts = []
    for k in range(4):
        t = np.radians(a + 90 * k + 45)
        pts.append((x + s * np.cos(t), y + s * 0.8 * np.sin(t)))
    d.polygon(pts, fill=(196, 222, 236, 225), outline=(120, 160, 186, 255), width=S)
    d.polygon([pts[2], pts[3], (x, y)], fill=(150, 190, 214, 210))                    # the shaded face
    d.polygon([pts[0], pts[1], (x, y)], fill=(238, 248, 252, 230))                    # the lit face
    d.ellipse((x - s * 0.30, y - s * 0.40, x - s * 0.02, y - s * 0.22), fill=(255, 255, 255, 240))
def ice_layer(n, y0, y1, spread):
    lay = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(lay)
    for _ in range(n):
        x = cx + rng.uniform(-spread, spread) * top_hw
        y = rng.uniform(y0, y1)
        cube(d, x, y, rng.uniform(0.045, 0.065) * w, rng.uniform(0, 90))
    return lay
canvas.alpha_composite(ice_layer(30, top_y - rim_ry * 1.4, top_y - rim_ry * 0.2, 0.85))
for i in (3, 4): put(i)
canvas.alpha_composite(ice_layer(26, top_y - rim_ry * 0.9, top_y + rim_ry * 0.4, 0.9))

# the front of the bucket: steel shaded across, two ribs, covering the bottles' feet
yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
frac = (yy - top_y) / (bot_y - top_y)
hw_at = top_hw + (bot_hw - top_hw) * frac
xr = (xx - cx) / np.maximum(hw_at, 1)
ell_top = top_y + rim_ry * np.sqrt(np.clip(1 - xr ** 2, 0, 1))
ell_bot = bot_y + rim_ry * 0.8 * np.sqrt(np.clip(1 - xr ** 2, 0, 1))
inside = (np.abs(xr) <= 1) & (yy >= ell_top) & (yy <= ell_bot)
v = steel(xr)
for rib in (0.30, 0.72):                                                               # pressed ribs round the tub
    ry = top_y + rib * (bot_y - top_y) + rim_ry * np.sqrt(np.clip(1 - xr ** 2, 0, 1))
    v = v + 38 * np.exp(-((yy - ry + 7 * S) / (4 * S)) ** 2) - 45 * np.exp(-((yy - ry - 6 * S) / (4 * S)) ** 2)
v = v + rng.normal(0, 5, v.shape)                                                      # the zinc's spangle
rgb = np.stack([v * 0.96, v * 0.99, v * 1.03], -1)
front = np.zeros((h, w, 4), np.float32); front[..., :3] = np.clip(rgb, 0, 255); front[..., 3] = inside * 255
canvas.alpha_composite(Image.fromarray(front.astype(np.uint8)))

# the rolled rim, front half, and the drops of water running down
d = ImageDraw.Draw(canvas)
d.arc((cx - top_hw - 3 * S, top_y - rim_ry - 3 * S, cx + top_hw + 3 * S, top_y + rim_ry + 3 * S), 0, 180, fill=(235, 238, 242, 255), width=7 * S)
for side in (-1, 1):                                                                   # the handles' lugs
    hx = cx + side * (top_hw + 0 * S)
    d.ellipse((hx - 9 * S, top_y + 14 * S, hx + 9 * S, top_y + 32 * S), fill=(120, 124, 130, 255), outline=(220, 224, 228, 255), width=2 * S)
for _ in range(22):
    x = cx + rng.uniform(-0.85, 0.85) * bot_hw
    y = rng.uniform(top_y + rim_ry * 1.4, bot_y - 6 * S)
    r = rng.uniform(1.2, 2.4) * S
    d.ellipse((x - r, y - r * 1.3, x + r, y + r * 1.3), fill=(110, 116, 124, 170))
    d.ellipse((x - r * 0.3, y - r * 0.9, x + r * 0.3, y - r * 0.3), fill=(255, 255, 255, 240))

out = canvas.resize((W, H), Image.LANCZOS)
out = out.crop(out.getbbox())                                                          # no empty margin
out.save("img/poker/ice.webp", quality=88, method=6)
print("img/poker/ice.webp", out.size)
