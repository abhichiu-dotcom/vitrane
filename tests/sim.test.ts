import test from "node:test";
import assert from "node:assert/strict";
import { Sim } from "../shared/sim.ts";
import { Bot, Map2D, type Skill } from "../shared/ai.ts";
import { arenas } from "../shared/arenas.ts";
import { DIRS, HEAT, SHRINK, turned, type Dir } from "../shared/config.ts";

const open = { ...arenas[0], blocks: [] };
const make = (n = 2, bot = true, teams = false) => new Sim(open, Array.from({ length: n }, (_, i) => ({ id: i, team: i % 2, bot })), teams);
const place = (s: Sim, id: number, x: number, z: number, dir: Dir) => { const r = s.rider(id)!; Object.assign(r, { x, z, dir }); Object.assign(r.live, { x1: x, z1: z, x2: x, z2: z }); return r; };
const steps = (s: Sim, n: number) => { for (let i = 0; i < n; i++) s.step(); };

test("left and right are what the rider sees", () => {
  // facing +z with y up, right is -x
  assert.deepEqual(DIRS[turned(0, 1)], [-1, 0]); assert.deepEqual(DIRS[turned(0, -1)], [1, 0]);
});
test("bikes never stop", () => { const s = make(); s.hold(0, false, true); steps(s, 60); assert.ok(s.rider(0)!.speed >= 26.9); });
test("the edge ends your ride", () => { const s = make(); place(s, 0, 0, 100, 0); steps(s, 60); const r = s.rider(0)!; assert.equal(r.alive, false); assert.equal(s.events.find((e) => e[0] === "o")![3], "edge"); });
test("cut corners are walls too", () => { const s = make(); place(s, 0, 80, 60, 0); steps(s, 90); assert.equal(s.rider(0)!.alive, false); assert.ok(s.rider(0)!.z < 101); });
test("another rider's glass ends your ride and pays them", () => {
  const s = make(); place(s, 0, -30, 0, 1); place(s, 1, 0, -40, 0); steps(s, 20); place(s, 1, 0, -40, 0); s.rider(1)!.live.z2 = 40; s.rider(1)!.z = 40;
  const heat = s.rider(1)!.heat; steps(s, 60);
  const o = s.events.find((e) => e[0] === "o" && e[1] === 0)!; assert.equal(o[2], 1); assert.equal(o[3], "wall"); assert.equal(s.rider(1)!.kills, 1); assert.ok(s.rider(1)!.heat > heat);
});
test("three quick turns the same way hit your own glass", () => {
  const s = make(); place(s, 0, 0, 0, 0); place(s, 1, -100, 0, 0); steps(s, 40);
  for (let i = 0; i < 3; i++) { s.turn(0, 1); steps(s, 14); } steps(s, 30);
  assert.equal(s.events.find((e) => e[0] === "o" && e[1] === 0)![3], "own");
});
test("fast bikes can't jump through thin glass", () => {
  for (let k = 0; k < 40; k++) { const s = make(); place(s, 0, -30 - k * 0.13, 0, 1); s.rider(0)!.boost = true; s.rider(0)!.heat = 100; const w = place(s, 1, 0, -20, 0); w.live.z2 = 20; w.z = 20; steps(s, 60); assert.equal(s.rider(0)!.alive, false); assert.ok(Math.abs(s.rider(0)!.x) < 0.01); }
});
test("breaking cuts one hole and costs heat", () => {
  const s = make(); const r = place(s, 0, -12, 0, 1); r.heat = 100; const w = place(s, 1, 0, -20, 0); w.live.z2 = 40; w.z = 40;
  assert.equal(s.breaker(0), true); assert.ok(r.heat <= 100 - HEAT.breakCost); steps(s, 25);
  assert.equal(r.alive, true); assert.ok(r.x > 0); assert.ok(s.events.some((e) => e[0] === "c"));
  assert.equal(s.segs.filter((q) => q.owner === 1).length, 2); assert.equal(s.breaker(0), false);
  const live = s.rider(1)!.live; assert.equal(live.z2, s.rider(1)!.z);
});
test("riding close to glass fills heat and adds speed", () => {
  const a = make(), b = make(); for (const s of [a, b]) { place(s, 0, 0, -60, 0); place(s, 1, -100, 0, 0); }
  const w = place(a, 1, 1.5, -100, 0); w.live.z2 = 100; w.z = 100; w.speed = 0; w.crash = { until: 99, by: -1, cause: "edge", x: 0, z: 0, far: 0 };
  steps(a, 45); steps(b, 45); assert.ok(a.rider(0)!.heat > b.rider(0)!.heat + 8); assert.ok(a.rider(0)!.speed > b.rider(0)!.speed + 3);
});
test("a crash clears that rider's glass", () => { const s = make(3); place(s, 0, 0, 100, 0); steps(s, 60); assert.equal(s.segs.some((q) => q.owner === 0), false); });
test("a late turn counts from where it was made, within limits", () => {
  const s = make(2, false); const r = place(s, 0, 0, 0, 0); place(s, 1, -100, 0, 0); steps(s, 30); const said = r.z - 3;
  s.turn(0, 1, said); s.step(); assert.ok(Math.abs(r.live.z1 - said) < 0.01); assert.ok(Math.abs(r.x) > 2.9);
  const c = make(2, false); const q = place(c, 0, 0, 0, 0); place(c, 1, -100, 0, 0); steps(c, 60); const z = q.z; c.turn(0, 1, 1); c.step(); assert.ok(z - q.live.z1 < 9, "can't claim a turn from long ago");
});
test("a turn made just before the wall still saves you, one made after doesn't", () => {
  const run = (claim: number) => { const s = make(2, false); const r = place(s, 0, -10, 0, 1); const w = place(s, 1, 0, -30, 0); w.live.z2 = 40; w.z = 40; while (!r.crash && s.tick < 200) s.step(); s.turn(0, 1, claim); steps(s, 30); return r.alive; };
  assert.equal(run(-2), true); assert.equal(run(2), false);
});
test("the arena closes in", () => { const s = make(); s.tick = (SHRINK.start + 10) * 60; const h = s.half; s.step(); assert.ok(s.half < h); });
test("teams: the last team standing wins", () => { const s = make(4, true, true); s.remove(1); assert.equal(s.winner(), null); s.remove(3); assert.equal(s.winner(), 0); });
test("two riders meeting nose to nose both go out", () => { const s = make(); place(s, 0, -20, 0, 1); place(s, 1, 20, 0, 3); steps(s, 60); assert.equal(s.winner(), -1); });

for (const arena of arenas) test(`bots play whole matches in ${arena.name}, better bots win more`, () => {
  const wins: Record<Skill, number> = { easy: 0, normal: 0, hard: 0 }; let total = 0, cost = 0, steps = 0, busiest = 0;
  for (let m = 0; m < 90; m++) {
    const skills: Skill[] = ["easy", "hard", "normal", "hard", "easy", "normal"].sort(() => Math.random() - 0.5) as Skill[];
    const s = new Sim(arena, skills.map((_, i) => ({ id: i, team: 0, bot: true }))), bots = skills.map((k, i) => new Bot(i, k)), map = new Map2D();
    const t0 = performance.now();
    while (s.winner() === null && s.tick < 60 * 200) { if (s.tick % 8 === 0) map.build(s); bots.forEach((b) => b.think(s, map)); s.step(); steps++; }
    cost += performance.now() - t0; busiest = Math.max(busiest, s.segs.length);
    assert.notEqual(s.winner(), null, "every match ends"); const w = s.winner()!; if (w >= 0) wins[skills[w]]++; total += s.time;
  }
  console.log(`${arena.name}: wins ${JSON.stringify(wins)}, average ${(total / 90).toFixed(0)}s, ${(cost / steps).toFixed(3)} ms per step`);
  assert.ok(wins.hard > wins.easy);
});
