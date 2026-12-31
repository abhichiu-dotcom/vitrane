/** Computer riders. They only see what a player could see, and they use the same controls. */
import { ACCEL, DECEL, DT, HEAT, SPEED, STEER, turnRate } from "./config.ts";
import { clamp, type Rider, type Sim } from "./sim.ts";
import { wrap } from "./trail.ts";

export type Skill = "easy" | "normal" | "hard";
/** think: seconds between looks. see: how many seconds ahead they imagine. pad: how much room they leave. */
const traits = {
  easy: { think: 0.26, see: 0.95, slip: 0.05, area: false, hunt: 0.2, pad: 1.5, skim: 0 },
  normal: { think: 0.13, see: 1.5, slip: 0.012, area: true, hunt: 0.6, pad: 1.1, skim: 0.5 },
  hard: { think: 0.07, see: 2.1, slip: 0, area: true, hunt: 0.8, pad: 0.95, skim: 1 },
};

const CELL = 5;

/** A coarse map of the arena, shared by all the bots, so they can tell a dead end from open space. */
export class Map2D {
  n = 0; cells = new Uint8Array(0); half = 0;
  private stamp = new Uint16Array(0); private run = 0; private stack: number[] = [];
  build(sim: Sim) {
    this.half = sim.half; this.n = Math.ceil((sim.half * 2) / CELL);
    if (this.cells.length !== this.n * this.n) { this.cells = new Uint8Array(this.n * this.n); this.stamp = new Uint16Array(this.n * this.n); this.run = 0; } else this.cells.fill(0);
    const k = sim.half * sim.arena.cut;
    for (let i = 0; i < this.n; i++) for (let j = 0; j < this.n; j++) {
      const x = (i + 0.5) * CELL - this.half, z = (j + 0.5) * CELL - this.half;
      if (Math.abs(x) + Math.abs(z) > k) this.cells[j * this.n + i] = 1;
    }
    const mark = (x1: number, z1: number, x2: number, z2: number) => {
      const a = this.at(Math.min(x1, x2)), b = this.at(Math.max(x1, x2)), c = this.at(Math.min(z1, z2)), d = this.at(Math.max(z1, z2));
      for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) this.cells[j * this.n + i] = 1;
    };
    for (const s of sim.field.all()) mark(s.x0, s.z0, s.x1, s.z1);
    for (const b of sim.arena.blocks) mark(b.x - b.w / 2, b.z - b.d / 2, b.x + b.w / 2, b.z + b.d / 2);
  }
  at(v: number) { return clamp(Math.floor((v + this.half) / CELL), 0, this.n - 1); }
  /** How many open cells can be reached from here. */
  room(x: number, z: number, limit = 420) {
    const start = this.at(z) * this.n + this.at(x);
    if (++this.run > 65000) { this.stamp.fill(0); this.run = 1; }
    const { cells, stamp, run, stack, n } = this;
    stack.length = 0; stack.push(start); stamp[start] = run;
    let count = 0;
    while (stack.length && count < limit) {
      const c = stack.pop()!; count++;
      const i = c % n;
      if (i > 0) this.push(c - 1); if (i < n - 1) this.push(c + 1); if (c >= n) this.push(c - n); if (c < cells.length - n) this.push(c + n);
    }
    return count;
  }
  private push(c: number) { if (!this.cells[c] && this.stamp[c] !== this.run) { this.stamp[c] = this.run; this.stack.push(c); } }
}

/** Things a rider could do next: how hard to steer, and for how long before straightening out. */
const ideas: [steer: number, hold: number][] = [[0, 0], [-1, 0.16], [1, 0.16], [-1, 0.36], [1, 0.36], [-1, 0.62], [1, 0.62], [-1, 0.95], [1, 0.95], [-1, 1.9], [1, 1.9], [-0.5, 0.6], [0.5, 0.6]];
type Plan = { steer: number; hold: number; safe: number; x: number; z: number; yaw: number; score: number };

export class Bot {
  private next = 0; private mood = Math.random(); private weave = 0; private until = 0; private steer = 0; private spin = 0; private yaw: number | null = null; private seen = 0;
  constructor(public id: number, public skill: Skill = "normal") {}

  /** Rides an idea through in their head, with the real handling, until something is in the way. */
  private imagine(sim: Sim, r: Rider, ask: number, hold: number, slow: boolean, see: number, pad: number): Plan {
    let steer = ask; const step = 5 * DT, bar = 1 - Math.exp(-step / STEER.bar), give = 1 - Math.exp(-step * STEER.build); let { x, z, yaw, w, bar: b, speed: v } = r, safe = see;
    for (let t = 0; t < see; t += step) { // the same bike in bigger steps: close enough to plan with, a fifth of the work
      if (t >= hold) steer = 0; b += (steer - b) * bar; w += (-b * turnRate(v) - w) * give; v += clamp((slow ? SPEED.slow : r.boost ? SPEED.boost : SPEED.cruise) - v, -DECEL * step * 0.7, ACCEL * step * 0.7); yaw += w * step;
      const m = yaw - w * step * 0.5, nx = x + Math.sin(m) * v * step, nz = z + Math.cos(m) * v * step, h = sim.field.sweep(r.trail.id, r.along, x, z, nx, nz, t < 0.15 ? 0.3 : pad, r.id, sim.tick + t * 60 < r.safeUntil); if (h) { safe = t + h.d / v; break; } x = nx; z = nz;
    }
    return { steer: ask, hold, safe, x, z, yaw, score: 0 };
  }

  think(sim: Sim, map: Map2D) {
    const r = sim.rider(this.id), t = traits[this.skill]; if (!r?.alive) return;
    if (sim.time > this.until && this.steer) { this.steer = 0; sim.input(r.id, 0, r.boost, r.slow); } // straighten out in time
    if (sim.time < this.next) return; this.next = sim.time + t.think * (0.7 + Math.random() * 0.6); if (Math.random() < t.slip) return;

    this.spin = this.spin * Math.exp(-(sim.time - this.seen) / 3) + (r.yaw - (this.yaw ?? r.yaw)); this.yaw = r.yaw; this.seen = sim.time; // how far they have been turning the same way lately
    const prey = sim.time > 3 ? this.prey(sim, r) : null, plans = ideas.map(([s, h]) => this.imagine(sim, r, s, h, false, t.see, t.pad)), far = prey ? Math.hypot(prey.x - r.x, prey.z - r.z) : 999;
    if (sim.time > this.weave) { this.weave = sim.time + 1.2 + Math.random() * 3.5; this.mood = Math.random() * 2 - 1; }
    let tx = 0, tz = 0; if (prey) { const lead = clamp(far * 0.7, 9, 46), y = prey.yaw + prey.w * 0.3; tx = prey.x + Math.sin(y) * lead; tz = prey.z + Math.cos(y) * lead; } // aim ahead of them, so the wall lands across their path
    const most = Math.max(...plans.map((p) => p.safe));
    for (const p of plans) {
      p.score = (p.safe / t.see) * 150; if (p.safe < 0.5) p.score -= 260 * (1 - p.safe);
      if (t.area && p.safe > Math.max(0.25, most * 0.45)) { const room = map.room(p.x, p.z); p.score += Math.min(room, 420) * 0.36; if (room < 26) p.score -= 130; }
      p.score -= p.hold * Math.abs(p.steer) * 15; const curl = -p.steer * this.spin - 2.2; if (curl > 0) p.score -= curl * Math.min(1, p.hold) * 55; // nobody wins by chasing their own tail // turning for its own sake costs speed
      if (prey) { const want = Math.atan2(tx - p.x, tz - p.z), gain = Math.cos(wrap(want - p.yaw)), near = clamp(90 / (far + 20), 0.3, 1.5); p.score += gain * 42 * t.hunt * near; }
      else p.score += -p.steer * this.mood * 9;
      if (t.skim && p.safe >= t.see * 0.9 && r.heat < 70) { const n = sim.field.nearest(r.trail.id, r.along + 30, p.x, p.z, p.yaw, 4); if (n?.glass) p.score += 16 * t.skim; }
      p.score += this.mood * p.steer * 4;
    }
    plans.sort((a, b) => b.score - a.score); let best = plans[0], slow = false;
    if (best.safe < 0.6 && this.skill !== "easy") for (const [s, h] of [[-1, 1.2], [1, 1.2], [0, 0]] as const) { const p = this.imagine(sim, r, s, h, true, 1.2, 0.35); if (p.safe > best.safe + 0.1) { best = p; slow = true; } } // braking tightens the turn
    if (best.safe < 0.32 && this.skill !== "easy" && r.heat >= HEAT.breakCost) sim.breaker(r.id);
    const chase = !!prey && far < 70 && best.safe > t.see * 0.85 && Math.abs(best.steer) * best.hold < 0.4;
    this.steer = best.steer; this.until = sim.time + best.hold; sim.input(r.id, best.steer, this.skill !== "easy" && chase && r.heat > 35, slow);
  }

  private prey(sim: Sim, r: Rider) {
    let best: Rider | null = null, far = 120;
    for (const o of sim.riders) { if (!o.alive || o.id === r.id || sim.tick < o.safeUntil || (sim.teams && o.team === r.team)) continue; const d = Math.hypot(o.x - r.x, o.z - r.z); if (d < far) { far = d; best = o; } }
    return best;
  }
}
