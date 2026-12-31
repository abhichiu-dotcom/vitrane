"""Soft contact shadows: how much sky each spot under the bike can see, from the shape of its underside."""
import bpy, numpy as np; from PIL import Image; from scipy.ndimage import gaussian_filter
for i in range(3):
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=f"/home/claude/work/b/out/bike{i}_raw.glb"); W, H = 170, 430; low = np.full((H, W), 9.0)
    for o in bpy.data.objects:
        if o.type != "MESH" or not o.name.endswith("_0"): continue
        me = o.data; v = np.array([o.matrix_world @ x.co for x in me.vertices]); f = np.array([p.vertices[:3] for p in me.polygons]); a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
        for w0, w1 in [(x, y) for x in np.linspace(0, 1, 7) for y in np.linspace(0, 1, 7) if x + y <= 1]: p = a * w0 + b * w1 + c * (1 - w0 - w1); ix = ((p[:, 0] + .85) * 100).astype(int); iz = ((.55 + p[:, 1]) * 100).astype(int); ok = (ix >= 0) & (ix < W) & (iz >= 0) & (iz < H); np.minimum.at(low, (iz[ok], ix[ok]), p[ok, 2])
    occ = np.zeros((H, W)); yy, xx = np.mgrid[0:H, 0:W]; n = 0
    for el in (12, 25, 40, 55, 70, 85):
        for az in np.arange(0, 360, 20): 
            hit = np.zeros((H, W), bool); dx, dy, dz = np.cos(np.radians(az)) * np.cos(np.radians(el)), np.sin(np.radians(az)) * np.cos(np.radians(el)), np.sin(np.radians(el))
            for t in np.linspace(.02, 1.5, 40): x, y = (xx + dx * t * 100).astype(int), (yy + dy * t * 100).astype(int); ok = (x >= 0) & (x < W) & (y >= 0) & (y < H); h = np.full((H, W), 9.0); h[ok] = low[y[ok], x[ok]]; hit |= h < t * dz + .015
            occ += hit * np.sin(np.radians(el)) * np.cos(np.radians(el)); n += np.sin(np.radians(el)) * np.cos(np.radians(el))
    s = gaussian_filter(1 - occ / n, 1.4); Image.fromarray((np.clip(s, 0, 1) * 255).astype("uint8")).convert("RGB").resize((128, 320), Image.LANCZOS).save(f"/home/claude/glasswake/public/models/shadow{i}.webp", quality=92); print(i, s.min(), s.mean())
