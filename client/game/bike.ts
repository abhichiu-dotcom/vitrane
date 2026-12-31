/**
 * The bikes, modeled in code. Each body is a smooth shell stretched over a row of cross-sections,
 * with glowing seams that follow its surface, turbine wheels, a glass furnace tank and a rider.
 * Forward is +z. The nose sits at z = 0 so it lines up with the point that can crash.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

type Sec = { z: number; y: number; w: number; h: number; p?: number; flat?: number };
type Surface = { geo: THREE.BufferGeometry; at: (t: number, a: number, out?: number) => THREE.Vector3 };

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number[], t: number) => { // Catmull-Rom through evenly spaced values
  const n = a.length - 1, f = Math.min(n - 1e-6, Math.max(0, t * n)), i = Math.floor(f), u = f - i;
  const p0 = a[Math.max(0, i - 1)], p1 = a[i], p2 = a[i + 1], p3 = a[Math.min(n, i + 2)];
  return 0.5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (3 * p1 - p0 - 3 * p2 + p3) * u * u * u);
};

function shell(secs: Sec[], x = 0, rings = 44, seg = 28): Surface {
  const g = (k: "z" | "y" | "w" | "h") => secs.map((s) => s[k]), P = secs.map((s) => s.p ?? 2.4), F = secs.map((s) => s.flat ?? 0);
  const Z = g("z"), Y = g("y"), W = g("w"), H = g("h");
  const at = (t: number, a: number, out = 0) => {
    const p = smooth(P, t), c = Math.cos(a), s = Math.sin(a), k = 2 / p;
    let py = Math.sign(s) * Math.abs(s) ** k; const f = smooth(F, t); if (py < 0) py *= 1 - f;
    return new THREE.Vector3(x + Math.sign(c) * Math.abs(c) ** k * (Math.max(0.001, smooth(W, t)) + out), smooth(Y, t) + py * (Math.max(0.001, smooth(H, t)) + out), smooth(Z, t));
  };
  const pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= rings; i++) for (let j = 0; j <= seg; j++) pos.push(...at(i / rings, (j / seg) * Math.PI * 2).toArray());
  const row = seg + 1;
  for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) { const a = i * row + j, b = a + row; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  for (const [i, turn] of [[0, 1], [rings, -1]] as const) { // close the ends
    const c = pos.length / 3; pos.push(x, smooth(Y, i / rings), smooth(Z, i / rings));
    for (let j = 0; j < seg; j++) { const a = i * row + j; turn > 0 ? idx.push(c, a + 1, a) : idx.push(c, a, a + 1); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  // stitch the seam where the ring meets itself
  const n = geo.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i <= rings; i++) { const a = i * row, b = a + seg, v = new THREE.Vector3().fromBufferAttribute(n, a).add(new THREE.Vector3().fromBufferAttribute(n, b)).normalize(); n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z); }
  // face outwards whichever way the sections were listed
  const test = new THREE.Vector3().fromBufferAttribute(n, Math.floor(rings / 2) * row + Math.floor(seg / 4));
  if (test.y < 0) { const ix = geo.index!.array as Uint16Array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; } geo.computeVertexNormals(); }
  return { geo, at };
}

const tube = (pts: THREE.Vector3[], r: number, seg = 40, sides = 8) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, sides);
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const seam = (s: Surface, a: number, t0: number, t1: number, r = 0.018, drift = 0) => tube(Array.from({ length: 14 }, (_, i) => s.at(lerp(t0, t1, i / 13), a + (drift * i) / 13, 0.004)), r, 40, 6);
const mirror = (g: THREE.BufferGeometry) => { // flipping a shape turns its triangles inside out, so swap two corners of each
  const m = (g.index ? g.toNonIndexed() : g.clone()).scale(-1, 1, 1);
  for (const n of ["position", "normal"]) { const a = m.attributes[n]; for (let i = 0; i < a.count; i += 3) { const x = a.getX(i), y = a.getY(i), z = a.getZ(i); a.setXYZ(i, a.getX(i + 1), a.getY(i + 1), a.getZ(i + 1)); a.setXYZ(i + 1, x, y, z); } }
  return m;
};
const both = (g: THREE.BufferGeometry) => [g, mirror(g)];
const limb = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number) => {
  const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r1, r0, d.length(), 12, 1).translate(0, d.length() / 2, 0);
  const caps = [new THREE.SphereGeometry(r0, 12, 8), new THREE.SphereGeometry(r1, 12, 8).translate(0, d.length(), 0)];
  const all = mergeGeometries([g, ...caps].map(flat))!;
  return all.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize())).translate(a.x, a.y, a.z);
};
/** Same attributes everywhere, so pieces can be merged. */
const flat = (g: THREE.BufferGeometry) => { const n = g.index ? g.toNonIndexed() : g; const o = new THREE.BufferGeometry(); o.setAttribute("position", n.attributes.position); o.setAttribute("normal", n.attributes.normal); return o; };
const fin = (pts: [number, number][], thick: number) => {
  const s = new THREE.Shape(); pts.forEach(([z, y], i) => (i ? s.lineTo(z, y) : s.moveTo(z, y))); s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelSize: 0.018, bevelThickness: 0.018, bevelSegments: 2, steps: 1 }).translate(0, 0, -thick / 2).rotateY(-Math.PI / 2);
};

type Parts = { paint: THREE.BufferGeometry[]; metal: THREE.BufferGeometry[]; glow: THREE.BufferGeometry[]; suit: THREE.BufferGeometry[]; glass: THREE.BufferGeometry[] };
type Wheel = { x: number; z: number; r: number; w: number };
type Design = { parts: Parts; wheels: Wheel[]; tank: { z: number; y: number; r: number; l: number }; neck: THREE.Vector3; tail: THREE.Vector3 };

/** Tire, rim, curved turbine blades and a lit ring set into the sidewall. */
function wheel(r: number, w: number) {
  const tire = new THREE.LatheGeometry([[r * 0.74, -w * 0.5], [r * 0.9, -w * 0.56], [r * 0.985, -w * 0.36], [r, 0], [r * 0.985, w * 0.36], [r * 0.9, w * 0.56], [r * 0.74, w * 0.5]].map(([a, b]) => new THREE.Vector2(a, b)), 48).rotateZ(Math.PI / 2);
  const rim = new THREE.LatheGeometry([[r * 0.66, -w * 0.4], [r * 0.75, -w * 0.5], [r * 0.75, w * 0.5], [r * 0.66, w * 0.4]].map(([a, b]) => new THREE.Vector2(a, b)), 40).rotateZ(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(r * 0.17, r * 0.22, w * 1.15, 20).rotateZ(Math.PI / 2);
  const blades = Array.from({ length: 7 }, (_, i) => tube([V(0, r * 0.15, 0), V(w * 0.14, r * 0.38, r * 0.12), V(0, r * 0.7, r * 0.03)], r * 0.05, 10, 6).scale(1.5, 1, 1).rotateX((i / 7) * Math.PI * 2));
  const lit = both(new THREE.TorusGeometry(r * 0.82, 0.014, 6, 56).rotateY(Math.PI / 2).translate(w * 0.545, 0, 0));
  return { dark: mergeGeometries([tire].map(flat))!, metal: mergeGeometries([rim, hub, ...blades].map(flat))!, glow: mergeGeometries(lit.map(flat))! };
}

function rider(hip: THREE.Vector3, shoulder: THREE.Vector3, hand: THREE.Vector3, foot: THREE.Vector3): { suit: THREE.BufferGeometry[]; paint: THREE.BufferGeometry[]; glow: THREE.BufferGeometry[] } {
  const back = shell([{ z: hip.z - 0.14, y: hip.y + 0.02, w: 0.13, h: 0.12 }, { z: hip.z, y: hip.y + 0.03, w: 0.2, h: 0.17 }, { z: lerp(hip.z, shoulder.z, 0.5), y: lerp(hip.y, shoulder.y, 0.5) + 0.05, w: 0.18, h: 0.15 }, { z: shoulder.z - 0.03, y: shoulder.y + 0.02, w: 0.235, h: 0.16 }, { z: shoulder.z + 0.12, y: shoulder.y + 0.03, w: 0.12, h: 0.1 }], 0, 26, 20);
  const head = V(0, shoulder.y + 0.2, shoulder.z + 0.27);
  const helmet = shell([{ z: head.z - 0.2, y: head.y + 0.02, w: 0.05, h: 0.05 }, { z: head.z - 0.13, y: head.y + 0.02, w: 0.13, h: 0.135 }, { z: head.z, y: head.y + 0.01, w: 0.155, h: 0.165 }, { z: head.z + 0.12, y: head.y - 0.015, w: 0.12, h: 0.12 }, { z: head.z + 0.185, y: head.y - 0.03, w: 0.04, h: 0.05 }], 0, 24, 22);
  const visor = tube([helmet.at(0.68, 0.15, 0.004), helmet.at(0.79, 0.62, 0.004), helmet.at(0.82, Math.PI / 2, 0.004), helmet.at(0.79, Math.PI - 0.62, 0.004), helmet.at(0.68, Math.PI - 0.15, 0.004)], 0.02, 30, 6);
  const sh = V(0.21, shoulder.y, shoulder.z), elbow = V(0.33, lerp(shoulder.y, hand.y, 0.55) - 0.07, lerp(shoulder.z, hand.z, 0.42)), knee = V(0.29, lerp(hip.y, foot.y, 0.3) + 0.06, hip.z + 0.4);
  const suit = [back.geo, limb(V(0, shoulder.y + 0.08, shoulder.z + 0.12), head, 0.065, 0.06), ...both(limb(sh, elbow, 0.074, 0.056)), ...both(limb(elbow, hand, 0.055, 0.04)), ...both(limb(V(0.12, hip.y, hip.z), knee, 0.1, 0.074)), ...both(limb(knee, foot, 0.072, 0.048)), ...both(limb(foot, V(foot.x, foot.y - 0.03, foot.z + 0.16), 0.052, 0.036))];
  return { suit, paint: [helmet.geo], glow: [visor, seam(back, Math.PI / 2, 0.16, 0.9, 0.013)] };
}

/* ---------- three designs ---------- */

function heron(): Design {
  const body = shell([{ z: -0.3, y: 0.86, w: 0.02, h: 0.03 }, { z: -0.55, y: 0.9, w: 0.1, h: 0.09 }, { z: -0.95, y: 0.95, w: 0.17, h: 0.15 }, { z: -1.4, y: 0.88, w: 0.2, h: 0.17 }, { z: -1.85, y: 0.82, w: 0.15, h: 0.1 }, { z: -2.35, y: 0.95, w: 0.12, h: 0.08 }, { z: -2.85, y: 1.16, w: 0.06, h: 0.05 }, { z: -3.2, y: 1.3, w: 0.012, h: 0.015 }]);
  const belly = shell([{ z: -0.78, y: 0.55, w: 0.03, h: 0.04 }, { z: -1.05, y: 0.46, w: 0.16, h: 0.14 }, { z: -1.6, y: 0.4, w: 0.18, h: 0.12 }, { z: -2.05, y: 0.46, w: 0.08, h: 0.07 }]);
  const cowl = shell([{ z: -0.02, y: 0.93, w: 0.01, h: 0.012 }, { z: -0.16, y: 0.95, w: 0.09, h: 0.05 }, { z: -0.42, y: 1.03, w: 0.15, h: 0.09, flat: 0.6 }, { z: -0.7, y: 1.12, w: 0.12, h: 0.07, flat: 0.8 }, { z: -0.86, y: 1.15, w: 0.05, h: 0.02 }]);
  const guard = tube([V(0, 0.5, -0.05), V(0, 0.93, -0.32), V(0, 0.98, -0.62), V(0, 0.84, -1.0)], 0.045, 30, 8).scale(1.9, 1, 1);
  const man = rider(V(0, 1.12, -1.75), V(0, 1.4, -1.24), V(0.3, 1.03, -0.62), V(0.24, 0.42, -1.72));
  return {
    parts: {
      paint: [body.geo, cowl.geo, guard, ...man.paint, ...both(fin([[-2.35, 0.94], [-2.9, 1.2], [-3.3, 1.62], [-3.05, 1.18], [-2.6, 0.86]], 0.02).rotateZ(-0.22).translate(0.09, 0.05, 0))],
      metal: [belly.geo, ...both(tube([V(0.13, 1.0, -0.62), V(0.15, 0.74, -0.44), V(0.13, 0.52, -0.52)], 0.032, 20)), ...both(tube([V(0.15, 0.62, -1.55), V(0.19, 0.5, -2.0), V(0.17, 0.52, -2.48)], 0.045, 20)), tube([V(-0.33, 1.02, -0.66), V(0, 1.07, -0.54), V(0.33, 1.02, -0.66)], 0.022, 20), ...both(limb(V(0.17, 0.42, -1.7), V(0.29, 0.4, -1.7), 0.02, 0.02))],
      glow: [...both(seam(body, 0.12, 0.1, 0.94, 0.019, 0.2)), ...both(seam(body, 1.15, 0.24, 0.55, 0.012)), ...both(seam(belly, 0.1, 0.12, 0.92, 0.015)), ...both(seam(cowl, 0.32, 0.12, 0.9, 0.016)), ...man.glow],
      suit: man.suit, glass: [],
    },
    wheels: [{ x: 0, z: -0.52, r: 0.5, w: 0.17 }, { x: 0, z: -2.48, r: 0.54, w: 0.25 }], tank: { z: -1.36, y: 0.67, r: 0.155, l: 0.42 }, neck: V(0, 1.5, -1.1), tail: V(0, 0.75, -2.95),
  };
}

function scarab(): Design {
  const body = shell([{ z: -0.02, y: 0.62, w: 0.05, h: 0.02 }, { z: -0.2, y: 0.68, w: 0.3, h: 0.09, flat: 0.5 }, { z: -0.62, y: 0.78, w: 0.37, h: 0.17, flat: 0.5 }, { z: -1.1, y: 0.8, w: 0.31, h: 0.19, flat: 0.4 }, { z: -1.6, y: 0.74, w: 0.29, h: 0.13, flat: 0.3 }, { z: -2.15, y: 0.8, w: 0.34, h: 0.2, flat: 0.5 }, { z: -2.65, y: 0.86, w: 0.25, h: 0.13, flat: 0.6 }, { z: -2.95, y: 0.88, w: 0.07, h: 0.03 }]);
  const plate = (z: number, w: number, y: number) => shell([{ z, y, w: w * 0.8, h: 0.02 }, { z: z - 0.14, y: y + 0.035, w, h: 0.05, flat: 0.9 }, { z: z - 0.42, y: y + 0.045, w: w * 0.94, h: 0.05, flat: 0.9 }, { z: z - 0.58, y: y + 0.01, w: w * 0.62, h: 0.02 }], 0, 16, 24).geo;
  const belly = shell([{ z: -0.5, y: 0.46, w: 0.1, h: 0.05 }, { z: -0.9, y: 0.4, w: 0.22, h: 0.12 }, { z: -1.7, y: 0.38, w: 0.2, h: 0.11 }, { z: -2.1, y: 0.44, w: 0.07, h: 0.05 }]);
  const arch = (x: number) => tube([V(x, 0.36, -0.0), V(x, 0.8, -0.14), V(x, 0.93, -0.5), V(x, 0.8, -0.86), V(x, 0.56, -1.02)], 0.032, 30, 8).translate(-x, 0, 0).scale(2.6, 1, 1).translate(x, 0, 0);
  const man = rider(V(0, 1.0, -1.62), V(0, 1.24, -1.08), V(0.32, 0.96, -0.5), V(0.33, 0.42, -1.5));
  return {
    parts: {
      paint: [body.geo, plate(-1.78, 0.33, 0.95), plate(-2.16, 0.29, 0.99), plate(-2.52, 0.21, 0.96), arch(0.36), arch(-0.36), ...man.paint],
      metal: [belly.geo, ...both(tube([V(0.2, 0.66, -0.92), V(0.3, 0.52, -0.72), V(0.36, 0.44, -0.46)], 0.036, 20)), ...both(tube([V(0.2, 0.55, -1.6), V(0.24, 0.52, -2.0), V(0.2, 0.54, -2.36)], 0.055, 20)), tube([V(-0.35, 0.95, -0.52), V(0, 1.0, -0.44), V(0.35, 0.95, -0.52)], 0.022, 20)],
      glow: [...both(seam(body, 0.05, 0.06, 0.95, 0.02)), ...both(seam(body, 0.95, 0.08, 0.5, 0.012, -0.3)), ...[-1.8, -2.18, -2.54].map((z, i) => tube([V(-0.3 + i * 0.05, 0.945, z), V(0, 1.02, z - 0.02), V(0.3 - i * 0.05, 0.945, z)], 0.012, 20, 6)), ...both(seam(belly, 0.1, 0.1, 0.9, 0.014)), ...man.glow],
      suit: man.suit, glass: [],
    },
    wheels: [{ x: 0.36, z: -0.48, r: 0.42, w: 0.15 }, { x: -0.36, z: -0.48, r: 0.42, w: 0.15 }, { x: 0, z: -2.36, r: 0.54, w: 0.34 }], tank: { z: -1.32, y: 0.6, r: 0.15, l: 0.4 }, neck: V(0, 1.34, -0.95), tail: V(0, 0.7, -2.95),
  };
}

function lancet(): Design {
  const body = shell([{ z: 0.02, y: 0.7, w: 0.008, h: 0.008 }, { z: -0.3, y: 0.73, w: 0.05, h: 0.035 }, { z: -0.72, y: 0.8, w: 0.1, h: 0.085 }, { z: -1.15, y: 0.88, w: 0.17, h: 0.16 }, { z: -1.6, y: 0.84, w: 0.18, h: 0.15 }, { z: -2.05, y: 0.8, w: 0.12, h: 0.08 }, { z: -2.5, y: 0.88, w: 0.1, h: 0.07 }, { z: -2.9, y: 0.96, w: 0.03, h: 0.03 }]);
  const chin = shell([{ z: -0.16, y: 0.6, w: 0.01, h: 0.01 }, { z: -0.6, y: 0.56, w: 0.06, h: 0.05 }, { z: -1.25, y: 0.44, w: 0.15, h: 0.13 }, { z: -1.8, y: 0.4, w: 0.13, h: 0.1 }, { z: -2.1, y: 0.44, w: 0.04, h: 0.04 }]);
  const man = rider(V(0, 1.08, -1.88), V(0, 1.24, -1.3), V(0.27, 0.98, -0.78), V(0.22, 0.44, -1.98));
  return {
    parts: {
      paint: [body.geo, ...both(fin([[-0.62, 0.66], [-1.2, 0.86], [-1.55, 0.7], [-1.3, 0.5]], 0.018).translate(0.17, 0, 0)), ...both(fin([[-2.1, 0.8], [-2.62, 1.12], [-3.15, 1.56], [-2.96, 1.1], [-2.6, 0.78]], 0.02).rotateZ(-0.5).translate(-0.27, 0.16, 0)), ...both(fin([[-2.2, 0.66], [-2.7, 0.56], [-3.1, 0.3], [-2.86, 0.62], [-2.5, 0.74]], 0.018).rotateZ(0.42).translate(0.27, 0.1, 0)), ...man.paint],
      metal: [chin.geo, ...both(tube([V(0.1, 0.84, -1.0), V(0.15, 0.72, -0.74), V(0.12, 0.47, -0.62)], 0.028, 20)), ...both(tube([V(0.13, 0.62, -1.7), V(0.17, 0.5, -2.1), V(0.15, 0.51, -2.5)], 0.042, 20)), tube([V(-0.3, 0.97, -0.82), V(0, 1.0, -0.74), V(0.3, 0.97, -0.82)], 0.02, 20)],
      glow: [...both(seam(body, 0.02, 0.1, 0.97, 0.018)), ...both(seam(body, 1.2, 0.36, 0.7, 0.012, 0.25)), ...both(seam(chin, 0.05, 0.06, 0.94, 0.014)), ...man.glow],
      suit: man.suit, glass: [],
    },
    wheels: [{ x: 0, z: -0.62, r: 0.47, w: 0.14 }, { x: 0, z: -2.5, r: 0.51, w: 0.23 }], tank: { z: -1.5, y: 0.63, r: 0.135, l: 0.5 }, neck: V(0, 1.34, -1.18), tail: V(0, 0.72, -2.95),
  };
}

const cache = new Map<number, ReturnType<typeof build>>();
function build(i: number) {
  const d = [heron, scarab, lancet][i](), m = (g: THREE.BufferGeometry[]) => mergeGeometries(g.map(flat))!;
  const t = d.tank, capsule = new THREE.CapsuleGeometry(t.r, t.l, 8, 24).rotateX(Math.PI / 2).translate(0, t.y, t.z);
  const core = new THREE.CapsuleGeometry(t.r * 0.62, t.l * 0.92, 6, 18).rotateX(Math.PI / 2).translate(0, t.y, t.z);
  const bands = [-0.36, 0, 0.36].map((k) => new THREE.TorusGeometry(t.r * 1.05, 0.016, 8, 32).translate(0, t.y, t.z + k * t.l));
  const nozzle = new THREE.CylinderGeometry(0.075, 0.12, 0.3, 20, 1, true).rotateX(Math.PI / 2).translate(0, d.tail.y - 0.1, d.tail.z + 0.18);
  return { d, paint: m(d.parts.paint), metal: m([...d.parts.metal, ...bands, nozzle]), glow: m(d.parts.glow), suit: m(d.parts.suit), glass: flat(capsule), core: flat(core), wheels: d.wheels.map((w) => ({ ...w, ...wheel(w.r, w.w) })) };
}

/** A bike in the scene. Call `update` every frame. */
export class Bike {
  group = new THREE.Group();
  /** leans separately, so the wheels stay on the ground */
  lean = new THREE.Group();
  private spin: { g: THREE.Group; r: number }[] = [];
  private lit: THREE.ShaderMaterial; private core: THREE.MeshBasicMaterial; private mats: THREE.Material[] = [];
  private scarf: { mesh: THREE.Mesh; pts: THREE.Vector3[]; neck: THREE.Vector3 };
  readonly tail: THREE.Vector3;
  color: THREE.Color;

  constructor(design: number, hex: string, public glow = 0, detail = true) {
    const b = cache.get(design) ?? build(design); cache.set(design, b);
    this.color = new THREE.Color(hex); this.tail = b.d.tail;
    const tint = this.color.clone().lerp(new THREE.Color("#140c14"), 0.5);
    const paint = new THREE.MeshPhysicalMaterial({ color: tint, metalness: 0.4, roughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.5 });
    const metal = new THREE.MeshStandardMaterial({ color: "#8a7c78", metalness: 1, roughness: 0.32, envMapIntensity: 1.2 });
    const suit = new THREE.MeshStandardMaterial({ color: "#2b2331", metalness: 0.15, roughness: 0.5 });
    const rubber = new THREE.MeshStandardMaterial({ color: "#0b090d", metalness: 0.1, roughness: 0.55 });
    this.lit = new THREE.ShaderMaterial({
      uniforms: { c: { value: this.color }, t: { value: 0 }, mode: { value: glow }, k: { value: 1 } },
      vertexShader: "varying float z; void main(){ z=position.z; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: "uniform vec3 c; uniform float t,mode,k; varying float z; void main(){ float p=1.; if(mode>1.5) p=.55+1.5*pow(.5+.5*sin(z*3.2+t*9.),6.); else if(mode>.5) p=.72+.5*sin(t*2.4); gl_FragColor=vec4(mix(c,vec3(1.,.95,.88),.22)*1.55*p*k,1.); }",
    });
    this.core = new THREE.MeshBasicMaterial({ color: this.color });
    const glass = detail
      ? new THREE.MeshPhysicalMaterial({ color: "#ffffff", metalness: 0, roughness: 0.04, transparent: true, opacity: 0.24, clearcoat: 1, envMapIntensity: 2.2, depthWrite: false })
      : new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.1, transparent: true, opacity: 0.2, depthWrite: false });
    this.mats = [paint, metal, suit, rubber, this.lit, this.core, glass];
    for (const [g, m] of [[b.paint, paint], [b.metal, metal], [b.suit, suit], [b.glow, this.lit], [b.core, this.core], [b.glass, glass]] as const) this.lean.add(new THREE.Mesh(g, m));
    for (const w of b.wheels) {
      const g = new THREE.Group(); g.position.set(w.x, w.r, w.z);
      g.add(new THREE.Mesh(w.dark, rubber), new THREE.Mesh(w.metal, metal), new THREE.Mesh(w.glow, this.lit));
      this.lean.add(g); this.spin.push({ g, r: w.r });
    }
    // A ribbon that trails from the rider's neck.
    const n = 9, geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 6), 3));
    const ix: number[] = []; for (let i = 0; i < n - 1; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3); geo.setIndex(ix);
    const cloth = new THREE.MeshStandardMaterial({ color: this.color.clone().multiplyScalar(0.75), roughness: 0.85, side: THREE.DoubleSide, emissive: this.color, emissiveIntensity: 0.22 });
    const mesh = new THREE.Mesh(geo, cloth); mesh.frustumCulled = false; this.mats.push(cloth); this.lean.add(mesh);
    this.scarf = { mesh, pts: Array.from({ length: n }, () => new THREE.Vector3()), neck: b.d.neck };
    this.group.add(this.lean);
  }

  /** heat: 0 to 1. fast: 0 cruising, 1 boosting. */
  update(dt: number, time: number, speed: number, heat = 0.6, fast = 0, breaking = false, wind = 0) {
    for (const s of this.spin) s.g.rotation.x += (speed / s.r) * dt;
    this.lit.uniforms.t.value = time; this.lit.uniforms.k.value = breaking ? 2.2 : 0.85 + fast * 0.7;
    this.core.color.copy(this.color).lerp(new THREE.Color(1, 0.93, 0.82), 0.25 + heat * 0.45).multiplyScalar(0.5 + heat * 2.6 + fast * 1.4);
    const p = this.scarf.mesh.geometry.attributes.position as THREE.BufferAttribute, n = this.scarf.pts.length, neck = this.scarf.neck, blow = Math.min(1, speed / 30);
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1), wave = u * 0.13;
      const x = neck.x + 0.05 + Math.sin(time * 11 - i * 0.9) * wave + wind * u * u * 0.6;
      const y = neck.y + 0.02 - u * (0.55 - blow * 0.42) + Math.cos(time * 13 - i * 1.1) * wave * 0.7;
      const z = neck.z - 0.1 - u * (0.25 + blow * 0.95);
      const w = 0.055 * (1 - u * 0.35);
      p.setXYZ(i * 2, x - w, y, z); p.setXYZ(i * 2 + 1, x + w, y + 0.02, z);
    }
    p.needsUpdate = true; this.scarf.mesh.geometry.computeVertexNormals();
  }
  dispose() { this.mats.forEach((m) => m.dispose()); this.scarf.mesh.geometry.dispose(); }
}
