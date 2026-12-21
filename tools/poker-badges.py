"""The poker table's position buttons (Dylan, 20 Dec 2026, third round): D for the dealer, SB and BB for the small and big
blinds, as round wooden buttons in the style of the mockups' D badge (img/poker/dbadge.webp): a disc of the teak the Check
button is made of (img/poker/btn-check.webp), lit from the top, a darker rim, a bevel, and the letters in cream Cinzel
pressed into it. Writes img/poker/badges.webp: four 96 x 96 pictures side by side, D, SB, BB (shown at 46 mockup pixels) and
the chat button's (a speech bubble with three dots, shown at 70).
Run from the repo root: python3 tools/poker-badges.py
"""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT = os.path.join(ROOT, "fonts", "cinzel.woff2")
N, S = 96, 4                      # each picture, and drawn this many times bigger first
Z = N * S

wood = Image.open(os.path.join(ROOT, "img/poker/btn-check.webp")).convert("RGB")
ww, wh = wood.size
grain = wood.crop((ww * 0.25, wh * 0.3, ww * 0.75, wh * 0.7)).resize((Z, Z), Image.BICUBIC)
g = np.asarray(grain).astype(np.float32)
g = g / g.reshape(-1, 3).mean(0)                                  # just the grain: its colour comes from below
yy, xx = np.mgrid[0:Z, 0:Z].astype(np.float32)
cx = cy = (Z - 1) / 2
r = np.hypot(xx - cx, yy - cy) / (Z / 2)


def disc(text, tint):
    base = np.array(tint, np.float32)
    col = g * base
    # lit from the top: lighter at the top, darker at the bottom; the bevel a lighter ring inside a dark rim
    col *= (1.12 - 0.3 * (yy / Z))[..., None]
    bevel = np.clip((r - 0.8) / 0.1, 0, 1) * np.clip((0.97 - r) / 0.07, 0, 1)
    top = np.clip((cy - yy) / (Z / 2), -1, 1)
    col *= (1 + 0.35 * bevel * top)[..., None]
    col *= (1 - 0.55 * np.clip((r - 0.9) / 0.1, 0, 1))[..., None]
    col *= (1 - 0.25 * np.clip((0.82 - r) / 0.06, 0, 1) * np.clip((r - 0.74) / 0.06, 0, 1))[..., None]
    a = np.clip((1 - r) * Z / 2 / 1.5, 0, 1)
    im = Image.fromarray(np.dstack([np.clip(col, 0, 255), a * 255]).astype(np.uint8), "RGBA")
    # the letters, cream, pressed in: a dark line above them and a light one below, as if cut into the wood
    f = ImageFont.truetype(FONT, int(Z * (0.56 if len(text) == 1 else 0.4)))
    try:
        f.set_variation_by_axes([800])
    except Exception:
        pass
    box = f.getbbox(text)
    x = (Z - (box[2] - box[0])) / 2 - box[0]
    y = (Z - (box[3] - box[1])) / 2 - box[1] + Z * 0.01
    def lay(dx, dy, fill, blur):
        m = Image.new("L", (Z, Z), 0)
        if text == "chat":
            # a speech bubble with a tail at the bottom left, and three dots cut out of it
            d = ImageDraw.Draw(m)
            d.rounded_rectangle((Z * .2 + dx, Z * .24 + dy, Z * .8 + dx, Z * .66 + dy), radius=Z * .15, fill=255)
            d.polygon([(Z * .3 + dx, Z * .6 + dy), (Z * .27 + dx, Z * .8 + dy), (Z * .46 + dx, Z * .63 + dy)], fill=255)
            for k in range(3):
                cx0 = Z * (.37 + k * .13) + dx
                d.ellipse((cx0 - Z * .042, Z * .45 - Z * .042 + dy, cx0 + Z * .042, Z * .45 + Z * .042 + dy), fill=0)
        else:
            ImageDraw.Draw(m).text((x + dx, y + dy), text, font=f, fill=255)
        if blur:
            m = m.filter(ImageFilter.GaussianBlur(blur))
        layer = Image.new("RGBA", (Z, Z), fill)
        layer.putalpha(m.point(lambda v: v * fill[3] // 255))
        return layer
    im.alpha_composite(lay(0, -S * 1.2, (40, 20, 8, 190), S * 0.8))
    im.alpha_composite(lay(0, S * 1.1, (255, 236, 200, 120), S * 0.6))
    im.alpha_composite(lay(0, 0, (247, 233, 207, 255), 0))
    # a little grain over the letters too, so they look painted on the wood
    lg = Image.fromarray(np.clip(g * 255 / 1.35, 0, 255).astype(np.uint8)).convert("L")
    shade = Image.new("RGBA", (Z, Z), (90, 55, 25, 0))
    shade.putalpha(lg.point(lambda v: max(0, 120 - v) // 3))
    im.alpha_composite(shade)
    return im.resize((N, N), Image.LANCZOS)


out = Image.new("RGBA", (N * 4, N))
for i, (t, tint) in enumerate([("D", (176, 112, 62)), ("SB", (150, 98, 58)), ("BB", (120, 74, 40)), ("chat", (164, 104, 58))]):
    out.alpha_composite(disc(t, tint), (i * N, 0))
out.save(os.path.join(ROOT, "img/poker/badges.webp"), "WEBP", quality=90, method=6)
print("img/poker/badges.webp", out.size)
