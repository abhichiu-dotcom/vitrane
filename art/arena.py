"""Architecture. Each piece is a module the game repeats. Sizes are in meters."""
from kit import *
R_ = random.Random(7)
def block(c, s, m="stone", b=.06, taper=None, seg=2):
    """Beveled block. c is the centre of the base, s = width, height, depth. taper shrinks the top."""
    w, h, d = s; t = taper or (1, 1); q = [(-1, 0, -1), (1, 0, -1), (1, 0, 1), (-1, 0, 1), (-1, 1, -1), (1, 1, -1), (1, 1, 1), (-1, 1, 1)]
    V = [P(c[0] + x * w / 2 * (t[0] if y else 1), c[1] + y * h, c[2] + z * d / 2 * (t[1] if y else 1)) for x, y, z in q]
    o = mesh("block", V, [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)], (m,)); bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free()
    return shade(bevel(o, min(b, w / 5, h / 5, d / 5), seg, 30), 40) if b else o
def split(x, y, w, h, small, rng, deep=0):
    if (w < small * 2 and h < small * 2) or (deep > 2 and rng.random() < .18): return [(x, y, w, h)]
    if w / h > rng.uniform(.8, 1.4): k = w * rng.choice([.33, .5, .5, .62]); return split(x, y, k, h, small, rng, deep + 1) + split(x + k, y, w - k, h, small, rng, deep + 1)
    k = h * rng.choice([.3, .5, .66]); return split(x, y, w, k, small, rng, deep + 1) + split(x, y + k, w, h - k, small, rng, deep + 1)
def panelwall(f, w, h, small=1.1, seed=1, m=("metal", "armor", "stone"), depth=.09, gap=.035):
    """A wall broken into plates of different size, depth and material. f maps (across, up, out) to a point."""
    rng = random.Random(seed); out = []
    for (x, y, a, b) in split(0, 0, w, h, small, rng):
        d = depth * rng.choice([.45, .7, 1, 1, 1.5]); g = gap; x0, x1, y0, y1 = x + g, x + a - g, y + g, y + b - g; c = min(a, b) * .10; V = [f(*q) for q in ((x0, y0, 0), (x1, y0, 0), (x1, y1, 0), (x0, y1, 0), (x0 + .03, y0 + .03, d), (x1 - .03, y0 + .03, d), (x1 - .03, y1 - .03, d), (x0 + .03, y1 - .03, d))]
        o = mesh("p", [P(*v) for v in V], [(4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], (rng.choice(m),)); bm = bmesh.new(); bm.from_mesh(o.data); bm.faces.ensure_lookup_table()
        k = rng.random()
        if min(a, b) > .8 and k < .55: r = bmesh.ops.inset_region(bm, faces=[bm.faces[0]], thickness=c, depth=-.035 if k < .35 else .03)
        bm.to_mesh(o.data); bm.free(); out.append(shade(bevel(o, .012, 1, 25), 30))
        if min(a, b) > .7:
            for (px, py) in ((x0 + .1, y0 + .1), (x1 - .1, y0 + .1), (x1 - .1, y1 - .1), (x0 + .1, y1 - .1)):
                q = f(px, py, d); o = block((0, 0, 0), (.06, .025, .06), "bright", .008, seg=1); o.data.transform(Matrix.Translation(P(*q))); out.append(o)
        if k > .8 and a > .9 and b > .5:
            n = int((b - .3) / .11)
            for i in range(n): yy = y0 + .16 + i * .11; o = mesh("v", [P(*f(xx, yy + dy, d + dz)) for xx, dy, dz in ((x0 + .15, 0, .0), (x1 - .15, 0, .0), (x1 - .15, .05, .055), (x0 + .15, .05, .055), (x0 + .15, .09, .0), (x1 - .15, .09, .0))], [(0, 1, 2, 3), (3, 2, 5, 4)], ("black",)); out.append(o)
    return out
def rail(x0, x1, y, z, m="metal"):
    o = [tube([(x0, y + 1.05, z), (x1, y + 1.05, z)], .035, m, 6), tube([(x0, y + .55, z), (x1, y + .55, z)], .02, m, 6)]
    n = int(abs(x1 - x0) / 1.5)
    for i in range(n + 1): x = x0 + (x1 - x0) * i / n; o.append(block((x, y, z), (.06, 1.05, .06), m, .01, seg=1))
    return o
W = 12.0
def barrier(kind=0):
    """The arena edge, seen from inside. The riders are at +z. Origin: middle of the module, at the barrier's foot."""
    o = []; hw = W / 2
    o += [block((0, 0, -.55), (W, .55, 1.1), "stone", .08), block((0, .55, -.75), (W, .12, .9), "metal", .03)]
    slope = lambda x, y, d: (x - hw, .67 + y * .94 + d * .34, -.55 - y * .34 + d * .94)
    o += panelwall(slope, W, 3.1, 1.25, 11 + kind, depth=.10); o.append(mesh("back", [P(*slope(x, y, -.03)) for x, y in ((0, 0), (W, 0), (W, 3.1), (0, 3.1))], [(0, 1, 2, 3)], ("black",)))
    # light slot running the length of the wall
    o += [block((0, 3.62, -1.95), (W, .34, .5), "metal", .04), block((0, 4.24, -1.98), (W, .22, .62), "metal", .04), mesh("lamp", [P(-hw, 3.98, -1.92), P(hw, 3.98, -1.92), P(hw, 4.22, -1.92), P(-hw, 4.22, -1.92)], [(0, 1, 2, 3)], ("lamp",))]
    for i in range(8): o.append(block((-hw + .75 + i * 1.5, 3.94, -1.80), (.09, .32, .30), "metal", .02, seg=1))
    # service deck with a rail, pipes and boxes
    o += [block((0, 4.46, -3.2), (W, .22, 3.0), "stone", .05)] + rail(-hw, hw, 4.68, -1.85)
    rng = random.Random(40 + kind)
    for i, (y, r) in enumerate(((5.1, .16), (5.5, .11), (5.75, .07))): o.append(tube([(-hw, y, -4.35), (hw, y, -4.35)], r, "bright" if i == 1 else "metal", 12)); 
    for i in range(6): x = -hw + 1 + i * 2; o.append(block((x, 4.68, -4.4), (.16, 1.3, .3), "metal", .03, seg=1))
    for i in range(3): x = rng.uniform(-5, 5); o.append(block((x, 4.68, -3.6), (rng.uniform(.6, 1.5), rng.uniform(.5, 1.3), .7), rng.choice(["metal", "armor"]), .05))
    # gallery: tall mullions in front of warm glass, with a deep roof
    gy = 7.0; o += [block((0, 4.68, -5.2), (W, 2.3, 1.3), "stone", .08)]; o += panelwall(lambda x, y, d: (x - hw, 4.75 + y, -4.54 + d), W, 2.2, 1.5, 60 + kind, ("stone", "metal", "stone"), .06)
    o.append(mesh("win", [P(-hw, gy + .1, -5.3), P(hw, gy + .1, -5.3), P(hw, gy + 4.4, -5.0), P(-hw, gy + 4.4, -5.0)], [(0, 1, 2, 3)], ("glass",)))
    for i in range(9): x = -hw + i * W / 8; o.append(block((x, gy, -4.95), (.12 if i % 2 else .22, 4.5, .55 if i % 2 else .8), "metal", .03, seg=1))
    for y in (gy + 1.5, gy + 3.0): o.append(block((0, y, -5.05), (W, .09, .25), "metal", .02, seg=1))
    for i in range(8):
        if rng.random() < .45: x = -hw + (i + .5) * W / 8; k = rng.choice([0, 1.5, 3.0]); o.append(mesh("lit", [P(x - .6, gy + .25 + k, -5.22), P(x + .6, gy + .25 + k, -5.22), P(x + .6, gy + .55 + k, -5.2), P(x - .6, gy + .55 + k, -5.2)], [(0, 1, 2, 3)], ("lamp",)))
    o += [block((0, gy + 4.5, -5.6), (W, .5, 3.6), "stone", .08), block((0, gy + 5.0, -6.2), (W, 1.4, 2.6), "armor", .1), block((0, gy + 4.42, -3.95), (W, .1, .3), "bright", .02, seg=1)]
    if kind == 1:  # buttress with a floodlight mast
        rows = [(1.6, 0, 0.35, 2.6), (1.45, 4.4, -.9, 3.0), (1.3, 11, -3.4, 3.4), (1.0, 19, -5.2, 2.6), (.8, 30, -6.0, 1.9)]
        for (w0, y0, z0, d0), (w1, y1, z1, d1) in zip(rows, rows[1:]):
            V = [P(sx * w / 2, y, z + (0 if f else -d)) for (w, y, z, d) in ((w0, y0, z0, d0), (w1, y1, z1, d1)) for sx, f in ((-1, 1), (1, 1), (1, 0), (-1, 0))]
            b = mesh("but", V, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7)], ("stone",)); bm = bmesh.new(); bm.from_mesh(b.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); r = bmesh.ops.inset_individual(bm, faces=[f for f in bm.faces if f.calc_area() > 6], thickness=.14, depth=-.08); bm.to_mesh(b.data); bm.free(); o.append(shade(bevel(b, .05, 2, 25), 35))
        o += [mesh("strip", [P(-.09, 5.2, -.95), P(.09, 5.2, -.95), P(.09, 10.6, -3.02), P(-.09, 10.6, -3.02)], [(0, 1, 2, 3)], ("lamp",))]
        o += [block((0, 30, -6.8), (4.6, .5, 2.4), "metal", .08), block((0, 30.5, -6.6), (5.2, 2.6, .5), "armor", .08)]
        for i in range(5):
            for j in range(2): x, y = -2.0 + i, 31.1 + j * 1.2; o += [lathe([(0, .0), (.40, .0), (.46, .16), (.46, .30), (.40, .30), (.36, .1), (0, .06)], (x, y, -6.32), "z", "metal", 18), lathe([(0, .012), (.34, .012), (.34, 0), (0, 0)], (x, y, -6.2), "z", "lamp", 18)]
        for s in (-1, 1): o.append(tube([(s * .5, 11, -3.4), (s * 2.2, 20, -7.5), (s * .6, 30, -7.4)], .09, "metal", 8))
    if kind == 2:  # gate
        o += [block((s * 3.6, 0, .2), (1.3, 7.4, 2.8), "stone", .12, (.8, .8)) for s in (-1, 1)] + [block((0, 6.2, -.3), (8.6, 1.5, 2.4), "armor", .14), block((0, 0, -.35), (5.9, 6.2, .5), "metal", .05)]
        for k in range(5): o += [block((s * 1.45, .2 + k * 1.2, -.05), (2.75, 1.1, .3), "armor" if k % 2 else "metal", .05) for s in (-1, 1)]
        o += [mesh("gl", [P(-.05, .2, .02), P(.05, .2, .02), P(.05, 6.1, .02), P(-.05, 6.1, .02)], [(0, 1, 2, 3)], ("lamp",))] + [mesh("gl", [P(s * 3.6 - .06, 1, 1.40), P(s * 3.6 + .06, 1, 1.40), P(s * 3.6 + .06, 6.4, 1.30), P(s * 3.6 - .06, 6.4, 1.30)], [(0, 1, 2, 3)], ("lamp",)) for s in (-1, 1)]
    return join(o, f"barrier{kind}")
def rib(kind=0):
    """A colossal rib rising behind the galleries. Origin at its foot; the arena is at +z."""
    path = {0: [(0, -14), (30, -20), (62, -16), (92, -2), (114, 22), (124, 50)], 1: [(0, -12), (30, -12), (58, -2), (80, 20), (92, 52), (96, 92)], 2: [(0, -20), (26, -13), (50, -15), (74, -25), (96, -40), (112, -60)]}[kind]
    from mathutils import geometry
    pts = [Vector((0, y, z)) for y, z in path]; dense = []
    for i in range(len(pts) - 1):
        a, b, c, d = pts[max(i - 1, 0)], pts[i], pts[i + 1], pts[min(i + 2, len(pts) - 1)]
        for k in range(6): t = k / 6; dense.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    dense.append(pts[-1]); n = len(dense); o = []; Fr = []
    for i, p in enumerate(dense):
        d = (dense[min(i + 1, n - 1)] - dense[max(i - 1, 0)]).normalized(); u = d; q = Vector((0, d.z, -d.y)); q = q if q.z > 0 or i < 3 else q; q = Vector((0, -d.z, d.y)); Fr.append((p, u, q, 1 - .66 * (i / (n - 1)) ** 1.2))
    for i in range(n - 1):  # plates bolted along the spine, with dark gaps between them
        (a, ua, qa, ka), (b, ub, qb, kb) = Fr[i], Fr[i + 1]; g = .035
        def ring(t, w, dp, off): p = a.lerp(b, t); q = qa.lerp(qb, t); k = ka + (kb - ka) * t; return [p + Vector((sx * w * k, 0, 0)) + q * ((sz * dp + off) * k) for sx, sz in ((-1, 1), (-.55, 1.35), (.55, 1.35), (1, 1), (1, -1), (.6, -1.25), (-.6, -1.25), (-1, -1))]
        r0, r1 = ring(g, 2.1, 3.2, 0), ring(1 - g, 2.1, 3.2, 0); m = 8; V = [P(*v) for v in r0 + r1]; b_ = mesh("rp", V, [(j, (j + 1) % m, m + (j + 1) % m, m + j) for j in range(m)] + [tuple(range(m)), tuple(range(2 * m - 1, m - 1, -1))], ("stone" if i % 3 else "armor",))
        bm = bmesh.new(); bm.from_mesh(b_.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bmesh.ops.inset_individual(bm, faces=[f for f in bm.faces if len(f.verts) == 4 and f.calc_area() > 8], thickness=.35, depth=-.28); bm.to_mesh(b_.data); bm.free(); o.append(shade(bevel(b_, .09, 1, 25), 35))
        c0, c1 = ring(-.02, 1.7, 2.7, 0), ring(1.02, 1.7, 2.7, 0); o.append(mesh("core", [P(*v) for v in c0 + c1], [(j, (j + 1) % m, m + (j + 1) % m, m + j) for j in range(m)], ("black",)))
        if i % 2 == 0: s0, s1 = ring(.12, .16, 3.2 * 1.36 + .04, 0), ring(.88, .16, 3.2 * 1.36 + .04, 0); o.append(mesh("ls", [P(*(s0[1])), P(*(s0[2])), P(*(s1[2])), P(*(s1[1]))], [(0, 1, 2, 3)], ("lamp",)))
    for s in (-1, 1): o.append(tube([tuple(p + Vector((s * 2.6 * k, 0, 0)) - q * 1.2 * k) for p, _, q, k in Fr[::2]], .22, "metal", 8))
    o += [block((0, 0, path[0][1]), (8, 9, 13), "stone", .3, (.72, .72)), block((0, 0, path[0][1]), (11, 3, 17), "stone", .25, (.9, .9))]
    return join(o, f"rib{kind}")
def pillar(w, h, seed):
    """Free-standing pillar inside the arena: solid stone core, metal corners, lit seams at rider height."""
    o = [block((0, 0, 0), (w, .9, w), "stone", .10), block((0, .9, 0), (w - .5, h - 1.6, w - .5), "black", .05), block((0, h - .7, 0), (w, .7, w), "stone", .12)]
    for a in range(4):
        M = Matrix.Rotation(a * math.pi / 2, 4, "Z"); q = panelwall(lambda x, y, d: (x - w / 2 + .75, 1.05 + y, w / 2 - .28 + d), w - 1.5, h - 2.0, 1.2, seed + a, ("stone", "stone", "metal"), .16); q += [block((w / 2 - .33, .9, w / 2 - .33), (.62, h - 1.6, .62), "metal", .07)]
        q += [mesh("l", [P(-w / 2 + .2, .93, w / 2 - .02), P(w / 2 - .2, .93, w / 2 - .02), P(w / 2 - .2, 1.03, w / 2 - .02), P(-w / 2 + .2, 1.03, w / 2 - .02)], [(0, 1, 2, 3)], ("lamp",)), mesh("l", [P(-w / 2 + .75, h - .86, w / 2 - .12), P(w / 2 - .75, h - .86, w / 2 - .12), P(w / 2 - .75, h - .72, w / 2 - .12), P(-w / 2 + .75, h - .72, w / 2 - .12)], [(0, 1, 2, 3)], ("lamp",))]
        for i in q: i.data.transform(M)
        o += q
    return join(o, "pillar")
def breakwater(L=8.0, w=5.0, h=7.0, end=False):
    """A length of breakwater, running along z. Sloped armor on both flanks."""
    o = [block((0, 0, 0), (w, .8, L), "stone", .08), block((0, .8, 0), (w - 1.0, h - 1.6, L), "black", 0), block((0, h - .8, 0), (w - .9, .8, L), "stone", .1)]
    for s in (-1, 1):
        o += panelwall(lambda x, y, d: (s * (w / 2 - .12 - y * .06 + d * .9), .85 + y, (x - L / 2) * s * -1), L, h - 1.75, 1.3, 90 + s, ("stone", "metal", "stone"), .13) + [mesh("l", [P(s * (w / 2 + .005), .82, -L / 2), P(s * (w / 2 + .005), .82, L / 2), P(s * (w / 2 + .005), .92, L / 2), P(s * (w / 2 + .005), .92, -L / 2)], [(0, 1, 2, 3)], ("lamp",)), block((s * (w / 2 - .22), .8, -L / 2 + .35), (.5, h - 1.3, .7), "metal", .06, (.7, 1)), block((s * (w / 2 - .5), h, 0), (.12, .5, L), "metal", .02, seg=1)]
    return join(o, "breakwater")
if __name__ == "__main__":
    reset(); a = [barrier(k) for k in (0, 1, 2)]; print([len(x.data.polygons) for x in a])
    for i, x in enumerate(a): x.location = P((i - 1) * 12, 0, 0)
    r = rib(0); r.location = P(0, 0, -6); print(len(r.data.polygons)); p = pillar(6, 20, 5); p.location = P(-13, 0, 14); b = breakwater(); b.location = P(14, 0, 12); print(len(p.data.polygons), len(b.data.polygons))
    def big(path, cam, at, lens):
        sc = bpy.context.scene; sc.render.engine = "CYCLES"; sc.cycles.samples = 24; sc.cycles.use_denoising = True; sc.render.resolution_x, sc.render.resolution_y = 1100, 620; sc.view_settings.view_transform = "AgX"; w = bpy.data.worlds.new("w"); sc.world = w; w.node_tree.nodes["Background"].inputs[0].default_value = (.12, .2, .36, 1); w.node_tree.nodes["Background"].inputs[1].default_value = .55
        l = bpy.data.lights.new("s", "SUN"); l.energy = 1.6; l.color = (.7, .82, 1); l.angle = .02; o = link(bpy.data.objects.new("s", l)); o.rotation_euler = (math.radians(48), 0, math.radians(35))
        f = mesh("floor", [P(-300, 0, -300), P(300, 0, -300), P(300, 0, 300), P(-300, 0, 300)], [(0, 1, 2, 3)], ("black",)); m = material("black").copy(); f.data.materials[0] = m; n = next(x for x in m.node_tree.nodes if x.type == "BSDF_PRINCIPLED"); n.inputs["Roughness"].default_value = .2; n.inputs["Base Color"].default_value = (.02, .02, .022, 1)
        c = bpy.data.cameras.new("c"); c.lens = lens; k = link(bpy.data.objects.new("c", c)); k.location = P(*cam); k.rotation_euler = (P(*at) - k.location).to_track_quat("-Z", "Y").to_euler(); sc.camera = k; sc.render.filepath = path; bpy.ops.render.render(write_still=True)
    big("/home/claude/work/b/env1.png", (6, 3.0, 40), (0, 9, 0), 22)
