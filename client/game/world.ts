/**
 * What this player believes the match looks like right now.
 *
 * The server owns the truth and sends it 20 times a second. By the time it arrives it is old, so
 * every rider is moved forward along their line by the delay. Your own turns happen at once here,
 * and the server is told where you made them. If it disagrees, you are eased back into place.
 */
import { ACCEL, BREAK_TIME, DECEL, DIRS, DRAFT_RANGE, DT, HEAT, SPEED, TURN_GAP, turned, type Dir } from "../../shared/config.ts";
import { arenaById, type Arena } from "../../shared/arenas.ts";
import { Sim, clamp, type Cause, type Ev, type Rider, type Seg } from "../../shared/sim.ts";
import type { ToClient } from "../../shared/protocol.ts";

type Go = Extract<ToClient, { t: "go" }>; type Snap = Extract<ToClient, { t: "s" }>;
export type Piece = Seg & { along: number };
export type Racer = {
  id: number; team: number; slot: number; x: number; z: number; dir: Dir; speed: number; heat: number; boost: boolean; breaking: number; stuck: boolean; turns: number; alive: boolean; outAt: number; drafting: number; kills: number;
  /** drawn position minus believed position; fades to nothing */ ox: number; oz: number;
  corners: [number, number][]; starts: number[]; cuts: Map<number, [number, number][]>; done: Piece[][]; live: Piece[];
  /** stand-in for the shared rules code */ ghost: Rider;
};
export type Happening =
  | { t: "out"; r: Racer; by: Racer | null; cause: Cause; pieces: Piece[]; quiet: boolean }
  | { t: "turn"; r: Racer } | { t: "break"; r: Racer } | { t: "cut"; r: Racer; owner: Racer; x: number; z: number };

export class World {
  arena: Arena; half: number; racers: Racer[] = []; me: Racer | null = null; count: number; teams: boolean;
  now = 0; tick = 0; started = false;
  /** round trip, in seconds; 0 when the match runs in this browser */ rtt = 0;
  onEvent: (e: Happening) => void = () => {};
  sendTurn: (side: -1 | 1, at: number) => void = () => {};
  private rules: Sim; private offset: number | null = null; private wanted: (-1 | 1)[] = []; private lastTurn = -9; private unsure = 0; private answered = 0;
  hold = { boost: false, slow: false };

  constructor(go: Go, you: number) {
    this.arena = arenaById(go.arena); this.half = go.half; this.count = go.count; this.teams = go.mode === "teams"; this.tick = go.tick;
    this.rules = new Sim(this.arena, []);
    go.riders.forEach((r, i) => {
      const old = go.corners?.find((c) => c[0] === r.id)?.[1];
      const q: Racer = { ...r, slot: i, speed: SPEED.cruise, heat: HEAT.start, boost: false, breaking: -9, stuck: false, turns: 0, alive: true, outAt: 0, drafting: 0, kills: 0, ox: 0, oz: 0, corners: [[r.x, r.z]], starts: [0], cuts: new Map(), done: [], live: [], ghost: { id: r.id } as Rider };
      if (old?.length) { q.corners = old.map((c) => [...c]); q.turns = old.length - 1; q.starts = [0]; for (let k = 1; k < old.length; k++) { q.starts.push(q.starts[k - 1] + dist(old[k - 1], old[k])); this.close(q, k - 1, go.walls); } }
      this.racers.push(q); if (r.id === you) this.me = q;
    });
    this.gather();
  }
  get(id: number) { return this.racers.find((r) => r.id === id) ?? null; }
  get time() { return this.tick * DT; }
  get living() { return this.racers.filter((r) => r.alive); }
  /** How long someone's trail is up to their nose. */
  length(r: Racer) { return r.starts[r.turns] + dist(r.corners[r.turns], [r.x, r.z]); }

  /* ---------- walls ---------- */

  private cutUp(r: Racer, part: number, a: [number, number], b: [number, number]): Piece[] {
    const v = Math.abs(b[1] - a[1]) >= Math.abs(b[0] - a[0]), k = v ? 1 : 0, sg = Math.sign(b[k] - a[k]) || 1;
    let spans: [number, number][] = [[a[k] * sg, b[k] * sg]];
    for (const [lo, hi] of r.cuts.get(part) ?? []) { const p = Math.min(lo * sg, hi * sg), q = Math.max(lo * sg, hi * sg); spans = spans.flatMap(([s, e]): [number, number][] => (q <= s || p >= e ? [[s, e]] : [...(p > s ? [[s, p] as [number, number]] : []), ...(q < e ? [[q, e] as [number, number]] : [])])); }
    return spans.map(([s, e]) => ({ id: 0, owner: r.id, part, along: r.starts[part] + (s - a[k] * sg), x1: v ? a[0] : s * sg, z1: v ? s * sg : a[1], x2: v ? a[0] : e * sg, z2: v ? e * sg : a[1] }));
  }
  private close(r: Racer, part: number, walls?: Go["walls"]) {
    if (walls) { const c = r.corners[part]; r.done[part] = walls.filter((w) => w[0] === r.id && w[1] === part).map((w) => ({ id: 0, owner: r.id, part, x1: w[2], z1: w[3], x2: w[4], z2: w[5], along: r.starts[part] + dist(c, [w[2], w[3]]) })); }
    else r.done[part] = this.cutUp(r, part, r.corners[part], r.corners[part + 1]);
  }
  private gather() {
    const all: Piece[] = [];
    for (const r of this.racers) {
      if (!r.alive) continue;
      r.live = this.cutUp(r, r.turns, r.corners[r.turns], [r.x, r.z]);
      for (const d of r.done) if (d) all.push(...d);
      all.push(...r.live);
      r.ghost.live = r.live.at(-1) ?? NOTHING; r.ghost.prev = r.done[r.turns - 1]?.at(-1) ?? null;
    }
    this.rules.segs = all; this.rules.half = this.half;
  }
  get walls() { return this.rules.segs as Piece[]; }

  /** How far a rider can go before something is in the way. */
  clear(r: Racer, dir: Dir, far: number) { return this.rules.look(r.ghost, r.x, r.z, dir, far); }

  /* ---------- your controls ---------- */

  turn(side: -1 | 1) { if (this.me?.alive && this.started && this.wanted.length < 2) { this.wanted.push(side); this.tryTurn(); } }
  private tryTurn() {
    const r = this.me; if (!r?.alive || !this.wanted.length || this.now - this.lastTurn < TURN_GAP) return;
    if (dist(r.corners[r.turns], [r.x, r.z]) < 0.7 && r.turns > 0) return;
    const side = this.wanted.shift()!, dx = DIRS[r.dir][0];
    this.sendTurn(side, dx ? r.x : r.z);
    this.bend(r, r.x, r.z, turned(r.dir, side)); this.lastTurn = this.now; r.stuck = false;
    this.onEvent({ t: "turn", r });
  }
  private bend(r: Racer, x: number, z: number, dir: Dir) {
    r.starts.push(r.starts[r.turns] + dist(r.corners[r.turns], [x, z])); r.corners.push([x, z]); this.close(r, r.turns); r.turns++; r.dir = dir; r.x = x; r.z = z;
  }

  /* ---------- news from the server ---------- */

  private lead(k: number) {
    const t = k * DT - this.now;
    this.offset = this.offset === null ? t : Math.max(t, this.offset - 0.0005);
    return clamp(this.now + this.offset - k * DT, 0, 0.25) + Math.min(0.2, this.rtt);
  }
  snapshot(s: Snap) {
    this.started = true; this.count = 0;
    const lead = this.lead(s.k); this.tick = s.k; this.half = s.h;
    const quiet = this.now < 0.4 && s.k > 60; // catching up with a match already running
    for (const e of s.e ?? []) this.happen(e, lead, quiet);
    for (const [id, x, z, dir, speed, heat, flags, turns] of s.r) {
      const r = this.get(id); if (!r?.alive) continue;
      const mine = r === this.me;
      r.heat = mine ? r.heat + (heat - r.heat) * 0.25 : heat; r.boost = !!(flags & 1);
      if (flags & 2 && this.now - r.breaking > BREAK_TIME) r.breaking = this.now;
      if (mine && turns < r.turns) { // our turn hasn't been answered yet
        this.unsure = turns > this.answered ? 0 : this.unsure + DT * 3; this.answered = turns;
        if (this.unsure > 0.7 + this.rtt) { this.unsure = 0; r.corners.length = r.starts.length = turns + 1; r.done.length = turns; r.turns = turns; this.place(r, x, z, dir); }
        continue;
      }
      if (mine) { this.unsure = 0; this.answered = turns; }
      if (turns !== r.turns) { r.turns = Math.min(turns, r.corners.length - 1); }
      if (!mine) r.speed = speed;
      r.stuck = !!(flags & 4);
      const [dx, dz] = DIRS[dir], go = r.stuck ? 0 : speed * lead;
      const nx = x + dx * go, nz = z + dz * go, err = Math.hypot(nx - r.x, nz - r.z);
      if (dir !== r.dir || err > 7) { this.place(r, nx, nz, dir); continue; }
      if (mine) { const k = err > 1.5 ? 0.35 : 0.1; r.x += (nx - r.x) * k; r.z += (nz - r.z) * k; }
      else { r.ox += r.x - nx; r.oz += r.z - nz; r.x = nx; r.z = nz; }
    }
  }
  private place(r: Racer, x: number, z: number, dir: Dir) {
    const ox = r.x + r.ox - x, oz = r.z + r.oz - z, far = Math.hypot(ox, oz) > 14;
    r.x = x; r.z = z; r.dir = dir; r.ox = far ? 0 : ox; r.oz = far ? 0 : oz;
  }
  private happen(e: Ev, lead: number, quiet: boolean) {
    if (e[0] === "t") {
      const [, id, x, z, dir, turns] = e, r = this.get(id); if (!r?.alive) return;
      if (turns <= r.turns) { // the answer to a turn we already drew: use the server's exact corner
        const c = r.corners[turns]; if (!c) return;
        const mx = x - c[0], mz = z - c[1]; if (Math.abs(mx) + Math.abs(mz) < 0.002) return;
        const sideways = DIRS[dir][0] ? 1 : 0; // the part of the correction that moves the line we're on
        r.corners[turns] = [x, z];
        const next = r.corners[turns + 1]; if (next) next[sideways] = [x, z][sideways];
        else { if (sideways) { r.z += mz; r.oz -= mz; } else { r.x += mx; r.ox -= mx; } }
        for (let k = turns; k <= r.turns; k++) { r.starts[k] = r.starts[k - 1] + dist(r.corners[k - 1], r.corners[k]); this.close(r, k - 1); }
        return;
      }
      const vx = r.x + r.ox, vz = r.z + r.oz;
      this.bend(r, x, z, dir);
      const [dx, dz] = DIRS[dir], go = Math.min(r.speed * lead, this.rules.look(r.ghost, x, z, dir, 40));
      r.x = x + dx * go; r.z = z + dz * go; r.ox = vx - r.x; r.oz = vz - r.z;
      this.onEvent({ t: "turn", r });
    } else if (e[0] === "c") {
      const [, owner, part, lo, hi, by] = e, o = this.get(owner), r = this.get(by); if (!o || !r) return;
      o.cuts.set(part, [...(o.cuts.get(part) ?? []), [lo, hi]]);
      if (part < o.turns) this.close(o, part);
      r.breaking = -9; if (r === this.me) r.speed *= 0.82;
      this.onEvent({ t: "cut", r, owner: o, x: r.x, z: r.z });
    } else if (e[0] === "o") {
      const [, id, by, cause, x, z] = e, r = this.get(id); if (!r?.alive) return;
      r.x = x; r.z = z; this.gather();
      const pieces = [...r.done.flat(), ...r.live], k = by === id ? null : this.get(by);
      r.alive = false; r.outAt = this.now; r.ox = r.oz = 0;
      if (k && !(this.teams && k.team === r.team)) k.kills++;
      this.onEvent({ t: "out", r, by: k, cause, pieces, quiet });
    } else { const r = this.get(e[1]); if (r) { r.breaking = this.now; this.onEvent({ t: "break", r }); } }
  }

  /* ---------- every frame ---------- */

  update(dt: number) {
    this.now += dt;
    if (!this.started) { this.count = Math.max(0, this.count - dt); return; }
    this.gather();
    for (const r of this.racers) {
      const fade = Math.exp(-dt * (r === this.me ? 12 : 9)); r.ox *= fade; r.oz *= fade;
      if (!r.alive) continue;
      r.drafting += ((1 - Math.min(1, this.beside(r) / DRAFT_RANGE)) - r.drafting) * Math.min(1, dt * 14);
      if (r === this.me) { // guess our own speed and heat, so boosting answers at once
        const boost = this.hold.boost && r.heat > 0.5, near = 1 - Math.min(1, this.beside(r) / DRAFT_RANGE);
        const want = (boost ? SPEED.boost : this.hold.slow ? SPEED.slow : SPEED.cruise) + SPEED.draft * near;
        r.speed += clamp(want - r.speed, -DECEL * dt, ACCEL * dt); r.boost = boost;
        r.heat = clamp(r.heat + (HEAT.idle + HEAT.draft * near - (boost ? HEAT.boost : 0)) * dt, 0, HEAT.max);
      }
      if (r.stuck) continue;
      const [dx, dz] = DIRS[r.dir], hot = this.now - r.breaking < BREAK_TIME, go = r.speed * dt;
      const free = hot ? this.rules.toEdge(r.x, r.z, dx, dz) : this.rules.look(r.ghost, r.x, r.z, r.dir, go + 0.1);
      const step = Math.min(go, Math.max(0, free));
      r.x += dx * step; r.z += dz * step;
    }
    this.tryTurn(); this.gather();
  }
  private beside(r: Racer) {
    const v = r.dir % 2 === 0, across = v ? r.x : r.z, along = v ? r.z : r.x; let best = 99;
    for (const s of this.rules.segs) {
      if (s === r.ghost.live || s === r.ghost.prev || (s.owner === r.id && s.part >= r.turns - 1)) continue;
      const sv = s.x1 === s.x2 && s.z1 !== s.z2; if (sv !== v) continue;
      const a = v ? s.z1 : s.x1, b = v ? s.z2 : s.x2; if (along < Math.min(a, b) || along > Math.max(a, b)) continue;
      const d = Math.abs((v ? s.x1 : s.z1) - across); if (d < best) best = d;
    }
    return best;
  }
}
const NOTHING: Seg = { id: -1, owner: -1, part: -1, x1: 1e6, z1: 1e6, x2: 1e6, z2: 1e6 };
const dist = (a: readonly number[], b: readonly number[]) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
