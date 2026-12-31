/**
 * Trails and everything else a bike can hit. A trail is a smooth curve through points that each know their
 * heading and their distance from the start. The server lays the points, clients draw the same curve through
 * them, and collisions are tested against it. A coarse grid keeps every test cheap however long the match runs.
 */
import { GIRTH } from "./config.ts";
import type { Arena } from "./arenas.ts";

/** x, z, heading, meters from the start of the trail */
export type Pt = [x: number, z: number, yaw: number, along: number];
export type Seg = { owner: number; x0: number; z0: number; x1: number; z1: number; a0: number; a1: number };
export type Trail = { owner: number; pts: Pt[]; /** from the last laid point up to the bike */ tail: Pt[]; cuts: [number, number][] };
export type Cause = "own" | "wall" | "edge" | "pillar" | "left";
export type Hit = { d: number; by: number; cause: Cause; /** where along the wall */ a: number; /** how squarely it was hit, 0 to 1 */ square: number; x: number; z: number };
/** The closest wall running alongside. off: how far the heading points into it (positive) or away. side: 1 when it is on the left. */
export type Near = { d: number; off: number; side: 1 | -1; glass: boolean };

const CELL = 8;
export const wrap = (a: number) => { a %= Math.PI * 2; return a > Math.PI ? a - Math.PI * 2 : a < -Math.PI ? a + Math.PI * 2 : a; };

export class Field {
  half: number; trails = new Map<number, Trail>();
  private n: number; private o: number; private grid: Seg[][];
  constructor(public arena: Arena) { this.half = arena.half; this.o = arena.half + CELL; this.n = Math.ceil((this.o * 2) / CELL); this.grid = Array.from({ length: this.n * this.n }, () => []); }

  /* ---------- laying glass ---------- */

  start(owner: number, p: Pt): Trail { const t: Trail = { owner, pts: [p], tail: [p], cuts: [] }; this.trails.set(owner, t); return t; }
  lay(t: Trail, p: Pt) {
    const q = t.pts[t.pts.length - 1], s: Seg = { owner: t.owner, x0: q[0], z0: q[1], x1: p[0], z1: p[1], a0: q[3], a1: p[3] }; t.pts.push(p);
    const [i0, i1, j0, j1] = this.box(Math.min(s.x0, s.x1), Math.max(s.x0, s.x1), Math.min(s.z0, s.z1), Math.max(s.z0, s.z1));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.grid[j * this.n + i].push(s);
  }
  drop(owner: number) { if (!this.trails.delete(owner)) return; for (let i = 0; i < this.grid.length; i++) if (this.grid[i].some((s) => s.owner === owner)) this.grid[i] = this.grid[i].filter((s) => s.owner !== owner); }
  private box(x0: number, x1: number, z0: number, z1: number) { const f = (v: number) => Math.max(0, Math.min(this.n - 1, Math.floor((v + this.o) / CELL))); return [f(x0), f(x1), f(z0), f(z1)] as const; }
  /** Every standing stretch, laid or live. */
  *all(): Generator<Seg> { for (const t of this.trails.values()) { for (let i = 1; i < t.pts.length; i++) yield seg(t.owner, t.pts[i - 1], t.pts[i]); let q = t.pts[t.pts.length - 1]; for (const p of t.tail) { yield seg(t.owner, q, p); q = p; } } }

  /* ---------- hitting things ---------- */

  /** First thing touched between two points. `along` is how long the rider's own trail is: the last few meters of it can't be hit. */
  sweep(owner: number, along: number, x0: number, z0: number, x1: number, z1: number, pad = GIRTH): Hit | null {
    const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz); if (len < 1e-9) return null;
    let best = 2, by = -1, cause: Cause = "wall", at = 0, square = 1;
    const test = (s: Seg) => {
      if (s.owner === owner && s.a1 > along - 3) return;
      const f = touch(x0, z0, dx, dz, s, pad); if (f >= best) return;
      const a = s.a0 + (s.a1 - s.a0) * TOUCH.u; if (this.open(s.owner, a)) return;
      const sx = s.x1 - s.x0, sz = s.z1 - s.z0, sl = Math.hypot(sx, sz) || 1; best = f; by = s.owner; cause = s.owner === owner ? "own" : "wall"; at = a; square = Math.abs(dx * sz - dz * sx) / (len * sl);
    };
    const [i0, i1, j0, j1] = this.box(Math.min(x0, x1) - pad, Math.max(x0, x1) + pad, Math.min(z0, z1) - pad, Math.max(z0, z1) + pad);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (const s of this.grid[j * this.n + i]) test(s);
    for (const t of this.trails.values()) { let q = t.pts[t.pts.length - 1]; for (const p of t.tail) { if (p[3] - q[3] > 1e-6) test(seg(t.owner, q, p)); q = p; } }
    const e0 = this.edge(x0, z0) - pad, e1 = this.edge(x1, z1) - pad;
    if (e1 <= 0) { const f = e0 <= 0 ? 0 : e0 / (e0 - e1); if (f < best) { best = f; by = -1; cause = "edge"; } }
    for (const b of this.arena.blocks) { const f = slab(x0, z0, dx, dz, b.x, b.z, b.w / 2 + pad, b.d / 2 + pad); if (f < best) { best = f; by = -1; cause = "pillar"; } }
    return best > 1 ? null : { d: best * len, by, cause, a: at, square, x: x0 + dx * best, z: z0 + dz * best };
  }
  private open(owner: number, a: number) { const c = this.trails.get(owner)?.cuts; if (c) for (const [lo, hi] of c) if (a > lo && a < hi) return true; return false; }
  /** Meters to the rim, negative outside. The arena is a square with its corners cut off. */
  edge(x: number, z: number) { const H = this.half, X = Math.abs(x), Z = Math.abs(z); return Math.min(H - X, H - Z, (H * this.arena.cut - X - Z) * Math.SQRT1_2); }
  /** How far it is to the next thing in a direction. */
  look(owner: number, along: number, x: number, z: number, yaw: number, far = 160, pad = GIRTH) {
    const s = Math.sin(yaw), c = Math.cos(yaw), step = 12; for (let d = 0; d < far; d += step) { const h = this.sweep(owner, along, x + s * d, z + c * d, x + s * (d + step), z + c * (d + step), pad); if (h) return Math.min(far, d + h.d); } return far;
  }

  /** The nearest wall that runs beside a rider, within range. */
  nearest(owner: number, along: number, x: number, z: number, yaw: number, range: number): Near | null {
    let best = range, off = 0, side: 1 | -1 = 1, glass = false, any = false; const hs = Math.sin(yaw), hc = Math.cos(yaw);
    const wall = (px: number, pz: number, tx: number, tz: number, d: number, g: boolean) => { // (px, pz) points from the rider to the wall, (tx, tz) along it
      const cos = tx * hs + tz * hc; if (Math.abs(cos) < 0.86) return; best = d; any = true; glass = g; side = px * hc - pz * hs >= 0 ? 1 : -1; const into = d > 1e-6 ? (px * hs + pz * hc) / d : 0; off = Math.asin(Math.max(-1, Math.min(1, into)));
    };
    const test = (s: Seg) => {
      if (s.owner === owner && s.a1 > along - 18) return; const sx = s.x1 - s.x0, sz = s.z1 - s.z0, l2 = sx * sx + sz * sz; if (l2 < 1e-9) return;
      const u = ((x - s.x0) * sx + (z - s.z0) * sz) / l2; if (u < -0.02 || u > 1.02) return; const px = s.x0 + sx * u - x, pz = s.z0 + sz * u - z, d = Math.hypot(px, pz); if (d >= best || this.open(s.owner, s.a0 + (s.a1 - s.a0) * u)) return; const l = Math.sqrt(l2); wall(px, pz, sx / l, sz / l, d, true);
    };
    const [i0, i1, j0, j1] = this.box(x - range, x + range, z - range, z + range);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (const s of this.grid[j * this.n + i]) test(s);
    for (const t of this.trails.values()) { let q = t.pts[t.pts.length - 1]; for (const p of t.tail) { test(seg(t.owner, q, p)); q = p; } }
    if (!any) { // the rim: it gives no heat, but the bike still lines up with it
      const H = this.half, X = Math.abs(x), Z = Math.abs(z), sx = Math.sign(x), sz = Math.sign(z), a = H - X, b = H - Z, c = (H * this.arena.cut - X - Z) * Math.SQRT1_2, d = Math.min(a, b, c);
      if (d > 0 && d < range) { if (d === a) wall(sx * d, 0, 0, 1, d, false); else if (d === b) wall(0, sz * d, 1, 0, d, false); else wall(sx * d * Math.SQRT1_2, sz * d * Math.SQRT1_2, sz * Math.SQRT1_2, -sx * Math.SQRT1_2, d, false); }
    }
    return any ? { d: best, off, side, glass } : null;
  }
}
export const seg = (owner: number, p: Pt, q: Pt): Seg => ({ owner, x0: p[0], z0: p[1], x1: q[0], z1: q[1], a0: p[3], a1: q[3] });

/** Filled in by touch(): where on the wall's stretch the contact was. */
const TOUCH = { u: 0 };
/** When (0 to 1) a moving point crosses a stretch of wall, or comes within pad of it while closing in. 2 means never. */
function touch(x: number, z: number, dx: number, dz: number, s: Seg, pad: number) {
  const sx = s.x1 - s.x0, sz = s.z1 - s.z0, qx = s.x0 - x, qz = s.z0 - z, den = dx * sz - dz * sx;
  if (Math.abs(den) > 1e-9) { const f = (qx * sz - qz * sx) / den, u = (qx * dz - qz * dx) / den; if (f >= 0 && f <= 1 && u >= 0 && u <= 1) { TOUCH.u = u; return f; } }
  const l2 = sx * sx + sz * sz, gap = (px: number, pz: number) => { const u = l2 > 1e-12 ? Math.max(0, Math.min(1, ((px - s.x0) * sx + (pz - s.z0) * sz) / l2)) : 0; TOUCH.u = u; return Math.hypot(px - s.x0 - sx * u, pz - s.z0 - sz * u); };
  const d0 = gap(x, z), d1 = gap(x + dx, z + dz); if (d1 >= pad || d1 >= d0 - 1e-6) return 2; return d0 <= pad ? 0 : (d0 - pad) / (d0 - d1);
}
function slab(x: number, z: number, dx: number, dz: number, cx: number, cz: number, hw: number, hd: number) {
  let t0 = 0, t1 = 1; for (const [o, d, c, h] of [[x, dx, cx, hw], [z, dz, cz, hd]]) { if (Math.abs(d) < 1e-9) { if (Math.abs(o - c) >= h) return 2; continue; } const a = (c - h - o) / d, b = (c + h - o) / d; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); if (t0 > t1) return 2; } return t0;
}
/** A point on the curve between two trail points, and its heading. */
export function between(p: Pt, q: Pt, u: number): Pt {
  const L = q[3] - p[3], u2 = u * u, u3 = u2 * u, h1 = 2 * u3 - 3 * u2 + 1, h2 = u3 - 2 * u2 + u, h3 = -2 * u3 + 3 * u2, h4 = u3 - u2, s0 = Math.sin(p[2]) * L, c0 = Math.cos(p[2]) * L, s1 = Math.sin(q[2]) * L, c1 = Math.cos(q[2]) * L;
  return [h1 * p[0] + h2 * s0 + h3 * q[0] + h4 * s1, h1 * p[1] + h2 * c0 + h3 * q[1] + h4 * c1, p[2] + (q[2] - p[2]) * u, p[3] + L * u];
}
