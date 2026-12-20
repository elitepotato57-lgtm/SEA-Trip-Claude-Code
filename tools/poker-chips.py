#!/usr/bin/env python3
"""The poker chips (20 Dec 2026), from Dylan's picture of a wooden chip with a gold border and a "50", shown flipping
in five steps (tools/poker-art/chip.jpg, 1024 x 1024; not in the repository, like the mockups). Run from the repo root:
    python3 tools/poker-chips.py        (CHECK=<folder> also saves PNGs to look at)
Writes img/poker/chips.webp (the chip face on: blank, then every value, 128 x 128 each, side by side) and
img/poker/chips-lie.webp (the same chips lying on the felt, seen from your seat: the face squashed and the edge below it,
128 x 74 each). The values are in Cinzel (fonts/cinzel.woff2), gold like the "50" in the picture. The app turns them
over itself (css/app.css: a front, a back and gold layers between them for the edge)."""
import os
from collections import deque
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "tools", "poker-art", "chip.jpg")
OUT = os.path.join(ROOT, "img", "poker")
FONT = os.path.join(ROOT, "fonts", "cinzel.woff2")
CHECK = os.environ.get("CHECK")
VALUES = ["", "5", "10", "25", "50", "100", "250", "500", "1K", "5K", "10K", "25K", "100K", "250K", "1M"]   # js/poker.js PK_CHIPS
CELL = 128

pic = np.asarray(Image.open(SRC).convert("RGB")).astype(np.float32)

# ---------- the chip face on (the first of the five), cut off the dark background ----------
def cut(x0, x1, y0=409, y1=617, m=6, bg=np.array([35.0, 35.0, 35.0])):
    a0, a1, b0, b1 = x0 - m, x1 + m, y0 - m, y1 + m
    im = pic[b0:b1, a0:a1]
    d = np.sqrt(((im - bg) ** 2).sum(axis=2))
    ramp = np.clip((d - 10) / 30, 0, 1)
    h, w = d.shape; low = d < 22
    out = np.zeros((h, w), bool); q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if low[y, x] and not out[y, x]: out[y, x] = True; q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if low[y, x] and not out[y, x]: out[y, x] = True; q.append((y, x))
    while q:                                     # the background is what's reachable from the border through dark pixels
        y, x = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            yy, xx = y + dy, x + dx
            if 0 <= yy < h and 0 <= xx < w and low[yy, xx] and not out[yy, xx]: out[yy, xx] = True; q.append((yy, xx))
    alpha = np.where(out, 0.0, 1.0)
    edge = out & (np.roll(~out, 1, 0) | np.roll(~out, -1, 0) | np.roll(~out, 1, 1) | np.roll(~out, -1, 1))
    alpha = np.where(edge, ramp, alpha)
    a = alpha[..., None]
    rgb = np.where(a > 0.02, (im - bg * (1 - a)) / np.maximum(a, 0.02), im)
    return np.clip(rgb, 0, 255), alpha

rgb, alpha = cut(39, 245)
h, w = alpha.shape
# its "50" painted out: in the plain wood disc in the middle every gold pixel (and a little round it) is filled down its
# own column from the wood above and below it (the grain runs up and down), with a touch of the grain's own noise
cy, cx = (h - 1) / 2, (w - 1) / 2
yy, xx = np.mgrid[0:h, 0:w]; r = np.hypot(yy - cy, xx - cx)
lum = rgb.mean(axis=2)
gold = (lum > 78) | ((rgb[..., 0] - rgb[..., 2]) > 45) & (lum > 60)
inner = r < 41
m = gold & inner
for _ in range(2): m = m | np.roll(m, 1, 0) | np.roll(m, -1, 0) | np.roll(m, 1, 1) | np.roll(m, -1, 1)
m &= r < 42
blank = rgb.copy(); rng = np.random.default_rng(3)
for x in range(w):
    ys = np.where(inner[:, x])[0]
    if not len(ys): continue
    good = ys[~m[ys, x]]
    if len(good) < 2: continue
    for y in ys[m[ys, x]]:
        above = good[good < y]; below = good[good > y]
        if len(above) and len(below):
            a, b = above[-1], below[0]; t = (y - a) / (b - a)
            blank[y, x] = rgb[a, x] * (1 - t) + rgb[b, x] * t
        else:
            blank[y, x] = rgb[(above[-1] if len(above) else below[0]), x]
        blank[y, x] += rng.normal(0, 2.2)
# square, centred on the chip
S = max(h, w); sq = np.zeros((S, S, 4), np.float32)
oy, ox = (S - h) // 2, (S - w) // 2
sq[oy:oy + h, ox:ox + w, :3] = blank; sq[oy:oy + h, ox:ox + w, 3] = alpha * 255
BLANK = Image.fromarray(np.clip(sq, 0, 255).astype(np.uint8), "RGBA")

# ---------- a value in gold Cinzel: a light-to-deep gradient, a dark rim and a soft shadow, as on the "50" ----------
def face(txt, SS=4):
    W = S * SS
    big = np.asarray(BLANK.resize((W, W), Image.LANCZOS)).astype(np.float32)
    if not txt: return BLANK.resize((CELL, CELL), Image.LANCZOS)
    size = {1: 76, 2: 66, 3: 50, 4: 40}.get(len(txt), 34) * SS
    f = ImageFont.truetype(FONT, size); f.set_variation_by_axes([700])
    mk = Image.new("L", (W, W), 0); d = ImageDraw.Draw(mk)
    bb = d.textbbox((0, 0), txt, font=f, anchor="ls")
    x = (W - (bb[2] - bb[0])) / 2 - bb[0]; y = W / 2 + (bb[3] - bb[1]) / 2 - 2 * SS
    d.text((x, y), txt, font=f, fill=255, anchor="ls")
    mask = np.asarray(mk).astype(np.float32) / 255
    rows = np.where(mask.max(axis=1) > 0)[0]; t0, t1 = rows.min(), rows.max()
    g = np.clip((np.arange(W)[:, None] - t0) / max(1, t1 - t0), 0, 1)
    fill = np.array([246, 214, 150]) * (1 - g[..., None]) + np.array([186, 136, 66]) * g[..., None]
    rim = np.asarray(mk.filter(ImageFilter.MaxFilter(2 * SS + 1))).astype(np.float32) / 255
    sh = np.asarray(mk.filter(ImageFilter.MaxFilter(2 * SS + 1)).filter(ImageFilter.GaussianBlur(2 * SS))).astype(np.float32) / 255
    sh = np.roll(sh, 2 * SS, axis=0)
    c = big[..., :3] * (1 - 0.55 * sh[..., None])
    c = c * (1 - rim[..., None]) + np.array([52, 30, 14]) * rim[..., None]
    c = c * (1 - mask[..., None]) + fill * mask[..., None]
    return Image.fromarray(np.dstack([c, big[..., 3]]).clip(0, 255).astype(np.uint8), "RGBA").resize((CELL, CELL), Image.LANCZOS)

faces = [face(v) for v in VALUES]

# ---------- lying on the felt: the face squashed to half its height, the edge below it ----------
# The edge is the one in the edge-on picture: wood panels between gold inlays of three lines, gold borders top and bottom
LH, BAND = 64, 9                                  # the face's height lying down and the edge's (in a 128 px cell)
LIE_H = LH + BAND + 1
def lying(fc, SS=4):
    W, Hh = CELL * SS, LIE_H * SS
    top = np.asarray(fc.resize((W, LH * SS), Image.LANCZOS)).astype(np.float32)
    out = np.zeros((Hh, W, 4), np.float32)
    ys, xs = np.mgrid[0:Hh, 0:W].astype(np.float32)
    ax, ay = W / 2 - 0.5 * SS, LH * SS / 2 - 0.5 * SS; cx_, cy_ = W / 2, LH * SS / 2
    u = np.clip((xs + 0.5 - cx_) / ax, -1, 1)
    low = cy_ + ay * np.sqrt(1 - u ** 2)           # the lower edge of the face, for each column
    inside_x = np.abs(xs + 0.5 - cx_) <= ax
    band = inside_x & (ys + 0.5 >= low - SS) & (ys + 0.5 <= low + BAND * SS)
    phi = np.arccos(u)                             # round the edge: 0 at the right, pi at the left
    tau = np.clip((ys + 0.5 - low) / (BAND * SS), 0, 1)      # down the edge
    seg = np.mod(phi / np.pi * 5.0, 1.0)           # five panels across the half you see
    wood = np.array([104, 66, 42]); goldc = np.array([238, 206, 150]); line = np.array([150, 108, 58])
    col = np.where((seg < 0.62)[..., None], wood, goldc).astype(np.float32)
    stripes = (seg >= 0.62) & (np.mod((seg - 0.62) / 0.38 * 3.0, 1.0) < 0.32)
    col = np.where(stripes[..., None], line, col)
    border = (tau < 0.2) | (tau > 0.82)
    col = np.where(border[..., None], goldc, col)
    shade = 0.5 + 0.5 * np.sin(phi)                # light from the front: the sides of the edge go darker
    shade = shade * (1 - 0.25 * tau)
    col = col * shade[..., None]
    a_band = band.astype(np.float32)
    out[..., :3] = col; out[..., 3] = a_band * 255
    # the face on top
    ta = top[..., 3:4] / 255
    pad = np.zeros((Hh, W, 4), np.float32); pad[:LH * SS] = top
    pa = pad[..., 3:4] / 255
    out[..., :3] = out[..., :3] * (1 - pa) + pad[..., :3] * pa
    out[..., 3] = np.maximum(out[..., 3], pad[..., 3])
    im = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGBA")
    return im.resize((CELL, LIE_H), Image.LANCZOS)

lies = [lying(f) for f in faces]

def strip(ims, name, q=84):
    W = sum(i.width for i in ims); H = ims[0].height
    out = Image.new("RGBA", (W, H), (0, 0, 0, 0)); x = 0
    for i in ims: out.alpha_composite(i, (x, 0)); x += i.width
    path = os.path.join(OUT, name); out.save(path, "WEBP", quality=q, method=6)
    if CHECK:
        bg = Image.new("RGBA", out.size, (40, 90, 60, 255)); bg.alpha_composite(out)
        bg.convert("RGB").save(os.path.join(CHECK, name.rsplit(".", 1)[0] + ".png"))
    print("img/poker/%-15s %4dx%-4d %6.1f KB" % (name, W, H, os.path.getsize(path) / 1024))

strip(faces, "chips.webp")
strip(lies, "chips-lie.webp")
