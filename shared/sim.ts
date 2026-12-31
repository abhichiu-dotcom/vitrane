/**
 * The rules of the game. This one file runs on the server for online matches and in the
 * browser for practice, so both play exactly the same. Nothing here knows about graphics,
 * sockets or players' accounts.
 *
 * drive() is the motorcycle. The server, the player's own prediction and the guess about where
 * everyone else is right now all call it, so they can't disagree about how a bike turns.
 */
import { ACCEL, BREAK_HALF_GAP, BREAK_TIME, DECEL, DRAFT_RANGE, DT, GUIDE, HEAT, LAY, MAX_AHEAD, SHRINK, SPEED, STEER, turnRate } from "./config.ts";
import type { Arena } from "./arenas.ts";
import { Field, type Cause, type Near, type Pt, type Trail } from "./trail.ts";
export type { Cause } from "./trail.ts";

/** Heading 0 looks along +z and grows to the left. w is how fast it changes. bar is where the handlebar is. */
export type Body = { x: number; z: number; yaw: number; w: number; bar: number; speed: number; heat: number; along: number };
/** steer: -1 is full left, 1 is full right */
export type Ctl = { steer: number; boost: boolean; slow: boolean };

const follow = (rate: number) => 1 - Math.exp(-rate * DT);
const BAR = follow(1 / STEER.bar), BUILD = follow(STEER.build), SETTLE = follow(STEER.settle);

/** One tick of riding. Moves the body along the arc it is actually turning. Returns how strongly it is drafting. */
export function drive(b: Body, c: Ctl, near: Near | null): number {
  const boosting = c.boost && b.heat > 0, draft = near?.glass && near.d < DRAFT_RANGE ? 1 - near.d / DRAFT_RANGE : 0;
  b.heat = clamp(b.heat + (HEAT.idle + HEAT.draft * draft - (boosting ? HEAT.boost : 0)) * DT, 0, HEAT.max);
  const top = turnRate(b.speed), load = Math.min(1, Math.abs(b.w) / top);
  const want = ((boosting ? SPEED.boost : c.slow ? SPEED.slow : SPEED.cruise) + SPEED.draft * draft) * (1 - STEER.scrub * load * load);
  // thrust eases off as it nears the speed it wants, so changes of pace have a beginning and an end
  const gap = want - b.speed, rate = (gap > 0 ? ACCEL : DECEL) * Math.min(1, 0.18 + Math.abs(gap) / 9) * DT; b.speed += clamp(gap, -rate, rate);

  b.bar += (clamp(c.steer, -1, 1) - b.bar) * BAR;
  let ask = -b.bar * top;
  if (near && Math.abs(c.steer) < 0.02 && near.d < GUIDE.range && near.off > 0 && near.off < GUIDE.angle) ask += -near.side * Math.min(GUIDE.most, near.off * GUIDE.pull * (1.25 - near.d / GUIDE.range));
  b.w += (ask - b.w) * (Math.abs(ask) < Math.abs(b.w) && ask * b.w >= 0 ? SETTLE : BUILD);
  if (Math.abs(b.w) < 1e-4 && ask === 0) b.w = 0;
  const go = b.speed * DT, mid = b.yaw + b.w * DT * 0.5; b.yaw += b.w * DT; b.x += Math.sin(mid) * go; b.z += Math.cos(mid) * go; b.along += go;
  return draft;
}

/** Whether the trail needs a new point here: the heading has moved on, it's been a while, or the bend is changing. */
export function due(b: Body, p: Pt) { const turn = b.yaw - p[2], far = b.along - p[3]; return Math.abs(turn) > LAY.turn || far > LAY.far || Math.abs((b.w / b.speed) * far - turn) * far > LAY.drift; }

export type Rider = Body & Ctl & {
  id: number; team: number; bot: boolean; alive: boolean; outAt: number; kills: number; people: number; place: number;
  drafting: number; breakUntil: number; trail: Trail;
  /** controls that were sent for a tick the server hasn't reached yet */ queue: ({ k: number } & Ctl)[];
};
/** Things clients must hear about, in order. p: a new trail point. c: a hole in a wall. o: someone is out. b: someone's nose is hot. */
export type Ev =
  | ["p", id: number, x: number, z: number, yaw: number, along: number]
  | ["c", owner: number, lo: number, hi: number, by: number, x: number, z: number]
  | ["o", id: number, by: number, cause: Cause, x: number, z: number]
  | ["b", id: number];
export type Spawn = { x: number; z: number; yaw: number };

export class Sim {
  tick = 0; /** Decided: whoever is left can't lose any more. */ over = false; riders: Rider[] = []; events: Ev[] = []; field: Field;

  constructor(public arena: Arena, entrants: { id: number; team: number; bot: boolean }[], public teams = false) {
    this.field = new Field(arena); const spots = spawns(arena, entrants.length);
    entrants.forEach((e, i) => { const s = spots[i]; this.riders.push({ ...e, ...s, w: 0, bar: 0, along: 0, speed: SPEED.cruise, heat: HEAT.start, steer: 0, boost: false, slow: false, alive: true, outAt: 0, kills: 0, people: 0, place: 0, drafting: 0, breakUntil: 0, queue: [], trail: this.field.start(e.id, [s.x, s.z, s.yaw, 0]) }); });
  }
  get half() { return this.field.half; } set half(v: number) { this.field.half = v; }
  get time() { return this.tick * DT; }
  get alive() { return this.riders.filter((r) => r.alive); }
  rider(id: number) { return this.riders.find((r) => r.id === id); }

  /* ---------- what riders can ask for ---------- */

  /**
   * Controls for tick k. Players run slightly ahead of the server, so theirs normally arrive before that tick
   * does and take effect on exactly the tick they saw. Late ones count from now: nobody can rewrite the past.
   */
  input(id: number, steer: number, boost: boolean, slow: boolean, k = 0) {
    const r = this.rider(id); if (!r?.alive || !Number.isFinite(steer)) return; const c = { steer: clamp(steer, -1, 1), boost, slow };
    if (!(k > this.tick)) { r.queue.length = 0; Object.assign(r, c); return; }
    if (r.queue.length > 30) r.queue.shift(); const last = r.queue.at(-1)?.k ?? 0; r.queue.push({ k: Math.max(last, Math.min(k, this.tick + MAX_AHEAD)), ...c });
  }
  breaker(id: number) {
    const r = this.rider(id); if (!r?.alive || r.heat < HEAT.breakCost || this.time < r.breakUntil) return false;
    r.heat -= HEAT.breakCost; r.breakUntil = this.time + BREAK_TIME; this.events.push(["b", id]); return true;
  }

  /* ---------- one step of time ---------- */

  step() {
    this.tick++; const t = this.time; if (t > SHRINK.start) this.half = Math.max(SHRINK.min, this.half - SHRINK.rate * DT);
    const from: [Rider, number, number][] = [];
    for (const r of this.riders) {
      if (!r.alive) continue;
      while (r.queue.length && r.queue[0].k <= this.tick) { const { steer, boost, slow } = r.queue.shift()!; r.steer = steer; r.boost = boost; r.slow = slow; }
      from.push([r, r.x, r.z]); r.drafting = drive(r, r, this.field.nearest(r.id, r.along, r.x, r.z, r.yaw, DRAFT_RANGE));
    }
    for (const [r] of from) r.trail.tail = [[r.x, r.z, r.yaw, r.along]]; // everyone has moved before anyone is tested
    const lost: { r: Rider; by: number; cause: Cause }[] = [];
    for (const [r, x, z] of from) {
      const hit = this.field.sweep(r.id, r.along, x, z, r.x, r.z); if (!hit) continue;
      if (this.over) { if (hit.by >= 0) this.punch(r, hit.by, hit.a, hit.square); else { r.x = hit.x; r.z = hit.z; r.speed = 0.01; } continue; }
      if (hit.by >= 0 && t < r.breakUntil) { this.punch(r, hit.by, hit.a, hit.square); continue; }
      r.x = hit.x; r.z = hit.z; lost.push({ r, by: hit.by, cause: hit.cause });
    }
    if (lost.length) this.out(lost);
    for (const [r] of from) if (r.alive && due(r, r.trail.pts[r.trail.pts.length - 1])) this.lay(r);
  }
  private lay(r: Rider) { const p: Pt = [round(r.x), round(r.z), round(r.yaw, 1e4), round(r.along)]; this.field.lay(r.trail, p); this.events.push(["p", r.id, ...p]); }

  /** Breaking through: open the wall around that spot and lose a little speed. */
  private punch(r: Rider, owner: number, a: number, square: number) {
    const w = BREAK_HALF_GAP / Math.max(0.45, square), lo = round(a - w), hi = round(a + w); this.field.trails.get(owner)?.cuts.push([lo, hi]);
    this.events.push(["c", owner, lo, hi, r.id, round(r.x), round(r.z)]); r.breakUntil = 0; r.speed *= 0.82;
  }
  private out(lost: { r: Rider; by: number; cause: Cause }[]) {
    const place = this.alive.length - lost.length + 1;
    for (const { r, by, cause } of lost) {
      if (!r.alive) continue; r.alive = false; r.outAt = this.time; r.place = place; const k = by >= 0 && by !== r.id ? this.rider(by) : null;
      if (k && !(this.teams && k.team === r.team)) { k.kills++; if (!r.bot) k.people++; k.heat = Math.min(HEAT.max, k.heat + HEAT.kill); }
      this.events.push(["o", r.id, by, cause, round(r.x), round(r.z)]);
    }
    for (const l of lost) this.field.drop(l.r.id); // their glass falls with them, which opens the arena up again
  }
  remove(id: number) { const r = this.rider(id); if (r?.alive) this.out([{ r, by: -1, cause: "left" }]); }

  /** Null while the match goes on. Otherwise the winning rider or team, or -1 for a draw. */
  winner(): number | null {
    const a = this.alive; if (this.teams) { const left = new Set(a.map((r) => r.team)); return left.size > 1 ? null : left.size === 1 ? a[0].team : -1; }
    return a.length > 1 ? null : a.length === 1 ? a[0].id : -1;
  }
}

export function spawns(arena: Arena, n: number): Spawn[] {
  const r = arena.half * 0.8, dirs = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  // Eight lanes, none of them shared, that cross at different moments: nobody starts on a collision course.
  const lanes = [[0, -30], [2, 30], [1, 14], [3, -14], [0, 46], [2, -46], [1, -54], [3, 54]];
  return Array.from({ length: n }, (_, i) => { const [side, off] = lanes[i % 8], [dx, dz] = dirs[side]; return { x: dx ? -dx * r : off, z: dz ? -dz * r : off, yaw: side * Math.PI / 2 }; });
}
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const round = (v: number, k = 1e3) => Math.round(v * k) / k;
