/** Puts the architecture together: barriers and galleries round the edge, ribs behind them, and what stands inside. */
import * as THREE from "three";
import type { Arena } from "../../shared/arenas.ts";
import { assets } from "./assets.ts";
import { surface, world } from "./surface.ts";

type Chunk = { hi: THREE.InstancedMesh; lo: THREE.InstancedMesh; at: THREE.Vector3; near: number };
const UP = new THREE.Vector3(0, 1, 0);
export class ArenaSet {
  group = new THREE.Group(); private chunks: Chunk[] = []; private mat = surface("arena"); private beams: THREE.InstancedMesh | null = null;
  constructor(a: Arena, private detail: number) {
    const put = (name: string, list: THREE.Matrix4[], near: number, shadow = false) => {
      const lod = assets.arena.get(name); if (!lod || !list.length) return; const make = (g: THREE.BufferGeometry) => { const m = new THREE.InstancedMesh(g, this.mat, list.length); list.forEach((x, i) => m.setMatrixAt(i, x)); m.computeBoundingSphere(); m.receiveShadow = shadow; m.castShadow = shadow; m.matrixAutoUpdate = false; this.group.add(m); return m; };
      const hi = make(lod[0]), lo = make(lod[1]), at = new THREE.Vector3(); list.forEach((x) => at.add(new THREE.Vector3().setFromMatrixPosition(x))); at.divideScalar(list.length); this.chunks.push({ hi, lo, at, near });
    };
    const M = (x: number, z: number, ry: number, sx = 1, sy = 1, sz = 1, y = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, ry), new THREE.Vector3(sx, sy, sz));
    // the edge: eight sides (four when the arena is square)
    const H = a.half, q = H * (a.cut - 1), v: [number, number][] = [[H, q], [q, H], [-q, H], [-H, q], [-H, -q], [-q, -H], [q, -H], [H, -q]], masts: [number, number, number][] = [], posts: THREE.Matrix4[] = [];
    for (let i = 0; i < 8; i++) {
      const [x0, z0] = v[i], [x1, z1] = v[(i + 1) % 8], L = Math.hypot(x1 - x0, z1 - z0); posts.push(M(x0 * 1.022, z0 * 1.022, Math.atan2(x0, z0), 0.62, 0.62, 0.62)); if (L < 4) continue;
      const nx = (z1 - z0) / L, nz = -(x1 - x0) / L, out = Math.sign(nx * (x0 + x1) + nz * (z0 + z1)), ox = nx * out, oz = nz * out, n = Math.max(1, Math.round(L / 12)), w = L / n, ry = Math.atan2(-ox, -oz), sets: THREE.Matrix4[][] = [[], [], []];
      for (let k = 0; k < n; k++) { const t = (k + 0.5) / n, x = x0 + (x1 - x0) * t + ox * 0.35, z = z0 + (z1 - z0) * t + oz * 0.35, kind = n > 6 && k === Math.floor(n / 2) ? 2 : k % 3 === 1 ? 1 : 0; sets[kind].push(M(x, z, ry, w / 12, 1, 1)); if (kind === 1) masts.push([x + ox * 6.2, z + oz * 6.2, ry]); }
      // split long sides so that only the near part uses the detailed model
      sets.forEach((s, kind) => { const half = Math.ceil(s.length / 2); for (const part of s.length > 5 ? [s.slice(0, half), s.slice(half)] : [s]) put(`barrier${kind}`, part, 62); });
    }
    put("pillar20", posts, 40);
    const ribs: THREE.Matrix4[] = []; for (let i = 0; i < a.sky.ribs; i++) { const an = ((i + 0.5) / a.sky.ribs) * Math.PI * 2, r = H * (a.cut > 1.8 ? 1.42 : 1.13) + 26; ribs.push(M(Math.sin(an) * r, Math.cos(an) * r, an + Math.PI, 1, 1, 1)); }
    for (let i = 0; i < ribs.length; i += 4) put(`rib${a.sky.rib}`, ribs.slice(i, i + 4), 170);
    const p20: THREE.Matrix4[] = [], p13: THREE.Matrix4[] = [], bw: THREE.Matrix4[] = [];
    for (const b of a.blocks) {
      if (b.w === b.d) { (b.h > 15 ? p20 : p13).push(M(b.x, b.z, 0)); continue; }
      const long = b.d > b.w, L = long ? b.d : b.w, n = Math.round(L / 8); for (let k = 0; k < n; k++) { const o = (k + 0.5) * (L / n) - L / 2; bw.push(M(b.x + (long ? 0 : o), b.z + (long ? o : 0), long ? 0 : Math.PI / 2, 1, 1, L / n / 8)); }
    }
    for (let i = 0; i < p20.length; i += 4) put("pillar20", p20.slice(i, i + 4), 48, true); for (const p of p13) put("pillar13", [p], 60, true); for (let i = 0; i < bw.length; i += 4) put("breakwater", bw.slice(i, i + 4), 60, true);
    // floodlight beams hanging in the haze
    if (detail > 0 && masts.length) {
      const g = new THREE.CylinderGeometry(1.5, 13, 62, 20, 1, true).translate(0, -31, 0), m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { lampC: world.lampC, time: world.time }, vertexShader: "varying float y; varying vec3 n,v,w; void main(){ y=uv.y; vec4 q=instanceMatrix*vec4(position,1.); w=q.xyz; vec4 m=viewMatrix*q; v=normalize(-m.xyz); n=normalize(mat3(viewMatrix)*mat3(instanceMatrix)*normal); gl_Position=projectionMatrix*m; }", fragmentShader: "uniform vec3 lampC; uniform float time; varying float y; varying vec3 n,v,w; void main(){ float f=pow(abs(dot(n,v)),2.6); float d=.75+.25*sin(w.x*.11+w.y*.13+time*.3)*sin(w.z*.09-w.y*.07); gl_FragColor=vec4(lampC*f*pow(y,2.4)*d*.055,1.); }" });
      const b = (this.beams = new THREE.InstancedMesh(g, m, masts.length)); masts.forEach(([x, z, ry], i) => b.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(x, 32, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.78, ry, 0, "YXZ")), new THREE.Vector3(1, 1, 1)))); b.frustumCulled = false; b.renderOrder = 3; this.group.add(b);
    }
  }
  /** Things the floor's reflection can do without. */ get skip() { return this.beams ? [this.beams] : []; }
  view(eye: THREE.Vector3) { for (const c of this.chunks) { const n = this.detail > 0 && c.at.distanceTo(eye) - c.hi.boundingSphere!.radius * 0.6 < c.near * (this.detail > 1 ? 1.25 : 1); c.hi.visible = n; c.lo.visible = !n; } }
  /** In reflections the simple models are enough. */ plain(on: boolean) { if (on) for (const c of this.chunks) { c.hi.visible = false; c.lo.visible = true; } }
  dispose() { for (const c of this.chunks) { c.hi.dispose(); c.lo.dispose(); } this.mat.dispose(); this.beams?.geometry.dispose(); }
}
