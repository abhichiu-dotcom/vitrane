/**
 * What this player believes the match looks like right now.
 *
 * The server owns the truth and sends it 20 times a second. By the time it arrives it is old, so this side
 * keeps its own clock that runs slightly ahead: far enough that your controls reach the server before the tick
 * they were made for. Every snapshot is taken as fact and then ridden forward to that clock with the same
 * drive() the server uses. For you that replays the controls you gave; for everyone else it assumes they keep
 * doing what they were doing. If the result differs from what was on screen, the difference melts away.
 */
import { BREAK_TIME, DRAFT_RANGE, DT, HEAT, SPEED, TICK } from "../../shared/config.ts";
import { arenaById, type Arena } from "../../shared/arenas.ts";
import { drive, due, type Body, type Cause, type Ctl, type Ev } from "../../shared/sim.ts";
import { Field, between, wrap, type Pt, type Trail } from "../../shared/trail.ts";
import type { ToClient } from "../../shared/protocol.ts";

type Go = Extract<ToClient, { t: "go" }>; type Snap = Extract<ToClient, { t: "s" }>;
export type Racer = {
  id: number; team: number; slot: number; alive: boolean; outAt: number; kills: number;
  /** what to draw */ x: number; z: number; yaw: number; w: number; bar: number; speed: number; accel: number; heat: number; along: number; boost: boolean; slow: boolean; steer: number; drafting: number; side: number; breaking: number; stuck: boolean;
  /** the trail as laid by the server, and the curve from its end to the bike */ trail: Trail; tail: Pt[]; version: number;
  /** believed state at the last whole tick and the one before */ now: Body; was: Body; ctl: Ctl; /** difference from what was on screen */ ox: number; oz: number; oy: number;
};
export type Happening =
  | { t: "out"; r: Racer; by: Racer | null; cause: Cause; path: Pt[]; cuts: [number, number][]; quiet: boolean }
  | { t: "break"; r: Racer } | { t: "cut"; r: Racer; owner: Racer; x: number; z: number };

const AHEAD = 2, REACH = 40; // spare ticks for a late packet; the furthest anyone is ridden forward
const copy = (b: Body): Body => ({ x: b.x, z: b.z, yaw: b.yaw, w: b.w, bar: b.bar, speed: b.speed, heat: b.heat, along: b.along });

export class World {
  arena: Arena; field: Field; racers: Racer[] = []; me: Racer | null = null; teams: boolean; now = 0;
  /** last tick heard from the server */ heard: number; /** last whole tick worked out here */ n: number; /** this side's clock, in ticks */ clock: number;
  /** round trip, in seconds; 0 when the match runs in this browser */ rtt = 0;
  onEvent: (e: Happening) => void = () => {}; send: (k: number, c: Ctl) => void = () => {};
  private offset: number; private inputs: ({ k: number } & Ctl)[] = []; private slack = 0;

  constructor(go: Go, you: number) {
    this.arena = arenaById(go.arena); this.field = new Field(this.arena); this.field.half = go.half; this.teams = go.mode === "teams"; this.heard = this.n = go.tick; this.offset = go.tick - go.count * TICK; this.clock = this.offset;
    go.riders.forEach((r, i) => {
      const old = go.trails?.find((t) => t[0] === r.id), start: Pt = old?.[1][0] ?? [r.x, r.z, r.yaw, 0], trail = this.field.start(r.id, start); if (old) { for (const p of old[1].slice(1)) this.field.lay(trail, p); trail.cuts = old[2]; }
      const b: Body = { x: r.x, z: r.z, yaw: r.yaw, w: 0, bar: 0, speed: SPEED.cruise, heat: HEAT.start, along: trail.pts.at(-1)![3] };
      const q: Racer = { ...b, id: r.id, team: r.team, slot: i, alive: true, outAt: 0, kills: 0, accel: 0, boost: false, slow: false, steer: 0, drafting: 0, side: 1, breaking: -9, stuck: false, trail, tail: [start], version: 0, now: b, was: copy(b), ctl: { steer: 0, boost: false, slow: false }, ox: 0, oz: 0, oy: 0 };
      this.racers.push(q); if (r.id === you) this.me = q;
    });
  }
  get(id: number) { return this.racers.find((r) => r.id === id) ?? null; }
  get half() { return this.field.half; }
  get started() { return this.clock >= 0; }
  get count() { return Math.max(0, -this.clock * DT); }
  get time() { return Math.max(0, this.clock * DT); }
  get living() { return this.racers.filter((r) => r.alive); }
  /** How long someone's trail is up to their nose. */
  length(r: Racer) { return r.along; }
  /** How far a rider could go in a direction before something is in the way. */
  clear(r: Racer, yaw: number, far = 160) { return this.field.look(r.id, r.now.along, r.now.x, r.now.z, yaw, far); }

  /* ---------- your controls ---------- */

  control(c: Ctl) {
    const me = this.me, last = this.inputs.at(-1); if (!me?.alive || (last && last.steer === c.steer && last.boost === c.boost && last.slow === c.slow)) return;
    const k = this.n + 1; if (last?.k === k) Object.assign(last, c); else this.inputs.push({ k, ...c }); this.send(k, c);
  }
  /** What your hands were doing at a tick. */
  private held(k: number): Ctl { for (let i = this.inputs.length - 1; i >= 0; i--) if (this.inputs[i].k <= k) return this.inputs[i]; return { steer: 0, boost: false, slow: false }; }

  /* ---------- riding ---------- */

  private advance(r: Racer, k: number) {
    r.was = copy(r.now); if (!r.alive || r.stuck || k - this.heard > REACH) return;
    const c = r === this.me ? this.held(k) : r.ctl, b = r.now, near = this.field.nearest(r.id, b.along, b.x, b.z, b.yaw, DRAFT_RANGE), x = b.x, z = b.z;
    r.steer = c.steer; r.boost = c.boost && b.heat > 0; r.slow = c.slow; r.drafting = drive(b, c, near); if (near) r.side = near.side;
    const hit = this.field.sweep(r.id, b.along, x, z, b.x, b.z);
    if (hit && !(hit.by >= 0 && this.now - r.breaking < BREAK_TIME)) { b.along -= Math.hypot(b.x - hit.x, b.z - hit.z); b.x = hit.x; b.z = hit.z; r.stuck = true; } // held at the wall until the server has decided
    const last = r.trail.tail.at(-1) ?? r.trail.pts.at(-1)!, head: Pt = [b.x, b.z, b.yaw, b.along]; if (r.trail.tail.length > 1 && !due(b, r.trail.tail.at(-2)!)) r.trail.tail[r.trail.tail.length - 1] = head; else if (b.along > last[3]) r.trail.tail.push(head);
  }

  snapshot(s: Snap) {
    const est = s.k - this.now * TICK; if (est > this.offset || this.heard === 0) this.offset = Math.max(this.offset, est);
    const first = this.heard === 0 || this.clock < s.k - 30, quiet = first && s.k > 60; this.heard = Math.max(this.heard, s.k); this.field.half = s.h; if (first && quiet) { this.offset = est; this.clock = est + this.lead; this.n = Math.floor(this.clock); }
    for (const e of s.e ?? []) this.happen(e, quiet);
    for (const [id, x, z, yaw, w, bar, speed, heat, along, steer, flags] of s.r) {
      const r = this.get(id); if (!r?.alive) continue; const v = this.view(r);
      r.now = { x, z, yaw, w, bar, speed, heat, along }; r.was = copy(r.now); r.ctl = { steer, boost: !!(flags & 1), slow: !!(flags & 4) }; if (flags & 2 && this.now - r.breaking > BREAK_TIME) r.breaking = this.now; r.stuck = false; r.trail.tail = [[x, z, yaw, along]];
      r.ox = v.x; r.oz = v.z; r.oy = v.yaw; // for a moment these hold the old picture; settle() turns them into a difference
    }
    // ride everyone forward together, so they can meet each other's glass on the way
    for (let k = s.k + 1; k <= this.n; k++) for (const r of this.racers) if (r.alive) this.advance(r, k);
    for (const row of s.r) { const r = this.get(row[0]); if (r?.alive) this.settle(r, quiet); }
    while (this.inputs.length > 1 && this.inputs[1].k <= s.k) this.inputs.shift();
  }
  private get lead() { return this.rtt * TICK + AHEAD; }
  /** Believed position between two ticks. */
  private raw(r: Racer) { const f = Math.max(0, Math.min(1, this.clock - this.n)), a = r.was, b = r.now; return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, yaw: a.yaw + (b.yaw - a.yaw) * f, along: a.along + (b.along - a.along) * f }; }
  private view(r: Racer) { const p = this.raw(r); return { x: p.x + r.ox, z: p.z + r.oz, yaw: p.yaw + r.oy }; }
  private settle(r: Racer, snap: boolean) { const p = this.raw(r), dx = r.ox - p.x, dz = r.oz - p.z, dy = wrap(r.oy - p.yaw), far = snap || Math.hypot(dx, dz) > 14; r.ox = far ? 0 : dx; r.oz = far ? 0 : dz; r.oy = far ? 0 : dy; }

  private happen(e: Ev, quiet: boolean) {
    if (e[0] === "p") { const r = this.get(e[1]); if (r?.alive && e[5] > r.trail.pts.at(-1)![3]) this.field.lay(r.trail, [e[2], e[3], e[4], e[5]]); }
    else if (e[0] === "c") { const [, owner, lo, hi, by, x, z] = e, o = this.get(owner), r = this.get(by); if (!o || !r) return; o.trail.cuts.push([lo, hi]); o.version++; r.breaking = -9; this.onEvent({ t: "cut", r, owner: o, x, z }); }
    else if (e[0] === "o") {
      const [, id, by, cause, x, z] = e, r = this.get(id); if (!r?.alive) return; this.shape(r); const k = by === id ? null : this.get(by);
      r.alive = false; r.outAt = this.now; r.x = x; r.z = z; r.ox = r.oz = r.oy = 0; this.field.drop(id); if (k && !(this.teams && k.team === r.team)) k.kills++;
      this.onEvent({ t: "out", r, by: k, cause, path: [...r.trail.pts, ...r.tail], cuts: r.trail.cuts, quiet });
    } else { const r = this.get(e[1]); if (r) { r.breaking = this.now; this.onEvent({ t: "break", r }); } }
  }

  /* ---------- every frame ---------- */

  update(dt: number) {
    this.now += dt; this.offset -= dt * 0.03; // forget an unusually quick packet over time
    const err = this.now * TICK + this.offset + this.lead - this.clock; this.clock += Math.max(0, dt * TICK + (Math.abs(err) > 25 && this.clock < 0 ? err : Math.max(-0.12 * dt * TICK, Math.min(0.12 * dt * TICK, err * Math.min(1, dt * 2)))));
    if (err > 60) this.clock += err; // the tab was asleep
    if (!this.started) return;
    if (this.clock - this.n > 90) { this.n = Math.floor(this.clock); for (const r of this.racers) r.was = copy(r.now); }
    while (this.n + 1 <= this.clock) { this.n++; for (const r of this.racers) if (r.alive) this.advance(r, this.n); }
    for (const r of this.racers) {
      const fade = Math.exp(-dt * (r === this.me ? 9 : 7)); r.ox *= fade; r.oz *= fade; r.oy *= fade; if (!r.alive) continue; const p = this.raw(r), v = r.speed;
      r.x = p.x + r.ox; r.z = p.z + r.oz; r.yaw = p.yaw + r.oy; r.along = p.along; r.w = r.now.w; r.bar = r.now.bar; r.speed = r.stuck ? 0 : r.now.speed; r.heat = r.now.heat; if (dt > 0) r.accel += (Math.max(-60, Math.min(60, (r.now.speed - v) / dt)) - r.accel) * Math.min(1, dt * 12); if (r.stuck) r.speed = v; this.shape(r);
    }
  }
  /** The curve from the last laid point to the bike as drawn. */
  private shape(r: Racer) {
    const a = r.trail.pts.at(-1)!, len = Math.max(0.01, r.along - a[3]), out: Pt[] = [];
    for (const p of r.trail.tail) { if (p[3] <= a[3] + 0.05 || p[3] >= r.along - 0.05) continue; const u = (p[3] - a[3]) / len, k = u * u * (3 - 2 * u); out.push([p[0] + r.ox * k, p[1] + r.oz * k, p[2] + r.oy * k, p[3]]); }
    if (r.along > a[3] + 0.02) out.push([r.x, r.z, r.yaw, r.along]); r.tail = out;
  }
  /** A point on a rider's path, some way behind the nose. */
  behind(r: Racer, d: number): Pt {
    const want = r.along - d, pts = r.trail.pts; let q: Pt = r.tail.at(-1) ?? [r.x, r.z, r.yaw, r.along]; for (let i = r.tail.length - 2 + pts.length; i >= 0; i--) { const p = i >= pts.length ? r.tail[i - pts.length] : pts[i]; if (p[3] <= want) return between(p, q, (want - p[3]) / Math.max(1e-4, q[3] - p[3])); q = p; }
    const p = pts[0], k = p[3] - want; return [p[0] - Math.sin(p[2]) * k, p[1] - Math.cos(p[2]) * k, p[2], want];
  }
}
