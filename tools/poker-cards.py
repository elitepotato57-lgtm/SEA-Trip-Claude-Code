#!/usr/bin/env python3
"""The poker cards' pictures (20 Dec 2026): Dylan's mockups have slightly worn cream cards, and the cards keep that look.
Run from the repo root:  python3 tools/poker-cards.py   (CHECK=<folder> also saves PNGs to look at)

Inputs (not in the repository, like the mockups; keep them in tools/poker-art/):
  cards-tray4.png   the two cards in the third mockup's tray (8 of hearts, 3 of clubs: mockup x 100..372, y 1010..1196),
                    made four times bigger with ESRGAN (UpscalerJS's esrgan-thick model, run in Node)
  courts/Sj.png ..  the twelve court cards of Adrian Kennard's playing cards (public domain, CC0; the SVGs as packaged in
                    @letele/playing-cards), drawn at 960 x 1344 in Chromium
Writes img/poker/card.webp (the worn card with nothing printed on it: the 8 of hearts with its ink taken off),
img/poker/card-wear.webp (the wear that goes over the ink: bits of bare card, see-through elsewhere) and
img/poker/courts.webp (the jack, queen and king pictures of each suit, aged to match, side by side: clubs, diamonds,
hearts, spades, each J Q K; the order of js/poker-core.js PK_SUIT). The ranks and suits are drawn by the app (css/app.css)."""
import os
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "tools", "poker-art")
OUT = os.path.join(ROOT, "img", "poker")
CHECK = os.environ.get("CHECK")
CARD_W, CARD_H = 200, 280                 # the card picture (big enough for your own two cards on a sharp phone)
COURT_W, COURT_H = 128, 203               # each court picture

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

# ---------- the blank card: the 8 of hearts, straightened, its ink taken off ----------
tray = np.asarray(Image.open(os.path.join(SRC, "cards-tray4.png")).convert("RGB")).astype(np.float32)
lum = tray @ np.array([.299, .587, .114], np.float32)
red = (tray[..., 0] - tray[..., 1] > 50) & (tray[..., 0] > 110)
card = ((lum > 175) & (tray[..., 0] - tray[..., 2] < 70)) | red
card[:, 540:] = False                                         # the left card only
ys, xs = np.where(card)
# its tilt from the long sides: the leftmost and rightmost card pixel on each row of its middle
rows = range(int(np.percentile(ys, 20)), int(np.percentile(ys, 80)))
L = np.array([[y, np.where(card[y, :540])[0].min()] for y in rows if card[y, :540].any()], float)
R = np.array([[y, np.where(card[y, :540])[0].max()] for y in rows if card[y, :540].any()], float)
slope = (np.polyfit(L[:, 0], L[:, 1], 1)[0] + np.polyfit(R[:, 0], R[:, 1], 1)[0]) / 2
angle = np.degrees(np.arctan(slope))
im = Image.fromarray(tray.astype(np.uint8)).rotate(-angle, resample=Image.BICUBIC, center=(xs.mean(), ys.mean()))
st = np.asarray(im).astype(np.float32)
sl = st @ np.array([.299, .587, .114], np.float32)
sred = (st[..., 0] - st[..., 1] > 50) & (st[..., 0] > 110)
scard = (((sl > 175) & (st[..., 0] - st[..., 2] < 70)) | sred)
scard[:, 540:] = False
yy, xx = np.where(scard)
# inside its outline (the corners are rounded: the app rounds them again)
x0, x1 = np.percentile(xx, 1) + 14, np.percentile(xx, 99) - 14
y0, y1 = np.percentile(yy, 1) + 14, np.percentile(yy, 99) - 14
face = st[int(y0):int(y1), int(x0):int(x1)].copy()
fl = face @ np.array([.299, .587, .114], np.float32)
rg = face[..., 0] - face[..., 1]
ink = dilate((rg > np.percentile(rg, 60) + 9) | (fl < np.percentile(fl, 50) - 22), 6)
# the paper made again from its own clean squares (quilted, so no trace of the ink is left): its fine grain and fibres
# from the squares, its gentle light and shade from the clean paper round about
rng = np.random.default_rng(5)
h, w = ink.shape; T = 48
clean = [(y, x) for y in range(0, h - T, 12) for x in range(0, w - T, 12) if not dilate(ink[y:y + T, x:x + T], 4).any()]
hp = face - blur(face, 4)
def quilt(h, w, tile=T):
    st_ = tile // 2
    win1 = np.sin(np.linspace(0, np.pi, tile + 2)[1:-1]); win = np.outer(win1, win1)
    o = np.zeros((h + 2 * tile, w + 2 * tile, 3), np.float32); ws = np.zeros(o.shape[:2], np.float32)
    for y in range(0, h + tile, st_):
        for x in range(0, w + tile, st_):
            sy, sx = clean[rng.integers(len(clean))]
            o[y:y + tile, x:x + tile] += win[..., None] * hp[sy:sy + tile, sx:sx + tile]; ws[y:y + tile, x:x + tile] += win ** 2
    return (o / np.sqrt(np.maximum(ws, 1e-3))[..., None])[tile:tile + h, tile:tile + w]
# the light and shade: a gentle curved surface fitted to the clean paper (a third of it kept; the rest was the mockup's light)
cy_, cx_ = np.where(~dilate(ink, 10))
sel = rng.choice(len(cy_), min(len(cy_), 20000), replace=False); cy_, cx_ = cy_[sel], cx_[sel]
def feats(y, x):
    y = y / h - 0.5; x = x / w - 0.5
    return np.stack([np.ones_like(x), x, y, x * x, x * y, y * y], -1)
coef = np.linalg.lstsq(feats(cy_.astype(float), cx_.astype(float)), face[cy_, cx_], rcond=None)[0]
YYc, XXc = np.mgrid[0:h, 0:w].astype(float)
low = (feats(YYc.ravel(), XXc.ravel()) @ coef).reshape(h, w, 3).astype(np.float32)
low = low.reshape(-1, 3).mean(0) + (low - low.reshape(-1, 3).mean(0)) * 0.35
out = low + quilt(h, w) * 1.7
# handled a lot: the edges a little darker and yellower, a few faint marks
ey, ex = np.mgrid[0:h, 0:w].astype(np.float32)
edge = np.minimum(np.minimum(ex, w - 1 - ex), np.minimum(ey, h - 1 - ey))
age_ = np.exp(-edge / 14.0)[..., None]
out = out * (1 - 0.07 * age_) - np.array([0, 4, 12], np.float32) * age_
mott = blur(rng.normal(0, 1, (h, w, 1)).astype(np.float32), 18)
mott = mott / (mott.std() + 1e-6)
out = out - np.clip(mott - 1.2, 0, None) * np.array([3, 5, 9], np.float32)
print("paper squares:", len(clean))
BLANK = np.asarray(Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).resize((CARD_W, CARD_H), Image.LANCZOS)).astype(np.float32)
save(BLANK, "card.webp", q=86)
print("card tilt %.2f degrees, face %dx%d" % (angle, w, h))

# ---------- the wear over the ink: bits of bare card, as on the mockup's big heart ----------
rng = np.random.default_rng(11)
def field(r, axes=(0, 1)):
    n = blur(rng.normal(0, 1, (CARD_H, CARD_W, 1)).astype(np.float32), r, axes)[..., 0]
    return (n - n.mean()) / (n.std() + 1e-6)
specks = np.clip((field(1) - 1.55) / 0.5, 0, 1) * 0.55
patches = np.clip((field(4) - 1.1) / 0.8, 0, 1) * 0.18
streaks = np.clip((blur(rng.normal(0, 1, (CARD_H, CARD_W, 1)).astype(np.float32), 9, (0,))[..., 0] * 3 - 1.2) / 1.2, 0, 1) * 0.2
# a medium amount (Dylan, 20 Dec 2026: "slightly used" but easy to read): about 40% of the first version's wear
WEAR = 0.4
wear = np.clip(1 - (1 - specks) * (1 - patches) * (1 - streaks), 0, 0.75) * WEAR
save(BLANK, "card-wear.webp", alpha=wear, q=80)

# ---------- the court pictures: Kennard's, in the old colours of the mockup's king, on the worn card ----------
PAL_IN = np.array([[255, 255, 255], [255, 0, 0], [68, 68, 255], [255, 204, 68], [0, 0, 0]], np.float32)
PAL_OUT = np.array([[238, 226, 204], [176, 62, 44], [96, 106, 140], [204, 156, 74], [48, 36, 28]], np.float32)
def age(rgb):
    d = ((rgb[..., None, :] - PAL_IN[None, None]) ** 2).sum(-1)
    wgt = np.exp(-(d - d.min(-1, keepdims=True)) / 1800.0)
    wgt /= wgt.sum(-1, keepdims=True)
    return (wgt[..., None] * PAL_OUT[None, None]).sum(-2)
cells = []
for s in "CDHS":
    for r in "jqk":
        im = Image.open(os.path.join(SRC, "courts", s + r + ".png")).convert("RGBA")
        a = np.asarray(im).astype(np.float32)
        a = a[..., :3] * (a[..., 3:4] / 255) + 255 * (1 - a[..., 3:4] / 255)          # on white
        pic = a[152:1192, 152:808]                                                     # inside its frame line
        pic = np.asarray(Image.fromarray(pic.astype(np.uint8)).resize((COURT_W * 2, COURT_H * 2), Image.LANCZOS)).astype(np.float32)
        pic = age(pic)
        pic = np.asarray(Image.fromarray(np.clip(pic, 0, 255).astype(np.uint8)).resize((COURT_W, COURT_H), Image.LANCZOS)).astype(np.float32)
        # printed on the card: the paper's light and grain under it, a hair soft, then worn like the rest
        paper = np.asarray(Image.fromarray(BLANK.astype(np.uint8)).resize((COURT_W, COURT_H), Image.LANCZOS)).astype(np.float32)
        pic = pic * (paper / paper.reshape(-1, 3).mean(0))
        wr = np.asarray(Image.fromarray((wear * 255).astype(np.uint8)).resize((COURT_W, COURT_H), Image.LANCZOS)).astype(np.float32)[..., None] / 255
        pic = pic * (1 - wr * 0.8) + paper * (wr * 0.8)
        cells.append(pic)
save(np.concatenate(cells, 1), "courts.webp", q=84)
