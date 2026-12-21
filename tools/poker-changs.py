#!/usr/bin/env python3
"""Three Changs stuck in the sand, top left beside the dealer (Dylan, 20 Dec 2026, third round: "make the Changs all stick up
properly", from his sketch: three strokes, leaning about 15, 37 and 54 degrees to the left, their bottoms just above the table's far
rail). Tap them and you have one (js/poker.js, pkFx).

The bottle is the right-hand one of the mockup's pair (img/poker/chang.webp, cut by tools/poker-art.py). Each stands at its own
lean, its bottom pushed into a hollow in the sand, with its shadow on the sand (the light is from the top left, as on the table).
Writes img/poker/changs.webp at twice the mockup's pixels (shown at half its size in mockup pixels). (The bottle you drink from
is drawn by the app itself, pkBottleArt in js/poker.js: this one is too small a picture to hold up to your eyes.) Its box, printed at the end, goes in css/app.css (.pk-changs).
Run from the repo root: python3 tools/poker-changs.py
"""
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

S = 4                                    # drawn at 4x the stored size, then shrunk (smooth edges)
# drawn on 2 x the mockup's pixels; the canvas's top left is at (X0, Y0) mockup pixels from the far rail's top edge, at the screen's left
X0, Y0, W, H = -10, -190, 250, 240
w, h = W * 2 * S, H * 2 * S
def C(x, y): return (x - X0) * 2 * S, (y - Y0) * 2 * S          # mockup pixels (from the rail) to the canvas
# the right-hand bottle, down to where it goes into the mockup's sand, without the edge of its neighbour, the gaps in its foil filled
BX0, BY0 = 66, 26
bottle = Image.open("img/poker/chang.webp").convert("RGBA").crop((BX0, BY0, 124, 184))
ba = np.asarray(bottle).copy()
ba[60:, :4, 3] = 0
outside = Image.fromarray(((ba[..., 3] < 90) * 255).astype(np.uint8), "L").copy()
for c in [(0, 0), (outside.width - 1, 0)]: ImageDraw.floodfill(outside, c, 128)
inside = np.asarray(outside) != 128
ba[..., 3] = np.where(inside, np.maximum(ba[..., 3], 255), ba[..., 3])
# (its pale rim, where the mockup's sand was mixed in, trimmed off)
ba[..., 3] = np.asarray(Image.fromarray(ba[..., 3], "L").filter(ImageFilter.MinFilter(3)))
# its outline drawn again as a smooth bottle (the mockup's is ragged at the shoulders, and its neighbour is in the way on the left):
# half its width and its middle down the bottle, measured on the mockup every 3 pixels, smoothed; the top of the cap as it was
PROF = [(33, 9.5, 100.5), (39, 10, 101), (45, 10.5, 99.5), (51, 11, 100), (57, 12, 99), (63, 13, 99), (69, 14, 98), (75, 15.3, 97.5),
        (84, 16.5, 96.5), (90, 17.5, 95.5), (96, 20, 94.8), (99, 22.5, 94.5), (102, 24, 94.4), (106, 25.2, 94.3), (184, 23.5, 94.3)]
ys = np.arange(ba.shape[0]) + BY0
k = np.ones(5) / 5
sm = lambda v: np.convolve(np.r_[[v[0]] * 2, v, [v[-1]] * 2], k, "valid")
hw = sm(np.interp(ys, [p[0] for p in PROF], [p[1] for p in PROF]))
mid = sm(np.interp(ys, [p[0] for p in PROF], [p[2] for p in PROF])) - BX0
xs = np.arange(ba.shape[1])[None, :] + 0.5
shape = np.clip(hw[:, None] - np.abs(xs - mid[:, None]) + 0.5, 0, 1) * 255
ba[..., 3] = np.where(ys[:, None] >= 35, shape, ba[..., 3]).astype(np.uint8)
bottle = Image.fromarray(ba, "RGBA")
NECK_TO_SAND = 170 - BY0                 # cap to where it goes into the sand (its "Chang" label just above)
SAND = Image.open("img/poker/sand.webp").convert("RGB")
canvas = Image.new("RGBA", (w, h), (0, 0, 0, 0))
# the sand as it is on the screen: its grains the same size (the picture is 756 mockup pixels across) and a little lighter (the
# sunlight over the beach, css/app.css)
SW = SAND.width / 756
tile = Image.new("RGB", (SAND.width, SAND.height * 2)); tile.paste(SAND, (0, 0)); tile.paste(SAND, (0, SAND.height))   # (it repeats down the beach)
TEX = np.asarray(tile.crop((0, 0, int(W * SW), int(H * SW))).resize((w, h), Image.BICUBIC)).astype(np.float32)
TEX = TEX - TEX.reshape(-1, 3).mean(0) + np.array([222, 191, 143], np.float32)       # (the sand's colour on the screen, measured)
yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)

def hollow(cx, cy, half, lean):
    """the sand round the bottle's foot, as the mockup's artist drew it: a patch a little sunken and in shade, darkest against the
    glass, its far edge (towards the light) a little lit where the sand was pushed up, fading into the beach; uneven, as sand is"""
    rx, ry = half * 1.9, half * 0.8
    lx = math.sin(math.radians(lean)) * half * 0.35
    wob = blur(rng.normal(0, 1, (h // (4 * S) + 1, w // (4 * S) + 1, 1)).astype(np.float32), 1)[..., 0]
    wob = np.asarray(Image.fromarray(wob / (wob.std() + 1e-6)).resize((w, h), Image.BICUBIC))
    d = np.sqrt(((xx - cx - lx) / rx) ** 2 + ((yy - cy - ry * 0.15) / ry) ** 2) + wob * 0.09
    shade = np.clip((1.05 - d) / 0.75, 0, 1) ** 0.7                       # (1 against the glass, 0 out on the beach)
    lip = np.clip(1 - np.abs(d - 0.92) / 0.14, 0, 1) * np.clip(-((xx - cx) / rx + (yy - cy) / ry) * 0.9, 0, 1)
    col = np.array([142, 117, 87], np.float32)                           # (the mockup's sand at its bottles' feet, measured)
    t = (TEX * (1 - shade[..., None]) + col * (1 - 0.18 * shade[..., None]) * shade[..., None]) * (1 + 0.12 * lip[..., None])
    a = np.clip(shade * 1.6 + lip * 0.6, 0, 1) * np.clip((1.12 - d) * 4, 0, 1)
    hp = Image.fromarray(np.clip(t + rng.normal(0, 4, TEX.shape), 0, 255).astype(np.uint8), "RGB").convert("RGBA")
    hp.putalpha(Image.fromarray((a * 255).astype(np.uint8), "L").filter(ImageFilter.GaussianBlur(1.2 * S)))
    canvas.alpha_composite(hp)

rng = np.random.default_rng(5)
def blur(a, r):
    """a soft blur (three passes of a box r across)"""
    for _ in range(3):
        for ax in (0, 1): a = sum(np.roll(a, d, ax) for d in range(-r, r + 1)) / (2 * r + 1)
    return a
def stand(top, base, lean, bury=1 - NECK_TO_SAND / bottle.height):
    """a bottle stuck in the sand: its shadow, the hollow round its foot, then the bottle (what's under the sand cut off).
    top and base: where its neck and its bottom (at the sand) are, in mockup pixels from the rail; lean: degrees to the left"""
    seen = math.hypot(top[0] - base[0], top[1] - base[1])                  # the length out of the sand
    full = seen / (1 - bury)
    L = int(full * 2 * S)
    b = bottle.resize((int(bottle.width * L / bottle.height), L), Image.LANCZOS)
    half = b.width / 2
    # cut where it goes into the sand: along the near side of its round foot (lower in the middle), soft over a pixel or two
    a = np.asarray(b).astype(np.float32).copy()
    cut = L * (1 - bury)
    X = (np.arange(b.width) + 0.5 - half) / half
    curve = cut + np.sqrt(np.clip(1 - X * X, 0, 1)) * half * 0.32
    fade = np.clip((curve[None, :] - np.arange(L)[:, None]) / (1.5 * S), 0, 1)
    a[..., 3] *= fade
    # darker low down, in the hollow's shade, and a line of wet sand where it goes in
    low = np.clip((np.arange(L)[:, None] - (curve[None, :] - half * 0.9)) / (half * 0.9), 0, 1)[..., None]
    a[..., :3] = a[..., :3] * (1 - 0.28 * low)
    edge = np.clip(1 - np.abs(np.arange(L)[:, None] - (curve[None, :] - 1.2 * S)) / (1.6 * S), 0, 1)[..., None]
    a[..., :3] = a[..., :3] * (1 - edge * 0.45) + np.array([120, 96, 66], np.float32) * edge * 0.45
    b = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGBA")
    r = b.rotate(lean, resample=Image.BICUBIC, expand=True)
    # where the sand line (the middle of the bottle, `cut` down from its top) ends up after turning
    t = math.radians(lean)
    bx, by = C(*base)
    px, py = int(bx - r.width / 2 - math.sin(t) * (cut - L / 2)), int(by - r.height / 2 - math.cos(t) * (cut - L / 2))
    # its shadow: the light is from the top left, so it falls down and to the right of its bottom, along the sand, short and soft
    al = r.split()[3]
    sh = Image.new("L", (w, h), 0); sh.paste(al, (px, py))
    # flatten it onto the sand about its bottom: up the bottle becomes down-right along the sand, at 0.42 of its length
    k, sx = 0.42, 0.55
    M = np.array([[1, -sx], [0, -k]], np.float64)                         # (screen up, -y, goes to (sx, k) per unit)
    Mi = np.linalg.inv(M)
    sh = sh.transform((w, h), Image.AFFINE, (Mi[0, 0], Mi[0, 1], bx - Mi[0, 0] * bx - Mi[0, 1] * by,
                                              Mi[1, 0], Mi[1, 1], by - Mi[1, 0] * bx - Mi[1, 1] * by), resample=Image.BILINEAR)
    sh = sh.filter(ImageFilter.GaussianBlur(4 * S)).point(lambda v: int(v * 0.42))
    s_ = Image.new("RGBA", (w, h), (78, 50, 22, 0)); s_.putalpha(sh); canvas.alpha_composite(s_)
    hollow(bx, by, half, lean)
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0)); layer.paste(r, (px, py), r)
    canvas.alpha_composite(layer)

# from Dylan's sketch (his phone's screenshot, 3 pixels to the point, u = 395/756): neck and bottom of each, the one at the back first
stand((146.7, -138.5), (172.9, -40.5), 14.8)
stand((82.9, -104.2), (141.6, -26.2), 37.0)
stand((24.2, -63.8), (109.1, 2.6), 54.2)
out = canvas.resize((W * 2, H * 2), Image.LANCZOS)
bbox = out.split()[3].point(lambda v: 255 if v > 4 else 0).getbbox()
out = out.crop(bbox)
out.save("img/poker/changs.webp", "WEBP", quality=88, method=6)
print("img/poker/changs.webp", out.size, "its top left:", X0 + bbox[0] / 2, Y0 + bbox[1] / 2, "mockup pixels from the rail;",
      "size", out.size[0] / 2, out.size[1] / 2)
