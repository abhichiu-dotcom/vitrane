/**
 * The rules of the game. This one file runs on the server for online matches and in the
 * browser for practice, so both play exactly the same. Nothing here knows about graphics,
 * sockets or players' accounts.
 *
 * drive() is the motorcycle. The server, the player's own prediction and the guess about where
 * everyone else is right now all call it, so they can't disagree about how a bike turns.
 */
import { ACCEL, BREAK_HALF_GAP, BREAK_TIME, DECEL, DRAFT_RANGE, DT, GLASS, GUIDE, HEAT, LAY, MAX_AHEAD, RESPAWN, SAFE, SHRINK, SPEED, STEER, turnRate } from "./config.ts";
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
  id: number; team: number; bot: boolean; alive: boolean; outAt: number; place: number; left: boolean;
  drafting: number; breakUntil: number; trail: Trail;
  /** passes through glass, and lays none, until this tick */ safeUntil: number; /** tick they came back at */ bornAt: number; /** when to look for a place to come back */ backAt: number; /** first time that was tried */ triedAt: number;
  /** touched the controls in this life */ awake: boolean; /** who last crowded them, and when */ crowd: Map<number, number>;
  /** controls that were sent for a tick the server hasn't reached yet */ queue: ({ k: number } & Ctl)[];
};
/** One elimination, as the rules saw it. helped: riders whose glass was beside them just before. */
export type Out = { id: number; by: number; cause: Cause; bot: boolean; idle: boolean; byAlive: boolean; helped: number[] };
/**
 * Things clients must hear about, in order. p: a new trail point. c: a hole in a wall. o: someone is out. b: someone's nose is hot.
 * w: they come back at this tick. s: they are back, on a new trail. g: protection is over and their glass starts here.
 * j: a new rider. l: one has left for good.
 */
export type Ev =
  | ["p", id: number, x: number, z: number, yaw: number, along: number]
  | ["c", trail: number, lo: number, hi: number, by: number, x: number, z: number]
  | ["o", id: number, by: number, cause: Cause, x: number, z: number]
  | ["b", id: number]
  | ["w", id: number, tick: number]
  | ["s", id: number, trail: number, x: number, z: number, yaw: number]
  | ["g", id: number, from: number]
  | ["j", id: number, team: number]
  | ["l", id: number];
export type Entrant = { id: number; team: number; bot: boolean };
export type Spawn = { x: number; z: number; yaw: number };

const CHECK = 6, PROTECT = Math.round(RESPAWN.protect / DT), GRACE = Math.round(RESPAWN.grace / DT);
/** Protection can only end on certain ticks. The first one after k, worked out the same way on the server and on the player's screen. */
export const nextCheck = (k: number, born: number) => born + PROTECT + Math.max(0, Math.floor((k - born - PROTECT) / CHECK) + 1) * CHECK;
/** On such a tick: is a wall so close that ending it now would be unfair? */
export const heldOver = (k: number, born: number, f: Field, trail: number, b: Body) => k < born + PROTECT + GRACE && f.look(trail, b.along, b.x, b.z, b.yaw, 9) < 9;

export class Sim {
  tick = 0; /** Decided: whoever is left can't lose any more. */ over = false; /** the winners, who ride out the finish even if they were waiting to come back */ heroes = new Set<number>(); riders: Rider[] = []; /** eliminations nobody has scored yet */ outs: Out[] = []; events: Ev[] = []; field: Field;

  private trails = 1; readonly teams: boolean; readonly respawn: boolean; private shrink: boolean;
  constructor(public arena: Arena, entrants: Entrant[], rules: Partial<{ sides: number; respawn: boolean; shrink: boolean; friendly: boolean }> = {}) {
    this.teams = !!rules.sides; this.respawn = !!rules.respawn; this.shrink = rules.shrink ?? true; this.field = new Field(arena); if (this.teams && !rules.friendly) this.field.friends = new Map(entrants.map((e) => [e.id, e.team])); const spots = spawns(arena, entrants.length); entrants.forEach((e, i) => this.riders.push(this.make(e, spots[i])));
  }
  private make(e: Entrant, s: Spawn): Rider { return { ...e, ...s, w: 0, bar: 0, along: 0, speed: SPEED.cruise, heat: HEAT.start, steer: 0, boost: false, slow: false, alive: true, outAt: 0, place: 0, left: false, drafting: 0, breakUntil: 0, safeUntil: 0, bornAt: 0, backAt: 0, triedAt: 0, awake: false, crowd: new Map(), queue: [], trail: this.field.start(this.trails++, e.id, [s.x, s.z, s.yaw, 0]) }; }
  /** Someone new, in a match that is already running. They wait for a safe place like anyone who crashed. */
  join(e: Entrant) { if (this.rider(e.id)) return; this.field.friends?.set(e.id, e.team); const r = this.make(e, { x: 0, z: 0, yaw: 0 }); this.field.drop(r.trail.id); r.alive = false; r.outAt = this.time; r.backAt = this.time + 1; this.riders.push(r); this.events.push(["j", e.id, e.team], ["w", e.id, Math.round(r.backAt / DT)]); }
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
    const r = this.rider(id); if (!r?.alive || !Number.isFinite(steer)) return; const c = { steer: clamp(steer, -1, 1), boost, slow }; r.awake ||= !!steer || boost || slow;
    if (!(k > this.tick)) { r.queue.length = 0; Object.assign(r, c); return; }
    if (r.queue.length > 30) r.queue.shift(); const last = r.queue.at(-1)?.k ?? 0; r.queue.push({ k: Math.max(last, Math.min(k, this.tick + MAX_AHEAD)), ...c });
  }
  breaker(id: number) {
    const r = this.rider(id); if (!r?.alive || r.heat < HEAT.breakCost || this.time < r.breakUntil || this.tick < r.safeUntil) return false;
    r.heat -= HEAT.breakCost; r.breakUntil = this.time + BREAK_TIME; this.events.push(["b", id]); return true;
  }

  /* ---------- one step of time ---------- */

  step() {
    this.tick++; const t = this.time; if (this.shrink && t > SHRINK.start) this.half = Math.max(SHRINK.min, this.half - SHRINK.rate * DT);
    const from: [Rider, number, number][] = [];
    for (const r of this.riders) {
      if (!r.alive) continue;
      while (r.queue.length && r.queue[0].k <= this.tick) { const { steer, boost, slow } = r.queue.shift()!; r.steer = steer; r.boost = boost; r.slow = slow; }
      if (r.safeUntil && this.tick >= r.safeUntil) this.unguard(r); const safe = this.tick < r.safeUntil, near = safe ? null : this.field.nearest(r.trail.id, r.along, r.x, r.z, r.yaw, DRAFT_RANGE); if (near?.glass && near.owner !== r.id) r.crowd.set(near.owner, t);
      from.push([r, r.x, r.z]); r.drafting = drive(r, safe && r.boost ? { ...r, boost: false } : r, near);
    }
    for (const [r] of from) r.trail.tail = [[r.x, r.z, r.yaw, r.along]]; // everyone has moved before anyone is tested
    for (const [r] of from) if (r.safeUntil) r.trail.gone = r.along; // whatever they ride over in the meantime never becomes glass
    const lost: { r: Rider; by: number; cause: Cause }[] = [];
    for (const [r, x, z] of from) {
      const hit = this.field.sweep(r.trail.id, r.along, x, z, r.x, r.z, undefined, r.id, this.tick < r.safeUntil); if (!hit) continue;
      if (this.over) { if (hit.by >= 0) this.punch(r, hit.trail, hit.a, hit.square); else { r.x = hit.x; r.z = hit.z; r.speed = 0.01; } continue; }
      if (hit.by >= 0 && t < r.breakUntil) { this.punch(r, hit.trail, hit.a, hit.square); continue; }
      r.along -= Math.hypot(r.x - hit.x, r.z - hit.z); r.x = hit.x; r.z = hit.z; lost.push({ r, by: hit.by, cause: hit.cause });
    }
    if (lost.length) this.out(lost);
    for (const [r] of from) if (r.alive && due(r, r.trail.pts[r.trail.pts.length - 1])) this.lay(r);
    if (this.respawn) { for (const [r] of from) if (r.alive) this.field.trim(r.id, r.trail.id, GLASS); for (const r of this.riders) if (!r.alive && !r.left && t >= r.backAt && (!this.over || this.heroes.has(r.id))) this.comeBack(r); }
  }
  /** Protection ends by itself, a moment late if a wall is right ahead. */
  private unguard(r: Rider) {
    if (heldOver(this.tick, r.bornAt, this.field, r.trail.id, r)) { r.safeUntil = this.tick + CHECK; return; }
    r.safeUntil = 0; r.trail.gone = round(r.along); this.events.push(["g", r.id, r.trail.gone]);
  }
  private comeBack(r: Rider) {
    const t = this.time; if (!r.triedAt) r.triedAt = t; const waited = t - r.triedAt, s = this.safeSpot(r, waited > 2.5 ? 1 : 0);
    if (!s) { if (waited > 4) this.field.dropAll(r.id); r.backAt = t + RESPAWN.retry; return; } // nowhere is safe yet: wait rather than be put in danger
    Object.assign(r, s, { w: 0, bar: 0, along: 0, speed: SPEED.cruise, heat: HEAT.start, steer: 0, boost: false, slow: false, alive: true, drafting: 0, breakUntil: 0, safeUntil: this.tick + PROTECT, bornAt: this.tick, triedAt: 0, awake: false, queue: [], trail: this.field.start(this.trails++, r.id, [s.x, s.z, s.yaw, 0]) }); r.crowd.clear();
    this.events.push(["s", r.id, r.trail.id, s.x, s.z, s.yaw]);
  }
  /** Looks all over the arena for the best place to come back to. loose: accept the smaller distances. */
  safeSpot(r: Rider, loose: 0 | 1 = 0): Spawn | null {
    const f = this.field, H = this.half, foes = this.riders.filter((o) => o.alive && o !== r), good: (Spawn & { score: number })[] = [];
    for (let i = 0; i < 90; i++) {
      const x = (Math.random() * 2 - 1) * (H - SAFE.rim[loose]), z = (Math.random() * 2 - 1) * (H - SAFE.rim[loose]); if (f.edge(x, z) < SAFE.rim[loose]) continue;
      if (this.arena.blocks.some((b) => Math.abs(x - b.x) < b.w / 2 + 7 && Math.abs(z - b.z) < b.d / 2 + 7)) continue;
      let near = 200, mates = 0, bad = false; for (const o of foes) { const d = Math.hypot(o.x - x, o.z - z), mate = this.teams && o.team === r.team; if (d < (mate ? 18 : SAFE.rider[loose])) { bad = true; break; } if (mate) mates = Math.max(mates, d < 90 ? 1 : 0); else near = Math.min(near, d);
        const ax = x - o.x, az = z - o.z, ahead = ax * Math.sin(o.yaw) + az * Math.cos(o.yaw), aside = Math.abs(ax * Math.cos(o.yaw) - az * Math.sin(o.yaw)); if (ahead > 0 && ahead < SAFE.path[loose] * 1.7 && aside < 14) { bad = true; break; } } // nobody may be about to ride through here
      if (bad) continue; const gap = f.gap(x, z, 24); if (gap < SAFE.glass[loose]) continue;
      let best: Spawn | null = null, run = 0; for (let k = 0; k < 8; k++) { const yaw = round((k / 8) * Math.PI * 2 - Math.PI + Math.atan2(-x, -z), 1e4), hard = f.look(-1, 0, x, z, yaw, 130, 1.2, true); if (hard < SAFE.run[loose]) continue; const soft = f.look(-1, 0, x, z, yaw, 130, 1.2), v = Math.min(soft, 130) + hard * 0.25; if (v > run) { run = v; best = { x: round(x), z: round(z), yaw }; } }
      if (best) good.push({ ...best, score: Math.min(near, 95) + gap * 1.6 + run * 0.35 + mates * 18 });
      if (good.length >= 14) break;
    }
    if (!good.length) return null; good.sort((a, b) => b.score - a.score); const { x, z, yaw } = good[Math.floor(Math.random() * Math.min(3, good.length))]; return { x, z, yaw }; // not always the very best one, so nobody can lie in wait there
  }
  private lay(r: Rider) { const p: Pt = [round(r.x), round(r.z), round(r.yaw, 1e4), round(r.along)]; this.field.lay(r.trail, p); this.events.push(["p", r.id, ...p]); }

  /** Breaking through: open the wall around that spot and lose a little speed. */
  private punch(r: Rider, trail: number, a: number, square: number) {
    const w = BREAK_HALF_GAP / Math.max(0.45, square), lo = round(a - w), hi = round(a + w); this.field.trails.get(trail)?.cuts.push([lo, hi]);
    this.events.push(["c", trail, lo, hi, r.id, round(r.x), round(r.z)]); r.breakUntil = 0; r.speed *= 0.82;
  }
  private out(lost: { r: Rider; by: number; cause: Cause }[]) {
    const place = this.alive.length - lost.length + 1, t = this.time, up = new Set(this.alive.map((r) => r.id));
    for (const { r, by, cause } of lost) {
      if (!r.alive) continue; r.alive = false; r.outAt = t; r.place = place; r.safeUntil = 0; r.queue.length = 0; const k = by >= 0 && by !== r.id ? this.rider(by) : null;
      if (k?.alive && !(this.teams && k.team === r.team)) k.heat = Math.min(HEAT.max, k.heat + HEAT.kill);
      const helped = [...r.crowd].filter(([id, at]) => id !== by && t - at < 1.6).sort((a, b) => b[1] - a[1]).slice(0, 1).map(([id]) => id);
      this.outs.push({ id: r.id, by: k ? by : by === r.id ? r.id : -1, cause, bot: r.bot, idle: !r.bot && !r.awake && !r.left, byAlive: up.has(by), helped }); this.events.push(["o", r.id, by, cause, round(r.x), round(r.z)]);
    }
    for (const { r, cause } of lost) {
      if (this.respawn && cause !== "left") { this.lay(r); r.trail.tail = []; r.backAt = t + RESPAWN.wait; r.triedAt = 0; this.events.push(["w", r.id, Math.round(r.backAt / DT)]); } // their glass stays and keeps being dangerous
      else this.field.dropAll(r.id); // their glass falls with them, which opens the arena up again
    }
  }
  remove(id: number) { const r = this.rider(id); if (!r || r.left) return; r.left = true; if (r.alive) this.out([{ r, by: -1, cause: "left" }]); else this.field.dropAll(id); this.events.push(["l", id]); }

  /** Null while the match goes on. Otherwise the winning rider or team, or -1 for a draw. */
  winner(): number | null {
    if (this.respawn) return null;     const a = this.alive; if (this.teams) { const left = new Set(a.map((r) => r.team)); return left.size > 1 ? null : left.size === 1 ? a[0].team : -1; }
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
