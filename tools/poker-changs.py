#!/usr/bin/env python3
"""Three Changs lying in the sand, top left beside the dealer (Dylan, 20 Dec 2026: "take the Changs out of the ice bucket, just
have 3 laying in the sand in the same spot"). Tap them and you have one (js/poker.js, pkFx).

The bottle is the right-hand one of the mockup's pair (img/poker/chang.webp, cut by tools/poker-art.py). Each is laid down at
its own angle, a little sunk into the sand, with its shadow. Writes img/poker/changs.webp at twice the mockup's pixels (shown at
half its size in mockup pixels) and img/poker/chang-1p.webp (one bottle, upright, for drinking it).
Run from the repo root: python3 tools/poker-changs.py
"""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

S = 4                                    # drawn at 4x the stored size, then shrunk (smooth edges)
W, H = 480, 320                          # drawn on (2 x the mockup pixels it's shown at), trimmed afterwards
w, h = W * S, H * S
# the right-hand bottle above the sand it stands in, without the edge of its neighbour, with the gaps in its foil filled
bottle = Image.open("img/poker/chang.webp").convert("RGBA").crop((66, 26, 124, 158))
ba = np.asarray(bottle).copy()
ba[60:, :4, 3] = 0
outside = Image.fromarray(((ba[..., 3] < 90) * 255).astype(np.uint8), "L").copy()
for c in [(0, 0), (outside.width - 1, 0)]: ImageDraw.floodfill(outside, c, 128)
inside = np.asarray(outside) != 128
ba[..., 3] = np.where(inside, np.maximum(ba[..., 3], 255), ba[..., 3])
# (its pale rim, where the mockup's sand was mixed in, trimmed off)
ba[..., 3] = np.asarray(Image.fromarray(ba[..., 3], "L").filter(ImageFilter.MinFilter(3)))
bottle = Image.fromarray(ba, "RGBA")
SAND = Image.open("img/poker/sand.webp").convert("RGB")
# the bottle for drinking: on its own, upright, as big as it comes
bottle.save("img/poker/chang-1p.webp", "WEBP", quality=88, method=6)
canvas = Image.new("RGBA", (w, h), (0, 0, 0, 0))
LEN = 112 * 2 * S                        # a bottle's length on the sand (112 mockup pixels)

def laid(angle, squash=0.9):
    """the bottle on its side: shrunk to length, flattened a little (seen from above), turned"""
    b = bottle.resize((int(bottle.width * LEN / bottle.height), LEN), Image.LANCZOS)
    b = b.resize((int(b.width * squash), b.height), Image.LANCZOS)
    return b.rotate(angle, resample=Image.BICUBIC, expand=True)

def mound(cx, cy, angle, half):
    """a heap of sand over the bottle's bottom end (it's half buried), lit from the top left; half: half the bottle's width"""
    rx, ry = half * 1.35, half * 0.55
    size = half
    m = Image.new("L", (w, h), 0)
    ImageDraw.Draw(m).ellipse((cx - rx, cy - ry, cx + rx, cy + ry), fill=255)
    m = m.rotate(angle, resample=Image.BICUBIC, center=(cx, cy)).filter(ImageFilter.GaussianBlur(size * 0.16))
    tex = SAND.resize((w // 3, h // 3), Image.LANCZOS).resize((w, h), Image.BICUBIC)
    t = np.asarray(tex).astype(np.float32) * 1.03
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    lit = np.clip(1 - np.hypot(xx - (cx - rx * 0.3), yy - (cy - ry * 0.4)) / (size * 1.3), 0, 1)
    t = t * (0.9 + 0.16 * lit[..., None])
    sh = Image.new("L", (w, h), 0)
    ImageDraw.Draw(sh).ellipse((cx - rx + 3 * S, cy - ry + 5 * S, cx + rx + 3 * S, cy + ry + 5 * S), fill=110)
    sh = sh.rotate(angle, resample=Image.BICUBIC, center=(cx, cy)).filter(ImageFilter.GaussianBlur(size * 0.35))
    s_ = Image.new("RGBA", (w, h), (90, 60, 28, 0)); s_.putalpha(sh); canvas.alpha_composite(s_)
    heap = Image.fromarray(np.clip(t, 0, 255).astype(np.uint8), "RGB").convert("RGBA"); heap.putalpha(m)
    canvas.alpha_composite(heap)

def place(img, cx, cy):
    """its shadow on the sand first (down and to the right, soft), then a little sand over its lower edge, then the bottle"""
    a = img.split()[3]
    x, y = int(cx * S - img.width / 2), int(cy * S - img.height / 2)
    sh = Image.new("L", (w, h), 0); sh.paste(a, (x + 5 * S, y + 7 * S))
    sh = sh.filter(ImageFilter.GaussianBlur(5 * S)).point(lambda v: int(v * 0.55))
    shadow = Image.new("RGBA", (w, h), (80, 52, 24, 0)); shadow.putalpha(sh)
    canvas.alpha_composite(shadow)
    contact = Image.new("L", (w, h), 0); contact.paste(a, (x + 1 * S, y + 3 * S))
    contact = contact.filter(ImageFilter.GaussianBlur(1.5 * S)).point(lambda v: int(v * 0.6))
    c2 = Image.new("RGBA", (w, h), (60, 38, 16, 0)); c2.putalpha(contact)
    canvas.alpha_composite(c2)
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0)); layer.paste(img, (x, y), img)
    # sunk in: the sand's colour over the lowest few pixels of the glass
    arr = np.asarray(layer).astype(np.float32)
    al = arr[..., 3] / 255
    below = np.zeros_like(al); below[:-1] = al[1:]
    edge = al.copy()
    for k in range(1, 7 * S):
        shifted = np.zeros_like(al); shifted[:-k] = al[k:]
        edge = np.minimum(edge, shifted)
    rim = np.clip(al - edge, 0, 1)                                      # the bottom edge of the bottle, 7 pixels deep
    sand = np.array([226, 200, 150], np.float32)
    arr[..., :3] = arr[..., :3] * (1 - rim[..., None] * 0.55) + sand * rim[..., None] * 0.55
    canvas.alpha_composite(Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGBA"))

# three empties dropped in the sand: one with its neck down to the left (its bottom end under the next), one across the top
# with its neck to the left and its bottom pushed into a heap of sand, one along the bottom with its neck up to the right and
# its bottom in a heap too
import math
hw = bottle.width * LEN / bottle.height * 0.9 / 2
def bottle_at(angle, cx, cy, heap=True):
    place(laid(angle, 0.9), cx, cy)
    if heap:
        t = math.radians(angle); half = LEN / 2 - 2 * S
        mound(cx * S + half * math.sin(t), cy * S + half * math.cos(t), angle, hw)
bottle_at(143, 190, 162, heap=False)
bottle_at(95, 300, 76)
bottle_at(-55, 300, 204)
out = canvas.resize((W, H), Image.LANCZOS)
bbox = out.split()[3].point(lambda v: 255 if v > 4 else 0).getbbox()
out = out.crop(bbox)
out.save("img/poker/changs.webp", "WEBP", quality=88, method=6)
print("img/poker/changs.webp", out.size, "(at", bbox[0] / 2, bbox[1] / 2, "mockup pixels in the box)")
