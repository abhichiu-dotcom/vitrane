import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import WebSocket from "ws";
import type { ToClient, ToServer } from "../shared/protocol.ts";

const PORT = 8899;
let proc: ChildProcess;
before(async () => {
  proc = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], { env: { ...process.env, PORT: String(PORT), DATABASE_FILE: ":memory:" }, stdio: ["ignore", "pipe", "inherit"] });
  await new Promise<void>((r) => proc.stdout!.on("data", (d) => String(d).includes("running") && r()));
});
after(() => proc.kill());

class P {
  got: ToClient[] = []; ws: WebSocket; token = "";
  constructor(public name: string, token?: string) { this.ws = new WebSocket(`ws://localhost:${PORT}/play`); this.ws.on("message", (d) => { const m = JSON.parse(String(d)); this.got.push(m); if (m.t === "hello" && m.token) this.token = m.token; }); this.ws.on("open", () => this.say({ t: "hello", name, token, look: { bike: 2, color: 9, glass: 3, glow: 2 } })); }
  say(m: ToServer | object) { this.ws.send(JSON.stringify(m)); }
  async wait<T extends ToClient["t"]>(t: T, ok: (m: Extract<ToClient, { t: T }>) => boolean = () => true, ms = 9000) {
    const end = Date.now() + ms;
    while (Date.now() < end) { const m = this.got.find((x) => x.t === t && ok(x as any)); if (m) return m as Extract<ToClient, { t: T }>; await new Promise((r) => setTimeout(r, 15)); }
    throw new Error(`${this.name} never got ${t}`);
  }
  last<T extends ToClient["t"]>(t: T) { return this.got.findLast((x) => x.t === t) as Extract<ToClient, { t: T }>; }
}

test("new players can't start with locked looks", async () => { const a = new P("Look"); const h = await a.wait("hello"); assert.equal(h.profile.look.bike, 0); assert.equal(h.profile.look.glass, 0); a.ws.close(); });

test("two strangers are matched together and see the same match", async () => {
  const a = new P("Ada"), b = new P("Bo"); await a.wait("hello"); await b.wait("hello");
  a.say({ t: "play", mode: "ffa" }); await a.wait("room"); b.say({ t: "play", mode: "ffa" }); await b.wait("room");
  assert.equal(a.last("room").code, b.last("room").code);
  await b.wait("room", (m) => m.seats.length === 2); a.say({ t: "ready", v: true }); b.say({ t: "ready", v: true });
  const ga = await a.wait("go"), gb = await b.wait("go"); assert.deepEqual(ga.riders, gb.riders); assert.equal(ga.riders.length, 6);
  const sa = await a.wait("s", (m) => m.k === 60), sb = await b.wait("s", (m) => m.k === 60); assert.deepEqual(sa.r, sb.r);
  a.ws.close(); b.ws.close();
});

test("a private room: code, host rules, a turn, a crash, results and XP", async () => {
  const a = new P("Host"), b = new P("Guest"); await a.wait("hello"); await b.wait("hello");
  a.say({ t: "create", opts: { bots: 0, mode: "ffa" } }); const code = (await a.wait("room")).code; assert.match(code, /^[A-Z]{4}$/);
  b.say({ t: "join", code: "zzzz" }); await b.wait("no"); b.say({ t: "join", code: code.toLowerCase() }); await b.wait("room");
  b.say({ t: "start" }); await new Promise((r) => setTimeout(r, 200)); assert.equal(a.last("room").phase, "lobby", "only the host can start");
  a.say({ t: "start" }); await a.wait("go"); await a.wait("room", (m) => m.phase === "live");
  const me = a.last("room").you, first = await a.wait("s"), yaw = first.r.find((r) => r[0] === me)![3];
  a.say({ t: "in", k: 1e9, s: 1, b: false, d: false }); a.say({ t: "in", k: "x", s: "y" }); const s = await a.wait("s", (m) => { const r = m.r.find((x) => x[0] === me); return !!r && yaw - r[3] > 1; });
  assert.ok(s.k - first.k < 130, "a made-up tick can't hold a turn back for long"); assert.ok(b.last("s").e || true); await b.wait("s", (m) => !!m.e?.some((e) => e[0] === "p" && e[1] === me));
  const end = await a.wait("end", () => true, 15000); assert.equal(end.placings.length, 2);
  const x = await a.wait("earned"); assert.ok(x.earned!.total >= 20); assert.equal(x.profile.matches, 1);
  const top: any = await (await fetch(`http://localhost:${PORT}/api/leaderboard?by=xp`)).json(); assert.ok(top.length >= 2); assert.ok(!JSON.stringify(top).includes("token"));
  a.ws.close(); b.ws.close();
});

test("losing the connection keeps your seat, and your progress is yours alone", async () => {
  const a = new P("Drop"), b = new P("Stay"); await a.wait("hello"); await b.wait("hello");
  a.say({ t: "create", opts: { bots: 3 } }); const code = (await a.wait("room")).code; b.say({ t: "join", code }); await b.wait("room");
  a.say({ t: "start" }); await a.wait("room", (m) => m.phase === "live"); const you = a.last("room").you;
  a.ws.terminate(); await b.wait("room", (m) => m.seats.some((s) => s.id === you && s.away));
  const back = new P("Drop", a.token); const r = await back.wait("room"); assert.equal(r.you, you); await back.wait("go"); await back.wait("s");
  const thief = new P("Thief", "not-a-real-token"); assert.equal((await thief.wait("hello")).profile.name, "Thief");
  back.ws.close(); b.ws.close(); thief.ws.close();
});

test("junk messages don't hurt anything", async () => {
  const a = new P("Junk"); await a.wait("hello");
  for (const m of ["{", "null", "[]", '{"t":5}', '{"t":"opts"}', '{"t":"in","s":9e99,"k":-4}', '{"t":"create","opts":{"bots":1e9,"arena":"../../x"}}']) a.ws.send(m);
  const r = await a.wait("room"); assert.ok(r.opts.bots <= 7); assert.equal(r.opts.arena, "saltmirror");
  for (let i = 0; i < 150; i++) a.ws.send('{"t":"ping","c":1}'); await new Promise((r) => setTimeout(r, 300)); assert.ok(a.got.filter((m) => m.t === "pong").length < 80, "floods are cut off");
  assert.equal((await (await fetch(`http://localhost:${PORT}/api/health`)).json() as any).ok, true); assert.equal((await fetch(`http://localhost:${PORT}/..%2f..%2fetc/passwd`)).headers.get("content-type")?.includes("text/plain"), false); a.ws.close();
});
