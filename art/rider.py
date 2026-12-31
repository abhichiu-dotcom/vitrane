"""The rider, sculpted as blended volumes (muscle and padding), then armored with plates offset from the body."""
from kit import *
import numpy as np
from skimage.measure import marching_cubes
V3 = lambda *a: np.array(a, float)
class Grid:
    def __init__(s, lo, hi, step):
        s.lo, s.step = np.array(lo, float), step; ax = [np.arange(l, h, step) for l, h in zip(lo, hi)]; s.x, s.y, s.z = np.meshgrid(*ax, indexing="ij")
    def cap(s, a, b, r0, r1=None, flat=1.0, ax=None):
        a, b = V3(*a), V3(*b); r1 = r0 if r1 is None else r1; d = b - a; L = d @ d + 1e-9; t = np.clip(((s.x - a[0]) * d[0] + (s.y - a[1]) * d[1] + (s.z - a[2]) * d[2]) / L, 0, 1)
        return np.sqrt((s.x - a[0] - d[0] * t) ** 2 + (s.y - a[1] - d[1] * t) ** 2 + (s.z - a[2] - d[2] * t) ** 2) - (r0 + (r1 - r0) * t)
    def ell(s, c, r, dirz=None, p=2):
        X, Y, Z = s.x - c[0], s.y - c[1], s.z - c[2]
        if dirz is not None: f = V3(*dirz); f /= np.linalg.norm(f); u = V3(0, 1, 0) - f * f[1]; u /= np.linalg.norm(u); q = np.cross(u, f); X, Y, Z = X * q[0] + Y * q[1] + Z * q[2], X * u[0] + Y * u[1] + Z * u[2], X * f[0] + Y * f[1] + Z * f[2]
        k = (np.abs(X / r[0]) ** p + np.abs(Y / r[1]) ** p + np.abs(Z / r[2]) ** p) ** (1 / p); return (k - 1) * min(r) * np.where(k > 1, .9, 1)
    def plane(s, p, n): n = V3(*n); n /= np.linalg.norm(n); return (s.x - p[0]) * n[0] + (s.y - p[1]) * n[1] + (s.z - p[2]) * n[2]
    def mesh(s, f, name, m, faces=None, smooth=3):
        if f.min() > 0: return None
        f = np.pad(f, 1, constant_values=1.0); v, t, _, _ = marching_cubes(f, 0); v = (v - 1) * s.step + s.lo
        ob = mesh(name, [P(*p) for p in v], [tuple(int(i) for i in q[::-1]) for q in t], (m,)); bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        for _ in range(smooth): bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
        bm.to_mesh(ob.data); bm.free(); n = len(ob.data.polygons)
        if faces and n > faces: mod(ob, "DECIMATE", ratio=faces / n); ob = apply(ob)
        return shade(ob, 50)
def U(*fs, k=.03):
    r = fs[0]
    for f in fs[1:]: h = np.clip(.5 + .5 * (f - r) / k, 0, 1); r = f * (1 - h) + r * h - k * h * (1 - h)
    return r
def I(a, b, k=.004): return -U(-a, -b, k=k)
def rider(pose):
    """pose gives the right side; the left is mirrored."""
    hip, sh, el, ha, kn, an, hd = (V3(*pose[k]) for k in ("hip", "shoulder", "elbow", "hand", "knee", "ankle", "head")); mid = lambda a, b, t: a + (b - a) * t
    c0 = lambda v: V3(0, v[1], v[2]); H, S = c0(hip), c0(sh); spine = (S - H); L = np.linalg.norm(spine); d = spine / L; up = V3(0, d[2], -d[1]); up = up if up[1] > 0 else -up
    g = Grid((-.03, an[1] - .15, min(an[2], hip[2]) - .24), (.46, hd[1] + .22, ha[2] + .14), .0062)
    pel, ab, rib = H + up * .005, H + d * L * .42 + up * .02, H + d * L * .78 + up * .005
    torso = U(g.ell(pel, (.150, .108, .14), d), g.ell(ab, (.135, .105, .17), d), g.ell(rib, (.18, .125, .17), d), g.cap(rib + V3(.09, 0, 0), sh + d * .01, .085, .07), g.cap(H + d * L * .55 + V3(.11, 0, 0) + up * .01, rib + V3(.12, 0, 0) + up * .01, .05, .075), g.cap(hip + V3(.02, .01, .02), hip + V3(.022, .0, -.01), .098), k=.07)
    neck = g.cap(S + d * .03 + up * .02, hd + V3(0, -.05, -.05), .062, .058)
    arm = U(g.cap(sh, mid(sh, el, .35), .074, .062), g.cap(sh, el, .062, .046), g.cap(mid(sh, el, .45) + up * .012, mid(sh, el, .75) + up * .01, .042, .04), g.cap(el, mid(el, ha, .35), .046, .05), g.cap(el, ha, .046, .031), k=.03)
    grip = V3(1, -.06, -.35); grip /= np.linalg.norm(grip); fwd = V3(0, -.25, 1.); palm = ha + V3(-.0, .018, -.012)
    hand = U(g.cap(ha - grip * .034 + V3(0, .024, -.01), ha + grip * .034 + V3(0, .024, -.01), .027), g.cap(ha + V3(0, .005, -.05), palm, .03, .03), k=.02)
    for i in range(4):
        o = ha + grip * (-.034 + .0225 * i); hand = U(hand, g.cap(o + V3(0, .03, .01), o + V3(0, .012, .036), .0125), g.cap(o + V3(0, .012, .036), o + V3(0, -.018, .026), .0115), k=.006)
    hand = U(hand, g.cap(ha - grip * .04 + V3(0, .01, -.01), ha - grip * .045 + V3(0, -.024, .012), .0125), k=.012)
    leg = U(g.cap(hip, mid(hip, kn, .45), .092, .078), g.cap(hip, kn, .092, .06), g.cap(mid(hip, kn, .4) + V3(0, .02, 0), mid(hip, kn, .8) + V3(0, .012, 0), .062, .05), g.cap(kn, an, .056, .04), g.cap(mid(kn, an, .15) + V3(0, -.014, -.022), mid(kn, an, .55) + V3(0, -.008, -.014), .046, .034), k=.035)
    body = U(torso, neck, arm, leg, k=.045)
    # folds where cloth bunches: behind the knee, elbow, waist and armpit
    def folds(p, r, ax, f, a): ax = V3(*ax); ax /= np.linalg.norm(ax); q = (g.x - p[0]) * ax[0] + (g.y - p[1]) * ax[1] + (g.z - p[2]) * ax[2]; w = np.exp(-((g.x - p[0]) ** 2 + (g.y - p[1]) ** 2 + (g.z - p[2]) ** 2) / r ** 2); return a * w * np.sin(q * f + 2.2 * np.sin(g.x * 31 + g.y * 17))
    body = body + folds(kn, .11, kn - an, 330, .0045) + folds(el, .08, el - ha, 360, .0035) + folds(ab, .15, d, 260, .004) + folds(sh + d * .02, .1, (1, -.3, .3), 280, .003) + folds(hip + V3(.05, -.03, .08), .11, kn - hip, 300, .004)
    seam = lambda q, w=.0032, a=.0042: a * np.exp(-(q / w) ** 2)
    body = body + seam(g.x - .118 + .10 * ((g.z - H[2]) * d[2]) * (g.y > H[1] - .02), ) * (g.z < S[2] - .02) + seam(g.plane(mid(hip, kn, .30), kn - hip)) + seam(g.plane(mid(hip, kn, .84), kn - hip)) + seam(g.plane(mid(sh, el, .22), el - sh)) + seam(g.plane(mid(sh, el, .92), el - sh)) + seam(g.plane(mid(el, ha, .74), ha - el))
    parts = [g.mesh(I(np.minimum(body, 9), g.plane(ha + (el - ha) * .22, ha - el), .003), "suit", "suit", 15000)]
    glove = I(U(hand, g.cap(ha + V3(0, .004, -.045), mid(ha, el, .3), .034, .044), k=.02), -g.plane(ha + (el - ha) * .34, ha - el), .003); parts.append(g.mesh(glove, "glove", "suit", 4200, 1))
    # armor: plates standing off the body, each cut to its own outline
    def shell(region, t=.016, base=body, inner=.004, k=.006): return I(I(base - t, -(base - inner), .002), region, k)
    A = lambda p: (g.x - p[0], g.y - p[1], g.z - p[2]); along = (g.x * 0 + (g.y - H[1]) * d[1] + (g.z - H[2]) * d[2]) / L; high = (g.y - H[1]) * up[1] + (g.z - H[2]) * up[2]
    for i, (a, b) in enumerate([(.10, .31), (.33, .55), (.57, .80), (.82, 1.04)]):
        w = .05 + .05 * (i / 3) ** 1.0; reg = np.maximum.reduce([(a - along + g.x * .55) * L, (along - b - g.x * .55) * L, g.x - w, -high]); parts.append(g.mesh(shell(reg, .022 - .002 * i), "back", "armor" if i % 2 == 0 else "carbon", 1500, 2))
        parts.append(g.mesh(I(shell(reg, .027), g.x - .0055, .001), "spine", "glow", 260, 1))
    bh = V3(*(H + d * L * 1.0 + up * .10)); parts.append(g.mesh(I(g.ell(bh, (.075, .05, .13), d), -body, .004), "hump", "paint", 1500, 2))
    pad = lambda c, rad, t, m, n, dz=None, pw=4.5, nm="plate": parts.append(g.mesh(shell(g.ell(c, rad, dz, pw), t, k=.004), nm, m, n, 1))
    pad(sh + V3(.045, .03, .005), (.085, .075, .085), .022, "paint", 1500, el - sh); pad(sh + V3(.05, .045, .0), (.03, .08, .10), .027, "armor", 700, el - sh)
    ua = mid(sh, el, .60); pad(ua + V3(.04, .02, 0), (.05, .055, .07), .013, "carbon", 800, el - sh)
    fa = mid(el, ha, .44); pad(fa + V3(.022, .03, 0), (.05, .052, .10), .016, "armor", 1300, ha - el); pad(fa + V3(.03, .045, 0), (.02, .05, .088), .021, "paint", 600, ha - el); pad(el + V3(.02, .0, -.03), (.045, .045, .042), .02, "carbon", 700, ha - el)
    parts.append(g.mesh(I(shell(g.ell(fa + V3(.022, .03, 0), (.05, .052, .095), ha - el, 4.5), .019), np.abs(g.plane(fa + V3(.05, .015, 0), np.cross(ha - el, (0, 1, .2)))) - .003, .001), "armline", "glow", 240, 1))
    pad(kn + V3(.018, .03, .03), (.06, .07, .07), .023, "armor", 1300, kn - an); pad(kn + V3(.02, .035, .045), (.028, .075, .05), .029, "carbon", 500, kn - an)
    s1 = mid(kn, an, .5); pad(s1 + V3(.01, .025, .03), (.052, .06, .13), .017, "armor", 1500, kn - an); pad(s1 + V3(.022, .03, .035), (.018, .06, .11), .023, "paint", 600, kn - an)
    t1 = mid(hip, kn, .56); pad(t1 + V3(.05, .04, 0), (.055, .075, .115), .015, "armor", 1500, kn - hip); pad(t1 + V3(.066, .03, 0), (.045, .03, .10), .020, "carbon", 700, kn - hip)
    # hips and lower back: one wide saddle plate with a split
    hp = H - d * .05 + up * .07; reg = np.maximum.reduce([(along - .06 + g.x * .5) * L, (-.30 - along) * L, g.x - .125 - .1 * (along + .1), -(high - .01), .006 - g.x]); parts.append(g.mesh(shell(reg, .018), "saddle", "armor", 2200, 2))
    reg = np.maximum.reduce([(along + .02 + g.x * .4) * L, (-.22 - along) * L, g.x - .07, -(high - .01), .012 - g.x]); parts.append(g.mesh(shell(reg, .024), "saddle2", "paint", 900, 1))
    # boot
    toe = an + V3(.012, -.045, .15); heel = an + V3(0, -.045, -.05); up_ = mid(an, kn, .33)
    boot = U(g.cap(heel, an, .034, .046), g.cap(an, up_, .047, .058), g.cap(an + V3(0, -.02, .02), toe, .042, .034), k=.03); sole = np.maximum(g.plane(an + V3(0, -.062, 0), (0, -1, 0)), 0)
    b2 = np.maximum(boot, -(g.y - an[1] + .072)); parts.append(g.mesh(b2, "boot", "armor", 3000, 2)); parts.append(g.mesh(I(boot - .006, np.abs(g.y - an[1] + .066) - .008, .002), "sole", "rubber", 700, 1)); 
    for t in (.12, .24): parts.append(g.mesh(I(I(boot - .007, -(boot - .001), .001), np.abs(g.plane(mid(an, kn, t), kn - an)) - .009, .002), "strap", "carbon", 500, 1))
    parts = [p for p in parts if p]; out = []
    for p in parts:
        bm = bmesh.new(); bm.from_mesh(p.data); bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, 0), plane_no=(1, 0, 0), clear_inner=True)
        for v in bm.verts:
            if v.co.x < .0008: v.co.x = 0
        bm.to_mesh(p.data); bm.free(); mod(p, "MIRROR", use_clip=True, merge_threshold=.0015); out.append(shade(apply(p), 50))
    # helmet: long and low, a full visor band, vents and a ducktail
    q = Grid((-.02, hd[1] - .2, hd[2] - .27), (.17, hd[1] + .2, hd[2] + .24), .0042); h = lambda x, y, z: hd + V3(x, y, z)
    shell_ = U(q.ell(h(0, .012, -.02), (.122, .132, .158)), q.ell(h(0, -.055, .075), (.088, .068, .088)), q.ell(h(0, .035, -.14), (.07, .06, .10)), k=.05); shell_ = np.maximum(shell_, -(q.y - hd[1] + .125 + .25 * np.maximum(0, -(q.z - hd[2] + .02))))
    yv = q.y - hd[1]; zv = q.z - hd[2]; vis = np.maximum.reduce([yv - (.062 + .10 * zv), -(yv + .032 + .06 * zv), -(zv + .012 - .12 * yv)])
    out2 = [q.mesh(I(shell_, -(vis - .003), .003), "helmet", "paint", 5200, 2), q.mesh(I(shell_ + .004, vis + .0005, .003), "visor", "glass", 1700, 2)]
    keel = np.maximum.reduce([shell_ - .010, -(shell_ - .001), q.x - (.016 + .05 * np.clip(-(zv + .02) / .2, 0, 1)), -(yv - .05)]); out2.append(q.mesh(np.maximum(keel, -(vis - .01)), "keel", "carbon", 900, 1))
    line = np.maximum.reduce([shell_ - .003, -(shell_ + .002), np.abs(yv - (.068 + .10 * zv)) - .0028, zv - .11, -(zv + .13)]); out2.append(q.mesh(line, "visorline", "glow", 500, 1))
    out2.append(q.mesh(np.maximum.reduce([shell_ - .006, -(shell_ + .004), q.ell(h(.09, -.062, .05), (.05, .017, .05))]), "vent", "black", 300, 1))
    for p in [p for p in out2 if p]:
        bm = bmesh.new(); bm.from_mesh(p.data); bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, 0), plane_no=(1, 0, 0), clear_inner=True)
        for v in bm.verts:
            if v.co.x < .0006: v.co.x = 0
        bm.to_mesh(p.data); bm.free(); mod(p, "MIRROR", use_clip=True, merge_threshold=.001); out.append(shade(apply(p), 45))
    return join(out, "rider")
HERON = dict(hip=(.095, 1.015, -1.96), shoulder=(.185, 1.265, -1.43), elbow=(.325, 1.095, -1.19), hand=(.295, .965, -.88), knee=(.315, .845, -1.545), ankle=(.262, .605, -1.985), head=(0, 1.445, -1.165))
if __name__ == "__main__":
    import heron; reset(); b, w = heron.build(); r = rider(HERON); print("faces", len(b.data.polygons), len(r.data.polygons))
    studio("/home/claude/work/b/r1.png", (2.7, 1.3, 1.1), (0, .75, -1.35), 48); studio("/home/claude/work/b/r2.png", (-1.9, 1.9, -3.9), (0, .85, -1.5), 45)
