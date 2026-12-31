import test from "node:test";
import assert from "node:assert/strict";
import { Sim } from "../shared/sim.ts";
import { Bot, Map2D, type Skill } from "../shared/ai.ts";
import { arenas } from "../shared/arenas.ts";
import { DT, HEAT, SHRINK, SPEED, turnRate } from "../shared/config.ts";
import { Field, between, type Pt } from "../shared/trail.ts";

const open = { ...arenas[0], blocks: [] }, Q = Math.PI / 2;
const make = (n = 2, teams = false) => new Sim(open, Array.from({ length: n }, (_, i) => ({ id: i, team: i % 2, bot: true })), { sides: teams ? 2 : 0 });
let trails = 0;
/** Puts a rider somewhere with a fresh trail. */
const place = (s: Sim, id: number, x: number, z: number, yaw: number) => { const r = s.rider(id)!; s.field.dropAll(id); Object.assign(r, { x, z, yaw, w: 0, bar: 0, along: 0 }); r.trail = s.field.start(1000 + ++trails, id, [x, z, yaw, 0]); return r; };
/** A straight wall that belongs to rider id, who is parked far away. */
const wall = (s: Sim, id: number, x0: number, z0: number, x1: number, z1: number) => { const r = place(s, id, x0, z0, Math.atan2(x1 - x0, z1 - z0)), len = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(len / 10); for (let i = 1; i <= n; i++) s.field.lay(r.trail, [x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n, r.yaw, len * i / n]); r.trail.tail = []; r.alive = false; return r; };
const steps = (s: Sim, n: number, each?: () => void) => { for (let i = 0; i < n; i++) { s.step(); each?.(); } };

test("left and right are what the rider sees", () => { // facing +z with y up, right is -x
  for (const side of [-1, 1]) { const s = make(), r = place(s, 0, 0, 0, 0); s.input(0, side, false, false); steps(s, 30); assert.equal(Math.sign(r.x), -side); }
});
test("a held key bends the path into a smooth arc: nothing ever snaps", () => {
  const s = make(), r = place(s, 0, 0, -40, 0); steps(s, 10); s.input(0, -1, false, false); let yaw = r.yaw, w = r.w, x = r.x, z = r.z, most = 0, jerk = 0, slip = 0;
  steps(s, 60, () => { most = Math.max(most, Math.abs(r.yaw - yaw)); jerk = Math.max(jerk, Math.abs(r.w - w)); slip = Math.max(slip, Math.abs(Math.atan2(r.x - x, r.z - z) - (yaw + r.yaw) / 2)); yaw = r.yaw; w = r.w; x = r.x; z = r.z; });
  assert.ok(most < 0.06, `heading changed ${most} rad in one tick`); assert.ok(jerk < 0.35, `turning rate jumped ${jerk}`); assert.ok(slip < 0.01, "the bike travels where it points"); assert.ok(r.yaw > Q, "but it does get round");
});
test("letting go settles the bike; reversing passes smoothly through straight", () => {
  const s = make(), r = place(s, 0, 0, -40, 0); s.input(0, -1, false, false); steps(s, 25); const w = r.w; s.input(0, 0, false, false); s.step(); assert.ok(r.w > w * 0.8, "not at once"); steps(s, 45); assert.ok(Math.abs(r.w) < 0.02, "but soon");
  s.input(0, 1, false, false); steps(s, 20); s.input(0, -1, false, false); let last = r.w; steps(s, 40, () => { assert.ok(r.w >= last - 1e-9 && r.w - last < 0.7); last = r.w; }); assert.ok(r.w > 2);
});
test("speed widens the arc and braking tightens it", () => {
  const radius = (boost: boolean, slow: boolean) => { const s = make(), r = place(s, 0, 0, 0, 0); s.half = 900; s.input(0, 0, boost, slow); steps(s, 90, () => (r.heat = 100)); s.input(0, 1, boost, slow); steps(s, 40, () => (r.heat = 100)); return r.speed / Math.abs(r.w); };
  const [slow, cruise, fast] = [radius(false, true), radius(false, false), radius(true, false)]; console.log(`  turning radius ${slow.toFixed(1)} / ${cruise.toFixed(1)} / ${fast.toFixed(1)} m`); assert.ok(slow < cruise * 0.75 && cruise * 1.8 < fast);
});
test("the trail is the path: every point the bike passed lies on the drawn curve", () => {
  const s = make(), r = place(s, 0, 0, 0, 0), was: Pt[] = []; s.half = 900; s.field.sweep = () => null; let k = 0;
  steps(s, 600, () => { was.push([r.x, r.z, r.yaw, r.along]); if (++k % 23 === 0) s.input(0, [-1, 0, 1, 0.4, -0.6][Math.floor(Math.random() * 5)], Math.random() < 0.3, false); });
  const pts = r.trail.pts; let worst = 0, bend = 0; for (let i = 1; i < pts.length; i++) bend = Math.max(bend, Math.abs(pts[i][2] - pts[i - 1][2]));
  for (const p of was) { const i = pts.findIndex((q) => q[3] >= p[3]); if (i < 1) continue; const q = between(pts[i - 1], pts[i], (p[3] - pts[i - 1][3]) / (pts[i][3] - pts[i - 1][3])); worst = Math.max(worst, Math.hypot(p[0] - q[0], p[1] - q[1])); }
  console.log(`  ${pts.length} points for ${r.along.toFixed(0)} m, worst ${(worst * 1000).toFixed(1)} mm off`); assert.ok(worst < 0.02); assert.ok(bend < 0.16);
});
test("bikes never stop", () => { const s = make(); s.input(0, 0, false, true); steps(s, 60); assert.ok(s.rider(0)!.speed >= SPEED.slow - 0.1); });
test("the edge ends your ride", () => { const s = make(); place(s, 0, 0, 100, 0); steps(s, 60); assert.equal(s.rider(0)!.alive, false); assert.equal(s.events.find((e) => e[0] === "o")![3], "edge"); });
test("cut corners are walls too", () => { const s = make(); place(s, 0, 70, 50, Math.PI / 4); steps(s, 90); const r = s.rider(0)!; assert.equal(r.alive, false); assert.ok(r.x + r.z < 181); });
test("another rider's glass ends your ride", () => {
  const s = make(3), k = wall(s, 1, 0, -40, 0, 40); k.heat = 20; place(s, 0, -30, 0, Q); steps(s, 60);
  const o = s.events.find((e) => e[0] === "o" && e[1] === 0)!; assert.equal(o[2], 1); assert.equal(o[3], "wall"); assert.deepEqual(s.outs.map((x) => [x.id, x.by]), [[0, 1]]); assert.equal(k.heat, 20);
});
test("a full circle meets your own glass", () => { const s = make(); place(s, 0, 0, 0, 0); s.input(0, 1, false, false); steps(s, 240); assert.equal(s.events.find((e) => e[0] === "o" && e[1] === 0)![3], "own"); });
test("nobody passes through thin glass, at any speed or angle, straight or curved", () => {
  for (let k = 0; k < 300; k++) {
    const s = make(3), w = place(s, 1, 0, 0, 0), a = Math.random() * 6.28, R = 25; let p: Pt = [R, 0, Math.PI, 0]; w.trail = (s.field.dropAll(1), s.field.start(9999, 1, p)); for (let i = 1; i <= 74; i++) { const t = i * 0.085; p = [Math.cos(t) * R, -Math.sin(t) * R, Math.PI + t, t * R]; s.field.lay(w.trail, p); } w.trail.tail = []; w.alive = false; // a ring of glass
    const r = place(s, 0, Math.random() * 6, Math.random() * 6, a); r.speed = 24 + Math.random() * 43; r.heat = 100; s.input(0, 0, k % 2 === 0, false); steps(s, 120); assert.equal(r.alive, false, `escaped at ${r.x}, ${r.z}`); assert.ok(Math.abs(Math.hypot(r.x, r.z) - R) < 0.3);
  }
});
test("breaking cuts one hole, wider for a glancing hit, and costs heat", () => {
  const s = make(3); wall(s, 1, 0, -60, 0, 60); const r = place(s, 0, -12, 0, Q); r.heat = 100; assert.equal(s.breaker(0), true); assert.ok(r.heat <= 100 - HEAT.breakCost); steps(s, 25);
  assert.equal(r.alive, true); assert.ok(r.x > 0); const c = s.rider(1)!.trail.cuts; assert.equal(c.length, 1); assert.ok(Math.abs(c[0][1] - c[0][0] - 6.8) < 0.1); assert.equal(s.breaker(0), false);
  s.remove(0); const q = place(s, 2, -10, 1, Q); steps(s, 40); assert.equal(q.alive, true, "the hole is open to everyone"); const z = place(s, 2, -10, 8, Q); z.alive = true; steps(s, 40); assert.equal(z.alive, false, "the rest still stands");
});
test("riding close to glass fills heat and adds speed", () => {
  const go = (x: number) => { const s = make(3); wall(s, 1, x, -110, x, 110); const r = place(s, 0, 0, -80, 0); steps(s, 60); return r; }; const a = go(1), b = go(30); assert.ok(a.alive); assert.ok(a.heat > b.heat + 8); assert.ok(a.speed > b.speed + 3);
});
test("hands off beside a wall, the bike lines up with it; steering always wins", () => {
  for (const x of [2.5, -2.5]) { const s = make(3); wall(s, 1, x, -110, x, 110); const r = place(s, 0, 0, -90, Math.sign(x) * 0.13); steps(s, 170); assert.ok(r.alive, "skims along"); assert.ok(Math.abs(r.x) < 2.35); const t = place(s, 0, 0, -90, 0); t.alive = true; s.input(0, -Math.sign(x), false, false); steps(s, 60); assert.equal(t.alive, false); }
});
test("a crash clears that rider's glass", () => { const s = make(3); place(s, 0, 0, 100, 0); steps(s, 60); assert.equal([...s.field.trails.values()].some((t) => t.owner === 0), false); assert.equal([...s.field.all()].some((q) => q.owner === 0), false); });
test("controls count from the tick they were made for, and never from the past", () => {
  const run = (sent: number, k: number) => { const s = make(), r = place(s, 0, 0, -60, 0); steps(s, sent); s.input(0, 1, false, false, k); steps(s, 60 - sent); return r.yaw; };
  assert.equal(run(10, 20), run(19, 20)); assert.ok(run(30, 20) > run(20, 20)); assert.equal(run(30, 5), run(30, 31)); assert.equal(run(10, NaN), run(10, 0));
  const s = make(); s.input(0, 1e9, false, false); assert.equal(s.rider(0)!.steer, 1); s.input(0, NaN, false, false); assert.equal(s.rider(0)!.steer, 1);
});
test("the arena closes in", () => { const s = make(); s.tick = (SHRINK.start + 10) * 60; const h = s.half; s.step(); assert.ok(s.half < h); });
test("teams: the last team standing wins", () => { const s = make(4, true); s.remove(1); assert.equal(s.winner(), null); s.remove(3); assert.equal(s.winner(), 0); });
test("once it is decided, the winner can't lose by clipping a wall", () => { const s = make(); place(s, 0, 0, 95, 0); s.remove(1); s.over = true; steps(s, 90); assert.equal(s.winner(), 0); assert.ok(s.rider(0)!.z < 120.5); });
test("two riders meeting nose to nose both go out", () => { const s = make(); place(s, 0, -20, 0, Q); place(s, 1, 20, 0, -Q); steps(s, 60); assert.equal(s.winner(), -1); });
test("looking along a ray finds what a ride along it would hit", () => { const f = new Field(open); assert.ok(Math.abs(f.look(-1, 0, 0, 0, 0, 400) - (120 - 0.2)) < 0.01); assert.ok(turnRate(36) * DT < 0.05); });

for (const arena of arenas) test(`bots play whole matches in ${arena.name}, better bots win more`, () => {
  const wins: Record<Skill, number> = { easy: 0, normal: 0, hard: 0 }, why: Record<string, number> = {}; let total = 0, cost = 0, steps = 0, busiest = 0, worst = 0; const N = Number(process.env.N ?? 60);
  for (let m = 0; m < N; m++) {
    const skills: Skill[] = ["easy", "hard", "normal", "hard", "easy", "normal"].sort(() => Math.random() - 0.5) as Skill[];
    const s = new Sim(arena, skills.map((_, i) => ({ id: i, team: 0, bot: true }))), bots = skills.map((k, i) => new Bot(i, k)), map = new Map2D();
    while (s.winner() === null && s.tick < 60 * 200) { const t0 = performance.now(); if (s.tick % 8 === 0) map.build(s); bots.forEach((b) => b.think(s, map)); s.step(); steps++; const t = performance.now() - t0; cost += t; worst = Math.max(worst, t); }
    busiest = Math.max(busiest, [...s.field.trails.values()].reduce((n, t) => n + t.pts.length, 0)); for (const e of s.events) if (e[0] === "o") why[e[3]] = (why[e[3]] ?? 0) + 1;
    assert.notEqual(s.winner(), null, "every match ends"); const w = s.winner()!; if (w >= 0) wins[skills[w]]++; total += s.time;
  }
  console.log(`  ${arena.name}: wins ${JSON.stringify(wins)}, ends ${JSON.stringify(why)}, average ${(total / N).toFixed(0)}s, ${(cost / steps).toFixed(3)} ms per step (worst ${worst.toFixed(1)}), ${busiest} points`);
  assert.ok(wins.hard > wins.easy);
});
