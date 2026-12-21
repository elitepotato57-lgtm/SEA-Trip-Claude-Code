"""Picture-only memes (Dylan, 21 Dec 2026: "more memes but without text, just funny faces"): 16 faces from the Metropolitan
Museum of Art's open access (public domain, CC0), each cropped square round the face (no printed words) to 400 px in img/memes/.

python3 tools/meme-faces.py [cache-dir]   (downloads each picture once into the cache, default /tmp/meme-faces)
The ids, labels and credits are in MEMES in js/memes.js (face:1).
"""
import json, os, sys, urllib.request
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "img", "memes")
CACHE = sys.argv[1] if len(sys.argv) > 1 else "/tmp/meme-faces"
UA = {"User-Agent": "SEATripApp/1.0"}
# id: (Met object, centre x and y as parts of the picture, side as a part of its width)
FACES = {
    "grimace": (236688, .45, .47, .6),    # Messerschmidt, A Hypocrite and a Slanderer
    "smug": (386115, .5, .40, .45),       # Laughter, Heads Representing the Passions
    "fright": (386122, .58, .40, .45),    # Terrour or Fright, the same
    "yawn": (388237, .59, .41, .36),      # Vorsterman, A Peasant Yawning
    "please": (393906, .50, .46, .48),    # van Vliet, A Man Grieving
    "cackle": (394177, .53, .40, .48),    # van Vliet, Laughing Man in a Gorget
    "grin": (395304, .35, .33, .36),      # Rowlandson, Laughter
    "ouch": (395306, .30, .36, .40),      # Rowlandson, Acute Pain
    "gutted": (395310, .29, .42, .32),    # Rowlandson, Weeping
    "snooty": (395312, .42, .36, .42),    # Rowlandson, Scorn
    "gasp": (395316, .72, .35, .34),      # Rowlandson, Anger
    "despair": (395318, .70, .38, .34),   # Rowlandson, Despair
    "sly": (396220, .53, .43, .6),        # van Ostade, Laughing Peasant
    "fool": (400260, .52, .34, .45),      # van den Valckert, Laughing Fool
    "wow": (395293, .74, .29, .36),       # Rowlandson, Admiration with Astonishment
    "cheers": (435807, .40, .27, .32),    # Brouwer, The Smokers
}
os.makedirs(CACHE, exist_ok=True)
for mid, (oid, cx, cy, f) in FACES.items():
    src = os.path.join(CACHE, f"{oid}.jpg")
    if not os.path.exists(src):
        o = json.load(urllib.request.urlopen(urllib.request.Request(f"https://collectionapi.metmuseum.org/public/collection/v1/objects/{oid}", headers=UA), timeout=30))
        if not o.get("isPublicDomain"): sys.exit(f"{oid} isn't public domain")
        open(src, "wb").write(urllib.request.urlopen(urllib.request.Request(o["primaryImage"], headers=UA), timeout=120).read())
    im = Image.open(src).convert("RGB"); W, H = im.size; s = f * W
    x0 = min(max(0, cx * W - s / 2), W - s); y0 = min(max(0, cy * H - s / 2), H - s)
    sq = im.crop((int(x0), int(y0), int(x0 + s), int(y0 + s))).resize((400, 400), Image.LANCZOS)
    path = os.path.join(OUT, mid + ".jpg")
    for q in (82, 76, 70, 64):
        sq.save(path, "JPEG", quality=q, optimize=True, progressive=True)
        if os.path.getsize(path) < 58000: break
    print(mid, os.path.getsize(path))
