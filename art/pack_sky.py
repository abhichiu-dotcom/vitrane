"""Stores the path-traced skies as (light / 4) ^ (1 / 2.4), at two sizes, plus a menu picture."""
import sys, numpy as np; from pano import load; from PIL import Image
OUT = "/home/claude/glasswake/public/sky/"; rng = np.random.default_rng(1)
for a in sys.argv[1:]:
    n, path, low = a.split("="); x = load(path); h = x.shape[0]; low = float(low); keep = int(round(h * (1 - .47) / (1 - low))); x = x[:keep]
    v = np.clip(x / 4, 0, 1) ** (1 / 2.4); im = Image.fromarray((v * 255 + rng.random(v.shape)).clip(0, 255).astype("uint8")); W = min(8192, im.width); im = im.resize((W, int(W * .265)), Image.LANCZOS); im.save(f"{OUT}{n}.webp", quality=94, method=5); im.resize((min(4096, W), int(min(4096, W) * .265)), Image.LANCZOS).save(f"{OUT}{n}_s.webp", quality=90, method=6)
    c = {"saltmirror": 20, "colonnade": -62, "undertow": 165}[n]; u = (.5 + (180 - c) / 360) % 1; y = np.roll(x, int((.5 - u) * x.shape[1]), 1); w = x.shape[1]; q = y[int(h * .50):int(h * .94), int(w * .43):int(w * .57)]; q = q * 1.3 / (q * 1.3 + .6); Image.fromarray((np.clip(q * 1.25, 0, 1) ** (1 / 2.1) * 255).astype("uint8")).resize((420, 360), Image.LANCZOS).save(f"{OUT}{n}_t.webp", quality=82); print(n, im.size)
