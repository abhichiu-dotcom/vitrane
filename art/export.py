"""Bakes shading into the models, makes three detail levels and writes the files the game loads.
Vertex color: red = ambient occlusion, green = material number, blue = edge wear."""
import sys, importlib, os, json, numpy as np, subprocess
from kit import *
ORDER = ["paint", "carbon", "metal", "bright", "rubber", "glow", "core", "glass", "suit", "armor", "black", "stone", "lamp"]
OUT = "/home/claude/work/b/out"; os.makedirs(OUT, exist_ok=True)
def tris(ob): return sum(len(p.vertices) - 2 for p in ob.data.polygons)
def reduce_(ob, target, name):
    o = link(bpy.data.objects.new(name, ob.data.copy())); t = tris(o)
    mod(o, "TRIANGULATE")
    if t > target: mod(o, "DECIMATE", ratio=target / t, use_collapse_triangulate=True)
    return shade(apply(o), 42)
def bake_ao(obs, samples=48, dist=.6):
    sc = bpy.context.scene; sc.render.engine = "CYCLES"; sc.cycles.samples = samples; sc.cycles.device = "CPU"
    if not sc.world: sc.world = bpy.data.worlds.new("w")
    sc.world.light_settings.distance = dist
    for ob in obs:
        me = ob.data
        for a in list(me.color_attributes): me.color_attributes.remove(a)
        c = me.color_attributes.new("Color", "FLOAT_COLOR", "POINT"); me.color_attributes.active_color = c; bpy.ops.object.select_all(action="DESELECT"); ob.select_set(True); bpy.context.view_layer.objects.active = ob
        bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
def pack(ob, uvscale=1.0):
    me = ob.data; n = len(me.vertices); co = np.zeros(n * 3); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3); no = np.zeros(n * 3); me.vertices.foreach_get("normal", no); no = no.reshape(-1, 3)
    e = np.zeros(len(me.edges) * 2, int); me.edges.foreach_get("vertices", e); e = e.reshape(-1, 2); d = co[e[:, 1]] - co[e[:, 0]]; L = np.linalg.norm(d, axis=1) + 1e-9; d /= L[:, None]; cv = np.zeros(n); ct = np.zeros(n)
    for a, b, s in ((0, 1, -1), (1, 0, 1)): np.add.at(cv, e[:, a], s * (d * no[e[:, a]]).sum(1)); np.add.at(ct, e[:, a], 1)
    wear = np.clip(cv / np.maximum(ct, 1) * 2.2 - .15, 0, 1); col = np.zeros(n * 4); me.color_attributes["Color"].data.foreach_get("color", col); col = col.reshape(-1, 4)
    mi = np.zeros(len(me.polygons), int); me.polygons.foreach_get("material_index", mi); ids = np.array([ORDER.index(m.name.split(".")[0]) for m in me.materials]); vm = np.zeros(n, int); lv = np.zeros(len(me.loops), int); me.loops.foreach_get("vertex_index", lv); lt = np.repeat(mi, [p.loop_total for p in me.polygons]); vm[lv] = ids[lt]
    ao = col[:, 0]; out = np.stack([ao, (vm + .5) / 16, wear, np.ones(n)], 1); me.color_attributes.remove(me.color_attributes["Color"]); c = me.color_attributes.new("Color", "BYTE_COLOR" if False else "FLOAT_COLOR", "POINT"); c.data.foreach_set("color", out.ravel()); me.color_attributes.active_color = c
    if uvscale:
        uv = me.uv_layers.new(name="UVMap"); fn = np.zeros(len(me.polygons) * 3); me.polygons.foreach_get("normal", fn); ax = np.abs(fn.reshape(-1, 3)).argmax(1); la = np.repeat(ax, [p.loop_total for p in me.polygons]); p = co[lv]; q = np.where((la == 0)[:, None], p[:, [1, 2]], np.where((la == 1)[:, None], p[:, [0, 2]], p[:, [0, 1]])); uv.data.foreach_set("uv", (q * uvscale).ravel())
    me.materials.clear(); m = bpy.data.materials.get("x") or bpy.data.materials.new("x"); me.materials.append(m); me.polygons.foreach_set("material_index", np.zeros(len(me.polygons), int))
def save(obs, name):
    import addon_utils; addon_utils.enable("io_scene_gltf2"); bpy.ops.object.select_all(action="DESELECT"); [o.select_set(True) for o in obs]; raw = f"{OUT}/{name}_raw.glb"
    bpy.ops.export_scene.gltf(filepath=raw, export_format="GLB", use_selection=True, export_yup=True, export_materials="PLACEHOLDER", export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_animations=False, export_apply=False)
    return raw
def shadow(obs, name, res=(96, 224)):
    pl = mesh("sh", [P(-.85, .0, -3.75), P(.85, .0, -3.75), P(.85, .0, .55), P(-.85, .0, .55)], [(3, 2, 1, 0)], ("black",)); uv = pl.data.uv_layers.new(name="u")
    for l, c in zip(uv.data, [(0, 1), (1, 1), (1, 0), (0, 0)]): l.uv = c
    m = material("black").copy(); m.use_nodes = True; im = bpy.data.images.new("sh", *res); t = m.node_tree.nodes.new("ShaderNodeTexImage"); t.image = im; m.node_tree.nodes.active = t; pl.data.materials[0] = m
    sc = bpy.context.scene; sc.cycles.samples = 200; sc.world.light_settings.distance = 1.1; bpy.ops.object.select_all(action="DESELECT"); pl.select_set(True); bpy.context.view_layer.objects.active = pl; bpy.ops.object.bake(type="AO", margin=0); im.filepath_raw = f"{OUT}/{name}.png"; im.file_format = "PNG"; im.save(); bpy.data.objects.remove(pl)
if __name__ == "__main__":
    import rider
    for i, n in enumerate(["heron", "scarab", "lancet"]):
        if len(sys.argv) > 1 and n not in sys.argv[1:]: continue
        reset(); m = importlib.import_module(n); b, ws = m.build(); r = rider.rider(getattr(m, "POSE", rider.HERON)); b.name = "b"; r.name = "r"; L = [[], [], []]
        for k, (tb, tr, tw) in enumerate([(62000, 26000, 6500), (15000, 7000, 1500), (3600, 1900, 320)]):
            L[k].append(reduce_(b, tb, f"body_{k}")); L[k].append(reduce_(r, tr, f"rider_{k}")); L[k] += [reduce_(w, tw, f"wheel{j}_{k}") for j, (w, _) in enumerate(ws)]
        for o in [b, r] + [w for w, _ in ws]: bpy.data.objects.remove(o)
        for k in range(3):  # each detail level shades only itself
            for q in range(3):
                for o in L[q]: o.hide_render = q != k; o.hide_set(q != k)
            bake_ao(L[k], 40 if k else 64)
        for o in L[0]: o.hide_render = False; o.hide_set(False)
        shadow(L[0], f"shadow{i}")
        for k in range(3):
            for o in L[k]: o.hide_render = False; o.hide_set(False); pack(o)
            for j, (_, c) in enumerate(ws): o = L[k][2 + j]; o.data.transform(Matrix.Translation(-P(*c))); o.location = P(*c)
        save([o for l in L for o in l], f"bike{i}"); print(n, [[tris(o) for o in l] for l in L], flush=True)
