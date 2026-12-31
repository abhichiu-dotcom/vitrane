/** Scoring, respawns, modes and the course of a match, played out against the same Room the server runs. */
import test from "node:test";
import assert from "node:assert/strict";
import { Room, type Member } from "../shared/room.ts";
import { Sim, type Out } from "../shared/sim.ts";
import { AWARDS, POINTS, Tally, type Card } from "../shared/score.ts";
import { rulesOf } from "../shared/modes.ts";
import { DT, GLASS, RESPAWN, SAFE, TICK } from "../shared/config.ts";
import { arenas } from "../shared/arenas.ts";
import { boardPoints, fresh, record, type Outcome } from "../shared/progress.ts";
import { Bot, Map2D } from "../shared/ai.ts";
import type { Options, ToClient } from "../shared/protocol.ts";

const out = (id: number, by = -1, o: Partial<Out> = {}): Out => ({ id, by, cause: by >= 0 ? "wall" : "edge", bot: false, idle: false, byAlive: true, helped: [], ...o });
const tally = (mode: string, n = 4) => { const t = new Tally(rulesOf(mode)); for (let i = 0; i < n; i++) t.enter(i, i % 2, 0); return t; };
const score = (t: Tally, id: number) => t.cards.get(id)!.score;

test("eliminations, streaks and first break add up", () => {
  const t = tally("arcade"); t.outs([out(1, 0)], 5, 200); assert.equal(score(t, 0), POINTS.kill + AWARDS.first.points);
  t.outs([out(2, 0)], 6, 200); t.outs([out(3, 0)], 7, 200); assert.equal(score(t, 0), 300 + AWARDS.first.points + AWARDS.double.points + AWARDS.triple.points); assert.equal(t.cards.get(0)!.streak, 3);
  t.outs([out(0, 3)], 8, 200); const c = t.cards.get(0)!; assert.equal(c.streak, 0); assert.equal(c.bestStreak, 3); assert.equal(c.deaths, 1); assert.equal(score(t, 3), 100 + AWARDS.payback.points + AWARDS.shutdown.points);
});
test("two riders who take each other out in the same tick are both paid, once", () => { const t = tally("arcade"); t.outs([out(0, 1), out(1, 0)], 5, 200); for (const id of [0, 1]) { const c = t.cards.get(id)!; assert.deepEqual([c.kills, c.deaths, c.streak], [1, 1, 0]); } });
test("hitting your own glass or the rim pays nobody, unless someone crowded you into it", () => { const t = tally("arcade"); t.outs([out(0, 0, { cause: "own" }), out(1)], 5, 200); assert.equal([0, 1, 2, 3].reduce((n, i) => n + score(t, i), 0), 0); t.outs([out(2, -1, { helped: [3] })], 6, 200); assert.equal(score(t, 3), POINTS.assist); });
test("farming one rider, or one who isn't playing, pays less and builds no streak", () => {
  const t = tally("arcade"); for (let i = 0; i < 6; i++) t.outs([out(1, 0)], 5 + i, 200); const c = t.cards.get(0)!; assert.ok(c.score < 100 * 3.2 + 25 + 50 + 100); assert.equal(c.streak, 3); t.outs([out(2, 0)], 20, 200); assert.equal(c.streak, 4, "someone else counts in full again");
  const q = tally("arcade"); q.outs([out(1, 0, { idle: true })], 5, 200); assert.equal(score(q, 0), 25 + AWARDS.first.points); assert.equal(q.cards.get(0)!.streak, 0);
});
test("survival pays every 30 seconds of one life, and the minute only once a match", () => { const t = tally("arcade"); for (let s = 1; s <= 95; s++) t.survive([0], s); assert.equal(score(t, 0), 75 + AWARDS.survivor.points); t.outs([out(0)], 96, 100); t.born(0, 100); for (let s = 100; s <= 165; s++) t.survive([0], s); assert.equal(score(t, 0), 125 + AWARDS.survivor.points); assert.equal(Math.round(t.cards.get(0)!.time), 96); });
test("last second counts in the final ten seconds only", () => { const t = tally("arcade"); t.outs([out(1, 0)], 5, 11); t.outs([out(2, 0)], 6, 9); assert.equal(t.cards.get(0)!.awards.lastSecond, 1); });
test("sides: points add up for the team, and your own side costs you", () => { const t = tally("teams"); t.outs([out(1, 0)], 5, 200); t.outs([out(3, 2)], 6, 200); assert.equal(t.team(0), score(t, 0) + score(t, 2)); assert.equal(t.winner(), 0); const before = score(t, 0); t.outs([out(2, 0)], 7, 200); assert.equal(score(t, 0), before + POINTS.betray); assert.equal(t.cards.get(0)!.kills, 1); });

/* ---------- respawning ---------- */

const bots = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i, team: i % 2, bot: true }));
test("crash, wait, come back on a new trail while the old glass still stands", () => {
  const s = new Sim(arenas[0], bots(2), rulesOf("arcade")), r = s.rider(0)!; while (r.alive) s.step(); const old = r.trail, t = s.time, len = s.field.length(old); assert.ok(s.field.trails.has(old.id)); assert.equal(s.outs.filter((o) => o.id === 0).length, 1);
  while (!r.alive) s.step(); assert.ok(s.time - t >= RESPAWN.wait - 0.05 && s.time - t < RESPAWN.wait + 1); assert.notEqual(r.trail.id, old.id); assert.ok(s.field.trails.has(old.id)); assert.ok(s.field.length(old) >= len); assert.equal(s.riders.length, 2, "no second copy of anyone"); assert.equal([...s.field.trails.values()].filter((q) => q.owner === 0).length, 2);
});
test("protection: through glass unharmed, no glass laid, over by itself", () => {
  const s = new Sim({ ...arenas[0], blocks: [] }, bots(3), rulesOf("arcade")), r = s.rider(0)!; s.half = 1000; s.field.dropAll(1); s.field.dropAll(2); s.rider(1)!.alive = s.rider(2)!.alive = false; s.rider(1)!.backAt = s.rider(2)!.backAt = 1e9;
  Object.assign(r, { x: 0, z: 0, yaw: 0, along: 0, safeUntil: s.tick + 180, bornAt: s.tick }); r.trail = s.field.start(500, 0, [0, 0, 0, 0]); const w = s.field.start(501, 1, [-40, 30, Math.PI / 2, 0]); s.field.lay(w, [40, 30, Math.PI / 2, 80]); w.tail = [];
  for (let i = 0; i < 150; i++) s.step(); assert.ok(r.alive && r.z > 60, "rode through a wall"); assert.equal(s.breaker(0), false); assert.ok(r.trail.gone >= r.along - 1, "nothing standing behind them"); const from = r.along; for (let i = 0; i < 60; i++) s.step(); assert.equal(r.safeUntil, 0); assert.ok(s.events.some((e) => e[0] === "g")); assert.ok(r.trail.gone < r.along - 10 && r.trail.gone > from - 5, "glass again");
  const v = s.field.start(502, 1, [-40, r.z + 40, Math.PI / 2, 0]); s.field.lay(v, [40, r.z + 40, Math.PI / 2, 80]); v.tail = []; for (let i = 0; i < 90; i++) s.step(); assert.equal(s.outs.filter((o) => o.id === 0).length, 1, "and mortal again");
});
test("glass stands up to its limit over all lives, oldest first to go", () => {
  const s = new Sim(arenas[0], bots(1), rulesOf("arcade")), r = s.rider(0)!; s.field.sweep = () => null; let least = Infinity; for (let i = 0; i < 60 * 40; i++) { if (i % 40 === 0) s.input(0, [-1, 0, 1][Math.floor(Math.random() * 3)], false, false); s.step(); const sum = [...s.field.trails.values()].reduce((n, t) => n + s.field.length(t) - t.gone, 0); assert.ok(sum <= GLASS + 0.01); if (i > 1200) least = Math.min(least, sum); } assert.ok(least > GLASS - 15); assert.ok([...s.field.all()].length < 520, "the grid is cleaned too"); assert.ok(r.along > 1000);
});
test("places to come back are safe, in every arena, in the middle of real matches", () => {
  for (const arena of arenas) {
    const s = new Sim(arena, bots(8), rulesOf("arcade")), map = new Map2D(), ai = bots(8).map((b) => new Bot(b.id, "normal")); let n = 0, waits = 0, quick = 0; const born = new Map<number, number>(), died: number[] = [];
    for (let i = 0; i < TICK * 150; i++) {
      if (i % 15 === 0) map.build(s); ai.forEach((b) => b.think(s, map)); const before = s.riders.filter((r) => r.alive).map((r) => ({ id: r.id, x: r.x, z: r.z })); s.step();
      for (const e of s.events) if (e[0] === "s") { n++; const [, id, , x, z] = e, far = Math.min(...before.filter((o) => o.id !== id).map((o) => Math.hypot(o.x - x, o.z - z)), 999); assert.ok(far > SAFE.rider[1] - 2, `only ${far} m from a rider`); assert.ok(s.field.edge(x, z) > SAFE.rim[1] - 0.1); assert.ok(s.field.gap(x, z, 10) > SAFE.glass[1] - 1.5); born.set(id, s.time); }
      for (const o of s.outs) { const b = born.get(o.id); if (b !== undefined) { died.push(s.time - b); if (s.time - b < 3) quick++; } } for (const r of s.riders) if (!r.alive && s.time - r.outAt > 5) waits++; s.outs = []; s.events = [];
    }
    died.sort((a, b) => a - b); console.log(`  ${arena.name}: ${n} respawns, ${quick} out again within 3 s, typical life ${died[died.length >> 1]?.toFixed(1)} s, ${(waits / TICK).toFixed(1)} rider-seconds spent waiting for a place`); assert.ok(n > 30); assert.ok(quick / n < 0.03);
  }
});

/* ---------- whole matches ---------- */

function open(opts: Partial<Options>, people = 2, kind: "public" | "private" = "private") {
  const room = new Room("TEST", kind, { bots: 4, skill: "normal", ...opts }), got: ToClient[][] = [], paid: [Member, Outcome, number][] = []; room.onResult = (m, o, n) => paid.push([m, o, n]);
  const m = Array.from({ length: people }, (_, i) => { got.push([]); return room.add(fresh("P" + i), (x) => got[i].push(structuredClone(x))); }); return { room, got, paid, m };
}
const until = (room: Room, f: () => boolean, max = 700) => { for (let i = 0; i < max * TICK; i++) { if (f()) return; room.step(); } throw new Error("never happened, still in " + room.phase); };
const all = <T extends ToClient["t"]>(list: ToClient[], t: T) => list.filter((x) => x.t === t) as Extract<ToClient, { t: T }>[];

test("arcade: five minutes, highest score wins, every screen shows the same table", () => {
  const { room, got, paid, m } = open({ mode: "arcade", minutes: 5 }); room.begin(); until(room, () => room.phase === "over"); const end = all(got[0], "end")[0], go = all(got[0], "go")[0];
  assert.equal(go.end, 5 * 60 * TICK); assert.ok(end.time >= 300 && end.time < 300 + 50); const s = end.placings.map((p) => p.score); assert.deepEqual(s, [...s].sort((a, b) => b - a)); assert.equal(end.placings[0].id, end.winner); assert.ok(end.placings.some((p) => p.deaths > 3), "people came back");
  for (const g of got) { const cards = new Map(all(g, "go")[0].cards.map((c) => [c[0], c])); const sum = new Map<number, number>(); for (const x of all(g, "s")) { for (const c of x.c ?? []) cards.set(c[0], c); for (const [id, n] of x.g ?? []) sum.set(id, Math.max(0, (sum.get(id) ?? 0) + n)); } for (const p of end.placings) { assert.deepEqual(cards.get(p.id)!.slice(2, 5), [p.score, p.kills, p.deaths]); assert.equal(sum.get(p.id) ?? 0, p.score, "every point was announced"); } }
  assert.equal(paid.length, 2); assert.deepEqual(new Set(paid.map((x) => x[0])), new Set(m)); const deaths = end.placings.reduce((n, p) => n + p.deaths, 0), outs = all(got[0], "s").flatMap((x) => x.e ?? []).filter((e) => e[0] === "o").length; assert.equal(deaths, outs, "one death for each crash");
  console.log(`  ${end.placings.map((p) => `${p.name} ${p.score} (${p.kills}/${p.deaths}/${p.assists}, run ${p.bestStreak})`).join(", ")}`);
});
test("classic: rounds until someone has the majority, one life each, scores carry over", () => {
  for (let k = 0; k < 12; k++) {
    const { room, got } = open({ mode: "classic", rounds: 3 }); room.begin(); until(room, () => room.phase === "over"); const g = got[0], gos = all(g, "go"), end = all(g, "end")[0]; assert.ok(gos.length >= 2 && gos.length <= 3); assert.equal(all(g, "round").length, gos.length - 1); assert.ok(Math.max(...end.placings.map((p) => p.rounds)) === 2 || gos.length === 3);
    for (const p of end.placings) assert.ok(p.deaths <= gos.length); assert.ok(gos[1].cards.some((c) => c[2] > 0), "scores carry over"); assert.ok(!all(g, "s").flatMap((x) => x.e ?? []).some((e) => e[0] === "s"), "nobody comes back"); if (end.winner >= 0) assert.equal(end.placings[0].id, end.winner); assert.equal(end.placings[0].rounds, Math.max(...end.placings.map((p) => p.rounds)));
  }
});
test("team battle: even sides, the side with more points wins", () => { const { room, got } = open({ mode: "teams", minutes: 3 }); room.begin(); const n = [0, 0]; room.members.forEach((m) => n[m.team]++); assert.equal(n[0], n[1]); until(room, () => room.phase === "over"); const e = all(got[0], "end")[0]; for (const t of [0, 1]) { const ps = e.placings.filter((p) => p.team === t && p.awards), extra = t === e.winner ? ps.reduce((a, p) => a + POINTS.match + (p.awards.untouchable ? AWARDS.untouchable.points : 0), 0) : 0; assert.equal(e.sides[t], ps.reduce((a, p) => a + p.score, 0) - extra, "what they rode for, before the bonus for winning"); } assert.equal(e.sides[e.winner], Math.max(...e.sides)); assert.ok(e.placings.every((p) => p.won === (p.team === e.winner))); });
test("friendly fire is a choice", () => { for (const friendly of [false, true]) { const s = new Sim(arenas[0], bots(4), { ...rulesOf("teams"), friendly }), hit = s.field.sweep(s.rider(2)!.trail.id, 0, 0, -5, 0, 5); assert.equal(hit, null); const w = s.field.start(900, 0, [-5, 0, Math.PI / 2, 0]); s.field.lay(w, [5, 0, Math.PI / 2, 10]); w.tail = []; const mate = s.field.sweep(s.rider(2)!.trail.id, 0, 0, -5, 0, 5), foe = s.field.sweep(s.rider(1)!.trail.id, 0, 0, -5, 0, 5); assert.equal(!!mate, friendly); assert.ok(foe); } });
test("a tie at the end plays on until someone scores", () => { const { room, got } = open({ mode: "arcade", minutes: 3, bots: 0 }); room.begin(); until(room, () => room.phase === "live"); room.sim!.tick = 3 * 60 * TICK - 5; room.step(); for (const c of room.tally!.cards.values()) c.score = 500; until(room, () => all(got[0], "s").some((x) => x.x), 5); room.tally!.cards.get(room.members[0].id)!.score += 1; until(room, () => room.phase === "over", 5); assert.equal(all(got[0], "end")[0].winner, room.members[0].id); });
test("joining a running arcade match takes a computer rider's place, and gets a safe start", () => {
  const { room, got } = open({ mode: "arcade" }, 1, "public"); until(room, () => room.phase === "live"); for (let i = 0; i < 600; i++) room.step(); const before = room.members.length, late: ToClient[] = [], m = room.add(fresh("Late"), (x) => late.push(structuredClone(x))); assert.equal(room.members.length, before); assert.ok(all(late, "go")[0].trails!.length > 0); assert.ok(all(late, "go")[0].riders.some((r) => r.id === m.id && !r.alive && r.back));
  until(room, () => room.sim!.rider(m.id)!.alive, 12); assert.ok(all(got[0], "s").some((x) => x.e?.some((e) => e[0] === "j" && e[1] === m.id))); assert.equal(room.sim!.riders.filter((r) => !r.left).length, before);
});
test("leaving: counted as a loss once, never paid twice, and the match goes on", () => {
  const { room, paid, m } = open({ mode: "arcade", minutes: 3 }); room.begin(); until(room, () => room.phase === "live"); for (let i = 0; i < 900; i++) room.step(); room.leave(m[1]); room.leave(m[1]); assert.equal(paid.length, 1); assert.equal(paid[0][1].left, true); assert.equal(room.phase, "live"); until(room, () => room.phase === "over"); assert.equal(paid.length, 2); assert.equal(paid.filter((p) => p[0] === m[1]).length, 1);
  const p = fresh("Q"), e = record(p, paid[0][1]); assert.equal(e.total, 0); assert.equal(p.losses, 1);
});
test("a dropped connection keeps the seat and the score, and pays once", () => { const { room, paid, m, got } = open({ mode: "arcade", minutes: 3 }); room.begin(); until(room, () => room.phase === "live"); for (let i = 0; i < 1200; i++) room.step(); room.drop(m[0]); for (let i = 0; i < 300; i++) room.step(); const n = got[0].length; room.back(m[0], (x) => got[0].push(structuredClone(x))); const go = got[0].slice(n).find((x) => x.t === "go") as any; assert.equal(go.cards.length, room.tally!.cards.size); assert.equal(room.sim!.riders.filter((r) => r.id === m[0].id).length, 1); until(room, () => room.phase === "over"); assert.equal(paid.filter((p) => p[0] === m[0]).length, 1); });
test("matches in a row start clean, and the host can change mode or go back to the lobby", () => {
  const { room, got, paid, m } = open({ mode: "classic", rounds: 1 }); room.begin(); until(room, () => room.phase === "over"); room.handle(m[0], { t: "opts", opts: { mode: "teams", minutes: 3 } }); m.forEach((x) => room.handle(x, { t: "ready", v: true })); until(room, () => room.phase === "live", 10); assert.equal(room.opts.mode, "teams"); assert.ok(all(got[0], "go").at(-1)!.cards.every((c) => c[2] === 0)); until(room, () => room.phase === "over"); assert.equal(paid.length, 4); assert.notEqual(paid[0][2], paid[3][2]);
  room.handle(m[1], { t: "lobby" }); assert.equal(room.phase, "over", "only the host"); room.handle(m[0], { t: "lobby" }); assert.equal(room.phase, "lobby"); assert.equal(room.members.length, 2);
});
test("leaderboard points: beating people beats beating the computer, and a bad match can't hurt", () => { const o = (x: Partial<Outcome>): Outcome => ({ mode: "arcade", won: false, place: 6, of: 6, score: 0, kills: 0, humanKills: 0, deaths: 4, assists: 0, bestStreak: 0, time: 100, life: 50, people: 1, left: false, ...x }); assert.equal(boardPoints(o({})), 0); assert.ok(boardPoints(o({ won: true, place: 1, people: 6 })) > boardPoints(o({ won: true, place: 1, people: 1 })) * 2); assert.ok(boardPoints(o({ won: true, place: 1, people: 6, kills: 40, deaths: 0 })) <= 200); assert.equal(boardPoints(o({ left: true, place: 1 })), 0); });
test("a winner who is waiting to come back when time runs out rides again for the finish", () => {
  const room = new Room("TEST", "private", { mode: "arcade", bots: 3, minutes: 3 }), got: ToClient[] = []; room.add(fresh("Me"), (m) => got.push(structuredClone(m))); room.begin(); while (!room.sim || room.sim.tick < 30) room.step();
  const s = room.sim!, hero = s.riders[1]; s.tick = 180 * TICK - 20; (room as unknown as { tally: Tally }).tally.cards.get(hero.id)!.score = 9000; hero.x = 500; // over the rim: out
  for (let i = 0; i < 10 * TICK && !got.some((m) => m.t === "end"); i++) room.step(); const end = got.find((m) => m.t === "end") as Extract<ToClient, { t: "end" }>;
  assert.equal(end.winner, hero.id); assert.ok(hero.alive, "the winner is riding"); assert.ok(Math.abs(end.time - 180) < 0.1); assert.equal(got.filter((m) => m.t === "end").length, 1);
});
test("ranked matches: only between strangers, sides never rate each other, and walking out loses to everyone", () => {
  const pub = open({ mode: "arcade" }, 3, "public"); until(pub.room, () => pub.room.phase === "live", 20); for (let i = 0; i < 300; i++) pub.room.step(); pub.room.leave(pub.m[2]); until(pub.room, () => pub.room.phase === "over"); const out = pub.paid.map((p) => p[1]); assert.equal(out.length, 3); assert.deepEqual(out[0].field!.map((f) => f.beat), [0, 0]); for (const x of out.slice(1)) assert.ok(x.field!.length === 2 && x.field!.some((f) => f.beat === 1)); assert.equal(out[1].field!.reduce((s, f) => s + f.beat, 0) + out[2].field!.reduce((s, f) => s + f.beat, 0), 3);
  const priv = open({ mode: "arcade", minutes: 3 }, 2); priv.room.begin(); until(priv.room, () => priv.room.phase === "over"); assert.ok(priv.paid.every((p) => p[1].field === undefined));
  const side = open({ mode: "teams" }, 4, "public"); until(side.room, () => side.room.phase === "over", 500); assert.ok(side.paid.every((p) => p[1].field!.length === 2));
});
test("waiting for real riders: nothing starts alone, no computer riders join, and it goes back to waiting", () => {
  const room = new Room("PPL", "public", { mode: "arcade" }); room.people = true; const a = room.add(fresh("A"), () => {}); for (let i = 0; i < 40 * TICK; i++) room.step(); assert.equal(room.phase, "lobby"); const b = room.add(fresh("B"), () => {}); until(room, () => room.phase === "live", 20); assert.equal(room.members.length, 2); assert.ok(room.members.every((m) => !m.bot)); room.leave(b); until(room, () => room.phase === "lobby", 60); for (let i = 0; i < 20 * TICK; i++) room.step(); assert.equal(room.phase, "lobby"); void a;
});
test("the host can send someone out of a private room, nobody else can", () => { const { room, m } = open({ mode: "arcade" }, 3); let out = 0; room.onKick = () => out++; room.handle(m[1], { t: "kick", seat: m[2].id }); assert.equal(room.humans.length, 3); room.handle(m[0], { t: "kick", seat: m[0].id }); assert.equal(room.humans.length, 3); room.handle(m[0], { t: "kick", seat: m[2].id }); assert.equal(room.humans.length, 2); assert.equal(out, 1); });

test("someone who never touches the controls in a public match loses the seat; someone who does keeps it", () => {
  const r = new Room("AAAA", "public", { mode: "classic" }), gone: string[] = []; r.onIdle = (m) => gone.push(m.profile.name); const a = r.add(fresh("Here"), () => {}), b = r.add(fresh("Away"), () => {}); let over = false;
  for (let i = 0; i < 60 * 900 && !(over && r.phase !== "over"); i++) { if (i % 40 === 0) r.handle(a, { t: "in", k: 0, s: i % 80 ? 1 : -1, b: false, d: false }); r.step(); if (r.phase === "over") over = true; }
  assert.ok(over); assert.deepEqual(gone, ["Away"]); assert.ok(r.humans.includes(a) && !r.humans.includes(b));
});
