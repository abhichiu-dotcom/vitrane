/** Plays matches through a slow, uneven connection and checks that the player's screen tells the truth. */
import test from "node:test";
import assert from "node:assert/strict";
import { DT, SPEED } from "../shared/config.ts";
import { Room } from "../shared/room.ts";
import { fresh } from "../shared/progress.ts";
import type { ToClient, ToServer } from "../shared/protocol.ts";
import { World } from "../client/game/world.ts";

function play(delay: number, jitter: number, seconds = 40) {
  let clock = 0, world: World | null = null, you = 0;
  const down: { at: number; m: ToClient }[] = [], up: { at: number; m: ToServer }[] = [];
  let lastDown = 0, lastUp = 0; const later = (last: number) => Math.max(last, clock + delay + Math.random() * jitter); // sockets keep order
  const room = new Room("TEST", "private", { bots: 5, skill: "normal", arena: "saltmirror" });
  const me = room.add(fresh("Me"), (m) => down.push({ at: (lastDown = later(lastDown)), m: structuredClone(m) })); room.begin(); you = me.id;
  const off: number[] = []; let turns = 0, tight = 0, rejected = 0, surprise = 0, jumps = 0, px = 0, pz = 0, pt = 0, wait = 0;
  for (let i = 0; i < seconds * 60; i++) {
    clock += DT;
    while (up[0]?.at <= clock) room.handle(me, up.shift()!.m);
    room.step();
    while (down[0]?.at <= clock) {
      const m = down.shift()!.m;
      if (m.t === "go") { world = new World(m, you); world.rtt = delay * 2 + jitter; world.sendTurn = (s, at) => { const w = world!, q = w.me!; if (w.clear(q, q.dir, 60) > 2) turns++; else tight++; up.push({ at: (lastUp = later(lastUp)), m: { t: "turn", s, at } }); }; world.onEvent = (e) => { if (e.t === "out" && e.r === world!.me && world!.clear(e.r, e.r.dir, 60) > 12 && e.cause !== "own") surprise++; }; }
      else if (m.t === "s") world?.snapshot(m);
    }
    if (room.phase === "over") break;
    if (!world) continue; world.update(DT);
    const r = world.me!; if (!world.started || !r.alive) continue;
    const vx = r.x + r.ox, vz = r.z + r.oz; if (pt && Math.hypot(vx - px, vz - pz) > SPEED.boost * DT * 1.6 + 0.25) jumps++; px = vx; pz = vz; pt++;
    const s = room.sim!.rider(you)!; // where will the server be once this moment reaches it? compare across, which must be exact
    if (s.alive && s.turns === r.turns && !s.queue.length) off.push(Math.abs(r.dir % 2 ? s.z - r.z : s.x - r.x));
    if (--wait < 0 && world.clear(r, r.dir, 60) < 9 + r.speed * 0.12) { const L = world.clear(r, ((r.dir + 1) % 4) as 0, 200), R = world.clear(r, ((r.dir + 3) % 4) as 0, 200); world.turn(L > R ? -1 : 1); wait = 9; }
    else if (wait < 0 && Math.random() < 0.012) { const side = Math.random() < 0.5 ? -1 : 1; if (world.clear(r, ((r.dir + (side < 0 ? 1 : 3)) % 4) as 0, 60) > 25) { world.turn(side); wait = 9; } }
  }
  const s = room.sim?.rider(you); rejected = turns - (s?.turns ?? 0); if (process.env.SHOW && rejected > 0) console.log(rejected, tight, turns, s?.turns, s?.alive, s?.outAt, room.phase, JSON.stringify(up.slice(0, 2)));
  return { worst: Math.max(0, ...off), turns, rejected, surprise, jumps, frames: pt, time: s?.alive ? 99 : s?.outAt ?? 0 };
}

for (const [name, delay, jitter] of [["in this browser", 0, 0], ["on a good connection", 0.02, 0.01], ["80 ms away", 0.08, 0.02], ["on a poor connection", 0.12, 0.05]] as const) {
  test(`what you see matches the server, ${name}`, () => {
    let turns = 0, rejected = 0, worst = 0, jumps = 0, frames = 0, surprise = 0, time = 0;
    for (let i = 0; i < 25; i++) { const r = play(delay, jitter); turns += r.turns; rejected += Math.max(0, r.rejected); worst = Math.max(worst, r.worst); jumps += r.jumps; frames += r.frames; surprise += r.surprise; time += Math.min(40, r.time); }
    console.log(`  ${turns} turns, ${rejected} lost, ${worst.toFixed(3)} m worst line error, ${jumps} jumps in ${frames} frames, ${(time / 25).toFixed(1)} s average ride`);
    assert.ok(turns > 60); assert.ok(rejected / turns < 0.12, "turns must not get lost"); assert.ok(worst < 0.6, "the line you're on must match"); assert.ok(jumps / frames < 0.004, "your own bike must not jump");
  });
}
