/** Plays matches through a slow, uneven connection and checks that the player's screen tells the truth. */
import test from "node:test";
import assert from "node:assert/strict";
import { DT, SPEED } from "../shared/config.ts";
import { Room } from "../shared/room.ts";
import { fresh } from "../shared/progress.ts";
import type { ModeId } from "../shared/modes.ts";
import type { ToClient, ToServer } from "../shared/protocol.ts";
import { World } from "../client/game/world.ts";

function play(mode: ModeId, delay: number, jitter: number, seconds = 30) {
  let clock = 0, world: World | null = null, you = 0;
  const down: { at: number; m: ToClient }[] = [], up: { at: number; m: ToServer }[] = [];
  let lastDown = 0, lastUp = 0; const later = (last: number) => Math.max(last, clock + delay + Math.random() * jitter); // sockets keep order
  const room = new Room("TEST", "private", { mode, rounds: 1, bots: 5, skill: "normal", arena: "saltmirror" });
  const me = room.add(fresh("Me"), (m) => down.push({ at: (lastDown = later(lastDown)), m: structuredClone(m) })); room.begin(); you = me.id;
  const truth = new Map<number, Map<number, [number, number, number]>>(), mine: number[] = [], theirs: number[] = [], glass: number[] = []; let life = -1, inputs = 0, late = 0, jumps = 0, frames = 0, px = 0, pz = 0, pyaw = 0, twist = 0, wait = 0, steer = 0, ghost = 0;
  const seen: { k: number; id: number; x: number; z: number; life: number }[] = [];
  for (let i = 0; i < seconds * 60; i++) {
    clock += DT; while (up[0]?.at <= clock) { const m = up.shift()!.m; if (m.t === "in" && room.sim && m.k <= room.sim.tick) late++; room.handle(me, m); }
    room.step(); const sim = room.sim; if (sim) truth.set(sim.tick, new Map(sim.riders.filter((r) => r.alive).map((r) => [r.id, [r.x, r.z, r.trail.id]])));
    while (down[0]?.at <= clock) {
      const m = down.shift()!.m;
      if (m.t === "go") { world = new World(m, you); world.rtt = delay * 2 + jitter; world.send = (k, c) => { inputs++; up.push({ at: (lastUp = later(lastUp)), m: { t: "in", k, s: c.steer, b: c.boost, d: c.slow } }); }; world.onEvent = (e) => { if (e.t === "out" && e.r === world!.me && e.cause !== "left" && world!.time > 1) { if (!e.r.stuck && world!.field.nearest(-1, 0, e.r.now.x, e.r.now.z, e.r.now.yaw, 3) === null) ghost++; } }; }
      else if (m.t === "s") world?.snapshot(m);
    }
    if (room.phase === "over") break; if (!world) continue; world.update(DT); const r = world.me!; if (!world.started || !r.alive) continue; frames++;
    if (r.trail.id !== life) { life = r.trail.id; px = r.x; pz = r.z; pyaw = r.yaw; } if (frames > 1 && Math.hypot(r.x - px, r.z - pz) > (SPEED.boost + SPEED.draft) * DT * 1.25 + 0.05) jumps++; if (frames > 1) twist = Math.max(twist, Math.abs(r.yaw - pyaw)); px = r.x; pz = r.z; pyaw = r.yaw;
    for (const q of world.racers) if (q.alive && !q.stuck) seen.push({ k: world.clock - 1, id: q.id, x: q.x, z: q.z, life: q.trail.id });
    for (const q of world.racers) { const s = sim!.rider(q.id)!; if (q.alive && s.alive && q.trail.id === s.trail.id && q.trail.pts.length > 1) { const p = q.trail.pts.at(-1)!, o = s.trail.pts.find((t) => t[3] === p[3]); glass.push(o ? Math.hypot(o[0] - p[0], o[1] - p[1]) : 99); } }
    if (--wait < 0) { const f = world.clear(r, r.now.yaw, 80), L = world.clear(r, r.now.yaw + 0.9, 80), R = world.clear(r, r.now.yaw - 0.9, 80); steer = f < 30 ? (L > R ? -1 : 1) : Math.random() < 0.12 ? Math.floor(Math.random() * 3) - 1 : steer && f > 45 ? 0 : steer; world.control({ steer, boost: r.heat > 60 && f > 60, slow: f < 12 }); wait = 5; }
  }
  for (const s of seen) { const a = truth.get(Math.floor(s.k))?.get(s.id), b = truth.get(Math.floor(s.k) + 1)?.get(s.id); if (!a || !b || a[2] !== s.life || b[2] !== s.life) continue; const f = s.k % 1, d = Math.hypot(a[0] + (b[0] - a[0]) * f - s.x, a[1] + (b[1] - a[1]) * f - s.z); (s.id === you ? mine : theirs).push(d); }
  return { mine, theirs, glass, inputs, late, jumps, frames, twist, ghost };
}
const pct = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] ?? 0;

for (const mode of ["classic", "arcade"] as const) for (const [name, delay, jitter] of [["in this browser", 0, 0], ["on a good connection", 0.02, 0.01], ["80 ms away", 0.08, 0.02], ["on a poor connection", 0.12, 0.05]] as const) {
  test(`what you see matches the server in ${mode}, ${name}`, () => {
    const N = 25, all = Array.from({ length: N }, () => play(mode, delay, jitter)), sum = (f: (r: ReturnType<typeof play>) => number) => all.reduce((n, r) => n + f(r), 0), mine = all.flatMap((r) => r.mine), theirs = all.flatMap((r) => r.theirs), glass = Math.max(...all.map((r) => Math.max(0, ...r.glass)));
    console.log(`  you: ${(pct(mine, 0.5) * 100).toFixed(1)} cm typical, ${(pct(mine, 0.99) * 100).toFixed(1)} cm at worst (99%). others: ${(pct(theirs, 0.5) * 100).toFixed(1)} / ${(pct(theirs, 0.95) * 100).toFixed(0)} cm. ${sum((r) => r.late)} of ${sum((r) => r.inputs)} inputs late, ${sum((r) => r.jumps)} jumps in ${sum((r) => r.frames)} frames, sharpest ${Math.max(...all.map((r) => r.twist)).toFixed(3)} rad, ${sum((r) => r.ghost)} unexplained crashes`);
    assert.equal(glass, 0, "everyone has exactly the same glass"); assert.ok(pct(mine, 0.99) < 0.3, "your bike is where the server says"); assert.ok(pct(theirs, 0.95) < (delay > 0.1 ? 5 : 2), "other bikes are close to where the server says"); assert.ok(sum((r) => r.jumps) / sum((r) => r.frames) < 0.003, "your bike never jumps"); assert.ok(sum((r) => r.late) / sum((r) => r.inputs) < 0.12); assert.ok(sum((r) => r.ghost) <= 2, "no crash comes out of nowhere");
  });
}
