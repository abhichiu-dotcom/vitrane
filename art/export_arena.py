"""Arena pieces: ambient occlusion in red, material in green, wear in blue, and the light of the arena's own lamps in alpha."""
import export as X; from export import *; from arena import *
def dense(ob, size):
    bm = bmesh.new(); bm.from_mesh(ob.data)
    for _ in range(4):
        e = [e for e in bm.edges if e.calc_length() > size]
        if not e: break
        bmesh.ops.subdivide_edges(bm, edges=e, cuts=1, use_grid_fill=True)
    bm.to_mesh(ob.data); bm.free(); return ob
def bake_lamps(ob):
    sc = bpy.context.scene; sc.cycles.samples = 48; me = ob.data; ao = np.zeros(len(me.vertices) * 4); me.color_attributes["Color"].data.foreach_get("color", ao); c = me.color_attributes.new("Lamp", "FLOAT_COLOR", "POINT"); me.color_attributes.active_color = c
    bpy.ops.object.select_all(action="DESELECT"); ob.select_set(True); bpy.context.view_layer.objects.active = ob; bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, target="VERTEX_COLORS")
    l = np.zeros_like(ao); c.data.foreach_get("color", l); l = l.reshape(-1, 4)[:, :3].max(1); me.color_attributes.remove(c); return l
if __name__ == "__main__":
    reset(); out = []; jobs = []
    sc = bpy.context.scene; sc.world = bpy.data.worlds.new("w"); sc.world.node_tree.nodes["Background"].inputs[1].default_value = 0
    for k in range(3): jobs.append((f"barrier{k}", barrier(k), 9000, 2200, 1.3, 12))
    for k in range(3): jobs.append((f"rib{k}", rib(k), 5000, 1400, 5, 0))
    jobs += [("pillar20", pillar(6, 20, 5), 9000, 1800, 1.4, 0), ("pillar13", pillar(7, 13, 15), 7500, 1600, 1.4, 0), ("breakwater", breakwater(), 4200, 1200, 1.3, -8)]
    for name, ob, hi, lo, size, rep in jobs:
        for o in list(bpy.context.scene.collection.objects): o.hide_render = True
        a = dense(reduce_(ob, hi, name + "_0"), size); b = reduce_(ob, lo, name + "_1"); [setattr(o, "hide_render", True) for _, o, *_ in jobs if o.name in bpy.data.objects]
        for q in (a, b):
            a.hide_render = q is not a; b.hide_render = q is not b; ex = []
            if rep:
                for s in (-1, 1): o = link(bpy.data.objects.new("n", q.data)); o.location = P(s * rep, 0, 0) if rep > 0 else P(0, 0, s * -rep); ex.append(o)
            bake_ao([q], 40, 3.0 if "rib" not in name else 9.0); l = bake_lamps(q)
            for o in ex: bpy.data.objects.remove(o)
            pack(q, .25); c = q.data.color_attributes[0]; v = np.zeros(len(q.data.vertices) * 4); c.data.foreach_get("color", v); v = v.reshape(-1, 4); v[:, 3] = np.clip(np.sqrt(l / 6.0), 0, 1); c.data.foreach_set("color", v.ravel())
        out += [a, b]; print(name, tris(a), tris(b), len(a.data.vertices), flush=True)
    for o in out: o.hide_render = False
    save(out, "arena")
