import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import WebSocket from "ws";
import { decode, encode } from "../shared/wire.ts";
import { objection } from "../server/names.ts";
import type { ToClient, ToServer } from "../shared/protocol.ts";

const PORT = 8899;
let proc: ChildProcess;
before(async () => {
  proc = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], { env: { ...process.env, PORT: String(PORT), DATABASE_FILE: ":memory:" }, stdio: ["ignore", "pipe", "inherit"] });
  await new Promise<void>((r) => proc.stdout!.on("data", (d) => String(d).includes("running") && r()));
});
after(() => proc.kill());

let ips = 0;
class P {
  got: ToClient[] = []; ws: WebSocket; token = "";
  constructor(public name: string, token?: string, ip = `10.0.0.${++ips % 250}`, port = PORT) { this.ws = new WebSocket(`ws://localhost:${port}/play`, { headers: { "x-forwarded-for": ip } }); this.ws.on("message", (d, bin) => { const m = bin ? decode(d as Buffer) : JSON.parse(String(d)); this.got.push(m); if (m.t === "hello" && m.token) this.token = m.token; }); this.ws.on("open", () => this.say({ t: "hello", name, token, look: { bike: 2, color: 9, glass: 3, glow: 2 } })); }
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
  a.say({ t: "play", mode: "classic" }); await a.wait("room"); b.say({ t: "play", mode: "classic" }); await b.wait("room");
  assert.equal(a.last("room").code, b.last("room").code);
  await b.wait("room", (m) => m.seats.length === 2); a.say({ t: "ready", v: true }); b.say({ t: "ready", v: true });
  const ga = await a.wait("go"), gb = await b.wait("go"); assert.deepEqual(ga.riders, gb.riders); assert.equal(ga.riders.length, 6);
  const sa = await a.wait("s", (m) => m.k === 60), sb = await b.wait("s", (m) => m.k === 60); assert.deepEqual(sa.r, sb.r);
  a.ws.close(); b.ws.close();
});

test("a private room: code, host rules, a turn, a crash, results and XP", async () => {
  const a = new P("Host"), b = new P("Guest"); await a.wait("hello"); await b.wait("hello");
  a.say({ t: "create", opts: { bots: 0, mode: "classic", rounds: 1 } }); const code = (await a.wait("room")).code; assert.match(code, /^[A-Z]{4}$/);
  b.say({ t: "join", code: "zzzz" }); await b.wait("no"); b.say({ t: "join", code: code.toLowerCase() }); await b.wait("room");
  b.say({ t: "start" }); await new Promise((r) => setTimeout(r, 200)); assert.equal(a.last("room").phase, "lobby", "only the host can start");
  a.say({ t: "start" }); await a.wait("go"); await a.wait("room", (m) => m.phase === "live");
  const me = a.last("room").you, first = await a.wait("s"), yaw = first.r.find((r) => r[0] === me)![3];
  a.say({ t: "in", k: 1e9, s: 1, b: false, d: false }); a.say({ t: "in", k: "x", s: "y" }); const s = await a.wait("s", (m) => { const r = m.r.find((x) => x[0] === me); return !!r && yaw - r[3] > 1; });
  assert.ok(s.k - first.k < 130, "a made-up tick can't hold a turn back for long"); assert.ok(b.last("s").e || true); await b.wait("s", (m) => !!m.e?.some((e) => e[0] === "p" && e[1] === me));
  const end = await a.wait("end", () => true, 15000); assert.equal(end.placings.length, 2);
  const x = await a.wait("earned"); assert.ok(x.earned!.total >= 10); assert.equal(x.earned!.points, null, "private matches stay off the boards"); assert.equal(x.profile.matches, 1);
  const top: any = await (await fetch(`http://localhost:${PORT}/api/leaderboard?by=xp`)).json(); assert.ok(top.rows.length >= 1); assert.ok(top.rows.every((r: any) => r.id === undefined)); assert.ok(!JSON.stringify(top).includes("token"));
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

test("arcade online: respawns, live scores, dropping in, and what is saved", async () => {
  const a = new P("Ann"), b = new P("Ben"); const ha = await a.wait("hello"), hb = await b.wait("hello"); assert.notEqual(ha.code, hb.code);
  a.say({ t: "play", mode: "arcade" }); await a.wait("room"); a.say({ t: "ready", v: true }); await a.wait("room", (m) => m.phase === "live", 16000); await new Promise((r) => setTimeout(r, 3000));
  b.say({ t: "play", mode: "arcade" }); const rb = await b.wait("room"); assert.equal(rb.code, a.last("room").code, "joins the running match"); const go = await b.wait("go"); assert.equal(go.riders.length, 6); assert.ok(go.end! > 0); const back = await b.wait("s", (m) => !!m.e?.some((e) => e[0] === "s" && e[1] === rb.you), 9000); const e = back.e!.find((x) => x[0] === "s" && x[1] === rb.you)! as any; assert.ok(back.r.find((r) => r[0] === rb.you)![10] & 8, "protected"); assert.ok(Math.abs(e[3]) < 124);
  await a.wait("s", (m) => !!m.e?.some((x) => x[0] === "s" && x[1] === a.last("room").you), 60000); await a.wait("s", (m) => !!m.c?.length, 60000);
  a.say({ t: "score", points: 1e6 }); a.say({ t: "earned", xp: 1e6 }); // nobody listens to these
  b.say({ t: "friend", seat: a.last("room").you, do: "ask" }); const ask = await a.wait("friends", (m) => m.asks.length === 1); assert.equal(ask.asks[0].code, hb.code); a.say({ t: "friend", code: hb.code, do: "accept" }); const f = await b.wait("friends", (m) => m.friends.length === 1); assert.equal(f.friends[0].code, ha.code); assert.equal(f.friends[0].doing, "match"); b.say({ t: "friend", code: "ZZZZZZ", do: "ask" }); await b.wait("no");
  b.say({ t: "leave" }); await b.wait("left"); await new Promise((r) => setTimeout(r, 300)); const c = new P("Ben", b.token); b.ws.close(); const again = await c.wait("hello"); assert.equal(again.profile.losses, 1); assert.equal(again.profile.xp, 0); assert.equal(again.code, hb.code);
  const mine: any = await (await fetch(`http://localhost:${PORT}/api/friends?by=xp`, { headers: { "x-token": b.token } })).json(); assert.ok(Array.isArray(mine.rows)); assert.equal((await fetch(`http://localhost:${PORT}/api/friends`)).status, 401); for (const span of ["day", "week", "all", "x"]) assert.ok(Array.isArray(((await (await fetch(`http://localhost:${PORT}/api/leaderboard?by=points&span=${span}`)).json()) as any).rows));
  a.ws.close(); c.ws.close();
});

test("junk messages don't hurt anything", async () => {
  const a = new P("Junk"); await a.wait("hello");
  for (const m of ["{", "null", "[]", '{"t":5}', '{"t":"opts"}', '{"t":"in","s":9e99,"k":-4}', '{"t":"create","opts":{"bots":1e9,"minutes":1e9,"rounds":-3,"mode":"__proto__","arena":"../../x"}}']) a.ws.send(m); a.say({ t: "friend", seat: 99, do: "ask" }); a.say({ t: "friend", code: { a: 1 }, do: "x" }); for (const op of ["register", "login", "recover", "password", "delete", "__proto__"]) a.say({ t: "account", op, name: { a: 1 }, key: [1], next: 5 }); a.say({ t: "find", q: { a: 1 } }); a.say({ t: "card", code: 7 }); a.say({ t: "invite" }); a.say({ t: "kick", seat: "x" }); a.say({ t: "lobby" });
  const r = await a.wait("room"); assert.ok(r.opts.bots <= 7); assert.equal(r.opts.minutes, 5); assert.equal(r.opts.rounds, 3); assert.equal(r.opts.mode, "classic"); assert.equal(r.opts.arena, "saltmirror");
  for (let i = 0; i < 150; i++) a.ws.send('{"t":"ping","c":1}'); await new Promise((r) => setTimeout(r, 300)); assert.ok(a.got.filter((m) => m.t === "pong").length < 80, "floods are cut off");
  assert.equal((await (await fetch(`http://localhost:${PORT}/api/health`)).json() as any).ok, true); assert.equal((await fetch(`http://localhost:${PORT}/..%2f..%2fetc/passwd`)).headers.get("content-type")?.includes("text/plain"), false); a.ws.close();
});
test("opening a second tab: the first is told in words to stop, and the match moves over", async () => {
  const a = new P("Tabs"); await a.wait("hello"); a.say({ t: "create", opts: { mode: "arcade", bots: 2 } }); const room = await a.wait("room"); a.say({ t: "start" }); await a.wait("s");
  const b = new P("Tabs", a.token); await b.wait("hello"); assert.ok((await a.wait("no")).moved); assert.equal((await b.wait("room")).code, room.code); await b.wait("s"); assert.equal(a.got.findLastIndex((m) => m.t === "no"), a.got.length - 1, "nothing after the goodbye"); b.ws.close();
});

const key = (c: string) => c.repeat(43);
test("an account: made from a guest, opened somewhere else, guarded against guessing", async () => {
  const a = new P("Guesty"); const h = await a.wait("hello"); assert.equal(h.account, null); a.say({ t: "account", op: "register", name: "no spaces!", key: key("a") }); assert.ok((await a.wait("account")).why); a.got = [];
  a.say({ t: "account", op: "register", name: "Falcon", key: "password123" }); assert.ok((await a.wait("account")).why, "a plain password is refused"); a.got = []; a.say({ t: "account", op: "register", name: "Falcon", key: key("a") }); const made = await a.wait("account"); assert.match(made.recovery!, /^([A-Z2-9]{4}-){4}[A-Z2-9]{4}$/); assert.equal((await a.wait("hello")).account, "Falcon");
  a.say({ t: "profile", name: "Hacker", look: h.profile.look }); assert.equal((await a.wait("earned")).profile.name, "Falcon", "a username can't be changed by asking");
  const b = new P("falcon"); assert.notEqual((await b.wait("hello")).profile.name.toLowerCase(), "falcon", "guests can't pass for an account"); b.say({ t: "account", op: "login", name: "FALCON", key: key("b") }); assert.ok((await b.wait("account")).why); b.got = []; b.say({ t: "account", op: "login", name: "FALCON", key: key("a") }); const inn = await b.wait("account"); assert.ok(inn.token);
  const c = new P("x", inn.token!); assert.equal((await c.wait("hello")).code, h.code); assert.ok((await a.wait("no")).moved, "one player, one seat"); for (let i = 0; i < 9; i++) { b.got = []; b.say({ t: "account", op: "login", name: "Falcon", key: key("c") }); await b.wait("account"); } b.got = []; b.say({ t: "account", op: "login", name: "Falcon", key: key("a") }); assert.match((await b.wait("account")).why!, /Too many tries/, "even the right one has to wait now");
  c.say({ t: "account", op: "logout" }); const bye = await c.wait("account"); assert.equal(bye.token, null); const d = new P("Later", inn.token!); assert.notEqual((await d.wait("hello")).code, h.code, "that session is over"); for (const x of [a, b, c, d]) x.ws.close();
});
test("friends: search, request, invitation into a private room, and someone else's profile", async () => {
  const a = new P("Mira"), b = new P("Noor"); const ha = await a.wait("hello"), hb = await b.wait("hello"); for (const [p, n] of [[a, "Mira_K"], [b, "Noor.S"]] as const) { p.say({ t: "account", op: "register", name: n, key: key("q") }); await p.wait("account"); }
  a.say({ t: "find", q: "noo" }); const f = await a.wait("found"); assert.deepEqual(f.people.map((x) => [x.name, x.bond]), [["Noor.S", "none"]]); a.say({ t: "friend", code: f.people[0].code, do: "ask" }); a.say({ t: "friend", code: f.people[0].code, do: "ask" }); assert.equal((await b.wait("friends", (m) => m.asks.length > 0)).asks.length, 1);
  a.say({ t: "create", opts: {} }); const room = await a.wait("room"); a.say({ t: "invite", code: hb.code }); assert.match((await a.wait("no")).why, /friends list/, "not before they said yes"); b.say({ t: "friend", code: ha.code, do: "accept" }); await a.wait("friends", (m) => m.friends.length === 1); await b.wait("friends", (m) => m.friends[0]?.doing === "lobby");
  a.say({ t: "invite", code: hb.code }); const inv = await b.wait("invite"); assert.equal(inv.room, room.code); assert.equal(inv.from.name, "Mira_K"); b.say({ t: "join", code: inv.room }); await b.wait("room"); a.say({ t: "card", seat: b.last("room").you }); const card = (await a.wait("card")).card!; assert.equal(card.name, "Noor.S"); assert.equal(card.bond, "friend"); assert.ok(!JSON.stringify(card).match(/token|pass|recovery|"id"/));
  a.say({ t: "kick", seat: b.last("room").you }); await b.wait("left"); b.say({ t: "friend", code: ha.code, do: "remove" }); await a.wait("friends", (m) => m.friends.length === 0 && m.asks.length === 0); a.ws.close(); b.ws.close();
});
test("asking for a match twice keeps the same seat", async () => { const a = new P("Twice"); await a.wait("hello"); a.say({ t: "play", mode: "classic", people: true }); const r = await a.wait("room"); assert.equal(r.people, true); a.say({ t: "play", mode: "classic", people: true }); a.say({ t: "play", mode: "any", people: true }); await new Promise((x) => setTimeout(x, 300)); assert.equal(a.last("room").code, r.code); assert.equal(a.last("room").seats.length, 1); a.ws.close(); });
test("without its database the server still lets people play, and says that nothing is kept", async () => {
  const p2 = PORT + 1, proc = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], { env: { ...process.env, PORT: String(p2), DATABASE_URL: "postgres://nobody:x@127.0.0.1:1/none" }, stdio: ["ignore", "pipe", "ignore"] }); await new Promise<void>((r) => proc.stdout!.on("data", (d) => String(d).includes("running") && r()));
  const ws = new WebSocket(`ws://localhost:${p2}/play`), got: any[] = []; ws.on("message", (d, bin) => got.push(bin ? decode(d as Buffer) : JSON.parse(String(d)))); await new Promise((r) => ws.on("open", r)); ws.send(JSON.stringify({ t: "hello", name: "Cut off", look: {} })); const till = async (f: () => boolean) => { for (let i = 0; i < 500 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(f()); };
  try { await till(() => got.some((m) => m.t === "hello")); assert.equal(got.find((m) => m.t === "hello").saved, false); ws.send(JSON.stringify({ t: "account", op: "register", name: "Nope", key: key("a") })); await till(() => got.some((m) => m.t === "account" && m.why)); ws.send(JSON.stringify({ t: "create", opts: { bots: 2 } })); await till(() => got.some((m) => m.t === "room")); ws.send(JSON.stringify({ t: "start" })); await till(() => got.some((m) => m.t === "s")); const h: any = await (await fetch(`http://localhost:${p2}/api/health`)).json(); assert.equal(h.database, "unreachable"); } finally { ws.close(); proc.kill(); }
});

test("packed positions come out as they went in, to within a few millimeters", () => {
  const m = { t: "s" as const, k: 123456, h: 119.996, r: [[7, -123.456, 98.7654, 12.34567, -2.7182, 0.3333, 57.123, 88.12, 4321.987, -0.7, 9], [300, 0, 0, -7.5, 3.1, -1, 24, 0, 0, 1, 0]] as any, e: [["p", 7, 1.5, -2.2, 0.5, 10], ["b", 7], ["p", 7, 2, 3, 4, 11], ["o", 7, -1, "edge", 1, 2], ["s", 7, 9, 1, 2, 3], ["p", 7, 0, 0, 0, 1]] as any, x: 99 };
  const b = encode(m), q = decode(b); assert.equal(q.k, m.k); assert.deepEqual(q.e, m.e); assert.equal(q.x, 99); assert.ok(b.length < JSON.stringify(m).length); q.r.forEach((r, i) => r.forEach((v, j) => assert.ok(Math.abs(v - m.r[i][j]) < 0.006, `${i},${j}: ${v} for ${m.r[i][j]}`)));
  assert.equal(encode({ t: "s", k: 1, h: 100, r: m.r }).length, 9 + 48); assert.throws(() => decode(new Uint8Array([9, 9, 9, 9, 9, 9, 9, 9])));
});

test("pages: what exists is served safely, and nothing outside the folder is", async () => {
  const at = `http://localhost:${PORT}`, get = (p: string, o?: RequestInit) => fetch(at + p, o); if ((await get("/")).status === 404) return; // not built
  const home = await get("/"), html = await home.text(); assert.match(home.headers.get("content-security-policy")!, /default-src 'none'/); assert.equal(home.headers.get("x-content-type-options"), "nosniff"); assert.ok(!html.includes("__FILES__") && !html.includes("__SITE__")); assert.match(html, /Make everyone else hit it/);
  assert.equal((await get("/", { method: "HEAD" })).status, 200); assert.equal((await get("/privacy")).status, 200); assert.equal((await get("/terms.html")).status, 200); assert.equal((await get("/nope/deeper")).status, 404); assert.equal((await get("/api/nope")).status, 404); assert.equal((await get("/", { method: "POST" })).status, 405);
  for (const p of ["/..%2fpackage.json", "/%2e%2e/server/index.ts", "/..%2fdist-practice%2findex.html", "/%00", "/%zz"]) assert.ok([400, 404].includes((await get(p)).status), p);
  const js = /assets\/index-[^"]+\.js/.exec(html)![0], a = await get("/" + js, { headers: { "accept-encoding": "br" } }); assert.equal(a.headers.get("content-encoding"), "br"); const tag = a.headers.get("etag")!; await a.arrayBuffer(); assert.equal((await get("/" + js, { headers: { "accept-encoding": "br", "if-none-match": tag } })).status, 304);
});

test("a visitor who leaves halfway through a download doesn't disturb anyone", async () => {
  for (let i = 0; i < 30; i++) { const stop = new AbortController(), r = await fetch(`http://localhost:${PORT}/models/bike0.glb`, { signal: stop.signal }).catch(() => null); if (!r || r.status !== 200) return; stop.abort(); }
  assert.equal((await (await fetch(`http://localhost:${PORT}/api/health`)).json() as any).ok, true);
});

test("names that insult, or pretend to run the game, are refused; ordinary ones aren't", async () => {
  for (const n of ["Falcon", "Scunthorpe", "Nigeria", "Dickens", "Cassandra", "Shiitake", "Modern", "Chiu", "Rider 7"]) assert.equal(objection(n), "", n);
  for (const n of ["Admin", "V1trane", "M.O.D"]) assert.equal(objection(n), "official", n); for (const n of ["fuuuck", "F.u.c.k", "5hit"]) assert.equal(objection(n), "rude", n);
  const a = new P("Admin"); assert.match((await a.wait("hello")).profile.name, /^Rider \d+$/); a.say({ t: "account", op: "register", name: "Vitrane-Staff", key: "k".repeat(43) }); assert.match((await a.wait("account")).why!, /different name/); a.ws.close();
});

test("guessing room codes stops working after a while", async () => {
  const a = new P("Guesser"); await a.wait("hello"); for (let i = 0; i < 27; i++) { a.say({ t: "join", code: "QQ" + "ABCDEFGHJKLMNPQRSTUVWXYZ"[i % 24] + "Q" }); await new Promise((r) => setTimeout(r, 90)); }
  await a.wait("no", (m) => /Too many wrong codes/.test(m.why)); a.ws.close();
});

test("another website can't open a connection, and a flood is cut off", async () => {
  const bad = new WebSocket(`ws://localhost:${PORT}/play`, { headers: { origin: "https://evil.example" } }); assert.equal(await new Promise((r) => { bad.on("open", () => r("open")); bad.on("error", () => r("refused")); }), "refused");
  const own = new WebSocket(`ws://localhost:${PORT}/play`, { headers: { origin: `http://localhost:${PORT}` } }); assert.equal(await new Promise((r) => { own.on("open", () => r("open")); own.on("error", () => r("refused")); }), "open"); own.close();
  const a = new P("Flood"); await a.wait("hello"); const closed = new Promise<number>((r) => a.ws.on("close", r)); for (let i = 0; i < 600; i++) a.ws.send('{"t":"ready","v":true}'); assert.equal(await closed, 1008);
  const junk = new P("Junk"); await junk.wait("hello"); for (const x of ["", "{", "[]", "null", "7", '{"t":7}', '{"t":"in"}', '{"t":"in","s":1e999,"k":-1}', '{"t":"opts","opts":7}', '{"t":"friend","code":{},"do":[]}', '{"t":"account"}', '{"t":"play","mode":{}}', '{"t":"kick","seat":"x"}', '{"t":"profile","name":9,"look":"x"}']) junk.ws.send(x); junk.ws.send(Buffer.from([1, 2, 3])); junk.say({ t: "ping", c: 5 }); await junk.wait("pong"); junk.ws.close();
});

test("stopping the server saves matches that just ended, and tells people why", async () => {
  const { mkdtempSync } = await import("node:fs"), file = mkdtempSync("/tmp/vit-") + "/v.db", port = 8897, run = async () => { const p = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], { env: { ...process.env, PORT: String(port), DATABASE_FILE: file }, stdio: ["ignore", "pipe", "inherit"] }); await new Promise<void>((r) => p.stdout!.on("data", (d) => String(d).includes("running") && r())); return p; };
  let p = await run(); const a = new P("Saver", undefined, "10.9.9.9", port); await a.wait("hello"); a.say({ t: "create", opts: { bots: 1, mode: "classic", rounds: 1 } }); await a.wait("room"); a.say({ t: "start" }); await a.wait("room", (m) => m.phase === "live"); const why = new Promise<string>((r) => a.ws.on("close", (c, w) => r(c + " " + w))); a.say({ t: "leave" }); await a.wait("left"); const done = new Promise((r) => p.on("exit", r)); p.kill("SIGTERM"); assert.equal(await why, "1012 restarting"); assert.equal(await done, 0);
  p = await run(); const b = new P("x", a.token, "10.9.9.9", port); const h = await b.wait("hello"); assert.equal(h.profile.name, "Saver"); assert.equal(h.profile.matches, 1); assert.equal(h.profile.losses, 1); b.ws.close(); p.kill("SIGTERM"); await new Promise((r) => p.on("exit", r));
});
