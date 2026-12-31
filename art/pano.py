"""The far world and the sky, path traced once per arena into a wraparound image. It also lights the game."""
import sys, numpy as np
from kit import *
from arena import block, barrier, rib
LOOKS = {  # colors are linear light
    "saltmirror": dict(top=(.010, .020, .045), mid=(.045, .085, .15), low=(1.15, .42, .13), sun=(3.0, 1.15, .36), az=20, el=-1.5, cloud=(.062, .066, .092), lit=(1.5, .52, .20), fog=(.085, .075, .095), glow=(.70, .27, .10), win=(1, .62, .3), seed=3, moon=None, dens=1.0),
    "colonnade": dict(top=(.006, .014, .018), mid=(.030, .060, .064), low=(.12, .20, .185), sun=(.42, .62, .56), az=-35, el=34, cloud=(.034, .055, .058), lit=(.34, .48, .43), fog=(.040, .062, .062), glow=(.10, .16, .145), win=(.8, 1, .88), seed=9, moon=(-35, 34), dens=1.25),
    "undertow": dict(top=(.014, .008, .016), mid=(.070, .028, .042), low=(.85, .15, .11), sun=(2.1, .42, .27), az=165, el=3, cloud=(.045, .020, .030), lit=(1.05, .22, .16), fog=(.075, .034, .044), glow=(.48, .10, .075), win=(1, .45, .36), seed=21, moon=None, dens=.9),
}
def N(t, kind, **k):
    n = t.nodes.new(kind)
    for a, v in k.items():
        if a in n.inputs: n.inputs[a].default_value = v
        else: setattr(n, a, v)
    return n
def math_(t, op, a, b=None, c=None):
    n = t.nodes.new("ShaderNodeMath"); n.operation = op
    for i, v in enumerate((a, b, c)):
        if v is None: continue
        if isinstance(v, (int, float)): n.inputs[i].default_value = v
        else: t.links.new(v, n.inputs[i])
    return n.outputs[0]
def mixc(t, f, a, b, mode="MIX"):
    n = t.nodes.new("ShaderNodeMix"); n.data_type = "RGBA"; n.blend_type = mode; n.clamp_factor = True
    for s, v in ((0, f), (6, a), (7, b)):
        if isinstance(v, (int, float)): n.inputs[s].default_value = v
        elif isinstance(v, tuple): n.inputs[s].default_value = (*v, 1)
        else: t.links.new(v, n.inputs[s])
    return n.outputs[2]
def ramp(t, v, a, b): n = t.nodes.new("ShaderNodeMapRange"); n.interpolation_type = "SMOOTHERSTEP"; t.links.new(v, n.inputs[0]); n.inputs[1].default_value = a; n.inputs[2].default_value = b; return n.outputs[0]
def sundir(az, el): a, e = math.radians(az), math.radians(el); return P(math.sin(a) * math.cos(e), math.sin(e), math.cos(a) * math.cos(e))
def sky(L):
    w = bpy.data.worlds.new("sky"); bpy.context.scene.world = w; t = w.node_tree; t.nodes.clear(); out = N(t, "ShaderNodeOutputWorld"); bg = N(t, "ShaderNodeBackground"); t.links.new(bg.outputs[0], out.inputs[0]); co = N(t, "ShaderNodeTexCoord"); d = co.outputs["Generated"]
    sep = N(t, "ShaderNodeSeparateXYZ"); t.links.new(d, sep.inputs[0]); h = sep.outputs[2]
    s = sundir(L["az"], max(L["el"], 0)); dp = N(t, "ShaderNodeVectorMath", operation="DOT_PRODUCT"); t.links.new(d, dp.inputs[0]); dp.inputs[1].default_value = s; c = math_(t, "MAXIMUM", dp.outputs["Value"], 0.0); near = math_(t, "POWER", c, 3.0)
    col = mixc(t, ramp(t, h, .10, .75), L["mid"], L["top"]); low = mixc(t, near, tuple(x * .28 for x in L["low"]), L["low"]); col = mixc(t, ramp(t, h, .30, -.02), col, low)
    # clouds: long torn sheets projected on a high plane, plus fine wisps
    pr = N(t, "ShaderNodeVectorMath", operation="DIVIDE"); t.links.new(d, pr.inputs[0]); cz = N(t, "ShaderNodeCombineXYZ"); hh = math_(t, "ADD", math_(t, "MAXIMUM", h, 0.0), .09); [t.links.new(hh, cz.inputs[i]) for i in range(3)]; t.links.new(cz.outputs[0], pr.inputs[1])
    def cl(scale, det, rough, dist, off):
        m = N(t, "ShaderNodeMapping"); m.inputs["Scale"].default_value = (scale * .55, scale * 1.4, .0); m.inputs["Location"].default_value = (off, off * .7, 0); m.inputs["Rotation"].default_value = (0, 0, math.radians(L["az"] * .7)); t.links.new(pr.outputs[0], m.inputs[0]); n = N(t, "ShaderNodeTexNoise", Scale=1.0, Detail=det, Roughness=rough, Distortion=dist); t.links.new(m.outputs[0], n.inputs[0]); return n.outputs[0]
    a = cl(.42, 9, .58, .5, L["seed"]); b = cl(.42, 9, .58, .5, L["seed"] + .05); m = math_(t, "MULTIPLY", ramp(t, a, .47, .72), ramp(t, h, .015, .13)); edge = math_(t, "MULTIPLY", ramp(t, math_(t, "SUBTRACT", a, b), -.004, .03), 1.0)
    lit = math_(t, "MULTIPLY", math_(t, "ADD", math_(t, "MULTIPLY", near, 1.0), .10), math_(t, "ADD", math_(t, "MULTIPLY", edge, .9), .12)); lit = math_(t, "MULTIPLY", lit, ramp(t, h, .85, .05)); cc = mixc(t, lit, L["cloud"], L["lit"]); dark = mixc(t, ramp(t, a, .55, .85), cc, tuple(x * .35 for x in L["cloud"])); col = mixc(t, math_(t, "MULTIPLY", m, .92), col, dark)
    wi = math_(t, "MULTIPLY", ramp(t, cl(1.3, 6, .7, 1.2, 4 + L["seed"]), .55, .8), .35); col = mixc(t, math_(t, "MULTIPLY", wi, ramp(t, h, .03, .3)), col, tuple(x * .55 for x in L["lit"]))
    # sun glow at the horizon, or a moon behind cloud
    g = math_(t, "ADD", math_(t, "MULTIPLY", math_(t, "POWER", c, 26.0), .32), math_(t, "MULTIPLY", math_(t, "POWER", c, 400.0), .8 if L["moon"] else .5)); g = math_(t, "MULTIPLY", g, math_(t, "SUBTRACT", 1.0, math_(t, "MULTIPLY", m, .72))); add = N(t, "ShaderNodeMix", data_type="RGBA", blend_type="ADD"); add.inputs[0].default_value = 1; t.links.new(col, add.inputs[6]); sc = mixc(t, g, (0, 0, 0), L["sun"]); t.links.new(sc, add.inputs[7]); col = add.outputs[2]
    if L["moon"]: disc = ramp(t, c, math.cos(math.radians(1.75)), math.cos(math.radians(1.68))); nz = N(t, "ShaderNodeTexNoise", Scale=70.0, Detail=5.0); t.links.new(d, nz.inputs[0]); mo = mixc(t, nz.outputs[0], (.9, 1.05, 1.0), (2.6, 2.9, 2.7)); col = mixc(t, math_(t, "MULTIPLY", disc, math_(t, "SUBTRACT", 1.0, math_(t, "MULTIPLY", m, .85))), col, mo)
    st = N(t, "ShaderNodeTexVoronoi", Scale=230.0); t.links.new(d, st.inputs[0]); star = math_(t, "MULTIPLY", math_(t, "MULTIPLY", ramp(t, st.outputs[0], .085, .02), ramp(t, h, .2, .7)), math_(t, "SUBTRACT", 1.0, m)); col = mixc(t, math_(t, "MULTIPLY", star, .5), col, (.9, .95, 1.1)); t.links.new(col, bg.inputs[0])
def fogged(L, name, base, rough, windows=0.0, far=900.0):
    """Building material with lit windows, dissolved into haze by distance and height."""
    m = bpy.data.materials.new(name); t = m.node_tree; b = next(x for x in t.nodes if x.type == "BSDF_PRINCIPLED"); out = next(x for x in t.nodes if x.type == "OUTPUT_MATERIAL"); g = N(t, "ShaderNodeNewGeometry"); pos = g.outputs["Position"]
    n = N(t, "ShaderNodeTexNoise", Scale=.05, Detail=8.0); t.links.new(pos, n.inputs[0]); t.links.new(mixc(t, n.outputs[0], tuple(x * .5 for x in base), tuple(x * 1.5 for x in base)), b.inputs["Base Color"]); b.inputs["Roughness"].default_value = rough
    if windows:
        s = N(t, "ShaderNodeSeparateXYZ"); t.links.new(pos, s.inputs[0]); nn = N(t, "ShaderNodeSeparateXYZ"); t.links.new(g.outputs["Normal"], nn.inputs[0]); u = math_(t, "ADD", s.outputs[0], s.outputs[1]); cb = N(t, "ShaderNodeCombineXYZ"); fl = math_(t, "FLOOR", math_(t, "DIVIDE", u, 3.1)); fv = math_(t, "FLOOR", math_(t, "DIVIDE", s.outputs[2], 4.2)); t.links.new(fl, cb.inputs[0]); t.links.new(fv, cb.inputs[1]); wn = N(t, "ShaderNodeTexWhiteNoise"); t.links.new(cb.outputs[0], wn.inputs[0]); 
        grp = N(t, "ShaderNodeTexNoise", Scale=.021, Detail=3.0); t.links.new(pos, grp.inputs[0]); th = math_(t, "SUBTRACT", 1.0, math_(t, "MULTIPLY", ramp(t, grp.outputs[0], .46, .70), windows)); on = math_(t, "GREATER_THAN", wn.outputs[0], th)
        fu = math_(t, "FRACT", math_(t, "DIVIDE", u, 3.1)); fz = math_(t, "FRACT", math_(t, "DIVIDE", s.outputs[2], 4.2)); box = math_(t, "MULTIPLY", math_(t, "MULTIPLY", math_(t, "GREATER_THAN", fu, .22), math_(t, "LESS_THAN", fu, .80)), math_(t, "MULTIPLY", math_(t, "GREATER_THAN", fz, .3), math_(t, "LESS_THAN", fz, .66))); wall = math_(t, "LESS_THAN", math_(t, "ABSOLUTE", nn.outputs[2]), .4)
        e = math_(t, "MULTIPLY", math_(t, "MULTIPLY", on, box), wall); b.inputs["Emission Color"].default_value = (*L["win"], 1); t.links.new(math_(t, "MULTIPLY", e, math_(t, "ADD", math_(t, "MULTIPLY", wn.outputs[0], 1.5), .4)), b.inputs["Emission Strength"])
    ge = N(t, "ShaderNodeSeparateXYZ"); t.links.new(pos, ge.inputs[0]); L2 = N(t, "ShaderNodeVectorMath", operation="LENGTH"); t.links.new(pos, L2.inputs[0]); dist = L2.outputs["Value"]; hz = math_(t, "EXPONENT", math_(t, "MULTIPLY", ge.outputs[2], -1 / 170.0)); f = math_(t, "SUBTRACT", 1.0, math_(t, "EXPONENT", math_(t, "MULTIPLY", math_(t, "MULTIPLY", math_(t, "POWER", math_(t, "DIVIDE", dist, far), 1.35), -1.0), math_(t, "ADD", math_(t, "MULTIPLY", hz, 1.25), .32))))
    nd = N(t, "ShaderNodeVectorMath", operation="NORMALIZE"); t.links.new(pos, nd.inputs[0]); dp = N(t, "ShaderNodeVectorMath", operation="DOT_PRODUCT"); t.links.new(nd.outputs[0], dp.inputs[0]); dp.inputs[1].default_value = sundir(L["az"], 0); fc = mixc(t, math_(t, "POWER", math_(t, "MAXIMUM", dp.outputs["Value"], 0.0), 5.0), L["fog"], L["glow"]); em = N(t, "ShaderNodeEmission"); t.links.new(fc, em.inputs[0]); mx = N(t, "ShaderNodeMixShader"); t.links.new(f, mx.inputs[0]); t.links.new(b.outputs[0], mx.inputs[1]); t.links.new(em.outputs[0], mx.inputs[2]); t.links.new(mx.outputs[0], out.inputs[0]); return m
def far_world(L, name):
    rng = random.Random(L["seed"]); A = fogged(L, "tower", (.030, .032, .038), .55, .17); B = fogged(L, "tower2", (.045, .043, .045), .7, .10); G = fogged(L, "ground", (.02, .02, .024), .28); LP = bpy.data.materials.new("beacon"); t = LP.node_tree; b = next(x for x in t.nodes if x.type == "BSDF_PRINCIPLED"); b.inputs["Emission Color"].default_value = (*L["win"], 1); b.inputs["Emission Strength"].default_value = 7
    f = mesh("g", [P(-5000, -.5, -5000), P(5000, -.5, -5000), P(5000, -.5, 5000), P(-5000, -.5, 5000)], [(3, 2, 1, 0)], ("black",)); f.data.materials[0] = G
    bag = {}
    def quick(size, M, m, tp=1.0, bv=.8, y0=0.0):  # chamfered box straight into one shared mesh per material
        w, h, d = size; v, fc = bag.setdefault(m.name, ([], [])); n = len(v); c = min(bv, w / 4, d / 4) if bv else 0
        ring = lambda k, y: [(-w / 2 * k + c, y, -d / 2 * k), (w / 2 * k - c, y, -d / 2 * k), (w / 2 * k, y, -d / 2 * k + c), (w / 2 * k, y, d / 2 * k - c), (w / 2 * k - c, y, d / 2 * k), (-w / 2 * k + c, y, d / 2 * k), (-w / 2 * k, y, d / 2 * k - c), (-w / 2 * k, y, -d / 2 * k + c)]
        v += [tuple(M @ P(*q)) for q in ring(1, y0) + ring(tp, y0 + h)]; fc += [(n + j, n + (j + 1) % 8, n + 8 + (j + 1) % 8, n + 8 + j) for j in range(8)] + [tuple(n + 8 + j for j in range(8)), tuple(n + 7 - j for j in range(8))]
    def put(ob, m): ob.data.materials.clear(); ob.data.materials.append(m); return ob
    def box(cx, cy, cz, w, h, d, rot, m, tp=1.0, bv=.8):
        quick((w, h, d), Matrix.Translation(P(cx, cy, cz)) @ Matrix.Rotation(rot, 4, "Z"), m, tp, bv)
    def tower(x, z, h, w, rot):
        y = -1; k = rng.randint(2, 5); ww = w; m = rng.choice([A, A, B]); 
        for i in range(k):
            hh = h * (.5 if i == 0 else .5 / (k - 1)) * rng.uniform(.75, 1.25); box(x, y, z, ww, hh, ww * rng.uniform(.6, 1), rot, m, rng.choice([1, 1, .93]))
            if rng.random() < .8:  # vertical fins
                nf = rng.randint(3, 6)
                for q in range(nf):
                    off = (q / (nf - 1) - .5) * ww * .96
                    for sd in (0, math.pi / 2): dx, dz = off, ww * .5 + .8; r = rot + sd; box(x + dx * math.cos(r) + dz * math.sin(r), y, z + dx * math.sin(r) * 1 - dz * math.cos(r), 1.4, hh * rng.uniform(.9, 1.08), 2.6, r, B, 1, .2)
            y += hh; ww *= rng.uniform(.52, .86)
        if rng.random() < .6: box(x, y, z, 1.6, h * .22, 1.6, rot, B, .3, .1); box(x, y + h * .22, z, 2.2, 1.6, 2.2, rot, LP, 1, .2)
    n = int(150 * L["dens"])
    for i in range(n):
        a = rng.random() * TAU; r = 330 + 1300 * rng.random() ** 1.5
        if name == "saltmirror" and abs(math.degrees(a) - 44) < 21: r = max(r, 1000)
        clump = .5 + .5 * math.sin(a * 3 + L["seed"]) * math.sin(a * 7 + 1); h = (40 + 300 * clump * rng.random() ** 1.2) * (.6 + r / 1300); tower(math.sin(a) * r, math.cos(a) * r, h, rng.uniform(24, 62) * (.7 + r / 1600), rng.choice([0, .4, .8, 1.1]) + a * .0)
    for i in range(26):  # long low decks and viaducts tie the towers together
        a = rng.random() * TAU; r = rng.uniform(420, 1150); y = rng.uniform(18, 90); L_ = rng.uniform(120, 420); box(math.sin(a) * r, y, math.cos(a) * r, L_, rng.uniform(4, 9), 14, a + math.pi / 2 * 0 + rng.uniform(-.3, .3), B, 1, .5)
        for q in range(int(L_ / 45)): u = (q + .5) * 45 - L_ / 2; box(math.sin(a) * r + math.cos(a) * u, -1, math.cos(a) * r + math.sin(a) * u, 6, y + 1, 9, a, B, 1, .4)
    # one landmark per arena
    if name == "saltmirror":  # a broken ring standing on the horizon
        for k in range(44):
            u = k / 44 * TAU
            if .55 < u < 1.25 or 2.9 < u < 3.05: continue
            R0 = 250; cx, cy = R0 * math.cos(u), R0 * math.sin(u) + 175
            if cy < -30: continue
            a = math.radians(20 + 24); quick((34.5, 34, 46), (Matrix.Translation(P(math.sin(a) * 780, 0, math.cos(a) * 780)) @ Matrix.Rotation(-a + .22, 4, "Z") @ Matrix.Translation(P(cx, cy, 0)) @ Matrix.Rotation(-(u + math.pi / 2), 4, "Y")), A if k % 2 else B, 1, 1.6, -17)
            if k % 2 == 0: quick((20, 2.4, 3.2), (Matrix.Translation(P(math.sin(a) * 780, 0, math.cos(a) * 780)) @ Matrix.Rotation(-a + .22, 4, "Z") @ Matrix.Translation(P(cx, cy, 0)) @ Matrix.Rotation(-(u + math.pi / 2), 4, "Y")), LP, 1, 0, -18.5)
    if name == "colonnade":  # a wall of colossal piers
        for k in range(15): a = math.radians(-120 + k * 11.5); r = 640; box(math.sin(a) * r, -1, math.cos(a) * r, 46, 380 - abs(k - 7) * 13, 70, -a, A if k % 2 else B, .82, 2); box(math.sin(a) * (r - 38), 20, math.cos(a) * (r - 38), 2.0, 300 - abs(k - 7) * 13, 2, -a, LP, 1, 0)
        for k in range(14): a = math.radians(-114.2 + k * 11.5); box(math.sin(a) * 648, 270 - abs(k - 6.5) * 12, math.cos(a) * 648, 100, 34, 40, -a, B, 1, 2)
    if name == "undertow":  # a dam with lit spillways
        for k in range(25): a = math.radians(105 + k * 5); r = 560; box(math.sin(a) * r, -1, math.cos(a) * r, 50, 150, 60, -a, B, .8, 1.5); box(math.sin(a) * (r - 20), 149, math.cos(a) * (r - 20), 52, 10, 50, -a, A, 1, 1)
        for k in range(8): a = math.radians(113 + k * 15); box(math.sin(a) * 524, 8, math.cos(a) * 524, 5, 118, 3, -a, LP, .5, .3)
        for k, (az, h) in enumerate(((150, 330), (180, 420), (205, 300))): a = math.radians(az); tower(math.sin(a) * 690, math.cos(a) * 690, h, 90, -a)
    for k, (v, fc) in bag.items():
        o = mesh("city", v, fc, ("black",)); o.data.materials[0] = bpy.data.materials[k]; bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free()
    s = bpy.data.lights.new("sun", "SUN"); s.energy = 2.4 if L["moon"] else 1.4; s.color = tuple(x / max(L["sun"]) for x in L["sun"]); s.angle = .03; o = link(bpy.data.objects.new("sun", s)); o.rotation_euler = (-sundir(L["az"], max(L["el"], 7))).to_track_quat("-Z", "Y").to_euler()
def shoot(path, w, h, spp, eye=6.0, border=None):
    sc = bpy.context.scene; sc.render.engine = "CYCLES"; sc.cycles.samples = spp; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 3; sc.render.resolution_x, sc.render.resolution_y = w, h; sc.render.image_settings.file_format = "OPEN_EXR"; sc.render.image_settings.color_depth = "16"; sc.view_settings.view_transform = "Raw"
    c = bpy.data.cameras.new("pano"); c.type = "PANO"; c.panorama_type = "EQUIRECTANGULAR"; c.clip_end = 9000; k = link(bpy.data.objects.new("pano", c)); k.location = P(0, eye, 0); k.rotation_euler = (math.pi / 2, 0, 0); sc.camera = k
    sc.render.use_border = bool(border); sc.render.use_crop_to_border = bool(border)
    if border: sc.render.border_min_x, sc.render.border_max_x, sc.render.border_min_y, sc.render.border_max_y = 0, 1, *border
    sc.render.filepath = path; bpy.ops.render.render(write_still=True); bpy.data.objects.remove(k)
def load(path): im = bpy.data.images.load(path); a = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(im.size[1], im.size[0], 4)[::-1, :, :3].copy(); bpy.data.images.remove(im); return a
if __name__ == "__main__":
    from PIL import Image; q = sys.argv[1]
    for n in sys.argv[2:]:
        reset(); L = LOOKS[n]; sky(L); far_world(L, n)
        if q == "test": shoot(f"/home/claude/work/b/p_{n}.exr", 1920, 960, 12, border=(.44, 1)); a = load(f"/home/claude/work/b/p_{n}.exr"); a = a / (a + .55); Image.fromarray((np.clip(a, 0, 1) ** (1 / 2.2) * 255).astype("uint8")).save(f"/home/claude/work/b/p_{n}.png")
        else: shoot(f"/home/claude/work/b/P_{n}.exr", 8192, 4096, 20, border=(.47, 1))
