#!/usr/bin/env python3
"""Cuts the poker table's pictures out of Dylan's three mockups (tools/poker-art/m1.jpg, m2.jpg, m3.jpg; 19 Dec 2026)
into img/poker/. Run from the repo root:  python3 tools/poker-art.py   (CHECK=<folder> also saves PNGs to look at)
The mockups aren't in the repository (they have friends' photos in them and the repository is the public site): ask Dylan
for them and save them as tools/poker-art/m1.jpg (the winner and the raise board), m2.jpg and m3.jpg (your turn), 756 x 1344.

The three mockups are the same picture with different things on the table, so the cleaning starts from the median of
the three (anything only one of them has goes). What's left (the faces, name plates, chips, cards, words on the felt and
on the buttons) is painted out: wood is carried on along its grain, felt and sand are refilled with their own texture
over the light and shade around the hole. Everything the app draws itself (seats, cards, chips, amounts, the buttons'
words) goes on top in js/poker.js and css/app.css, at the same places. Coordinates are the mockups' pixels (756 x 1344)."""
import os
import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "tools", "poker-art")
OUT = os.environ.get("OUT") or os.path.join(ROOT, "img", "poker")
CHECK = os.environ.get("CHECK")

def load(n): return np.asarray(Image.open(os.path.join(SRC, n)).convert("RGB")).astype(np.float32)
M1, M2, M3 = load("m1.jpg"), load("m2.jpg"), load("m3.jpg")
MED = np.median(np.stack([M1, M2, M3]), axis=0).astype(np.float32)
MED23 = (M2 + M3) / 2                       # the bottom (m1 has the raise panel there)
H, W = MED.shape[:2]

# ---------- helpers ----------
def box_blur(a, r, axis):
    if r < 1: return a
    pad = [(0, 0)] * a.ndim; pad[axis] = (r + 1, r)
    c = np.cumsum(np.pad(a, pad, mode="edge"), axis=axis, dtype=np.float64)
    n = a.shape[axis]
    return ((np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), axis=axis) - np.take(c, np.arange(0, n), axis=axis)) / (2 * r + 1)).astype(np.float32)
def blur(a, r):
    for _ in range(3): a = box_blur(box_blur(a, r, 0), r, 1)
    return a
def nblur(a, known, r):
    """blur of the known pixels only: the light and shade around a hole without what's in it"""
    k = known.astype(np.float32)[..., None]
    return blur(a * k, r) / np.maximum(blur(k, r), 1e-4)
def pushpull(a, known):
    """fills the unknown pixels smoothly from the known ones (coarse to fine)"""
    a = a.astype(np.float32); w = known.astype(np.float32)
    pyr = []; I, Wt = a * w[..., None], w
    while min(I.shape[:2]) > 1:
        pyr.append((I, Wt))
        h, ww = I.shape[:2]; h2, w2 = (h + 1) // 2, (ww + 1) // 2
        Ip = np.zeros((h2 * 2, w2 * 2, I.shape[2]), np.float32); Ip[:h, :ww] = I
        Wp = np.zeros((h2 * 2, w2 * 2), np.float32); Wp[:h, :ww] = Wt
        Is = Ip.reshape(h2, 2, w2, 2, -1).sum((1, 3)); Ws = Wp.reshape(h2, 2, w2, 2).sum((1, 3))
        wn = np.minimum(Ws, 1.0); I, Wt = Is / np.maximum(Ws, 1e-6)[..., None] * wn[..., None], wn
    cur = I / np.maximum(Wt, 1e-6)[..., None]
    for I, Wt in reversed(pyr):
        h, ww = I.shape[:2]
        ys = (np.arange(h) + 0.5) / 2 - 0.5; xs = (np.arange(ww) + 0.5) / 2 - 0.5
        up = sample(cur, np.broadcast_to(xs[None], (h, ww)), np.broadcast_to(ys[:, None], (h, ww)))
        cur = I / np.maximum(Wt, 1e-6)[..., None] * Wt[..., None] + up * (1 - Wt[..., None])
    return cur
def relax(a, mask, it=40):
    a = a.copy()
    for _ in range(it):
        p = np.pad(a, ((1, 1), (1, 1), (0, 0)), mode="edge")
        a[mask] = ((p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]) / 4)[mask]
    return a
def canvas(shape, fn, ss=4):
    im = Image.new("L", (shape[1] * ss, shape[0] * ss), 0)
    fn(ImageDraw.Draw(im), ss)
    return np.asarray(im.resize((shape[1], shape[0]), Image.LANCZOS)).astype(np.float32) / 255
def m_ellipse(shape, cx, cy, rx, ry=None):
    ry = rx if ry is None else ry
    return canvas(shape, lambda d, s: d.ellipse([(cx - rx) * s, (cy - ry) * s, (cx + rx) * s, (cy + ry) * s], fill=255))
def m_rrect(shape, x0, y0, x1, y1, r):
    return canvas(shape, lambda d, s: d.rounded_rectangle([x0 * s, y0 * s, x1 * s, y1 * s], r * s, fill=255))
def m_poly(shape, pts):
    return canvas(shape, lambda d, s: d.polygon([(x * s, y * s) for x, y in pts], fill=255))
def soft(m, r):
    """a mask grown and softened by about r pixels"""
    return np.clip(blur(m.astype(np.float32), max(1, int(r))) * 2.2, 0, 1)
def dilate(m, r):
    m = m.astype(bool)
    for _ in range(r):
        p = np.pad(m, 1); m = p[1:-1, 1:-1] | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
    return m
def mix(dst, src, alpha):
    a = np.clip(alpha, 0, 1)[..., None]; return dst * (1 - a) + src * a
def tile_like(patch, h, w, ox=0, oy=0):
    ph, pw = patch.shape[:2]
    m = np.concatenate([patch, patch[::-1]], 0); m = np.concatenate([m, m[:, ::-1]], 1)
    return m[(np.arange(h) + oy) % (2 * ph)][:, (np.arange(w) + ox) % (2 * pw)]
def luma(a): return a[..., 0] * .299 + a[..., 1] * .587 + a[..., 2] * .114
def texture_fill(img, hole, patch, r=5, amt=1.0):
    """the light and shade from around the hole, the fine texture from a clean patch"""
    hard = hole > 0.01
    low = relax(pushpull(nblur(img, ~hard, r), ~hard), hard, 30)
    det = (patch - blur(patch, r)) * amt
    return mix(img, low + tile_like(det, img.shape[0], img.shape[1]), hole)
def smooth_fill(img, hole):
    """thin holes (letters): filled from right round them"""
    hard = hole > 0.01
    return mix(img, relax(pushpull(img, ~hard), hard, 60), hole)
def row_fill(img, hole, patch=None, r=3, amt=1.0):
    """wood with the grain running across: each row of the hole from its own two ends, plus grain"""
    out = img.copy(); hard = hole > 0.01; sm = blur(img, 1)
    for y in range(img.shape[0]):
        xs = np.where(hard[y])[0]
        if not len(xs): continue
        for run in np.split(xs, np.where(np.diff(xs) > 1)[0] + 1):
            x0, x1 = run[0] - 1, run[-1] + 1
            a = sm[y, max(x0, 0)]; b = sm[y, min(x1, img.shape[1] - 1)]
            if x0 < 0: a = b
            if x1 > img.shape[1] - 1: b = a
            t = (np.arange(x0 + 1, x1) - x0) / max(1, x1 - x0)
            out[y, x0 + 1:x1] = a[None] * (1 - t[:, None]) + b[None] * t[:, None]
    if patch is not None:
        out = out + tile_like((patch - blur(patch, r)) * amt, img.shape[0], img.shape[1]) * hard[..., None]
    return mix(img, out, hole)
def sample(img, xs, ys):
    xs = np.clip(xs, 0, img.shape[1] - 1.001); ys = np.clip(ys, 0, img.shape[0] - 1.001)
    x0 = np.floor(xs).astype(int); y0 = np.floor(ys).astype(int); fx = (xs - x0)[..., None]; fy = (ys - y0)[..., None]
    return (img[y0, x0] * (1 - fx) + img[y0, x0 + 1] * fx) * (1 - fy) + (img[y0 + 1, x0] * (1 - fx) + img[y0 + 1, x0 + 1] * fx) * fy
def crop(a, box):
    x0, y0, x1, y1 = box; return a[y0:y1, x0:x1].copy()
def text_mask(img, box, test, grow_by=2, shape=None):
    """the letters (or icon) in a box: the pixels that pass test(rgb, luma), grown a little to take their edges and shadow"""
    m = np.zeros(img.shape[:2], bool); x0, y0, x1, y1 = box
    sub = img[y0:y1, x0:x1]; m[y0:y1, x0:x1] = test(sub, luma(sub))
    return dilate(m, grow_by).astype(np.float32)
def save(arr, name, alpha=None, q=88, size=None, lossless=False):
    im = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB")
    if alpha is not None: im.putalpha(Image.fromarray(np.clip(alpha * 255, 0, 255).astype(np.uint8), "L"))
    if size: im = im.resize(size, Image.LANCZOS)
    path = os.path.join(OUT, name)
    im.save(path, "WEBP", quality=q, method=6, lossless=lossless)
    if CHECK: im.save(os.path.join(CHECK, name.rsplit(".", 1)[0] + ".png"))
    print("img/poker/%-14s %4dx%-4d %6.1f KB" % (name, im.width, im.height, os.path.getsize(path) / 1024))

def quilt(srcs, h, w, tile=40, seed=7):
    """a texture of any size from random squares of the given (high-pass) texture samples, blended so the
    fine grain keeps its strength (sine windows at half overlap: the squared weights add up to one)"""
    rng = np.random.default_rng(seed); st = tile // 2
    win1 = np.sin(np.linspace(0, np.pi, tile + 2)[1:-1]); win = np.outer(win1, win1)
    out = np.zeros((h + 2 * tile, w + 2 * tile, 3), np.float32); ws = np.zeros(out.shape[:2], np.float32)
    for y in range(0, h + tile, st):
        for x in range(0, w + tile, st):
            src = srcs[rng.integers(len(srcs))]
            sy = rng.integers(0, src.shape[0] - tile); sx = rng.integers(0, src.shape[1] - tile)
            out[y:y + tile, x:x + tile] += win[..., None] * src[sy:sy + tile, sx:sx + tile]; ws[y:y + tile, x:x + tile] += win ** 2
    out = out / np.sqrt(np.maximum(ws, 1e-3))[..., None]
    return out[tile:tile + h, tile:tile + w]
def highpass(img, box, r=6):
    a = crop(img, box); return a - blur(a, r)
def fill_from(img, hole, srcs, r=6, seed=7, tile=40, known=None, amt=1.0):
    """a hole filled with the light and shade from round it (only from the known pixels, if given) and the grain
    of the texture samples"""
    hard = hole > 0.01; kn = ~hard if known is None else (~hard & known)
    low = relax(pushpull(nblur(img, kn, r), kn), hard, 40)
    return mix(img, low + quilt(srcs, img.shape[0], img.shape[1], tile, seed) * amt, hole)
def flood(mask, x, y):
    reach = np.zeros_like(mask); reach[y, x] = True; n0 = 0
    while True:
        reach = dilate(reach, 1) & mask; n = int(reach.sum())
        if n == n0: return reach
        n0 = n
def hull(points):
    pts = sorted(set(points))
    if len(pts) < 3: return pts
    cross = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo, up = [], []
    for p in pts:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], p) <= 0: lo.pop()
        lo.append(p)
    for p in reversed(pts):
        while len(up) >= 2 and cross(up[-2], up[-1], p) <= 0: up.pop()
        up.append(p)
    return lo[:-1] + up[:-1]
def erode(m, r): return ~dilate(~m.astype(bool), r)

# ======================================================================================================================
# 1. The scene: the beam, the jungle and the table with the sand round it (rows 0..SCENE_H), everything that moves taken off
# ======================================================================================================================
SCENE_H = 1046
sc = MED[:SCENE_H].copy(); SH = sc.shape[:2]
YY, XX = np.mgrid[0:SH[0], 0:SH[1]]
bright = lambda rgb, l: l > 168
cream = lambda rgb, l: (l > 150) & (rgb[..., 2] > 95)

# the second picture has bare sand where the beers stand
sc = mix(sc, M2[:SCENE_H], soft(m_rrect(SH, 14, 832, 150, 1030, 16), 4))

# the phone's clock, signal, wifi and battery painted on the beam
hole = text_mask(sc, (92, 36, 190, 78), lambda rgb, l: l > 150, 3)
sc = row_fill(sc, soft(hole, 1), crop(sc, (92, 4, 190, 30)), r=2)
hole = np.maximum(text_mask(sc, (532, 38, 630, 74), lambda rgb, l: (rgb[..., 0] - rgb[..., 2] < 45) & (l > 95), 3),
                  m_rrect(SH, 631, 40, 695, 73, 9))
sc = row_fill(sc, soft(hole, 1), crop(sc, (526, 4, 700, 30)), r=2)

# the lines of words in the header (who's playing, the blinds), the words on the Hand pill and the camera drawing
for box in [(30, 182, 300, 216), (30, 228, 304, 266)]:
    sc = smooth_fill(sc, soft(text_mask(sc, box, bright, 3), 1))
for box in [(466, 232, 556, 258), (572, 230, 624, 256)]:
    sc = smooth_fill(sc, soft(text_mask(sc, box, cream, 2), 1))

# ---------- the table's frame ----------
LEFT = lambda y: -0.3688 * y + 307.8          # the frame's outer edge on the two long sides (fitted on their clean parts)
RIGHT = lambda y: 0.3691 * y + 447.1

def along(img, rows, edge, slope, step, band, clean):
    """the long sides under the side seats: the plank carried on along its own length from its clean part"""
    out = img.copy(); y0, y1 = rows; c0, c1 = clean
    for y in range(y0, y1):
        xe = edge(y); xs = np.arange(int(xe - band[0]), int(xe + band[1]) + 1).astype(np.float32)
        acc = np.zeros((len(xs), 3), np.float32); wsum = 0
        for k in (1, 2, 3):
            sy = y - k * step
            if sy < c0 - 12 or sy > c1 + 12: continue
            w = min(1.0, (sy - c0 + 12) / 24, (c1 + 12 - sy) / 24)
            if w <= 0: continue
            acc += w * sample(img, xs + slope * k * step, np.full(xs.shape, float(sy))); wsum += w
        if wsum >= 1: out[y, xs.astype(int)] = acc / wsum
        elif wsum > 0: out[y, xs.astype(int)] = acc + (1 - wsum) * img[y, xs.astype(int)]
    return out
def side(rows, edge, band):
    y0, y1 = rows
    ramp = np.clip(np.minimum((YY - 518) / 12, (725 - YY) / 16), 0, 1)
    return m_poly(SH, [(edge(y0) - band[0], y0), (edge(y0) + band[1], y0), (edge(y1) + band[1], y1), (edge(y1) - band[0], y1)]) * ramp
ROWS = (516, 728)
sc = mix(sc, along(sc, ROWS, LEFT, 0.3688, 95, (16, 60), (440, 532)), side(ROWS, LEFT, (15, 59)))
sc = mix(sc, along(sc, ROWS, RIGHT, -0.3691, 95, (60, 16), (440, 532)), side(ROWS, RIGHT, (59, 15)))

# the top edge, under the top seat: a plank made from the clean stretch of the top-left diagonal, turned level
DIAG = lambda x: -0.47 * x + 482.3            # the top-left diagonal's outer edge
t = np.array([1, -0.47]) / np.hypot(1, 0.47); n = np.array([0.47, 1]) / np.hypot(1, 0.47)
TOP_Y, X0, X1 = 339.5, 318, 446                # the top edge's outer line and the stretch to rebuild
ys, xs = np.mgrid[322:390, X0:X1 + 1].astype(np.float32)
v = ys - TOP_Y; u = (xs - X0) % 70
P0 = np.array([206.0, DIAG(206.0)])
plank = sample(MED, P0[0] + u * t[0] + v * n[0], P0[1] + u * t[1] + v * n[1])
top = sc.copy(); top[322:390, X0:X1 + 1] = plank
band = m_rrect(SH, X0 - 2, TOP_Y - 3, X1 + 2, 388, 2) * np.clip((XX - X0 + 3) / 6, 0, 1)
sc = mix(sc, top, band)
mir = np.roll(sc[:, ::-1], -1, axis=1)          # x -> 755 - x: the top-right corner is the top-left one turned round
sc = mix(sc, mir, m_poly(SH, [(430, 318), (488, 318), (488, 424), (430, 424)]) * np.clip((XX - 431) / 7, 0, 1))

SANDS0 = [highpass(MED, (150, 952, 282, 1010)), highpass(MED, (478, 962, 592, 1010))]
# above the top edge (the top seat's face, its D and its card): smooth sand path, a little grain
above = np.maximum(m_ellipse(SH, 380, 333, 60, 56), m_ellipse(SH, 412, 302, 22))
above = np.maximum(above, m_poly(SH, [(416, 316), (478, 324), (472, 346), (450, 340)])) * (YY < TOP_Y - 1)
sc = fill_from(sc, soft(above, 3), SANDS0, r=5, seed=5, tile=30, amt=.45, known=YY < TOP_Y - 3)

# ---------- sand: the side seats' bits outside the frame, and the ashtray (it is its own picture) ----------
BR = lambda x: 925 - (x - 560) * 0.706        # the bottom-right plank's outer edge
SANDS = [highpass(MED, (150, 952, 282, 1010)), highpass(MED, (478, 962, 592, 1010)), highpass(M2, (16, 900, 150, 1020))]
Lx = np.array([LEFT(y) for y in range(SH[0])])[:, None]; Rx = np.array([RIGHT(y) for y in range(SH[0])])[:, None]
seatL = np.maximum(m_ellipse(SH, 100, 588, 57), m_rrect(SH, 33, 625, 168, 708, 12))
seatR = np.maximum(m_ellipse(SH, 657, 588, 57), m_rrect(SH, 588, 625, 724, 708, 12))
outside = np.maximum(seatL * (XX < Lx - 12), seatR * (XX > Rx + 12))
ASH = np.max(np.stack([m_ellipse(SH, 664, 962, 70, 57), canvas(SH, lambda d, s: d.line([(652 * s, 964 * s), (731 * s, 911 * s)], fill=255, width=19 * s)),
                 canvas(SH, lambda d, s: d.line([(672 * s, 967 * s), (737 * s, 998 * s)], fill=255, width=19 * s)), m_poly(SH, [(626, 912), (626, 872), (718, 804), (718, 912)]) * (YY > BR(XX) + 4)]), 0)
# the smoke where it drifts over the bottom-right plank: the plank carried on along its length
smoke = m_poly(SH, [(626, 880), (640, 828), (668, 800), (700, 790), (712, 830), (690, 880)]) * (YY <= BR(XX) + 6)
sc = mix(sc, sample(sc, XX - 64.0, YY + 45.2), soft(smoke, 2))
sandish = (sc[..., 0] - sc[..., 2] > 64) & (luma(sc) > 120)
sc = fill_from(sc, soft(np.maximum(outside, ASH), 3), SANDS, r=6, seed=3, tile=36, known=sandish)

# ---------- the felt: made again from its own weave and shading, keeping the card slots and the medallion ----------
l = luma(sc); rb = sc[..., 0] - sc[..., 2]
feltish = (rb > 38) & (rb < 68) & (l > 135) & (l < 238)
inner = m_poly(SH, [(318, 372), (440, 372), (590, 432), (650, 600), (690, 760), (520, 905), (240, 905), (64, 760), (104, 600), (165, 432)]) > .5
reach = flood(feltish & inner, 380, 690)
edge_pts = []
for y in range(SH[0]):
    xs_ = np.where(reach[y])[0]
    if len(xs_): edge_pts += [(int(xs_[0]), y), (int(xs_[-1]), y)]
FELT_POLY = hull(edge_pts)
felt = m_poly(SH, FELT_POLY) > .5
SLOTS = m_rrect(SH, 182, 553, 574, 651, 10) > .3
MEDAL = np.maximum(m_ellipse(SH, 378, 934, 64), m_rrect(SH, 300, 868, 458, 1000, 20)) > .3
keep = dilate(SLOTS | MEDAL, 4)
region = erode(felt, 5) & ~keep
FELTS = [highpass(MED, (205, 440, 285, 545)), highpass(MED, (480, 478, 566, 546))]
# shading: a smooth surface fitted to the clean felt
hp = np.abs(l - blur(l[..., None], 4)[..., 0]); busy = blur(hp[..., None], 6)[..., 0] > 5.5
items = np.max(np.stack([m_rrect(SH, 314, 372, 442, 450, 14), m_rrect(SH, 332, 441, 424, 494, 14), m_rrect(SH, 318, 480, 436, 536, 18),
    m_rrect(SH, 442, 406, 560, 466, 18), m_rrect(SH, 280, 446, 482, 566, 20), m_rrect(SH, 222, 654, 536, 736, 12),
    m_rrect(SH, 244, 746, 512, 818, 16), m_rrect(SH, 316, 812, 440, 864, 18), seatL, seatR, m_ellipse(SH, 380, 333, 60, 58),
    m_poly(SH, [(418, 318), (476, 326), (466, 414), (410, 404)])]), 0) > .2
known = erode(felt, 14) & ~dilate(items | keep, 6) & ~busy
ky, kx = np.where(known); sel = np.random.default_rng(1).choice(len(ky), min(len(ky), 30000), replace=False); ky, kx = ky[sel], kx[sel]
def feats(x, y):
    x = (x - 378) / 300; y = (y - 640) / 300
    return np.stack([x ** i * y ** j for i in range(5) for j in range(5 - i)], -1)
coef = np.linalg.lstsq(feats(kx, ky), sc[ky, kx], rcond=None)[0]
shade = (feats(XX.ravel(), YY.ravel()) @ coef).reshape(SH[0], SH[1], 3).astype(np.float32)
res = pushpull(nblur(sc - shade, known, 14), known)
newfelt = shade + res + quilt(FELTS, SH[0], SH[1], 40, 11)
sc = mix(sc, newfelt, np.clip(blur(region.astype(np.float32)[..., None], 3)[..., 0] * 1.15, 0, 1) * felt)

SCENE = sc
if CHECK: Image.fromarray(np.clip(sc, 0, 255).astype(np.uint8)).save(os.path.join(CHECK, "scene-full.png"))
print("felt outline", FELT_POLY)

# ======================================================================================================================
# 1b. The far end made wider, so the dealer can lean on it (20 Dec 2026). The table's narrow far end and its two sloping
#     corners become a long straight edge and two short 45-degree corners: the planks and their rope are carried on from
#     the clean stretch of the top-left diagonal, the brass corner pieces are the old ones turned round, the felt is made
#     again where the old planks were. The table is then its own picture (table.webp) with a shadow drawn under it, and the
#     jungle above it is another (jungle.webp): on the phone the table sits much further down, at the bottom of the screen.
# ======================================================================================================================
def unit(v): v = np.asarray(v, float); return v / np.hypot(*v)
FAR_TL = np.array([230.0, TOP_Y])                # the new top-left corner (outer edge); the top-right one is its mirror
FAR_L1 = np.array([154.9, 414.6])                # where the new corner meets the long side
OLD_L1 = np.array([157.2, 408.4]); OLD_TL = np.array([303.8, TOP_Y])
T_D = unit([1, -0.47]); N_D = unit([0.47, 1])    # along the old diagonal (towards the top) and into the table
SRC0 = np.array([160.0, DIAG(160.0)])            # a point on the old diagonal's outer edge (u = 0)
PA, PL, PF = 42.0, 66.0, 20.0                    # its clean stretch: from u = PA, three twists of the rope (PL), blended over PF
OLD_POLY = [(303.8, 339.5), (451.2, 339.5), (597.8, 408.4), (741.2, 797.1), (505, 966), (250, 966), (13.8, 797.1), (157.2, 408.4)]
NEW_POLY = [tuple(FAR_TL), (755 - FAR_TL[0], TOP_Y), (755 - FAR_L1[0], FAR_L1[1]), (741.2, 797.1), (505, 966), (250, 966), (13.8, 797.1), tuple(FAR_L1)]

def offset_poly(poly, ds):
    """a convex polygon moved in by ds[i] on each edge i (edge i runs from point i to point i+1)"""
    P = np.array(poly, float); n = len(P)
    area = sum(P[i, 0] * P[(i + 1) % n, 1] - P[(i + 1) % n, 0] * P[i, 1] for i in range(n))
    lines = []
    for i in range(n):
        a, b = P[i], P[(i + 1) % n]; t = unit(b - a); nrm = np.array([-t[1], t[0]]) * (1 if area > 0 else -1)
        lines.append((a + nrm * ds[i], t))
    out = []
    for i in range(n):
        (p1, t1), (p2, t2) = lines[i - 1], lines[i]
        s_ = np.linalg.solve(np.array([t1, -t2]).T, p2 - p1)
        out.append(tuple(p1 + s_[0] * t1))
    return out

def far_plank(img, u, v):
    """the far plank's wood and rope at (u along, v into the table), repeating without a seam"""
    w = np.mod(u, PL)
    s1 = sample(img, SRC0[0] + (PA + w) * T_D[0] + v * N_D[0], SRC0[1] + (PA + w) * T_D[1] + v * N_D[1])
    s2 = sample(img, SRC0[0] + (PA + PL + w) * T_D[0] + v * N_D[0], SRC0[1] + (PA + PL + w) * T_D[1] + v * N_D[1])
    k = np.clip(w / PF, 0, 1)[..., None]
    return s2 * (1 - k) + s1 * k

def far_end(SC):
    out = SC.copy(); YYf, XXf = np.mgrid[0:SH[0], 0:SH[1]].astype(np.float32)
    cw = np.zeros(SH, np.float32)
    # the top edge (its left half): u along it from the corner, v down from the outer edge
    u = XXf - FAR_TL[0]; v = YYf - TOP_Y
    m = (v > -3) & (v < 38) & (XXf >= FAR_TL[0] - 12) & (XXf <= 378)
    out[m] = far_plank(SC, u, v)[m]
    # the new corner: from the top-left down-left at 45 degrees
    d = np.stack([XXf - FAR_TL[0], YYf - FAR_TL[1]], -1)
    uc = d @ unit([-1, 1]); vc = d @ unit([1, 1]); lenc = np.hypot(*(FAR_L1 - FAR_TL))
    mc = (vc > -3) & (vc < 38) & (uc > -12) & (uc < lenc + 12)
    out[mc] = far_plank(SC, uc, vc)[mc]
    # the brass corner at the new top-left: the old bottom-left one (135 degrees) turned to fit
    for Vn, Vo, deg in ((FAR_TL, OLD_L1, 25.17),):
        dx, dy = XXf - Vn[0], YYf - Vn[1]; c, s_ = np.cos(np.radians(-deg)), np.sin(np.radians(-deg))
        src = sample(SC, Vo[0] + c * dx - s_ * dy, Vo[1] + s_ * dx + c * dy)
        k = np.clip((48 - np.hypot(dx, dy)) / 8, 0, 1)
        cw = np.maximum(cw, k)
        out = mix(out, src, k)
    # where the new corner meets the long side (Dylan circled it, 20 Dec 2026, third round): the side's own plank and rope
    # carried on up to the corner from one repeat of its pattern further down (50.5 px), meeting the corner's plank on the
    # line that halves the corner, so the outer edge runs straight and the rope has no gap
    T_S = unit(np.array([13.8, 797.1]) - FAR_L1); N_S = np.array([T_S[1], -T_S[0]])       # down the side, into the table
    ds = np.stack([XXf - FAR_L1[0], YYf - FAR_L1[1]], -1); us_ = ds @ T_S; vs_ = ds @ N_S
    # The side's planks are wider than the corner's (its rope 31 px in, the corner's 25): near the corner they narrow,
    # as if further away, so the rope runs on round the corner without a step
    SIDE_K, TAPER = 50.5, 31.0 / 25.0
    tq = np.clip((us_ - 30) / 30, 0, 1); tq = tq * tq * (3 - 2 * tq)
    fq = TAPER + (1 - TAPER) * tq
    vsrc = np.where(vs_ * fq <= 41, vs_ * fq, 41 + (vs_ - 41 / fq))                  # the felt beyond keeps its own size
    side = sample(SC, FAR_L1[0] + (us_ + SIDE_K) * T_S[0] + vsrc * N_S[0], FAR_L1[1] + (us_ + SIDE_K) * T_S[1] + vsrc * N_S[1])
    ms = ((us_ > 0.22 * vs_) & (vs_ > -4) & (us_ < 66)).astype(np.float32) * np.clip((66 - us_) / 8, 0, 1) * np.clip((62 - vs_) / 10, 0, 1)
    rail_s = np.clip((43 - vs_ * fq) / 2, 0, 1)                    # the side's planks and rope; the felt beside them is made
    out = mix(out, side, ms * rail_s); cw = np.maximum(cw, ms * rail_s)   # again below, with the rest of the new felt
    felt_s = ((us_ > 0.22 * vs_ - 2) & (us_ < 66) & (vs_ * fq > 41) & (vs_ < 48)).astype(np.float32) * np.clip((66 - us_) / 8, 0, 1)
    # and its brass: the new top-left corner's plates, opened out from 135 to 155 degrees (each point keeps its distance
    # from the corner; its angle from the first plank is stretched), over the planks and the rope round the corner
    def ang(v): return np.arctan2(v[1], v[0])
    a_out_t, a_in_t = ang(unit(FAR_TL - FAR_L1)), ang(T_S)
    a_out_s, a_in_s = ang([1.0, 0.0]), ang(unit([-1.0, 1.0]))
    r_ = np.hypot(ds[..., 0], ds[..., 1]); th = np.mod(np.arctan2(ds[..., 1], ds[..., 0]) - a_out_t + np.pi, 2 * np.pi) - np.pi
    span_t, span_s = a_in_t - a_out_t, a_in_s - a_out_s
    th_s = a_out_s + th * span_s / span_t
    plate = sample(out, FAR_TL[0] + r_ * np.cos(th_s), FAR_TL[1] + r_ * np.sin(th_s))
    depth = np.minimum(r_ * np.abs(np.sin(th)), r_ * np.abs(np.sin(th - span_t)))
    inside = (th > -0.05) & (th < span_t + 0.05)
    near = np.clip(1 - np.abs(th - span_t / 2) / np.radians(28), 0, 1)               # the rope bends deeper at the corner itself
    kp = inside * np.clip((35 + 14 * near - r_) / 5, 0, 1) * np.clip((31 + 16 * near - depth) / 2, 0, 1)
    out = mix(out, plate, kp); cw = np.maximum(cw, kp)
    # the right half of the far end is the left half in a mirror (the rest of the table stays as it was)
    mir = np.roll(out[:, ::-1], -1, axis=1)
    out = mix(out, mir, np.clip((XXf - 377.0) * 2, 0, 1) * np.clip((500 - YYf) / 20, 0, 1))
    cw = np.maximum(cw, cw[:, ::-1]); felt_s = np.maximum(felt_s, np.roll(felt_s[:, ::-1], -1, axis=1))
    # the felt where the old planks were: a smooth shade fitted to the clean felt (even in x: the table is symmetric),
    # a little darker towards the rim, with the felt's own weave
    deep = [44, 44, 37, 40, 40, 40, 37, 44]                      # how deep the planks are on each edge
    old_in = m_poly(SH, offset_poly(OLD_POLY, deep)) > 0.5
    new_in = m_poly(SH, offset_poly(NEW_POLY, [34, 34, 37, 40, 40, 40, 37, 34]))
    hole = np.maximum(new_in * ~(old_in & (YY < 600)) * (YY < 470), felt_s)
    hole = np.clip(blur(hole[..., None].astype(np.float32), 1)[..., 0] * 1.3, 0, 1) * np.maximum(new_in > 0.2, felt_s > 0.5) * (1 - cw)
    kn = erode(old_in, 14) & (YY < 640) & (YY > 360)
    ky, kx = np.where(kn); sel = np.random.default_rng(2).choice(len(ky), min(len(ky), 20000), replace=False); ky, kx = ky[sel], kx[sel]
    def feats(x, y):
        x = (x - 378) / 300.0; y = (y - 500) / 300.0
        return np.stack([x ** i * y ** j for i in range(4) for j in range(4 - i) if i % 2 == 0], -1)
    low = blur(SC, 5)
    coef = np.linalg.lstsq(feats(kx, ky), low[ky, kx], rcond=None)[0]
    shade = (feats(XXf.ravel(), YYf.ravel()) @ coef).reshape(SH[0], SH[1], 3).astype(np.float32)
    inner = offset_poly(NEW_POLY, [34, 34, 37, 40, 40, 40, 37, 34])
    P = np.stack([XXf, YYf], -1); dist = np.full(SH, 1e9, np.float32)
    for i in range(len(inner)):
        A_, B_ = np.array(inner[i]), np.array(inner[(i + 1) % len(inner)]); AB = B_ - A_
        t_ = np.clip(((P[..., 0] - A_[0]) * AB[0] + (P[..., 1] - A_[1]) * AB[1]) / (AB @ AB), 0, 1)
        dist = np.minimum(dist, np.hypot(P[..., 0] - A_[0] - t_ * AB[0], P[..., 1] - A_[1] - t_ * AB[1]))
    felts = [highpass(SC, (205, 440, 285, 545)), highpass(SC, (480, 478, 566, 546))]
    newf = shade * (1 - 0.07 * np.exp(-dist / 9))[..., None] + quilt(felts, SH[0], SH[1], 40, 11)
    out = mix(out, newf, hole)
    # a dark speck left on the felt
    out = fill_from(out, soft(m_ellipse(SH, 313, 548, 5), 2), felts, r=6, seed=9, tile=30)
    # the outline: the polygon a hair inside the drawn lines, without the sand caught at its sharp corners
    alpha = m_poly(SH, offset_poly(NEW_POLY, [1.3] * 8))
    edge = (alpha > 0.01) & ~(m_poly(SH, offset_poly(NEW_POLY, [4.5] * 8)) > 0.5)
    l_ = luma(out); rb_ = out[..., 0] - out[..., 2]
    sandy = np.maximum(np.clip((l_ - 168) / 14, 0, 1) * np.clip((100 - rb_) / 15, 0, 1), np.clip((out[..., 1] - out[..., 0] + 14) / 10, 0, 1))
    alpha = alpha * (1 - sandy * edge)
    # the bottom medallion and its sticks reach below the bottom plank: they're whatever isn't sand there
    med = np.max(np.stack([m_ellipse(SH, 378.75, 940, 50.5), canvas(SH, lambda d, s: d.line([(379 * s, 940 * s), (327 * s, 991 * s)], fill=255, width=15 * s)),
                           canvas(SH, lambda d, s: d.line([(379 * s, 940 * s), (431 * s, 991 * s)], fill=255, width=15 * s))]), 0) * (YY > 955)
    sand_ = (YY > 960) & (med < 0.01) & (YY < 1040) & (XX > 290) & (XX < 470)
    sand_est = pushpull(nblur(SC, sand_, 3), sand_)
    diff = np.abs(SC - sand_est).sum(2)
    am = np.clip((diff - 26) / 44, 0, 1) * med
    reg = med > 0.01; core = am > 0.5
    am = np.maximum(am, (~flood(~core | ~reg, 300, 1000) & reg & (YY > 958)).astype(np.float32) * (diff > 14))
    alpha = np.maximum(alpha, am)
    return out, alpha

TABLE_RGB, TABLE_A = far_end(SCENE)
# its shadow on the sand: falling towards you, darkest right under the near planks (as in the mockups)
PAD, T_Y0, T_Y1 = 24, 320, 1046                 # the table picture: 24 px of sand-shadow either side, rows T_Y0..T_Y1
def shifted(a, dx, dy):
    out = np.zeros_like(a); h, w = a.shape
    out[max(0, dy):h + min(0, dy), max(0, dx):w + min(0, dx)] = a[max(0, -dy):h - max(0, dy), max(0, -dx):w - max(0, dx)]
    return out
big = np.pad(TABLE_A, ((0, 0), (PAD, PAD)))
s1 = blur(shifted(big, 0, 38)[..., None], 11)[..., 0]
s2 = blur(shifted(big, 0, 6)[..., None], 3)[..., 0]
shadow = 1 - (1 - 0.6 * s1) * (1 - 0.3 * s2)
SHADOW_RGB = np.array([56.0, 30.0, 12.0])
ta = big + (1 - big) * shadow
trgb = np.pad(TABLE_RGB, ((0, 0), (PAD, PAD), (0, 0)), mode="edge")
trgb = (trgb * big[..., None] + SHADOW_RGB * ((1 - big) * shadow)[..., None]) / np.maximum(ta, 1e-4)[..., None]
save(trgb[T_Y0:T_Y1], "table.webp", alpha=ta[T_Y0:T_Y1], q=86)

# the jungle above the table: the scene's top rows with the old table's far end taken off (the sand under it is the
# sand picture with a light wash, in css/app.css), fading out at the bottom
JUNGLE_H = 640
gone = m_poly(SH, offset_poly(OLD_POLY, [-28] * 8)) * (YY >= 300)
ja = (1 - np.clip(blur(gone[..., None], 6)[..., 0] * 1.4, 0, 1)) * np.clip((JUNGLE_H - YY) / 80, 0, 1)
# (saved after the sand, below: the old table's shadow on the path is filled in first)

# ======================================================================================================================
# 2. The tray at the bottom (rows TRAY_Y..1344 of the third picture): the cards, your initial, your tokens and the
#    buttons come off. Your two cards, your face or initial, your tokens and the buttons go on top.
# ======================================================================================================================
TRAY_Y = 994
tr = M3[TRAY_Y:].copy(); TH = tr.shape[:2]
TYY, TXX = np.mgrid[0:TH[0], 0:TH[1]]; ty = lambda y: y - TRAY_Y     # mockup row -> tray row
def tmask(fn): return fn(TH)
tr = mix(tr, M2[TRAY_Y:], soft(m_rrect(TH, 30, 0, 150, ty(1030), 10), 3))          # no beers in the second picture
# the cards: the sand above the rim, the rim, the floor of the tray
cards = m_rrect(TH, 124, ty(1015), 387, ty(1194), 8)
rim_y0, rim_y1 = ty(1039), ty(1063)
sand_part = cards * (TYY < rim_y0 + 1)
TSANDS = [highpass(M3, (150, 952, 282, 1008)), highpass(M2, (16, 900, 150, 1020))]
tr = fill_from(tr, soft(sand_part, 2), TSANDS, r=5, seed=21, tile=30, known=TYY < rim_y0 - 2)
grain = highpass(M3, (400, 1172, 640, 1190), r=3)
tr = row_fill(tr, soft(cards * (TYY >= rim_y0 - 1), 1), None)
tr = tr + tile_like(grain * .8, TH[0], TH[1]) * (cards * (TYY >= rim_y0))[..., None]
tr = mix(tr, M3[TRAY_Y:], 1 - soft(cards, 1)) if False else tr
# the ashtray's foot on the sand
foot = m_ellipse(TH, 664, ty(985), 70, 30) * (TYY < ty(1030))
tr = fill_from(tr, soft(foot, 3), TSANDS, r=5, seed=22, tile=30, known=TYY < rim_y0 - 2)
# your initial and your tokens
tr = smooth_fill(tr, soft(text_mask(tr, (415, ty(1080), 482, ty(1150)), lambda rgb, l: l > 150, 3), 1))
tr = smooth_fill(tr, soft(text_mask(tr, (508, ty(1088), 632, ty(1144)), lambda rgb, l: l > 140, 3), 1))
# the buttons (they're their own pictures): plank behind them
BTN = {"fold": (44, 1209, 258, 1298), "check": (274, 1209, 485, 1298), "raise": (499, 1209, 713, 1298)}
def chamfer(shape, box, c=17, oy=0):
    x0, y0, x1, y1 = box; y0 -= oy; y1 -= oy
    return m_poly(shape, [(x0 + c, y0), (x1 - c, y0), (x1, y0 + c), (x1, y1 - c), (x1 - c, y1), (x0 + c, y1), (x0, y1 - c), (x0, y0 + c)])
bholes = np.max(np.stack([chamfer(TH, (b[0] - 3, b[1] - 3, b[2] + 3, b[3] + 4), 18, TRAY_Y) for b in BTN.values()]), 0)
plank = highpass(M3, (60, 1306, 700, 1336), r=3)
tr = row_fill(tr, soft(bholes, 1), None)
tr = tr + tile_like(plank, TH[0], TH[1]) * soft(bholes, 1)[..., None]
LIT = np.array([214.0, 183.0, 137.0])                     # the sunlit sand beside the table
lowt = blur(tr, 8)
lit_w = np.clip((rim_y0 - 3 - TYY) / 10, 0, 1) * (TYY < rim_y0)
tr = tr + (LIT[None, None] * (1 + 0 * lowt) - lowt) * (lit_w * np.clip(1 - np.abs(TXX - 378) / 330, 0, 1) ** .35)[..., None] * \
     (luma(lowt) < 200)[..., None]
# your cards' spot on the rim: the rim carried on from the clean stretch just right of it (x 389..521: the same rows,
# moved 265 px for the left half and 133 px for the right half), its light and shade matched at the ends
rimfix = cards * (TYY >= ty(1034)) * (TYY < ty(1064))
TXf, TYf = TXX.astype(np.float32), TYY.astype(np.float32)
srcr = mix(sample(tr, TXf + 265, TYf), sample(tr, TXf + 133, TYf), np.clip((TXX - 244) / 24, 0, 1))
la, lb = blur(tr, 2), blur(srcr, 2)
xa, xb = 121, 390
k = np.clip((TXX - xa) / (xb - xa), 0, 1)[..., None]
corr = (la[:, xa:xa + 1] - lb[:, xa:xa + 1]) * (1 - k) + (la[:, xb:xb + 1] - lb[:, xb:xb + 1]) * k
tr = mix(tr, srcr + corr, soft(rimfix, 1))
TRAY = tr
# the sand above the tray is see-through: the sand picture shows there, with the table's shadow on it. The tray's
# outline is its dark line: the first dark pixel down each column between the two posts, and the posts' slanting sides
# (found on the rows where the line is clear, then carried on as straight lines to the picture's edges)
dark = luma(tr) < 105
top = np.zeros(TH[1])                                    # (outside the posts the slanting sides decide)
for x in range(56, 701):
    ys_ = np.where(dark[30:120, x])[0]
    if len(ys_): top[x] = 30 + ys_[0]
def side_line(rows, cols, first):
    pts = []
    for y in rows:
        xs_ = np.where(dark[y, cols[0]:cols[1]])[0]
        if len(xs_): pts.append((y, cols[0] + (xs_[0] if first else xs_[-1])))
    pts = np.array(pts, float); return np.polyfit(pts[:, 0], pts[:, 1], 1), pts
(la_, lb_), lp = side_line(range(58, 100), (0, 120), True)
(ra_, rb2), rp = side_line(range(58, 100), (TH[1] - 120, TH[1]), False)
print("tray sides: left x = %.3f y + %.1f, right x = %.3f y + %.1f" % (la_, lb_, ra_, rb2))
# the beams' dark outer faces go too (Dylan circled them, 20 Dec 2026, third round): the sand comes right up to the beams'
# light tops (their outer edges found by eye: x = 719 + 0.6 (y - 100) on the right, 37 - 0.6 (y - 100) on the left), with
# the beams' shadow on it
left = np.clip(np.maximum(la_ * TYY + lb_, 37 - 0.6 * (TYY - 100)), -2, None)
right = np.clip(np.minimum(ra_ * TYY + rb2, 719 + 0.6 * (TYY - 100)), None, TH[1] + 2)
TRAY_A = np.clip(TYY - top[None, :] + 1, 0, 1) * np.clip(TXX - left + 1, 0, 1) * np.clip(right + 1 - TXX, 0, 1)
d_out = np.maximum(TXX - right, left - TXX).astype(np.float32)
t_sh = 0.5 * np.exp(-np.maximum(d_out, 0) / 5) * (d_out > -1) * np.clip((TYY - 46) / 6, 0, 1)
t_a = TRAY_A + (1 - TRAY_A) * t_sh
TRAY = (TRAY * TRAY_A[..., None] + np.array([56.0, 30.0, 12.0]) * ((1 - TRAY_A) * t_sh)[..., None]) / np.maximum(t_a, 1e-4)[..., None]
save(TRAY, "tray.webp", alpha=t_a, q=84)

# the sand between the scene and the tray (repeats downwards): each column's colour from where the two meet, fresh grain
SAND_H = 160
col = np.broadcast_to(LIT, (W, 3)).astype(np.float32)
def quilt_wrap_y(srcs, h, w, tile=30, seed=31):
    big = quilt(srcs, h + tile, w, tile, seed)
    t = (np.arange(tile) / tile)[:, None, None]
    top = big[:tile] * t + big[h:h + tile] * (1 - t)       # the first rows blend into the last ones, so it repeats
    return np.concatenate([top, big[tile:h]], 0)
sand = col[None] + quilt_wrap_y(TSANDS, SAND_H, W) * .9
save(sand, "sand.webp", q=80)

# the jungle (from section 1b): the old table's shadow on the path, a dark patch right above the dealer's head that Dylan
# circled (20 Dec 2026, third round), is filled from the sand round it, with the sand picture's grain, before it's saved
def gb3(a, r): return blur(a, r)
JB = np.tile(sand, (JUNGLE_H // SAND_H + 1, 1, 1))[:JUNGLE_H]                   # what shows through: the sand picture,
jy = YY[:JUNGLE_H].astype(np.float32); jx = XX[:JUNGLE_H].astype(np.float32)     # with css/app.css's light wash
wash = np.clip(1 - (jy - 330) / 470, 0, 1) * .32
JB = JB * (1 - wash[..., None]) + np.array([255.0, 230, 178]) * wash[..., None]
JR = SCENE[:JUNGLE_H].astype(np.float32)
jgreen = np.clip((JR[..., 1] - JR[..., 0] + 2) / 14, 0, 1)
def softrect(x0, y0, x1, y1, f):
    return np.clip((jx - x0) / f + .5, 0, 1) * np.clip((x1 - jx) / f + .5, 0, 1) * np.clip((jy - y0) / f + .5, 0, 1) * np.clip((y1 - jy) / f + .5, 0, 1)
jblob = softrect(334, 266, 444, 306, 12)
jknown = (jblob < .02) & (jgreen < .5) & (jy > 250) & (jy < 330) & (jx > 290) & (jx < 490)
jlo = gb3(JR, 2)
jfill = nblur(jlo, jknown, 6) * .55 + nblur(jlo, jknown, 14) * .45
jfill = jfill * .6 + jlo[314][None] * .4
JR = JR + (jfill + (JB - gb3(JB, 2)) * .85 + (JR - jlo) * .25 - JR) * jblob[..., None]
save(JR, "jungle.webp", alpha=ja[:JUNGLE_H], q=84)

# ======================================================================================================================
# 3. The pieces the app puts on the table
# ======================================================================================================================
def cut(img, mask, box, name, q=86, lossless=False):
    x0, y0, x1, y1 = box
    save(img[y0:y1, x0:x1], name, alpha=mask[y0:y1, x0:x1], q=q, lossless=lossless)
def unmix(img, bg, a):
    """the colour of something that covers a background a little (alpha a): what it would be on its own"""
    return np.clip((img - (1 - a[..., None]) * bg) / np.maximum(a, 1e-3)[..., None], 0, 255)
FULL = (H, W)

# a face's wooden ring (the face shows through the middle), an initial's wooden disc, a name plate
ring = np.clip(m_ellipse(FULL, 657.5, 589, 52.5) - m_ellipse(FULL, 657.5, 589, 36.5), 0, 1)
cut(M2, ring, (603, 535, 713, 644), "ring.webp")
disc_img = smooth_fill(M2, soft(text_mask(M2, (74, 556, 128, 622), lambda rgb, l: l > 150, 3), 1))
cut(disc_img, m_ellipse(FULL, 100.5, 588.5, 51.5), (47, 535, 155, 643), "disc.webp")
plate_img = M2.copy()
inside = m_rrect(FULL, 603, 636, 712, 694, 6)
plate_img = row_fill(plate_img, soft(inside, 1), None)
def wood_grain(h, w, seed, amp=7.0):
    """fine streaks running across, like the grain in the mockups' dark wood"""
    g = np.random.default_rng(seed).normal(size=(h, w, 1)).astype(np.float32)
    g = box_blur(box_blur(box_blur(g, 14, 1), 14, 1), 1, 0)
    return np.repeat(g / (g.std() + 1e-6) * amp, 3, axis=2) * np.array([1.0, .8, .6])
plate_img = plate_img + wood_grain(H, W, 41) * inside[..., None]
# the ring sits over the plate's top: carry the plate's top edge on underneath it
under = m_ellipse(FULL, 657.5, 589, 53) * (YYF := np.mgrid[0:H, 0:W][0]) .__ge__(626)
plate_img = row_fill(plate_img, soft(under, 1), None)
cut(plate_img, m_rrect(FULL, 595, 628.5, 720, 699.5, 11), (592, 626, 723, 702), "plate.webp")

# the FOLDED stamp and the dealer's D
fold = m_poly(FULL, [(602.5, 589.5), (700.5, 561), (709, 588.5), (611.5, 617.5)])
fold = np.clip(blur(fold[..., None], 1)[..., 0] * 1.6, 0, 1)
cut(M1, fold, (598, 556, 713, 622), "folded.webp")
cut(M3, m_ellipse(FULL, 416, 300, 19.5), (395, 279, 437, 321), "dbadge.webp")

# the buttons (words off; the app writes them) and the gold raise from the first picture. Fold, Check and Raise become
# three woods (Dylan, 20 Dec 2026: "a slightly different shade of wood"): dark walnut, teak and light oak, keeping each
# plank's own grain, knots and bevel (its light and dark), the gold one stays gold
WOODS = {"fold": [(30, 17, 10), (84, 50, 29), (146, 98, 62)], "check": [(52, 29, 14), (134, 82, 42), (204, 146, 90)],
         "raise": [(100, 62, 28), (196, 140, 72), (246, 206, 138)]}
def woodify(rgb, alpha, stops):
    l = luma(rgb); inside = alpha > 0.9
    lo, hi = np.percentile(l[inside], 3), np.percentile(l[inside], 99)
    t = np.clip((l - lo) / max(1, hi - lo), 0, 1)[..., None]
    a, b, c = (np.array(x, np.float32) for x in stops)
    return np.where(t < 0.5, a + (b - a) * (t / 0.5), b + (c - b) * ((t - 0.5) / 0.5))
for name, box, src in [("fold", BTN["fold"], M3), ("check", BTN["check"], M3), ("raise", BTN["raise"], M3), ("gold", (497, 1207, 713, 1297), M1)]:
    x0, y0, x1, y1 = box
    img = src.copy()
    txt = text_mask(img, (x0 + 40, y0 + 14, x1 - 40, y1 - 22), lambda rgb, l: l > 168, 4)
    img = row_fill(img, soft(txt, 1), crop(img, (x0 + 22, y0 + 10, x1 - 22, y0 + 18)), r=2, amt=.7)
    bg = np.zeros_like(src); bg[TRAY_Y:] = TRAY
    dd = np.abs(src - bg).sum(2); m = np.clip((dd - 30) / 50, 0, 1)
    reg = chamfer(FULL, (x0 - 2, y0 - 2, x1 + 2, y1 + 3), 18) > .5
    m = m * reg; core = (m > .5); fl = ~flood(~core | ~reg, x0 - 4 + 20, y0 - 3) & reg
    m = np.maximum(m, erode(fl, 1).astype(np.float32)) * reg
    col = unmix(img, bg, m)
    if name in WOODS: col = woodify(col, m, WOODS[name])
    cut(col, m, (x0 - 4, y0 - 4, x1 + 5, y1 + 6), "btn-%s.webp" % name)

# the raise panel (first picture): words, the gold fill and the knob off; the app draws them
rp = M1.copy()
rp = row_fill(rp, soft(text_mask(rp, (288, 1098, 470, 1128), lambda rgb, l: l > 140, 4), 1), crop(rp, (170, 1100, 280, 1128)), r=2, amt=.9)
fillm = m_rrect(FULL, 155, 1137, 288, 1162, 11)
rp = mix(rp, sample(rp, XXF := np.mgrid[0:H, 0:W][1].astype(np.float32) + 230, np.mgrid[0:H, 0:W][0].astype(np.float32)), soft(fillm, 1))
knob = m_ellipse(FULL, 282.5, 1152, 32, 34)
rp = mix(rp, sample(rp, np.mgrid[0:H, 0:W][1].astype(np.float32) + 200, np.mgrid[0:H, 0:W][0].astype(np.float32)), soft(knob, 1))
panel = np.max(np.stack([m_rrect(FULL, 56, 1092, 699, 1199, 16), m_rrect(FULL, 262, 1085, 699, 1112, 12),
    m_rrect(FULL, 328, 1048, 401, 1094, 11), m_rrect(FULL, 409, 1048, 482, 1094, 11), m_rrect(FULL, 489, 1048, 561, 1094, 11),
    m_rrect(FULL, 568, 1048, 665, 1094, 11)]), 0)
cut(rp, panel, (52, 1044, 703, 1202), "raise.webp")
cut(M1, m_ellipse(FULL, 282.5, 1148, 26), (255, 1120, 310, 1176), "knob.webp")

# the Chang (third picture over the second, which has bare sand there) and the ashtray
d = np.abs(M3 - M2).sum(2)
a = np.clip((d - 40) / 60, 0, 1) * (m_rrect(FULL, 20, 836, 142, 1026, 18) > .5)
a = blur(a[..., None], 1)[..., 0]
core = a > .6; reg = np.zeros(FULL, bool); reg[836:1026, 20:142] = True
filled = ~flood(~core | ~reg, 20, 836) & reg
a = np.maximum(a, erode(filled, 1).astype(np.float32))
cut(unmix(M3, M2, a), a, (18, 834, 144, 1028), "chang.webp")
ash = np.max(np.stack([m_ellipse(FULL, 664, 961, 60.5, 48.5), canvas(FULL, lambda d, s: d.line([(655 * s, 962 * s), (727 * s, 914 * s)], fill=255, width=13 * s)),
    canvas(FULL, lambda d, s: d.line([(676 * s, 968 * s), (733 * s, 995 * s)], fill=255, width=13 * s))]), 0)
cut(M3, ash, (600, 904, 742, 1014), "ashtray.webp")
