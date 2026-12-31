/** Loads the models, textures and skies made by the scripts in art/. */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { bytes } from "./files.ts";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

export type Part = { geo: THREE.BufferGeometry; at: THREE.Vector3 };
export type BikeModel = { body: THREE.BufferGeometry[]; rider: THREE.BufferGeometry[]; wheels: { at: THREE.Vector3; r: number; lod: THREE.BufferGeometry[] }[]; shadow: THREE.Texture; tail: THREE.Vector3 };
/** About how many bytes the first arena takes, so the progress bar moves with the download and not in jumps. */
const WEIGHT = { full: 12_300_000, small: 11_900_000 }; let arrived = 0, tell = () => {};
const get = (path: string) => bytes(path, (n) => { arrived += n; tell(); });
export const assets = { bikes: [] as BikeModel[], arena: new Map<string, THREE.BufferGeometry[]>(), tex: {} as Record<string, THREE.Texture>, sky: new Map<string, THREE.Texture>(), ready: false };

const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
async function texture(path: string, repeat = true, aniso = 8) {
  const t = new THREE.Texture(await createImageBitmap(new Blob([await get(path)], { type: "image/webp" }), { imageOrientation: "none", premultiplyAlpha: "none", colorSpaceConversion: "none" })); t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; t.anisotropy = aniso; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.flipY = false; t.needsUpdate = true; return t;
}
const TAILS = [new THREE.Vector3(0, 1.1, -2.94), new THREE.Vector3(0, 0.88, -2.84), new THREE.Vector3(0, 0.87, -2.9)];

/** Compressed files keep numbers as small integers. This turns them back into plain ones, so models can be moved around. */
function restore(geo: THREE.BufferGeometry, k: number) {
  for (const n of ["position", "normal"]) { const a = geo.attributes[n], o = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) { o[i * 3] = a.getX(i); o[i * 3 + 1] = a.getY(i); o[i * 3 + 2] = a.getZ(i); } geo.setAttribute(n, new THREE.BufferAttribute(o, 3)); }
  const u = geo.attributes.uv, out = new Float32Array(u.count * 2); for (let i = 0; i < u.count; i++) { out[i * 2] = (u.getX(i) - 0.5) * k; out[i * 2 + 1] = (u.getY(i) - 0.5) * k; } geo.setAttribute("uv", new THREE.BufferAttribute(out, 2)); }
const model = async (path: string) => loader.parseAsync((await get(path)).buffer, "");
export async function load(progress: (share: number) => void, first: string, small: boolean) {
  let seen = 0; const jobs: (() => Promise<unknown>)[] = []; arrived = 0; tell = () => { const s = Math.min(0.98, arrived / (small ? WEIGHT.small : WEIGHT.full)); if (s - seen > 0.004) { seen = s; progress(s); } };
  for (const i of [0, 1, 2]) jobs.push(async () => {
    const g = await model(`models/bike${i}.glb`), m: BikeModel = { body: [], rider: [], wheels: [], shadow: await texture(`models/shadow${i}.webp`, false, 2), tail: TAILS[i] };
    g.scene.updateMatrixWorld(true);
    g.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return; const [, kind, n, lod] = /^(body|rider|wheel)(\d?)_(\d)/.exec(o.name) ?? /^(body|rider|wheel)(\d?)_(\d)/.exec(o.parent?.name ?? "") ?? []; if (!kind) return; const geo = o.geometry as THREE.BufferGeometry, l = Number(lod); restore(geo, 8);
      // compressed files scale their numbers down; undo that so every mesh is in meters around its own origin
      const e = new THREE.Matrix4().copy(o.matrixWorld);
      if (kind === "wheel") { geo.applyMatrix4(e); geo.computeBoundingBox(); const c = geo.boundingBox!.getCenter(new THREE.Vector3()), w = (m.wheels[Number(n)] ??= { at: c.clone(), r: (geo.boundingBox!.max.y - geo.boundingBox!.min.y) / 2, lod: [] }); if (l === 0) { w.at.copy(c); w.r = (geo.boundingBox!.max.y - geo.boundingBox!.min.y) / 2; } geo.translate(-c.x, -c.y, -c.z); w.lod[l] = geo; }
      else { geo.applyMatrix4(e); m[kind as "body" | "rider"][l] = geo; }
      geo.computeBoundingSphere();
    });
    assets.bikes[i] = m;
  });
  jobs.push(async () => { const g = await model("models/arena.glb"); g.scene.updateMatrixWorld(true); g.scene.traverse((o) => { if (!(o instanceof THREE.Mesh)) return; const [, name, lod] = /^(.+)_(\d)$/.exec(o.name) ?? /^(.+)_(\d)$/.exec(o.parent?.name ?? "") ?? []; if (!name) return; const geo = o.geometry as THREE.BufferGeometry; restore(geo, 64); geo.applyMatrix4(o.matrixWorld); geo.computeBoundingSphere(); const l = assets.arena.get(name) ?? []; l[Number(lod)] = geo; assets.arena.set(name, l); }); });
  for (const n of ["floor", "floor_c", "metal", "stone", "carbon", "suit"]) jobs.push(async () => { assets.tex[n] = await texture(`tex/${n}.webp`); });
  jobs.push(async () => { assets.tex.smoke = await texture("tex/smoke.webp", false, 1); }, () => sky(first, small));
  await Promise.all(jobs.map((f) => f())); tell = () => {}; progress(1);
  assets.ready = true;
}
/** The path-traced world outside the arena. Loaded when an arena first needs it. */
export async function sky(id: string, small: boolean) {
  const have = assets.sky.get(id); if (have) return have;
  const t = await texture(`sky/${id}${small ? "_s" : ""}.webp`, false, 1); t.wrapS = THREE.RepeatWrapping; assets.sky.set(id, t); return t;
}
