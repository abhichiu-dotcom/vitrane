"""Small hard-surface modeling kit on top of Blender. Points are written the way the game sees them:
x is right, y is up, z is forward. Blender keeps z up and -y forward, so P() converts."""
import bpy, bmesh, math, random
from mathutils import Vector, Matrix, Quaternion
P = lambda x, y, z: Vector((x, -z, y))
TAU = math.tau

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for n in MATS: material(n)

MATS = {  # preview looks only; the game has its own versions of these
    "paint": ((.55, .05, .012), .35, .28, 0), "carbon": ((.012, .012, .014), .0, .38, 0), "metal": ((.09, .09, .1), 1, .38, 0), "bright": ((.5, .48, .46), 1, .24, 0),
    "rubber": ((.012, .012, .013), 0, .72, 0), "glow": ((1, .32, .08), 0, .5, 9), "core": ((1, .55, .2), 0, .5, 5), "glass": ((.02, .02, .025), .0, .05, 0), "suit": ((.02, .02, .024), 0, .6, 0), "armor": ((.035, .035, .04), .3, .35, 0), "stone": ((.045, .043, .042), 0, .62, 0), "lamp": ((1, .72, .42), 0, .5, 14), "black": ((.004, .004, .005), 0, .8, 0),
}
def material(n):
    if n in bpy.data.materials: return bpy.data.materials[n]
    c, me, ro, em = MATS[n]; m = bpy.data.materials.new(n); b = next(x for x in m.node_tree.nodes if x.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*c, 1); b.inputs["Metallic"].default_value = me; b.inputs["Roughness"].default_value = ro
    if n in ("paint", "glass", "carbon"): b.inputs["Coat Weight"].default_value = 1; b.inputs["Coat Roughness"].default_value = .06
    if em: b.inputs["Emission Color"].default_value = (*c, 1); b.inputs["Emission Strength"].default_value = em
    return m

def link(ob): bpy.context.scene.collection.objects.link(ob); return ob
def mesh(name, verts, faces, mats=("metal",), ids=None):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], faces); me.validate(); ob = link(bpy.data.objects.new(name, me))
    for m in mats: me.materials.append(material(m))
    if ids:
        for f, i in zip(me.polygons, ids): f.material_index = i
    return ob
def apply(ob):
    dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), depsgraph=dg)
    if ob.type != "MESH":
        n = link(bpy.data.objects.new(ob.name, me)); n.matrix_world = ob.matrix_world.copy(); bpy.data.objects.remove(ob); return n
    ob.modifiers.clear(); ob.data = me; return ob
def mod(ob, kind, **k):
    m = ob.modifiers.new(kind, kind)
    for a, v in k.items(): setattr(m, a, v)
    return m
def shade(ob, angle=32):
    for p in ob.data.polygons: p.use_smooth = True
    bm = bmesh.new(); bm.from_mesh(ob.data)
    for e in bm.edges: e.smooth = not (len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(angle))
    bm.to_mesh(ob.data); bm.free(); return ob
def setmat(ob, m): ob.data.materials.clear(); ob.data.materials.append(material(m)); return ob
def bevel(ob, w=.006, seg=2, angle=35): mod(ob, "BEVEL", width=w, segments=seg, limit_method="ANGLE", angle_limit=math.radians(angle), harden_normals=False); return apply(ob)

# ---------- sculpted shells ----------
def cage(name, rows, crease_cols={}, crease_rows={}, ids=None, mats=("paint",), level=3, mirror=True, close=False):
    """rows: stations front to back, each a list of (x, y, z). Creased columns become character lines."""
    n = len(rows[0]); V = [P(*p) for r in rows for p in r]; F = []; I = []
    for i in range(len(rows) - 1):
        for j in range(n - (0 if close else 1)):
            k = (j + 1) % n; F.append((i * n + j, i * n + k, (i + 1) * n + k, (i + 1) * n + j)); I.append(ids(i, j) if ids else 0)
    ob = mesh(name, V, F, mats, I); me = ob.data
    keep = [i for i in range(len(I)) if I[i] >= 0]
    bm = bmesh.new(); bm.from_mesh(me); cl = bm.edges.layers.float.new("crease_edge") if not bm.edges.layers.float.get("crease_edge") else bm.edges.layers.float.get("crease_edge")
    bm.verts.ensure_lookup_table()
    for e in bm.edges:
        a, b = e.verts[0].index, e.verts[1].index; (i, j), (k, l) = divmod(a, n), divmod(b, n)
        if j == l and j in crease_cols: e[cl] = crease_cols[j]
        if i == k and i in crease_rows: e[cl] = max(e[cl], crease_rows[i])
    if ids:
        bm.faces.ensure_lookup_table(); bmesh.ops.delete(bm, geom=[f for f, i in zip(bm.faces, I) if i < 0], context="FACES")
    bm.to_mesh(me); bm.free()
    if mirror: mod(ob, "MIRROR", use_axis=(True, False, False), use_clip=True, merge_threshold=.0005)
    mod(ob, "SUBSURF", levels=level, render_levels=level, boundary_smooth="PRESERVE_CORNERS")
    ob = apply(ob); fixnormals(ob); return ob
def fixnormals(ob):
    bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    # open shells: face away from the shell's own middle line
    c = sum((v.co for v in bm.verts), Vector()) / len(bm.verts); s = sum((f.calc_center_median() - Vector((0, f.calc_center_median().y, c.z))).dot(f.normal) * f.calc_area() for f in bm.faces)
    if s < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(ob.data); bm.free()
def panels(ob, gap=.004, thick=.012, lip=.003, liner="black"):
    """Cuts a shell into its material regions, leaves a real gap between them and gives each one thickness."""
    out = []; src = ob.data; mats = [m.name for m in src.materials]
    if liner:
        me = src.copy(); o = link(bpy.data.objects.new(ob.name + "_liner", me)); bm = bmesh.new(); bm.from_mesh(me)
        for v in bm.verts: v.co -= v.normal * (thick * .8)
        bm.to_mesh(me); bm.free(); setmat(o, liner); [setattr(p, "material_index", 0) for p in me.polygons]; out.append(o)
    for i, m in enumerate(mats):
        bm = bmesh.new(); bm.from_mesh(src); bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index != i], context="FACES")
        if not bm.faces: bm.free(); continue
        r = bmesh.ops.inset_region(bm, faces=bm.faces[:], thickness=gap, use_boundary=True, use_even_offset=False); bmesh.ops.delete(bm, geom=r["faces"], context="FACES")
        me = bpy.data.meshes.new(ob.name + "_" + m); bm.to_mesh(me); bm.free(); o = link(bpy.data.objects.new(me.name, me)); setmat(o, m.split(".")[0]); [setattr(p, "material_index", 0) for p in me.polygons]
        mod(o, "SOLIDIFY", thickness=thick, offset=-1, use_even_offset=True, thickness_clamp=1.0); mod(o, "BEVEL", width=lip, segments=2, limit_method="ANGLE", angle_limit=math.radians(50)); o = apply(o); tame(o, src, thick * 1.7); out.append(shade(o, 40))
    bpy.data.objects.remove(ob); return out

def tame(ob, src, far):
    """Pulls back any point that thickening threw far off the surface (happens at needle-sharp corners)."""
    from mathutils.bvhtree import BVHTree
    t = BVHTree.FromPolygons([v.co for v in src.vertices], [tuple(p.vertices) for p in src.polygons])
    for v in ob.data.vertices:
        q, n, _, d = t.find_nearest(v.co)
        if q is not None and d > far: v.co = q
# ---------- mechanical parts ----------
def tube(pts, r, m="metal", res=8, seg=10, cap=True, cyclic=False):
    c = bpy.data.curves.new("tube", "CURVE"); c.dimensions = "3D"; c.bevel_depth = 1; c.bevel_resolution = res // 2; c.use_fill_caps = cap; c.resolution_u = seg
    s = c.splines.new("NURBS" if len(pts) > 2 else "POLY"); s.points.add(len(pts) - 1); rs = r if isinstance(r, (list, tuple)) else [r] * len(pts)
    for q, p, a in zip(s.points, pts, rs): q.co = (*P(*p), 1); q.radius = a
    s.use_cyclic_u = cyclic
    if len(pts) > 2: s.order_u = min(4, len(pts)); s.use_endpoint_u = True
    return shade(setmat(apply(link(bpy.data.objects.new("tube", c))), m), 45)
def lathe(prof, center, axis="x", m="metal", steps=48, bev=0, ang=30):
    """prof: (radius, offset along the axis)."""
    n = len(prof); V = []; F = []
    for s in range(steps):
        a = s / steps * TAU
        for r, o in prof: V.append((o, r * math.cos(a), r * math.sin(a)))
    for s in range(steps):
        t = (s + 1) % steps
        for j in range(n - 1): F.append((s * n + j, s * n + j + 1, t * n + j + 1, t * n + j))
    ob = mesh("lathe", V, F, (m,)); R = {"x": Matrix(), "y": Matrix.Rotation(-math.pi / 2, 4, "Y"), "z": Matrix.Rotation(-math.pi / 2, 4, "Z")}[axis]
    bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(ob.data); bm.free()
    ob.data.transform(R); ob.data.transform(Matrix.Translation(P(*center)))
    if bev: ob = bevel(ob, bev, 2, 25)
    return shade(ob, ang)
def plate(outline, thick, x, m="metal", holes=(), bev=.004, corner=.0):
    """A flat machined plate in the bike's side view. outline: (z, y). holes: (z, y, radius)."""
    c = bpy.data.curves.new("plate", "CURVE"); c.dimensions = "2D"; c.fill_mode = "BOTH"; c.extrude = thick / 2 - bev; c.bevel_depth = bev; c.bevel_resolution = 1; c.offset = -bev
    pts = outline if not corner else rounded(outline, corner)
    def spl(ps):
        s = c.splines.new("POLY"); s.points.add(len(ps) - 1); s.use_cyclic_u = True
        for q, p in zip(s.points, ps): q.co = (-p[0], p[1], 0, 1)
    spl(pts)
    for z, y, r in holes: spl([(z + r * math.cos(a / 14 * TAU), y + r * math.sin(a / 14 * TAU)) for a in range(14)])
    ob = apply(link(bpy.data.objects.new("plate", c)))
    ob.data.transform(Matrix(((0, 0, 1, x), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))); return shade(setmat(ob, m), 30)
def rounded(ps, r, seg=5):
    out = []; n = len(ps)
    for i in range(n):
        a, b, c = Vector(ps[i - 1]), Vector(ps[i]), Vector(ps[(i + 1) % n]); u, v = (a - b), (c - b); k = min(r, u.length * .45, v.length * .45); u = b + u.normalized() * k; v = b + v.normalized() * k
        for s in range(seg + 1): t = s / seg; out.append(tuple((1 - t) ** 2 * u + 2 * t * (1 - t) * b + t * t * v))
    return out
def bolt(p, axis="x", r=.012, m="bright"):
    h = r * .8; o = lathe([(0, h), (r * .45, h), (r * .5, h * .55), (r * .82, h * .55), (r, h * .3), (r, -h), (0, -h)], p, axis, m, 6 if r < .01 else 10); return o
def both(*obs):
    out = []
    for o in flat(obs):
        me = o.data.copy(); me.transform(Matrix.Scale(-1, 4, (1, 0, 0))); me.flip_normals(); out += [o, link(bpy.data.objects.new(o.name, me))]
    return out
def flat(x): return [z for y in x for z in flat(y)] if isinstance(x, (list, tuple)) else [x]
def coil(a, b, r, wire, turns, m="bright"):
    a, b = Vector(a), Vector(b); d = b - a; u = d.normalized(); s = u.cross(Vector((1, 0, 0))).normalized() if abs(u.x) < .9 else u.cross(Vector((0, 1, 0))).normalized(); t = u.cross(s)
    return tube([tuple(a + d * (i / (turns * 8)) + (s * math.cos(i / 8 * TAU) + t * math.sin(i / 8 * TAU)) * r) for i in range(turns * 8 + 1)], wire, m, 6, 3)
def shock(a, b, r=.034):
    A, B = Vector(a), Vector(b); d = B - A; q = lambda t: tuple(A + d * t)
    return [tube([q(0), q(1)], r * .32, "bright", 12), tube([q(.0), q(.42)], r * .62, "metal", 14), coil(q(.14), q(.9), r, r * .2, 7, "bright"), tube([q(.1), q(.14)], r * 1.25, "metal", 16), tube([q(.9), q(.94)], r * 1.25, "metal", 16)]
def sweep(path, prof, m="metal", sizes=None, up=(0, 1, 0), level=2, crease=None):
    """Drags a cross-section (a, b) along a path. sizes scales it at each point."""
    pts = [Vector(p) for p in path]; rows = []
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized(); s = d.cross(Vector(up)).normalized(); u = s.cross(d); k = sizes[i] if sizes else (1, 1)
        rows.append([tuple(p + s * a * k[0] + u * b * k[1]) for a, b in prof])
    ob = cage("sweep", rows, crease_cols=crease or {}, mats=(m,), level=level, mirror=False, close=True); capends(ob); return shade(ob, 40)
def capends(ob):
    bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(ob.data); bm.free()
RECT = [(-1, -1), (-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1), (0, -1)]
def join(obs, name):
    obs = flat(obs); mats = []; 
    for o in obs:
        for m in o.data.materials:
            if m.name not in mats: mats.append(m.name)
    bm = bmesh.new()
    for o in obs:
        idx = [mats.index(m.name) for m in o.data.materials]; me = o.data; 
        for p in me.polygons: p.material_index = idx[min(p.material_index, len(idx) - 1)] if idx else 0
        bm.from_mesh(me)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); ob = link(bpy.data.objects.new(name, me))
    for m in mats: me.materials.append(material(m))
    for o in obs: bpy.data.objects.remove(o)
    return ob

# ---------- wheels ----------
def wheel(r, w, x=0, blades=9, style=0):
    """Tire with cut tread, dished rim, curved blades, drilled disc, bolts. Built around the origin."""
    h = w / 2; ob = []
    prof = [(r * .735, -h * .72), (r * .76, -h * .86), (r * .82, -h * 1.0), (r * .89, -h * 1.0), (r * .945, -h * .86), (r * .982, -h * .55), (r, 0)]; prof += [(a, -b) for a, b in prof[-2::-1]]
    t = lathe(prof, (0, 0, 0), "x", "rubber", 72, ang=60); bm = bmesh.new(); bm.from_mesh(t.data)
    def tread(f):
        c = f.calc_center_median(); rr = math.hypot(c.y, c.z); a = math.atan2(c.z, c.y) / TAU * 72
        return rr > r * .925 and (int(a + 72.5 + (1 if c.x > 0 else 0) * 2 + abs(c.x) / h * 3) % 4 == 0)
    fs = [f for f in bm.faces if tread(f)]; bmesh.ops.inset_individual(bm, faces=fs, thickness=.0035, depth=-.009); bm.to_mesh(t.data); bm.free(); ob.append(shade(t, 28))
    ob.append(lathe([(r * .60, -h * .5), (r * .64, -h * .74), (r * .735, -h * .84), (r * .765, -h * .84), (r * .765, -h * .7), (r * .715, -h * .55), (r * .715, h * .55), (r * .765, h * .7), (r * .765, h * .84), (r * .735, h * .84), (r * .64, h * .74), (r * .60, h * .5), (r * .60, -h * .5)], (0, 0, 0), "x", "metal", 72, .003))
    for s in (-1, 1): ob.append(lathe([(r * .668, s * h * .80), (r * .672, s * h * .865), (r * .70, s * h * .88), (r * .705, s * h * .83)], (0, 0, 0), "x", "glow", 72))
    ob.append(lathe([(0, -h * .95), (r * .07, -h * .95), (r * .085, -h * .85), (r * .15, -h * .78), (r * .17, -h * .6), (r * .15, -h * .3), (r * .15, h * .3), (r * .17, h * .6), (r * .15, h * .78), (r * .085, h * .85), (r * .07, h * .95), (0, h * .95)], (0, 0, 0), "x", "bright", 36))
    for i in range(blades):
        a = i / blades * TAU; tw = .55
        for s in (-1, 1):
            path = []; 
            for k in range(6):
                u = k / 5; rad = r * (.13 + .5 * u); an = a + tw * u * u + (.12 * s if style else 0); path.append((s * h * (.42 + .22 * u), rad * math.cos(an), rad * math.sin(an)))
            ob.append(sweep(path, [(x_ * .009, y_ * r * .055) for x_, y_ in RECT], "metal" if not style else "carbon", [(1.6 - .7 * k / 5, 1.0 - .35 * math.sin(k / 5 * math.pi)) for k in range(6)], up=(s, .02, .02), level=1, crease={0: .8, 2: .8, 4: .8, 6: .8}))
    for i in range(blades): a = (i + .5) / blades * TAU; ob += [bolt((s * h * .8, r * .118 * math.cos(a), r * .118 * math.sin(a)), "x", .008) for s in (-1, 1)]
    return join(ob, "wheel")
def disc(r, x, m="bright"):
    c = bpy.data.curves.new("disc", "CURVE"); c.dimensions = "2D"; c.fill_mode = "BOTH"; c.extrude = .0025
    def ring(rad, cx=0, cy=0, n=48):
        s = c.splines.new("POLY"); s.points.add(n - 1); s.use_cyclic_u = True
        for i, q in enumerate(s.points): a = i / n * TAU; q.co = (cx + rad * math.cos(a), cy + rad * math.sin(a), 0, 1)
    ring(r); ring(r * .66)
    for i in range(18):
        for k in range(2): a = (i + k * .5) / 18 * TAU; rr = r * (.76 + .13 * k); ring(r * .032, rr * math.cos(a), rr * math.sin(a), 8)
    o = apply(link(bpy.data.objects.new("disc", c))); o.data.transform(Matrix(((0, 0, 1, x), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))); return shade(setmat(o, m), 30)
def move(ob, x, y, z): ob.data.transform(Matrix.Translation(P(x, y, z))); return ob

# ---------- preview ----------
def studio(path, cam=(3.2, 1.35, 1.6), at=(0, .62, -1.45), lens=50, res=(1100, 620), spp=24, floor=True, bg=.02):
    sc = bpy.context.scene; sc.render.engine = "CYCLES"; sc.cycles.samples = spp; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 5; sc.render.resolution_x, sc.render.resolution_y = res; sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "AgX - Medium High Contrast"
    w = bpy.data.worlds.new("w"); sc.world = w; w.node_tree.nodes["Background"].inputs[0].default_value = (.35, .45, .7, 1); w.node_tree.nodes["Background"].inputs[1].default_value = bg
    tmp = []
    for loc, size, e, col in [((-1.2, 4.2, -1.4), (3.4, .7), 260, (1, .93, .85)), ((4.4, 1.6, -2.6), (.6, 3.0), 110, (.6, .75, 1)), ((-3.6, 1.7, .8), (2.6, .5), 120, (1, .75, .55)), ((.8, 2.4, 3.6), (2.4, .35), 90, (.9, .95, 1)), ((0, 1.2, -6), (3, 1), 120, (.7, .8, 1))]:
        l = bpy.data.lights.new("l", "AREA"); l.shape = "RECTANGLE"; l.size, l.size_y = size; l.energy = e; l.color = col; o = link(bpy.data.objects.new("l", l)); o.location = P(*loc); o.rotation_euler = (P(0, .5, -1.5) - o.location).to_track_quat("-Z", "Y").to_euler(); tmp.append(o)
    if floor:
        f = mesh("floor", [P(-30, 0, -30), P(30, 0, -30), P(30, 0, 30), P(-30, 0, 30)], [(0, 1, 2, 3)], ("black",)); m = material("black").copy(); f.data.materials[0] = m; b = next(x for x in m.node_tree.nodes if x.type == "BSDF_PRINCIPLED"); b.inputs["Roughness"].default_value = .22; b.inputs["Base Color"].default_value = (.012, .013, .016, 1); tmp.append(f)
    c = bpy.data.cameras.new("c"); c.lens = lens; o = link(bpy.data.objects.new("c", c)); o.location = P(*cam); o.rotation_euler = (P(*at) - o.location).to_track_quat("-Z", "Y").to_euler(); sc.camera = o; tmp.append(o)
    sc.render.filepath = path; bpy.ops.render.render(write_still=True)
    for o in tmp: bpy.data.objects.remove(o)
