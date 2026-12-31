/** Computer riders. They only see what a player could see, and they use the same controls. */
import { DIRS, HEAT, turned, type Dir } from "./config.ts";
import { clamp, type Rider, type Sim } from "./sim.ts";

export type Skill = "easy" | "normal" | "hard";
const traits = {
  easy: { think: 0.3, see: 26, slip: 0.12, area: false, hunt: 0.15, edge: 14 },
  normal: { think: 0.14, see: 48, slip: 0.03, area: true, hunt: 0.5, edge: 9 },
  hard: { think: 0.075, see: 80, slip: 0.004, area: true, hunt: 0.85, edge: 6 },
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
    for (const s of sim.segs) mark(s.x1, s.z1, s.x2, s.z2);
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

export class Bot {
  private next = 0; private mood = Math.random(); private weave = 0;
  constructor(public id: number, public skill: Skill = "normal") {}

  think(sim: Sim, map: Map2D) {
    const r = sim.rider(this.id), t = traits[this.skill];
    if (!r?.alive || sim.time < this.next) return;
    this.next = sim.time + t.think * (0.7 + Math.random() * 0.6);
    if (Math.random() < t.slip * 0.25) return;

    const ahead = sim.look(r, r.x, r.z, r.dir, 160);
    const urgent = ahead < r.speed * (0.2 + t.think * 1.6) + 3;
    const options = ([0, -1, 1] as const).map((side) => {
      const dir = side ? turned(r.dir, side) : r.dir, d = side ? sim.look(r, r.x, r.z, dir, 160) : ahead;
      const [dx, dz] = DIRS[dir];
      let score = Math.min(d, t.see) * 1.4;
      if (d < 7) score -= 220;
      if (t.area && d > 5) {
        const step = Math.min(d - 2, 7);
        const room = map.room(r.x + dx * step, r.z + dz * step);
        score += Math.min(room, 420) * 0.34;
        if (room < 26) score -= 120;
      }
      if (!side) score += urgent ? -30 : 20;
      return { side, d, dir, score };
    });

    const prey = sim.time > 4 ? this.prey(sim, r) : null; // settle in before hunting
    if (prey) {
      // Aim for a spot in front of them, so the wall lands across their path.
      const [px, pz] = DIRS[prey.dir], far = Math.hypot(prey.x - r.x, prey.z - r.z);
      const lead = clamp(far * 0.75, 10, 46), tx = prey.x + px * lead, tz = prey.z + pz * lead;
      for (const o of options) {
        const [dx, dz] = DIRS[o.dir];
        const gain = ((tx - r.x) * dx + (tz - r.z) * dz) / (Math.hypot(tx - r.x, tz - r.z) || 1);
        if (o.d > 14) o.score += gain * 44 * t.hunt * clamp(90 / (far + 20), 0.3, 1.5);
      }
    }
    if (sim.time > this.weave) { this.weave = sim.time + 1.5 + Math.random() * 4; const o = options[1 + Math.floor(Math.random() * 2)]; if (o.d > 40) o.score += 26 * this.mood; }

    options.sort((a, b) => b.score - a.score);
    const best = options[0];
    if (best.side) sim.turn(r.id, best.side);

    const trapped = options.every((o) => o.d < 12);
    if (trapped && best.d < 9 && this.skill !== "easy" && r.heat >= HEAT.breakCost) sim.breaker(r.id);
    const racing = !!prey && Math.hypot(prey.x - r.x, prey.z - r.z) < 60 && best.d > 60;
    sim.hold(r.id, r.heat > 35 && racing && this.skill !== "easy", !racing && best.d < 16);
  }

  private prey(sim: Sim, r: Rider) {
    let best: Rider | null = null, far = 110;
    for (const o of sim.riders) {
      if (!o.alive || o.id === r.id || (sim.teams && o.team === r.team)) continue;
      const d = Math.hypot(o.x - r.x, o.z - r.z);
      if (d < far) { far = d; best = o; }
    }
    return best;
  }
}
