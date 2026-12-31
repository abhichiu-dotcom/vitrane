"""Tileable surface textures, computed as height fields and turned into normal and roughness maps."""
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as G, map_coordinates
OUT = "/home/claude/glasswake/public/tex/"; rng = np.random.default_rng(4)
def noise(n, beta, seed):  # spectral noise wraps by itself
    r = np.random.default_rng(seed); f = np.fft.fftfreq(n) * n; k = np.hypot(*np.meshgrid(f, f)); k[0, 0] = 1; s = np.fft.ifft2(np.fft.fft2(r.standard_normal((n, n))) * k ** (-beta / 2)).real; s -= s.mean(); return s / s.std()
def normal(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength; n = np.stack([-dx, dy, np.ones_like(h)], -1); return n / np.linalg.norm(n, axis=-1, keepdims=True)
def save(name, rgb, q=90): Image.fromarray((np.clip(rgb, 0, 1) * 255 + rng.random(rgb.shape) * .99).clip(0, 255).astype("uint8")).save(OUT + name, quality=q, method=6)
S = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
def scratches(n, count, seed, length=(20, 260), curve=.3):
    r = np.random.default_rng(seed); a = np.zeros((n, n))
    for _ in range(count):
        L = r.uniform(*length); t = np.linspace(0, 1, int(L * 1.5)); an = r.uniform(0, 6.28); x0, y0 = r.uniform(0, n, 2); cv = r.normal(0, curve); x = x0 + L * t * np.cos(an + cv * t); y = y0 + L * t * np.sin(an + cv * t); a[y.astype(int) % n, x.astype(int) % n] += r.uniform(.2, 1) * np.sin(np.pi * t)
    return a
def floor(n=2048):  # 12 m of paving: large slabs in a broken bond, each one slightly tilted and worn
    y, x = np.mgrid[0:n, 0:n] / n * 6; row = np.floor(y); sh = np.array([0, .5, 0, .5, 0, .5])[row.astype(int) % 6]; w = np.array([1.5, 1, 1.5, 2, 1, 1.5])[row.astype(int) % 6]; u = (x + sh) / w; col = np.floor(u) % (6 / w); fx, fy = (u % 1) * w, y % 1; e = np.minimum(np.minimum(fx, w - fx), np.minimum(fy, 1 - fy))
    ident = (row * 37 + col * 11 + 3); r1 = np.modf(np.abs(np.sin(ident * 12.9898) * 43758.5453))[0]; r2 = np.modf(np.abs(np.sin(ident * 78.233) * 12543.123))[0]; r3 = np.modf(np.abs(np.sin(ident * 39.425) * 24634.63))[0]
    warp = noise(n, 2.4, 1) * .006; e = e + warp * .7; joint = S(.010, .024, e); bev = S(.012, .05, e); big, mid, fine = noise(n, 2.6, 2), noise(n, 2.0, 3), noise(n, .9, 5); chips = S(1.35, 2.1, noise(n, 1.7, 6) + S(.10, .0, e) * 1.1); sc = G(np.minimum(scratches(n, 1500, 8), 1), .7)
    h = bev * 5 + joint * 5 + (fx - w / 2) * (r1 - .5) * 1.6 + (fy - .5) * (r2 - .5) * 1.6 + mid * .28 + fine * .16 - chips * 2.2 - sc * .8
    nm = normal(G(h, .6), .55); rough = .40 + (r3 - .5) * .20 + mid * .035 + big * .05 + chips * .25 + sc * .25 + (1 - joint) * .4; alb = (.60 + (r1 - .5) * .24 + big * .05 + mid * .04 + fine * .02 - chips * .1 + sc * .2) * (.35 + .65 * joint)
    save("floor.webp", np.stack([nm[..., 0] * .5 + .5, nm[..., 1] * .5 + .5, np.clip(rough, .05, 1)], -1), 92); save("floor_c.webp", np.stack([np.clip(alb, 0, 1), S(-.5, 1.6, big + mid * .25 - (1 - joint) * .8), np.clip(joint, 0, 1)], -1), 86)
def metal(n=1024):  # brushed and scuffed: normal in rg, roughness variation in b
    st = noise(n, 1.4, 11); br = G(np.random.default_rng(3).standard_normal((n, n)), (0, 24), mode="wrap"); br /= br.std(); sc = G(np.minimum(scratches(n, 700, 12, (10, 160)), 1), .6); h = br * .10 + st * .12 - sc * .7; nm = normal(h, .5); r = .5 + st * .09 + br * .04 + sc * .3 + S(.8, 2.2, noise(n, 2.2, 13)) * .25; save("metal.webp", np.stack([nm[..., 0] * .5 + .5, nm[..., 1] * .5 + .5, np.clip(r, 0, 1)], -1), 88)
def concrete(n=1024):
    a, b, c = noise(n, 2.2, 21), noise(n, 1.3, 22), noise(n, .6, 23); pits = S(1.7, 2.6, noise(n, 1.0, 24)); y, x = np.mgrid[0:n, 0:n] / n; board = np.minimum((y * 4) % 1, 1 - (y * 4) % 1); streak = noise(n, 1.8, 25); streak = G(streak, (60, 1), mode="wrap"); streak /= streak.std(); h = a * .5 + b * .35 + c * .12 - pits * 2.4 - S(.012, .0, board) * 1.5; nm = normal(h, .55); save("stone.webp", np.stack([nm[..., 0] * .5 + .5, nm[..., 1] * .5 + .5, np.clip(.5 + a * .06 + b * .05 + streak * .12 - pits * .2, 0, 1)], -1), 88)
def weave(n=512):  # 2x2 twill carbon
    k = 16; y, x = np.mgrid[0:n, 0:n] / n * k; ix, iy = np.floor(x).astype(int), np.floor(y).astype(int); over = ((ix + iy) % 4) < 2; fx, fy = x % 1 - .5, y % 1 - .5; h = np.where(over, np.cos(fx * 3.1) * .8, np.cos(fy * 3.1) * .8); nm = normal(h * 3.2, .5); shade = np.where(over, .75, .3) + noise(n, 1.5, 31) * .03; save("carbon.webp", np.stack([nm[..., 0] * .5 + .5, nm[..., 1] * .5 + .5, np.clip(shade, 0, 1)], -1), 90)
def suit(n=512):  # woven fabric with a hex-quilted relief
    k = 9; y, x = np.mgrid[0:n, 0:n] / n; q = lambda a: (a + .5) % 1 - .5; X, Y = x * k, y * k * .5 * 2 ; d = np.minimum(np.hypot(q(X), q(Y)), np.hypot(q(X + .5), q(Y + .5))); th = np.sin(x * n * .8 * np.pi) * np.sin(y * n * .8 * np.pi); h = S(.52, .30, d) * 2.4 + th * .25 + noise(n, 1.6, 41) * .2; nm = normal(h, .5); save("suit.webp", np.stack([nm[..., 0] * .5 + .5, nm[..., 1] * .5 + .5, np.clip(.55 + S(.3, .5, d) * .3 + noise(n, 1.2, 42) * .04, 0, 1)], -1), 90)
def smoke(n=512):
    y, x = np.mgrid[0:n, 0:n] / n * 2 - 1; r = np.hypot(x, y); a = noise(n, 2.6, 51); b = noise(n, 2.0, 52); s = S(1.0, .1, r + a * .16) * (.55 + .2 * a + .12 * b); s = np.clip(s, 0, 1) * S(1, .8, r); save("smoke.webp", np.repeat(s[..., None], 3, -1), 85)
floor(); metal(); concrete(); weave(); suit(); smoke()
