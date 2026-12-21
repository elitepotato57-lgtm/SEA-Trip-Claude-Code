"""The raise board with five tabs (Dylan, 21 Dec 2026: half the pot and the pot as well): MIN, 1/2 POT, POT, 3X, ALL IN.

Takes the raise board that tools/poker-art.py cuts from the mockup (img/poker/raise.webp, with its four tabs MIN 2X 3X ALL IN),
wipes the words off one tab, and lays five blank tabs along the board's top step; the app writes the words on them (.pk-rq).
Run it after tools/poker-art.py:  python3 tools/poker-raise.py   (writes img/poker/raise.webp in place, so run poker-art.py first)
"""
import numpy as np
from PIL import Image
import os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "..", "img", "poker", "raise.webp")
OUT = os.path.join(HERE, "..", "img", "poker", "raise.webp")
# the five tabs along the step (x 219 to 637 in the board picture), widths for their words
TABS = [68, 92, 72, 62, 94]
GAP, X0, TOP, LEDGE = 8, 219, 3, 41

im = np.array(Image.open(SRC).convert("RGBA")).astype(np.float32)
H, W = im.shape[:2]
if (W, H) != (651, 158): sys.exit("expected the mockup's raise board (651 x 158)")
a = im[..., 3]
# a blank tab: the ALL IN tab with its words wiped (each row filled across the letters from either side)
tx0, tx1 = 514, 615
tab = im[:LEDGE + 10, tx0:tx1].copy()
lum = tab[..., :3] @ np.array([.299, .587, .114], np.float32)
word = np.zeros(lum.shape, bool); word[9:LEDGE - 2, 10:-10] = lum[9:LEDGE - 2, 10:-10] > 140
grow = word.copy()
for dy in (-2, -1, 0, 1, 2):
    for dx in (-2, -1, 0, 1, 2): grow |= np.roll(np.roll(word, dy, 0), dx, 1)
for y in range(tab.shape[0]):
    xs = np.where(grow[y])[0]
    if not len(xs): continue
    keep = np.where(~grow[y] & (tab[y, :, 3] > 200))[0]
    if len(keep) < 2: continue
    for c in range(3): tab[y, xs, c] = np.interp(xs, keep, tab[y, keep, c])
# soften the filled band a little, rows only (the grain runs across)
k = np.array([1, 2, 3, 2, 1], np.float32); k /= k.sum()
for c in range(3):
    sm = np.apply_along_axis(lambda r: np.convolve(r, k, "same"), 1, tab[..., c])
    tab[..., c] = np.where(grow, sm, tab[..., c])
# the board without its old tabs: nothing above the step, and the step's top re-made from a stretch with no tab on it
out = im.copy()
out[:LEDGE] = 0
step = im[LEDGE:LEDGE + 10, 224:270]
for x in range(272, 637, step.shape[1]):
    w = min(step.shape[1], 637 - x)
    m = out[LEDGE:LEDGE + 10, x:x + w, 3:4] > 0
    out[LEDGE:LEDGE + 10, x:x + w] = np.where(m, step[:, :w], out[LEDGE:LEDGE + 10, x:x + w])
# a tab of width w: its left and right ends kept, the middle stretched
def tab_w(w):
    e = 14; mid = tab[:, e:-e]
    mid = np.array(Image.fromarray(mid.astype(np.uint8), "RGBA").resize((w - 2 * e, mid.shape[0]), Image.LANCZOS)).astype(np.float32)
    return np.concatenate([tab[:, :e], mid, tab[:, -e:]], 1)
x = X0
for w in TABS:
    t = tab_w(w); h = t.shape[0]; al = t[..., 3:4] / 255
    reg = out[0:h, x:x + w]
    reg[..., :3] = t[..., :3] * al + reg[..., :3] * (1 - al)
    reg[..., 3:4] = np.maximum(reg[..., 3:4], t[..., 3:4])
    print("tab", x, x + w)
    x += w + GAP
Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGBA").save(OUT, "WEBP", quality=90, method=6)
print("wrote", OUT)
