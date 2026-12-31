/**
 * Trails and everything else a bike can hit. A trail is a smooth curve through points that each know their
 * heading and their distance from the start. The server lays the points, clients draw the same curve through
 * them, and collisions are tested against it. A coarse grid keeps every test cheap however long the match runs.
 */
import { GIRTH } from "./config.ts";
import type { Arena } from "./arenas.ts";

/** x, z, heading, meters from the start of the trail */
export type Pt = [x: number, z: number, yaw: number, along: number];
export type Seg = { /** the trail it belongs to */ id: number; owner: number; x0: number; z0: number; x1: number; z1: number; a0: number; a1: number };
/** One life of one rider. gone: how much of it, from its start, is no longer standing. */
export type Trail = { id: number; owner: number; pts: Pt[]; /** from the last laid point up to the bike */ tail: Pt[]; cuts: [number, number][]; gone: number };
export type Cause = "own" | "wall" | "edge" | "pillar" | "left";
export type Hit = { d: number; by: number; /** which trail */ trail: number; cause: Cause; /** where along the wall */ a: number; /** how squarely it was hit, 0 to 1 */ square: number; x: number; z: number };
/** The closest wall running alongside. off: how far the heading points into it (positive) or away. side: 1 when it is on the left. */
export type Near = { owner: number; d: number; off: number; side: 1 | -1; glass: boolean };

const CELL = 8;
export const wrap = (a: number) => { a %= Math.PI * 2; return a > Math.PI ? a - Math.PI * 2 : a < -Math.PI ? a + Math.PI * 2 : a; };

export class Field {
  half: number; trails = new Map<number, Trail>(); /** riders who pass through each other's glass: owner to side */ friends: Map<number, number> | null = null;
  private n: number; private o: number; private grid: Seg[][]; private near: Seg[] = [];
  constructor(public arena: Arena) { this.half = arena.half; this.o = arena.half + CELL; this.n = Math.ceil((this.o * 2) / CELL); this.grid = Array.from({ length: this.n * this.n }, () => []); }

  /* ---------- laying glass ---------- */

  start(id: number, owner: number, p: Pt): Trail { const t: Trail = { id, owner, pts: [p], tail: [p], cuts: [], gone: 0 }; this.trails.set(id, t); return t; }
  lay(t: Trail, p: Pt) {
    const q = t.pts[t.pts.length - 1], s: Seg = { id: t.id, owner: t.owner, x0: q[0], z0: q[1], x1: p[0], z1: p[1], a0: q[3], a1: p[3] }; t.pts.push(p);
    const [i0, i1, j0, j1] = this.box(Math.min(s.x0, s.x1), Math.max(s.x0, s.x1), Math.min(s.z0, s.z1), Math.max(s.z0, s.z1));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.grid[j * this.n + i].push(s);
  }
  private sweepOut(gone: (s: Seg) => boolean) { for (let i = 0; i < this.grid.length; i++) if (this.grid[i].some(gone)) this.grid[i] = this.grid[i].filter((s) => !gone(s)); }
  drop(id: number) { if (this.trails.delete(id)) this.sweepOut((s) => s.id === id); }
  /** All the glass one rider ever laid. */
  dropAll(owner: number) { for (const t of [...this.trails.values()]) if (t.owner === owner) this.drop(t.id); }
  length(t: Trail) { return Math.max(t.pts[t.pts.length - 1][3], t.tail.length ? t.tail[t.tail.length - 1][3] : 0); }
  /** Lets the oldest glass of a rider melt until no more than `most` meters stand. live is the trail still being laid. */
  trim(owner: number, live: number, most: number) {
    const mine = [...this.trails.values()].filter((t) => t.owner === owner); let extra = mine.reduce((n, t) => n + this.length(t) - t.gone, 0) - most; if (extra <= 0) return;
    for (const t of mine.sort((a, b) => a.id - b.id)) { const have = this.length(t) - t.gone, cut = Math.min(have, extra); if (cut <= 0) continue; this.melt(t, t.gone + cut); extra -= cut; if (t.id !== live && t.gone >= this.length(t) - 0.5) this.drop(t.id); if (extra <= 0) return; }
  }
  /** Glass up to here is gone. The grid is only cleaned now and then, because open() already ignores it. */
  melt(t: Trail, to: number) { if (to <= t.gone) return; const before = Math.floor(t.gone / 40); t.gone = to; if (Math.floor(to / 40) !== before) this.sweepOut((s) => s.id === t.id && s.a1 <= to); }
  private cell(v: number) { return Math.max(0, Math.min(this.n - 1, Math.floor((v + this.o) / CELL))); }
  private box(x0: number, x1: number, z0: number, z1: number) { return [this.cell(x0), this.cell(x1), this.cell(z0), this.cell(z1)] as const; }
  /** Every standing stretch, laid or live. */
  *all(): Generator<Seg> { for (const t of this.trails.values()) { for (let i = 1; i < t.pts.length; i++) if (t.pts[i][3] > t.gone) yield seg(t, t.pts[i - 1], t.pts[i]); let q = t.pts[t.pts.length - 1]; for (const p of t.tail) { if (p[3] > t.gone) yield seg(t, q, p); q = p; } } }

  /* ---------- hitting things ---------- */

  /** First thing touched between two points. id and along are the trail the rider is laying: the last few meters of it can't be hit. ghost: glass doesn't count. */
  sweep(id: number, along: number, x0: number, z0: number, x1: number, z1: number, pad = GIRTH, owner = this.trails.get(id)?.owner ?? -1, ghost = false): Hit | null {
    const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz); if (len < 1e-9) return null;
    const X0 = Math.min(x0, x1) - pad, X1 = Math.max(x0, x1) + pad, Z0 = Math.min(z0, z1) - pad, Z1 = Math.max(z0, z1) + pad;
    let best = 2, by = -1, trail = -1, cause: Cause = "wall", at = 0, square = 1;
    if (!ghost) {
      // This runs a few thousand times a second on a very small server, so it keeps to plain loops.
      const i0 = this.cell(X0), i1 = this.cell(X1), j0 = this.cell(Z0), j1 = this.cell(Z1), W = this.near; W.length = 0;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const g = this.grid[j * this.n + i]; for (let k = 0; k < g.length; k++) { const s = g[k]; if (apart(s.x0, s.x1, X0, X1) || apart(s.z0, s.z1, Z0, Z1)) continue; W.push(s); } }
      for (const t of this.trails.values()) { let q = t.pts[t.pts.length - 1]; for (let k = 0; k < t.tail.length; k++) { const p = t.tail[k]; if (p[3] - q[3] > 1e-6 && !apart(q[0], p[0], X0, X1) && !apart(q[1], p[1], Z0, Z1)) W.push(seg(t, q, p)); q = p; } }
      for (let k = 0; k < W.length; k++) {
        const s = W[k]; if ((s.id === id && s.a1 > along - 3) || (this.friends && this.pals(owner, s.owner))) continue;
        const f = touch(x0, z0, dx, dz, s, pad); if (f >= best) continue;
        const a = s.a0 + (s.a1 - s.a0) * TOUCH.u; if (this.open(s.id, a)) continue;
        const sx = s.x1 - s.x0, sz = s.z1 - s.z0, sl = Math.hypot(sx, sz) || 1; best = f; by = s.owner; trail = s.id; cause = s.owner === owner ? "own" : "wall"; at = a; square = Math.abs(dx * sz - dz * sx) / (len * sl);
      }
    }
    const e0 = this.edge(x0, z0) - pad, e1 = this.edge(x1, z1) - pad;
    if (e1 <= 0) { const f = e0 <= 0 ? 0 : e0 / (e0 - e1); if (f < best) { best = f; by = -1; cause = "edge"; } }
    for (const b of this.arena.blocks) { const f = slab(x0, z0, dx, dz, b.x, b.z, b.w / 2 + pad, b.d / 2 + pad); if (f < best) { best = f; by = -1; cause = "pillar"; } }
    return best > 1 ? null : { d: best * len, by, trail, cause, a: at, square, x: x0 + dx * best, z: z0 + dz * best };
  }
  private pals(a: number, b: number) { return a !== b && !!this.friends && this.friends.get(a) !== undefined && this.friends.get(a) === this.friends.get(b); }
  private open(id: number, a: number) { const t = this.trails.get(id); if (!t || a <= t.gone) return true; const c = t.cuts; if (c.length) for (const [lo, hi] of c) if (a > lo && a < hi) return true; return false; }
  /** Meters to the rim, negative outside. The arena is a square with its corners cut off. */
  edge(x: number, z: number) { const H = this.half, X = Math.abs(x), Z = Math.abs(z); return Math.min(H - X, H - Z, (H * this.arena.cut - X - Z) * Math.SQRT1_2); }
  /** How far it is to the next thing in a direction. */
  look(id: number, along: number, x: number, z: number, yaw: number, far = 160, pad = GIRTH, ghost = false) {
    const owner = this.trails.get(id)?.owner ?? -1;
    const s = Math.sin(yaw), c = Math.cos(yaw), step = 12; for (let d = 0; d < far; d += step) { const h = this.sweep(id, along, x + s * d, z + c * d, x + s * (d + step), z + c * (d + step), pad, owner, ghost); if (h) return Math.min(far, d + h.d); } return far;
  }

  /** Meters to the closest glass in any direction, up to range. */
  gap(x: number, z: number, range: number) {
    let best = range; const test = (s: Seg) => { const sx = s.x1 - s.x0, sz = s.z1 - s.z0, l2 = sx * sx + sz * sz, u = l2 > 1e-9 ? Math.max(0, Math.min(1, ((x - s.x0) * sx + (z - s.z0) * sz) / l2)) : 0, d = Math.hypot(s.x0 + sx * u - x, s.z0 + sz * u - z); if (d < best && !this.open(s.id, s.a0 + (s.a1 - s.a0) * u)) best = d; };
    const [i0, i1, j0, j1] = this.box(x - range, x + range, z - range, z + range); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (const s of this.grid[j * this.n + i]) test(s);
    for (const t of this.trails.values()) { let q = t.pts[t.pts.length - 1]; for (const p of t.tail) { test(seg(t, q, p)); q = p; } } return best;
  }
  /** The nearest wall that runs beside a rider, within range. */
  nearest(id: number, along: number, x: number, z: number, yaw: number, range: number): Near | null {
    let best = range, off = 0, side: 1 | -1 = 1, glass = false, any = false, whose = -1; const me = this.trails.get(id)?.owner ?? -1, hs = Math.sin(yaw), hc = Math.cos(yaw);
    const wall = (px: number, pz: number, tx: number, tz: number, d: number, g: boolean, owner = -1) => { // (px, pz) points from the rider to the wall, (tx, tz) along it
      const cos = tx * hs + tz * hc; if (Math.abs(cos) < 0.86) return; best = d; any = true; glass = g; whose = owner; side = px * hc - pz * hs >= 0 ? 1 : -1; const into = d > 1e-6 ? (px * hs + pz * hc) / d : 0; off = Math.asin(Math.max(-1, Math.min(1, into)));
    };
    const test = (s: Seg) => {
      if ((s.id === id && s.a1 > along - 18) || this.pals(me, s.owner)) return; const sx = s.x1 - s.x0, sz = s.z1 - s.z0, l2 = sx * sx + sz * sz; if (l2 < 1e-9) return;
      const u = ((x - s.x0) * sx + (z - s.z0) * sz) / l2; if (u < -0.02 || u > 1.02) return; const px = s.x0 + sx * u - x, pz = s.z0 + sz * u - z, d = Math.hypot(px, pz); if (d >= best || this.open(s.id, s.a0 + (s.a1 - s.a0) * u)) return; const l = Math.sqrt(l2); wall(px, pz, sx / l, sz / l, d, true, s.owner);
    };
    const [i0, i1, j0, j1] = this.box(x - range, x + range, z - range, z + range);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (const s of this.grid[j * this.n + i]) test(s);
    for (const t of this.trails.values()) { let q = t.pts[t.pts.length - 1]; for (const p of t.tail) { test(seg(t, q, p)); q = p; } }
    if (!any) { // the rim: it gives no heat, but the bike still lines up with it
      const H = this.half, X = Math.abs(x), Z = Math.abs(z), sx = Math.sign(x), sz = Math.sign(z), a = H - X, b = H - Z, c = (H * this.arena.cut - X - Z) * Math.SQRT1_2, d = Math.min(a, b, c);
      if (d > 0 && d < range) { if (d === a) wall(sx * d, 0, 0, 1, d, false); else if (d === b) wall(0, sz * d, 1, 0, d, false); else wall(sx * d * Math.SQRT1_2, sz * d * Math.SQRT1_2, sz * Math.SQRT1_2, -sx * Math.SQRT1_2, d, false); }
    }
    return any ? { owner: whose, d: best, off, side, glass } : null;
  }
}
export const seg = (t: { id: number; owner: number }, p: Pt, q: Pt): Seg => ({ id: t.id, owner: t.owner, x0: p[0], z0: p[1], x1: q[0], z1: q[1], a0: p[3], a1: q[3] });

/** Filled in by touch(): where on the wall's stretch the contact was. */
const TOUCH = { u: 0 };
/** When (0 to 1) a moving point crosses a stretch of wall, or comes within pad of it while closing in. 2 means never. */
function touch(x: number, z: number, dx: number, dz: number, s: Seg, pad: number) {
  const sx = s.x1 - s.x0, sz = s.z1 - s.z0, qx = s.x0 - x, qz = s.z0 - z, den = dx * sz - dz * sx;
  if (Math.abs(den) > 1e-9) { const f = (qx * sz - qz * sx) / den, u = (qx * dz - qz * dx) / den; if (f >= 0 && f <= 1 && u >= 0 && u <= 1) { TOUCH.u = u; return f; } }
  const l2 = sx * sx + sz * sz, d0 = off(x, z, s, sx, sz, l2), d1 = off(x + dx, z + dz, s, sx, sz, l2); if (d1 >= pad || d1 >= d0 - 1e-6) return 2; return d0 <= pad ? 0 : (d0 - pad) / (d0 - d1);
}
/** Meters from a point to a stretch of wall. */
function off(px: number, pz: number, s: Seg, sx: number, sz: number, l2: number) { const u = l2 > 1e-12 ? Math.max(0, Math.min(1, ((px - s.x0) * sx + (pz - s.z0) * sz) / l2)) : 0; TOUCH.u = u; return Math.hypot(px - s.x0 - sx * u, pz - s.z0 - sz * u); }
/** Two spans on a line that don't touch. */
function apart(a: number, b: number, lo: number, hi: number) { return (a < lo && b < lo) || (a > hi && b > hi); }
function slab(x: number, z: number, dx: number, dz: number, cx: number, cz: number, hw: number, hd: number) {
  let t0 = 0, t1 = 1;
  if (Math.abs(dx) < 1e-9) { if (Math.abs(x - cx) >= hw) return 2; } else { const a = (cx - hw - x) / dx, b = (cx + hw - x) / dx; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); if (t0 > t1) return 2; }
  if (Math.abs(dz) < 1e-9) { if (Math.abs(z - cz) >= hd) return 2; } else { const a = (cz - hd - z) / dz, b = (cz + hd - z) / dz; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); if (t0 > t1) return 2; }
  return t0;
}
/** A point on the curve between two trail points, and its heading. */
export function between(p: Pt, q: Pt, u: number): Pt {
  const L = q[3] - p[3], u2 = u * u, u3 = u2 * u, h1 = 2 * u3 - 3 * u2 + 1, h2 = u3 - 2 * u2 + u, h3 = -2 * u3 + 3 * u2, h4 = u3 - u2, s0 = Math.sin(p[2]) * L, c0 = Math.cos(p[2]) * L, s1 = Math.sin(q[2]) * L, c1 = Math.cos(q[2]) * L;
  return [h1 * p[0] + h2 * s0 + h3 * q[0] + h4 * s1, h1 * p[1] + h2 * c0 + h3 * q[1] + h4 * c1, p[2] + (q[2] - p[2]) * u, p[3] + L * u];
}
