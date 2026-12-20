#!/usr/bin/env python3
"""The poker cards (Dylan's "Tropical Driftwood & Tattoo" card sheet, 20 Dec 2026: "replace the cards with the set attached").
Run from the repo root:  python3 tools/poker-deck.py   (CHECK=<folder> also saves PNGs to look at)

Input (not in the repository, like the mockups; keep it in tools/poker-art/):
  deck.jpg   Dylan's card sheet, 864 x 1152: the carved teak back, the four suits, the ace of spades, the king of hearts,
             the queen of diamonds, the jack of clubs, the ten of diamonds and the eight of hearts
Writes, in img/poker/:
  card.webp       the card with nothing printed on it: warm linen paper, sun-faded towards the edges (the sheet's #F5EFE0)
  card-wear.webp  a little wear that goes over the ink (bits of bare card; see-through elsewhere): slightly used, easy to read
  suits.webp      the sheet's four carved suits side by side, see-through round them: clubs, diamonds, hearts, spades (the
                  order of js/poker-core.js PK_SUIT). The heart's lotus is replaced by a spray of the club's leaves (no
                  Buddhist imagery in the app)
  courts.webp     the jack, queen and king inside their frames, side by side, with the sheet's own suit marks painted out (the
                  app puts the card's own suit in the corner, so one picture does for every suit)
  back.webp       the carved teak back, with a turtle (Koh Tao is Turtle Island) in the middle in place of the lotus
The ranks and the small suits are drawn by the app (css/app.css), in Cinzel."""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "tools", "poker-art", "deck.jpg")
OUT = os.path.join(ROOT, "img", "poker")
CHECK = os.environ.get("CHECK")
CARD_W, CARD_H = 200, 280                 # the card picture (big enough for your own two cards on a sharp phone)
SUIT = 160                                # each suit picture
COURT_W, COURT_H = 150, 240               # each court picture (the figure inside its frame)
BACK_W, BACK_H = 200, 286                 # the back

def box_blur(a, r, axis):
    if r < 1: return a
    pad = [(0, 0)] * a.ndim; pad[axis] = (r + 1, r)
    c = np.cumsum(np.pad(a, pad, mode="edge"), axis=axis, dtype=np.float64)
    n = a.shape[axis]
    return ((np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), axis=axis) - np.take(c, np.arange(0, n), axis=axis)) / (2 * r + 1)).astype(np.float32)
def blur(a, r, axes=(0, 1)):
    for _ in range(3):
        for ax in axes: a = box_blur(a, r, ax)
    return a
def dilate(m, r):
    m = m.astype(bool)
    for _ in range(r):
        p = np.pad(m, 1); m = p[1:-1, 1:-1] | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
    return m
def save(arr, name, alpha=None, q=84):
    im = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB")
    if alpha is not None: im.putalpha(Image.fromarray(np.clip(alpha * 255, 0, 255).astype(np.uint8), "L"))
    path = os.path.join(OUT, name); im.save(path, "WEBP", quality=q, method=6)
    if CHECK: im.save(os.path.join(CHECK, name.rsplit(".", 1)[0] + ".png"))
    print("img/poker/%-15s %4dx%-4d %6.1f KB" % (name, im.width, im.height, os.path.getsize(path) / 1024))
def resize(a, w, h):
    return np.asarray(Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).resize((w, h), Image.LANCZOS)).astype(np.float32)

sheet_im = Image.open(SRC).convert("RGB")
sheet = np.asarray(sheet_im).astype(np.float32)
PAGE = np.array([246, 242, 231], np.float32)          # the sheet's page round the pictures
rng = np.random.default_rng(7)

# ---------- the paper: warm linen, its weave and a little mottling, sun-faded towards the edges ----------
h, w = CARD_H * 2, CARD_W * 2
base = np.array([245, 239, 224], np.float32)            # #F5EFE0
weft = blur(rng.normal(0, 1, (h, w, 1)).astype(np.float32), 6, (1,))     # threads running across
warp = blur(rng.normal(0, 1, (h, w, 1)).astype(np.float32), 6, (0,))     # and down
weave = (weft / (weft.std() + 1e-6) + warp / (warp.std() + 1e-6)) * 1.6
grain = rng.normal(0, 1.4, (h, w, 1)).astype(np.float32)
mott = blur(rng.normal(0, 1, (h, w, 1)).astype(np.float32), 30); mott = mott / (mott.std() + 1e-6)
ey, ex = np.mgrid[0:h, 0:w].astype(np.float32)
edge = np.minimum(np.minimum(ex, w - 1 - ex), np.minimum(ey, h - 1 - ey))
fade = np.exp(-edge / 46.0)[..., None]
paper = base + weave + grain + mott * np.array([1.6, 2.0, 2.8], np.float32) - fade * np.array([10, 16, 28], np.float32)
BLANK = resize(paper, CARD_W, CARD_H)
save(BLANK, "card.webp", q=86)

# ---------- the wear over the ink: bits of bare card here and there ----------
rng = np.random.default_rng(11)
def field(r, axes=(0, 1)):
    n = blur(rng.normal(0, 1, (CARD_H, CARD_W, 1)).astype(np.float32), r, axes)[..., 0]
    return (n - n.mean()) / (n.std() + 1e-6)
specks = np.clip((field(1) - 1.55) / 0.5, 0, 1) * 0.55
patches = np.clip((field(4) - 1.1) / 0.8, 0, 1) * 0.18
streaks = np.clip((blur(rng.normal(0, 1, (CARD_H, CARD_W, 1)).astype(np.float32), 9, (0,))[..., 0] * 3 - 1.2) / 1.2, 0, 1) * 0.2
WEAR = 0.4                                               # slightly used but easy to read (Dylan, 20 Dec 2026)
wear = np.clip(1 - (1 - specks) * (1 - patches) * (1 - streaks), 0, 0.75) * WEAR
save(BLANK, "card-wear.webp", alpha=wear, q=80)

# ---------- the suits: cut out of the page (whatever joins the page's colour from the edge is page) ----------
def cut_out(box, pad=3):
    x0, y0, x1, y1 = box
    a = sheet[y0 - pad:y1 + pad + 1, x0 - pad:x1 + pad + 1].copy()
    d = np.abs(a - PAGE).sum(-1)
    near = Image.fromarray(((d < 46) * 255).astype(np.uint8), "L").copy()      # (a copy: flood fill can't write into the array)
    for c in [(0, 0), (near.width - 1, 0), (0, near.height - 1), (near.width - 1, near.height - 1)]: ImageDraw.floodfill(near, c, 128)
    outside = np.asarray(near) == 128
    # a soft edge: inside is solid, the rim fades with how far from the page's colour it is
    rim = dilate(outside, 2) & ~outside
    alpha = np.where(outside, 0.0, 1.0).astype(np.float32)
    alpha[rim | (outside & dilate(~outside, 1))] = np.clip((d[rim | (outside & dilate(~outside, 1))] - 10) / 70, 0, 1)
    # un-mix the page's colour from the rim so it doesn't leave a pale halo
    al = np.maximum(alpha, 0.05)[..., None]
    rgb = np.clip((a - PAGE * (1 - al)) / al, 0, 255)
    return rgb, alpha
SUITS = {"c": (725, 188, 826, 293), "d": (617, 185, 705, 294), "h": (495, 189, 597, 293), "s": (384, 184, 476, 294)}
cells = {}
for k, box in SUITS.items(): cells[k] = cut_out(box)

# the heart without its lotus: the middle painted the heart's red, then one of the club's leaf sprigs, upright, in its pale ink
hrgb, ha = cells["h"]
hx0, hy0 = SUITS["h"][0] - 3, SUITS["h"][1] - 3
RED = np.median(hrgb[(hrgb[..., 0] > 140) & (hrgb[..., 1] < 80) & (ha > 0.9)], 0)
PALE = np.median(hrgb[(hrgb[..., 1] > 110) & (hrgb[..., 0] - hrgb[..., 2] > 60) & (ha > 0.9)], 0)
yy, xx = np.mgrid[0:hrgb.shape[0], 0:hrgb.shape[1]].astype(np.float32)
cx, cy = 547.5 - hx0, 241.5 - hy0
inside = ((xx - cx) / 31.5) ** 2 + ((yy - cy) / 21.0) ** 2
soft = np.clip((1.0 - inside) / 0.18, 0, 1)[..., None]          # 1 in the middle of the lotus, 0 outside it
hrgb = hrgb * (1 - soft) + RED * soft
# the club's top sprig (pale leaves on its dark ground), as how pale it is
sprig = sheet[193:235, 757:793].copy()
sl = sprig @ np.array([.299, .587, .114], np.float32)
t = np.clip((sl - 70) / 85, 0, 1)
def put_sprig(angle, scale, ox, oy):
    im = Image.fromarray((t * 255).astype(np.uint8), "L")
    im = im.resize((int(im.width * scale), int(im.height * scale)), Image.LANCZOS)
    # turn it about the bottom of its stem, so the three meet in the middle like a spray
    big = Image.new("L", (im.width * 3, im.height * 2), 0); big.paste(im, (im.width, 0))
    big = big.rotate(angle, resample=Image.BICUBIC, center=(im.width * 1.5, im.height))
    arr = np.asarray(big).astype(np.float32) / 255
    out = np.zeros(hrgb.shape[:2], np.float32)
    px, py = int(round(cx + ox - im.width * 1.5)), int(round(cy + oy - im.height))
    H, W = arr.shape
    ys0, xs0 = max(0, py), max(0, px); ys1, xs1 = min(out.shape[0], py + H), min(out.shape[1], px + W)
    out[ys0:ys1, xs0:xs1] = arr[ys0 - py:ys1 - py, xs0 - px:xs1 - px]
    return out
leaf = put_sprig(0, 1.0, 0, 21)
leaf = np.clip(leaf * 1.15, 0, 1)[..., None] * soft
hrgb = hrgb * (1 - leaf) + PALE * leaf
cells["h"] = (hrgb, ha)

suit_cells = []
for k in "cdhs":
    rgb, al = cells[k]
    hh, ww = al.shape; sz = max(hh, ww)
    can = np.zeros((sz, sz, 3), np.float32) + PAGE; ca = np.zeros((sz, sz), np.float32)
    oy, ox = (sz - hh) // 2, (sz - ww) // 2
    can[oy:oy + hh, ox:ox + ww] = rgb; ca[oy:oy + hh, ox:ox + ww] = al
    suit_cells.append((resize(can, SUIT, SUIT), np.asarray(Image.fromarray((ca * 255).astype(np.uint8)).resize((SUIT, SUIT), Image.LANCZOS)).astype(np.float32) / 255))
save(np.concatenate([c[0] for c in suit_cells], 1), "suits.webp", alpha=np.concatenate([c[1] for c in suit_cells], 1), q=88)

# ---------- the courts: each figure inside its frame line, the sheet's suit marks painted out, printed on our paper ----------
def fill_holes(m):
    im = Image.fromarray((~m * 255).astype(np.uint8), "L").copy()
    ImageDraw.floodfill(im, (0, 0), 128)
    return np.asarray(im) != 128
# (the box round each figure; then the suit marks: their boxes and which colour is the mark)
COURTS = {
    "j": ((258, 746, 397, 966), [((268, 755, 303, 795), "blue"), ((357, 914, 391, 953), "blue"), ((258, 746, 264, 800), "dark")]),
    "q": ((58, 748, 194, 966), [((66, 757, 98, 798), "amber"), ((156, 912, 189, 953), "amber")]),
    "k": ((668, 448, 803, 668), [((672, 456, 710, 493), "red"), ((760, 622, 798, 660), "red")]),
}
def mark_of(a, kind):
    lum = a @ np.array([.299, .587, .114], np.float32)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    if kind == "red": return (r - g > 40) & (r > 110)
    if kind == "amber": return (r - b > 55) & (lum < 215)
    if kind == "dark": return lum < 200                                              # a bit of the corner letter
    return (np.abs(r - b) < 16) & (np.abs(r - g) < 16) & (lum < 200)          # the clubs are grey
mid = BLANK[CARD_H // 2 - 60:CARD_H // 2 + 60, CARD_W // 2 - 40:CARD_W // 2 + 40]
court_cells = []
for k in "jqk":
    (x0, y0, x1, y1), marks = COURTS[k]
    fig = sheet[y0:y1, x0:x1].copy()
    for (mx0, my0, mx1, my1), kind in marks:
        sub = fig[my0 - y0:my1 - y0, mx0 - x0:mx1 - x0]
        m = dilate(fill_holes(dilate(mark_of(sub, kind), 1)), 2)
        lum = sub @ np.array([.299, .587, .114], np.float32)
        paper_here = np.median(sub[~m & (lum > 200)], 0) if (~m & (lum > 200)).sum() > 20 else np.array([240, 232, 214], np.float32)
        noise = rng.normal(0, 1.5, sub.shape).astype(np.float32)
        sm = blur(m.astype(np.float32)[..., None], 1)
        sub[:] = sub * (1 - sm) + (paper_here + noise) * sm
    # the sheet's card colour taken out, so what's left is ink, then printed on our paper
    lum = fig @ np.array([.299, .587, .114], np.float32)
    tone = np.median(fig[lum > np.percentile(lum, 85)], 0)
    ink = np.clip(fig / tone, 0, 1.03)
    pic = resize(ink * 255, COURT_W, COURT_H) / 255
    under = resize(mid, COURT_W, COURT_H)
    court_cells.append(under * pic)
save(np.concatenate(court_cells, 1), "courts.webp", q=86)

# ---------- the back: the carved teak, a turtle in the round medallion in place of the lotus ----------
BX0, BY0, BX1, BY1 = 39, 184, 342, 620                  # just inside the back's own edge (the app rounds the corners again)
back = sheet[BY0:BY1, BX0:BX1].copy()
def B(x, y): return x - BX0, y - BY0                     # sheet to back pixels
# the label's pointer (a line and a dot) on the bottom edge: the wood beside it copied over (its grain runs down)
px0, py0 = B(86, 598)
patch = back[py0:, px0 + 14:px0 + 28].copy()
wgt = np.clip(np.minimum(np.arange(14), 13 - np.arange(14)) / 3, 0, 1)[None, :, None]
back[py0:, px0:px0 + 14] = back[py0:, px0:px0 + 14] * (1 - wgt) + patch * wgt
# the medallion: its rays made again over dark wood, the waves at the bottom kept
MCX, MCY, MR = 193.5, 400.5, 65.0
mx, my = B(MCX, MCY)
yy, xx = np.mgrid[0:back.shape[0], 0:back.shape[1]].astype(np.float32)
rr = np.hypot(xx - mx, yy - my); th = np.arctan2(yy - my, xx - mx)
disc = rr < MR
lum = back @ np.array([.299, .587, .114], np.float32)
ring = disc & (rr > MR - 9) & (yy < my)                 # the rays between the lotus and the ring, at the top
DARK = np.median(back[ring & (lum < np.percentile(lum[ring], 40))], 0)
LIGHT = np.median(back[ring & (lum > np.percentile(lum[ring], 90))], 0)
N = 56
ray = np.abs(((th / (2 * np.pi) * N) % 1) - 0.5) * 2            # 0 on a ray's middle
width = 0.16 + 0.1 * np.clip(rr / MR, 0, 1)
on = np.clip((width - (1 - ray)) / 0.06, 0, 1) * np.clip((rr - 14) / 18, 0, 1) * np.clip((MR - 1.5 - rr) / 3, 0, 1)
grain = blur(rng.normal(0, 1, (back.shape[0], back.shape[1], 1)).astype(np.float32), 2, (0,))
grain = grain / (grain.std() + 1e-6) * 5
rays = DARK + (LIGHT - DARK) * on[..., None] * 0.8 + grain
# the waves along the bottom stay (the turtle swims over them)
WAVES_Y = B(0, 437)[1]
keep = np.clip((yy - WAVES_Y) / 4, 0, 1)
# (but not the tip of the lotus's last petal, which dips into the top wave)
tipx, tipy = B(193.5, 437)
keep = keep * (1 - np.clip(1 - ((xx - tipx) / 10) ** 2 - ((yy - tipy) / 7) ** 2, 0, 1) ** 0.5)
newm = (disc * (1 - keep))[..., None]
back = back * (1 - newm) + rays * newm
# the turtle: the top left one, cut round its shell, flippers and head, turned to swim upwards, a bit bigger
TURTLE = [(115.5, 263, 23.5, 24.5), (110, 233, 7, 9), (87.5, 255.5, 9, 7.5), (143, 256.5, 6.5, 14.5), (137, 285.5, 9, 7.5), (107, 293, 14, 6.5)]
tx0, ty0, tx1, ty1 = 72, 218, 156, 304
tpic = sheet[ty0:ty1, tx0:tx1].copy()
ty_, tx_ = np.mgrid[ty0:ty1, tx0:tx1].astype(np.float32)
tm = np.zeros(tpic.shape[:2], np.float32)
for (cx_, cy_, rx_, ry_) in TURTLE: tm = np.maximum(tm, np.clip((1 - ((tx_ - cx_) / rx_) ** 2 - ((ty_ - cy_) / ry_) ** 2) / 0.25, 0, 1))
SC = 1.25
tim = Image.fromarray(np.clip(tpic, 0, 255).astype(np.uint8)); tma = Image.fromarray((tm * 255).astype(np.uint8), "L")
big = (int(tim.width * SC), int(tim.height * SC))
tim, tma = tim.resize(big, Image.LANCZOS), tma.resize(big, Image.LANCZOS)
cen = ((115.5 - tx0) * SC, (263 - ty0) * SC)              # the middle of its shell
tim = tim.rotate(136, resample=Image.BICUBIC, center=cen); tma = tma.rotate(136, resample=Image.BICUBIC, center=cen)
ta = np.asarray(tim).astype(np.float32); tal = np.asarray(tma).astype(np.float32)[..., None] / 255
ox, oy = int(round(mx - cen[0])), int(round(my - 6 - cen[1]))
H_, W_ = tal.shape[:2]
region = back[oy:oy + H_, ox:ox + W_]
back[oy:oy + H_, ox:ox + W_] = region * (1 - tal) + ta * tal
BACK = resize(back, BACK_W, BACK_H)
save(BACK, "back.webp", q=86)
