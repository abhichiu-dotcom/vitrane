/**
 * The rules of the game. This one file runs on the server for online matches and in the
 * browser for practice, so both play exactly the same. Nothing here knows about graphics,
 * sockets or players' accounts.
 */
import { ACCEL, BREAK_HALF_GAP, BREAK_TIME, CRASH_GRACE, DECEL, DIRS, DRAFT_RANGE, DT, HEAT, SHRINK, SPEED, TICK, TURN_GAP, TURN_REWIND, turned, type Dir } from "./config.ts";
import type { Arena } from "./arenas.ts";

export type Cause = "own" | "wall" | "edge" | "pillar" | "left";
export type Seg = { id: number; owner: number; part: number; x1: number; z1: number; x2: number; z2: number };

export type Rider = {
  id: number; team: number; bot: boolean;
  x: number; z: number; dir: Dir; speed: number; heat: number;
  alive: boolean; outAt: number; kills: number; people: number; place: number;
  boost: boolean; slow: boolean; drafting: number; breakUntil: number;
  turns: number; lastTurn: number; queue: { side: -1 | 1; at: number | null; by: number }[];
  /** the wall being poured right now, and the one before it */
  live: Seg; prev: Seg | null;
  /** hit something, but a turn that was already on its way can still save them */
  crash: { until: number; by: number; cause: Cause; x: number; z: number; far: number } | null;
};

/** Things clients must hear about, in order. */
export type Ev =
  | ["t", id: number, x: number, z: number, dir: Dir, turns: number]
  | ["c", owner: number, part: number, lo: number, hi: number, by: number]
  | ["o", id: number, by: number, cause: Cause, x: number, z: number]
  | ["b", id: number];

export type Spawn = { x: number; z: number; dir: Dir };

const EPS = 0.12;

export class Sim {
  tick = 0;
  half: number;
  riders: Rider[] = [];
  segs: Seg[] = [];
  events: Ev[] = [];
  private nextSeg = 1;

  constructor(public arena: Arena, entrants: { id: number; team: number; bot: boolean }[], public teams = false) {
    this.half = arena.half;
    const spots = spawns(arena, entrants.length);
    entrants.forEach((e, i) => {
      const s = spots[i];
      const live = this.seg(e.id, 0, s.x, s.z);
      this.riders.push({ ...e, ...s, speed: SPEED.cruise, heat: HEAT.start, alive: true, outAt: 0, kills: 0, people: 0, place: 0, boost: false, slow: false, drafting: 0, breakUntil: 0, turns: 0, lastTurn: -9, queue: [], live, prev: null, crash: null });
    });
  }

  get time() { return this.tick * DT; }
  get alive() { return this.riders.filter((r) => r.alive); }
  rider(id: number) { return this.riders.find((r) => r.id === id); }

  private seg(owner: number, part: number, x: number, z: number): Seg {
    const s = { id: this.nextSeg++, owner, part, x1: x, z1: z, x2: x, z2: z };
    this.segs.push(s);
    return s;
  }

  /* ---------- what riders can ask for ---------- */

  /** `at` is where the rider says they turned, along the line they are on. It is checked, never trusted. */
  turn(id: number, side: -1 | 1, at: number | null = null) {
    const r = this.rider(id);
    if (!r?.alive || r.queue.length >= 3) return;
    r.queue.push({ side, at: at !== null && Number.isFinite(at) ? at : null, by: this.time + TURN_REWIND });
  }
  hold(id: number, boost: boolean, slow: boolean) { const r = this.rider(id); if (r) { r.boost = boost; r.slow = slow; } }
  breaker(id: number) {
    const r = this.rider(id);
    if (!r?.alive || r.heat < HEAT.breakCost || this.time < r.breakUntil) return false;
    r.heat -= HEAT.breakCost; r.breakUntil = this.time + BREAK_TIME;
    this.events.push(["b", id]);
    return true;
  }

  /* ---------- one step of time ---------- */

  step() {
    this.tick++;
    const t = this.time;
    if (t > SHRINK.start) this.half = Math.max(SHRINK.min, this.half - SHRINK.rate * DT);

    const from = new Map<number, [number, number]>();
    for (const r of this.riders) {
      if (!r.alive) continue;
      this.turnIfDue(r);
      from.set(r.id, [r.x, r.z]);
      this.drive(r);
      const [dx, dz] = DIRS[r.dir];
      const go = r.speed * DT;
      if (r.crash) { r.crash.far += go; continue; } // held at the wall for a moment
      r.x += dx * go; r.z += dz * go;
      r.live.x2 = r.x; r.live.z2 = r.z;
    }

    const lost: { r: Rider; by: number; cause: Cause }[] = [];
    for (const r of this.riders) {
      if (!r.alive) continue;
      if (r.crash) { if (t >= r.crash.until) lost.push({ r, by: r.crash.by, cause: r.crash.cause }); continue; }
      const [fx, fz] = from.get(r.id)!;
      const hit = this.sweep(r, fx, fz, r.x, r.z);
      if (!hit) continue;
      if (hit.seg && t < r.breakUntil) { this.punch(r, hit.seg); continue; }
      r.x = hit.x; r.z = hit.z; r.live.x2 = r.x; r.live.z2 = r.z;
      r.crash = { until: r.bot ? t : t + CRASH_GRACE, by: hit.by, cause: hit.cause, x: hit.x, z: hit.z, far: 0 };
      if (r.bot) lost.push({ r, by: hit.by, cause: hit.cause });
    }
    if (lost.length) this.out(lost);
  }

  private drive(r: Rider) {
    const boosting = r.boost && r.heat > 0;
    const near = this.nearest(r);
    r.drafting = near < DRAFT_RANGE ? 1 - near / DRAFT_RANGE : 0;
    r.heat = clamp(r.heat + (HEAT.idle + HEAT.draft * r.drafting - (boosting ? HEAT.boost : 0)) * DT, 0, HEAT.max);
    const want = (boosting ? SPEED.boost : r.slow ? SPEED.slow : SPEED.cruise) + SPEED.draft * r.drafting;
    const rate = (want > r.speed ? ACCEL : DECEL) * DT;
    r.speed += clamp(want - r.speed, -rate, rate);
  }

  /** Distance to the closest glass running alongside. The wall you just turned off doesn't count. */
  private nearest(r: Rider) {
    const vertical = r.dir % 2 === 0, across = vertical ? r.x : r.z, along = vertical ? r.z : r.x;
    let best = Infinity;
    for (const s of this.segs) {
      if (s === r.live || s === r.prev) continue;
      const sv = s.x1 === s.x2 && s.z1 !== s.z2;
      if (sv !== vertical) continue;
      const line = sv ? s.x1 : s.z1, a = sv ? s.z1 : s.x1, b = sv ? s.z2 : s.x2;
      if (along < Math.min(a, b) || along > Math.max(a, b)) continue;
      const d = Math.abs(line - across);
      if (d < best) best = d;
    }
    return best;
  }

  private turnIfDue(r: Rider) {
    const q = r.queue[0];
    if (!q) return;
    const [dx, dz] = DIRS[r.dir], t = this.time;
    if (!r.crash && t - r.lastTurn < TURN_GAP) return;
    const here = dx ? r.x * dx : r.z * dz;
    let back = 0;
    if (q.at !== null) {
      const want = q.at * (dx || dz);
      if (want > here + 0.05 && !r.crash && t < q.by) return; // not there yet: wait until the bike arrives
      const start = dx ? r.live.x1 * dx : r.live.z1 * dz;
      back = clamp(here - want, 0, Math.min(r.speed * TURN_REWIND, Math.max(0, here - start - 0.6)));
    }
    r.queue.shift();
    if (r.crash) {
      // The turn has to have happened before the wall, or it's too late.
      if (back < 0.25) return;
      back = Math.min(back, r.speed * TURN_REWIND);
    }
    const cx = r.x - dx * back, cz = r.z - dz * back;
    const carried = back + (r.crash?.far ?? 0);
    r.crash = null;
    r.live.x2 = cx; r.live.z2 = cz;
    r.dir = turned(r.dir, q.side);
    r.turns++; r.lastTurn = t;
    r.prev = r.live;
    r.live = this.seg(r.id, r.turns, cx, cz);
    r.x = cx; r.z = cz;
    this.events.push(["t", r.id, round(cx), round(cz), r.dir, r.turns]);
    if (carried > 0.01) { // cover the ground they would have covered, checking for walls on the way
      const [nx, nz] = DIRS[r.dir], tx = cx + nx * carried, tz = cz + nz * carried;
      const hit = this.sweep(r, cx, cz, tx, tz);
      r.x = hit ? hit.x : tx; r.z = hit ? hit.z : tz;
      r.live.x2 = r.x; r.live.z2 = r.z;
      if (hit) r.crash = { until: t + CRASH_GRACE, by: hit.by, cause: hit.cause, x: hit.x, z: hit.z, far: 0 };
    }
  }

  /** First thing hit between two points on a straight line. */
  sweep(r: Rider, x0: number, z0: number, x1: number, z1: number) {
    const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const p0 = alongX ? x0 : z0, p1 = alongX ? x1 : z1, side = alongX ? z0 : x0;
    const sign = p1 >= p0 ? 1 : -1, len = Math.abs(p1 - p0);
    let best = Infinity, by = -1, cause: Cause = "wall", seg: Seg | null = null;

    for (const s of this.segs) {
      if (s === r.live || s === r.prev) continue;
      const v = s.x1 === s.x2; // runs along z
      let d: number;
      if (v === alongX) {
        const line = v ? s.x1 : s.z1, a = v ? s.z1 : s.x1, b = v ? s.z2 : s.x2;
        if (side < Math.min(a, b) - EPS || side > Math.max(a, b) + EPS) continue;
        d = (line - p0) * sign;
      } else { // head-on along the same line
        const line = v ? s.x1 : s.z1;
        if (Math.abs(line - side) > EPS) continue;
        const a = v ? s.z1 : s.x1, b = v ? s.z2 : s.x2;
        d = Math.min((a - p0) * sign, (b - p0) * sign);
        if (Math.max((a - p0) * sign, (b - p0) * sign) < 0) continue;
        d = Math.max(d, 0.0001);
      }
      if (d > 0 && d <= len && d < best) { best = d; by = s.owner; cause = s.owner === r.id ? "own" : "wall"; seg = s; }
    }
    const e = this.toEdge(x0, z0, alongX ? sign : 0, alongX ? 0 : sign);
    if (e <= len && e < best) { best = e; by = -1; cause = "edge"; seg = null; }
    const b = this.toBlock(x0, z0, alongX ? sign : 0, alongX ? 0 : sign);
    if (b <= len && b < best) { best = b; by = -1; cause = "pillar"; seg = null; }
    if (best === Infinity) return null;
    return { d: best, by, cause, seg, x: alongX ? x0 + sign * best : x0, z: alongX ? z0 : z0 + sign * best };
  }

  toEdge(x: number, z: number, dx: number, dz: number) {
    const H = this.half, k = H * this.arena.cut;
    const straight = dx ? H - x * dx : H - z * dz;
    // the four cut corners: |x| + |z| = k
    const along = dx ? x * dx : z * dz, other = Math.abs(dx ? z : x);
    return Math.max(0, Math.min(straight, k - other - along));
  }
  private toBlock(x: number, z: number, dx: number, dz: number) {
    let best = Infinity;
    for (const b of this.arena.blocks) {
      const hw = b.w / 2, hd = b.d / 2;
      if (dx ? Math.abs(z - b.z) > hd : Math.abs(x - b.x) > hw) continue;
      const d = dx ? (b.x - x) * dx - hw : (b.z - z) * dz - hd;
      if (d >= 0 && d < best) best = d;
    }
    return best;
  }
  /** How far it is to the next thing in a direction. Used by the AI. */
  look(r: Rider, x: number, z: number, dir: Dir, far = 400) {
    const [dx, dz] = DIRS[dir];
    return this.sweep(r, x, z, x + dx * far, z + dz * far)?.d ?? far;
  }

  /** Breaking through: cut a hole in the wall and lose a little speed. */
  private punch(r: Rider, s: Seg) {
    const v = s.x1 === s.x2, c = v ? r.z : r.x;
    const a = v ? s.z1 : s.x1, b = v ? s.z2 : s.x2, up = b >= a;
    const lo = c - BREAK_HALF_GAP, hi = c + BREAK_HALF_GAP;
    const owner = this.riders.find((q) => q.live === s);
    const min = Math.min(a, b), max = Math.max(a, b);
    this.events.push(["c", s.owner, s.part, round(lo), round(hi), r.id]);
    const make = (p: number, q: number): Seg => ({ ...s, id: this.nextSeg++, ...(v ? { z1: p, z2: q } : { x1: p, x2: q }) });
    const pieces: Seg[] = [];
    if (up) { if (lo > min) pieces.push(make(min, lo)); if (hi < max) pieces.push(make(hi, max)); }
    else { if (hi < max) pieces.push(make(max, hi)); if (lo > min) pieces.push(make(lo, min)); }
    this.segs.splice(this.segs.indexOf(s), 1, ...pieces);
    if (owner) { // someone is still pouring this wall: keep their end alive
      let end = pieces.at(-1);
      const reaches = end && (v ? end.z2 : end.x2) === b;
      if (!reaches) { end = make(b, b); this.segs.push(end); }
      owner.live = end!;
    }
    for (const q of this.riders) if (q.prev === s) q.prev = pieces.at(-1) ?? null;
    r.breakUntil = 0; r.speed *= 0.82;
  }

  private out(lost: { r: Rider; by: number; cause: Cause }[]) {
    const place = this.alive.length - lost.length + 1;
    for (const { r, by, cause } of lost) {
      if (!r.alive) continue;
      r.alive = false; r.outAt = this.time; r.place = place; r.crash = null;
      const k = by >= 0 && by !== r.id ? this.rider(by) : null;
      if (k && !(this.teams && k.team === r.team)) { k.kills++; if (!r.bot) k.people++; k.heat = Math.min(HEAT.max, k.heat + HEAT.kill); }
      this.events.push(["o", r.id, by, cause, round(r.x), round(r.z)]);
    }
    // Their glass falls with them, which opens the arena up again.
    const gone = new Set(lost.map((l) => l.r.id));
    this.segs = this.segs.filter((s) => !gone.has(s.owner));
  }
  remove(id: number) { const r = this.rider(id); if (r?.alive) this.out([{ r, by: -1, cause: "left" }]); }

  /** Null while the match goes on. Otherwise the winning rider or team, or -1 for a draw. */
  winner(): number | null {
    const a = this.alive;
    if (this.teams) {
      const left = new Set(a.map((r) => r.team));
      return left.size > 1 ? null : left.size === 1 ? a[0].team : -1;
    }
    return a.length > 1 ? null : a.length === 1 ? a[0].id : -1;
  }
}

export function spawns(arena: Arena, n: number): Spawn[] {
  const r = arena.half * 0.8, out: Spawn[] = [];
  // Eight lanes, none of them shared, that cross at different moments: nobody starts on a collision course.
  const lanes: [side: Dir, off: number][] = [[0, -30], [2, 30], [1, 14], [3, -14], [0, 46], [2, -46], [1, -54], [3, 54]];
  for (let i = 0; i < n; i++) {
    const [side, off] = lanes[i % 8], [dx, dz] = DIRS[side];
    out.push({ x: dx ? -dx * r : off, z: dz ? -dz * r : off, dir: side });
  }
  return out;
}

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const round = (v: number) => Math.round(v * 1000) / 1000;
export { TICK };
