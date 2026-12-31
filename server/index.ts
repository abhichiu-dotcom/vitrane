import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { randomInt, randomUUID } from "node:crypto";
import { extname, join, normalize, resolve } from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import { DT } from "../shared/config.ts";
import { Room, type Member } from "../shared/room.ts";
import { levelOf, allowedLook, boardPoints, cleanName, dayOf, fresh, isUsername, record } from "../shared/progress.ts";
import { isMode, modes, type ModeId } from "../shared/modes.ts";
import type { AccountOp, Doing, Options, Person, ToClient, ToServer } from "../shared/protocol.ts";
import { Limit, isKey, plain } from "./accounts.ts";
import { openPostgres } from "./postgres.ts";
import { boards, openSqlite, type Board, type Bond, type Known, type Result, type Row, type Span, type Store, type Top } from "./store.ts";

const PORT = Number(process.env.PORT ?? 8787);
const MAX_ROOMS = Number(process.env.MAX_ROOMS ?? 40);
/** Sites allowed to connect, separated by commas. Empty allows any, which suits local play. */
const ORIGINS = (process.env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
/** A PostgreSQL address in DATABASE_URL wins; otherwise players live in one SQLite file. */
const store: Store = process.env.DATABASE_URL ? await openPostgres(process.env.DATABASE_URL) : openSqlite(process.env.DATABASE_FILE ?? "data/vitrane.db");
/** Render's free plan starts from an empty disk after every sleep. Without a database, say so before anyone makes an account. */
const KEEPS = !!process.env.DATABASE_URL || !!process.env.DATABASE_FILE || !process.env.RENDER;
const dist = resolve("dist");

type Client = { ws: WebSocket; row: Row | null; room: Room | null; member: Member | null; tokens: number; alive: boolean; ip: string; busy: boolean; token: string; /** friends and requests, read once and then kept up to date */ bonds: Bond[] | null; /** what friends were last told */ told: string; stale: boolean };
const clients = new Set<Client>();
const rooms = new Map<string, Room>();
/** Seats held for people whose connection dropped, by player id. */
const seats = new Map<string, { room: Room; member: Member }>();

/* ---------- web pages and leaderboards ---------- */

const types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png", ".webp": "image/webp", ".json": "application/json", ".glb": "model/gltf-binary", ".mp3": "audio/mpeg" };
const spans: Span[] = ["day", "week", "all"];
/** Which boards were asked for lately. Everyone who opens the same one within a few seconds shares the answer. */
const cached = new Map<string, { at: number; data: Promise<Top[]> }>();
/** The best 300, shared by everyone who asks within a few seconds. */
function board(by: Board, span: Span) { const key = by + span, old = cached.get(key), life = span === "all" ? 20000 : 6000; if (old && Date.now() - old.at < life) return old.data; const data = store.top(by, 300, { span }); cached.set(key, { at: Date.now(), data }); data.catch(() => cached.delete(key)); return data; }
/** The first fifty, and where you are if that's further down. Ids stay here. */
const page = (rows: Top[], me: string) => { const i = me ? rows.findIndex((r) => r.code === me) : -1, out = ({ id: _, ...r }: Top) => r; return { rows: rows.slice(0, 50).map(out), you: i >= 0 ? { rank: i + 1, ...out(rows[i]) } : null }; };

const http = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const json = (code: number, body: unknown) => { res.writeHead(code, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "x-token", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
  try {
    if (req.method === "OPTIONS") return json(200, {});
    if (url.pathname === "/api/health") return json(200, { ok: true, players: clients.size, rooms: rooms.size });
    if (url.pathname === "/api/leaderboard" || url.pathname === "/api/friends") {
      const q = url.searchParams, by = boards.includes(q.get("by") as Board) ? (q.get("by") as Board) : "points", span = spans.includes(q.get("span") as Span) ? (q.get("span") as Span) : "all";
      if (url.pathname === "/api/leaderboard") return json(200, page(await board(by, span), String(q.get("me") ?? "").slice(0, 6)));
      const row = await store.byToken(String(req.headers["x-token"] ?? "").slice(0, 100)); if (!row) return json(401, { error: "Sign in first" }); // only you and your friends. Your token says who you are.
      return json(200, page(await store.top(by, 101, { span, friendsOf: row.id }), row.code));
    }
    if (req.method !== "GET") return json(405, { error: "Not allowed" });
    let file = normalize(join(dist, decodeURIComponent(url.pathname)));
    if (!file.startsWith(dist)) return json(404, { error: "Not found" });
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(dist, "index.html");
    if (!existsSync(file)) return json(404, { error: "Run `npm run build` first." });
    res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream", "cache-control": file.includes("/assets/") ? "public, max-age=31536000, immutable" : /\/(models|tex|sky|audio)\//.test(file) ? "public, max-age=86400" : "no-cache", "x-content-type-options": "nosniff" });
    createReadStream(file).pipe(res);
  } catch (e) { if (e instanceof URIError) return json(400, { error: "Bad request" }); console.error("request failed", url.pathname, e); json(500, { error: "Something went wrong" }); }
});

/* ---------- rooms ---------- */

const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const newCode = () => { let c; do c = Array.from({ length: 4 }, () => letters[randomInt(letters.length)]).join(""); while (rooms.has(c)); return c; };

function makeRoom(kind: "public" | "private", opts: Partial<Options>, people = false) {
  if (rooms.size >= MAX_ROOMS) return null;
  const room = new Room(newCode(), kind, opts); room.people = people;
  room.onKick = (m) => { const c = [...clients].find((x) => x.member === m); if (c) { c.room = null; c.member = null; send(c, { t: "left" }); send(c, { t: "no", why: "The host removed you from the room." }); } };
  const run = randomUUID(); // together with the match number and the player, this names a result once and for all
  room.onResult = (m, o, match) => {
    const row = rowOf.get(m); if (!row) return; const today = dayOf(), earned = record(row.profile, o, today);
    let result: Result | null = null; // only matches between strangers count for the boards: friends could let each other win
    if (kind === "public" && !o.left) { const points = boardPoints(o); earned.points = points; result = { id: `${run}.${match}.${row.id}`, day: today, mode: o.mode, points, score: o.score, kills: o.kills, deaths: o.deaths, won: o.won }; }
    if (!o.left) m.send({ t: "earned", earned, profile: row.profile }); void keep(row, result);
  };
  rooms.set(room.code, room);
  return room;
}
/** Saves a match, and tries again for a few minutes if the database can't be reached. Saving twice does no harm. */
async function keep(row: Row, result: Result | null) { for (let i = 0; i < 7; i++) { try { await store.finish(row, result); return; } catch (e) { console.error("could not save a match, trying again", (e as Error).message); await new Promise((r) => setTimeout(r, 1000 * 2 ** i)); } } }
const rowOf = new WeakMap<Member, Row>();

function enter(c: Client, room: Room) {
  leave(c);
  const m = room.add(c.row!.profile, (msg) => send(c, msg), !c.row!.account);
  rowOf.set(m, c.row!); c.room = room; c.member = m;
}
function leave(c: Client) {
  if (c.room && c.member) { c.room.leave(c.member); if (c.row) seats.delete(c.row.id); }
  c.room = null; c.member = null;
}

/* ---------- connections ---------- */

function send(c: Client, m: ToClient) {
  if (c.ws.readyState !== 1) return;
  if (m.t === "s" && c.ws.bufferedAmount > 64_000 && !m.e) return; // a slow line skips positions, never events
  c.ws.send(JSON.stringify(m));
}

/** Who left since friends were last told. */ const gone = new Set<string>();
const wss = new WebSocketServer({ server: http, path: "/play", maxPayload: 2048, verifyClient: ({ origin }: { origin: string }) => !ORIGINS.length || ORIGINS.includes(origin) });

wss.on("connection", (ws, req) => {
  const ip = String((process.env.RENDER && req.headers["cf-connecting-ip"]) || req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
  if ([...clients].filter((c) => c.ip === ip).length >= 24) { ws.close(1008, "Too many connections"); return; }
  const c: Client = { ws, row: null, room: null, member: null, tokens: 60, alive: true, ip, busy: false, token: "", bonds: null, told: "", stale: false };
  clients.add(c);
  ws.on("pong", () => (c.alive = true));
  ws.on("error", () => {});
  ws.on("message", (data, binary) => {
    if (binary || (c.tokens -= 1) < 0) { if (c.tokens < -200) ws.close(1008, "Too many messages"); return; }
    let msg: ToServer;
    try { msg = JSON.parse(String(data)); } catch { return; }
    if (!msg || typeof msg !== "object" || typeof msg.t !== "string") return;
    handle(c, msg).catch((e) => { console.error("message failed", msg.t, e); if (!c.row) c.ws.close(1011, "try again"); });
  });
  ws.on("close", () => {
    clients.delete(c); if (c.row) gone.add(c.row.id);
    if (c.room && c.member) { if (c.row) seats.set(c.row.id, { room: c.room, member: c.member }); c.room.drop(c.member); }
  });
});

async function handle(c: Client, msg: ToServer) {
  if (msg.t === "ping") return send(c, { t: "pong", c: Number(msg.c) || 0 });
  if (msg.t === "hello") return hello(c, msg);
  const row = c.row; if (!row) return;
  switch (msg.t) {
    case "play": {
      const any = msg.mode === "any", mode: ModeId = isMode(msg.mode) ? msg.mode : "arcade", people = !!msg.people;
      if (c.room?.kind === "public" && c.room.phase === "lobby" && c.room.people === people && (any || c.room.opts.mode === mode)) return; // already looking: asking twice changes nothing
      // Prefer rooms with people in them, then a lobby that hasn't started, then the fullest running match.
      const fit = [...rooms.values()].filter((r) => r.kind === "public" && r.people === people && (any || r.opts.mode === mode) && r.open && r.joinable && r !== c.room && r.here.length > 0);
      fit.sort((a, b) => Number(b.phase === "lobby") - Number(a.phase === "lobby") || b.here.length - a.here.length);
      const room = fit[0] ?? makeRoom("public", { mode }, people);
      return room ? enter(c, room) : send(c, { t: "no", why: "Every arena is full right now. Try again in a minute, or practice while you wait." });
    }
    case "create": { const room = makeRoom("private", msg.opts ?? {}); return room ? enter(c, room) : send(c, { t: "no", why: "Every arena is full right now. Try again in a minute." }); }
    case "join": {
      const room = rooms.get(String(msg.code ?? "").toUpperCase().trim());
      if (!room || room.kind !== "private") return send(c, { t: "no", why: "No room has that code. Check it with your friend." });
      if (!room.open) return send(c, { t: "no", why: "That room is full." });
      return room === c.room ? undefined : enter(c, room);
    }
    case "leave": leave(c); return send(c, { t: "left" });
    case "profile": {
      const p = row.profile, name = cleanName(msg.name); p.look = allowedLook(msg.look, p);
      if (!row.account && name && name !== p.name) { if (await nameTaken(name)) send(c, { t: "no", why: `${name} is someone's username. Pick another name.` }); else p.name = name; } // a username stays as it is
      await store.save(row).catch(() => {}); send(c, { t: "earned", earned: null, profile: p }); c.room?.tell(); return;
    }
    case "account": return account(c, row, msg);
    case "friends": case "friend": case "find": case "card": case "invite": return people(c, row, msg);
    default: if (c.room && c.member) c.room.handle(c.member, msg);
  }
}
const nameTaken = async (n: string) => isUsername(n) && (await store.taken(n).catch(() => false));

/** Who is this? A token brings back a player; without one they start as a guest. */
async function hello(c: Client, msg: Extract<ToServer, { t: "hello" }>) {
  if (c.row || c.busy) return; c.busy = true; let row: Row | null = null, token: string | undefined; const had = typeof msg.token === "string" && msg.token.length < 100 ? msg.token : "";
  try {
    row = had ? await soon(store.byToken(had)) : null;
    if (!row) { let name = cleanName(msg.name) || rider(); if (await nameTaken(name)) name = rider(); const p = fresh(name); p.look = allowedLook(msg.look, p); ({ row, token } = await soon(store.create(p))); }
  } catch (e) { // the database is away. Nobody should have to wait for it to play.
    console.error("no database, starting an unsaved guest:", (e as Error).message); const p = fresh(cleanName(msg.name) || rider()); p.look = allowedLook(msg.look, p); row = { id: "tmp-" + randomUUID(), code: "", account: null, since: dayOf(), profile: p, temp: true }; token = undefined;
  }
  const other = [...clients].find((o) => o !== c && o.row?.id === row!.id);
  if (other) { // the same player in a second tab
    row = other.row!; if (other.room && other.member) { seats.set(row.id, { room: other.room, member: other.member }); other.room.drop(other.member); }
    other.room = null; other.member = null; other.row = null; send(other, { t: "no", why: "You opened the game in another tab, so this one stopped.", moved: true }); other.ws.close(4001, "moved");
  }
  c.row = row; c.token = token ?? had; c.busy = false;
  send(c, { t: "hello", profile: row.profile, code: row.code, token, online: crowd().online, account: row.account, saved: !row.temp, keeps: KEEPS }); send(c, crowd());
  const seat = seats.get(row.id);
  if (seat && rooms.get(seat.room.code) === seat.room && seat.room.members.includes(seat.member)) { c.room = seat.room; c.member = seat.member; rowOf.set(seat.member, row); seat.member.profile = row.profile; seat.room.back(seat.member, (m) => send(c, m)); }
  seats.delete(row.id); await tellFriends(c, true).catch(() => {});
}
const rider = () => `Rider ${randomInt(100, 999)}`;
const soon = <T,>(p: Promise<T>) => new Promise<T>((yes, no) => { const t = setTimeout(() => no(new Error("took too long")), 7000); p.then((v) => { clearTimeout(t); yes(v); }, (e) => { clearTimeout(t); no(e); }); });

/* ---------- accounts ---------- */

/** Wrong passwords, per name and per address. New accounts, per address. */
const wrong = new Limit(8, 10 * 60e3), wrongHere = new Limit(30, 10 * 60e3), made = new Limit(6, 60 * 60e3);
async function account(c: Client, row: Row, msg: Extract<ToServer, { t: "account" }>) {
  const op: AccountOp = msg.op, name = String(msg.name ?? "").trim().slice(0, 40), low = name.toLowerCase(), no = (why: string) => send(c, { t: "account", op, why });
  if (op === "logout") { await store.logout(c.token); leave(c); return send(c, { t: "account", op, token: null }); }
  if (row.temp) return no("Accounts can't be reached right now. You can keep playing and try again in a minute."); if (c.busy) return; c.busy = true;
  try {
    const wait = Math.max(wrong.wait("n" + low), wrongHere.wait(c.ip), op === "register" ? made.wait(c.ip) : 0); if (wait) return no(`Too many tries. Wait ${wait > 90 ? `${Math.ceil(wait / 60)} minutes` : `${wait} seconds`}.`);
    if (!isKey(op === "recover" ? msg.next : msg.key)) return no("Something went wrong with that password. Try again."); const miss = (why: string, who = low) => { wrong.hit("n" + who); wrongHere.hit(c.ip); no(why); };
    if (op === "register") {
      if (!isUsername(name)) return no("Usernames are 3 to 16 letters and numbers. Dots, dashes and underscores can go in between.");
      const r = await store.register(row, name, msg.key!); if (r === "taken") return no("That username is taken."); if (r === "already") return no("You already have an account."); made.hit(c.ip); if (c.member) { c.member.guest = false; c.room?.tell(); }
      send(c, { t: "account", op, recovery: r.recovery }); send(c, { t: "hello", profile: row.profile, code: row.code, online: crowd().online, account: row.account, saved: true, keeps: KEEPS });
    } else if (op === "login") { const r = await store.login(name, msg.key!); if (!r) return miss("That username and password don't match."); wrong.clear("n" + low); leave(c); send(c, { t: "account", op, token: r.token }); }
    else if (op === "recover") { const r = await store.recover(name, plain(msg.code), msg.next!); if (!r) return miss("That username and recovery code don't match."); wrong.clear("n" + low); leave(c); for (const o of clients) if (o !== c && o.row?.account?.toLowerCase() === low) o.ws.close(1012, "signed out"); send(c, { t: "account", op, token: r.token, recovery: r.recovery }); }
    else if (op === "password") { if (!isKey(msg.next)) return no("Something went wrong with that password. Try again."); const r = await store.rekey(row, msg.key!, msg.next, c.token); if (!r) return miss("That isn't your current password.", row.account?.toLowerCase()); send(c, { t: "account", op, recovery: r.recovery }); }
    else if (op === "delete") { if (!(await store.erase(row, msg.key!))) return miss("That isn't your password.", row.account?.toLowerCase()); leave(c); row.temp = true; for (const o of clients) if (o.bonds?.some((b) => b.id === row.id)) { o.bonds = o.bonds.filter((b) => b.id !== row.id); o.stale = true; } send(c, { t: "account", op, token: null }); }
  } catch (e) { console.error("account request failed", op, (e as Error).message); no("That didn't work. Try again in a minute."); } finally { c.busy = false; }
}

/* ---------- friends, search, profiles, invitations ---------- */

const online = (id: string) => { for (const c of clients) if (c.row?.id === id) return c; return null; };
const doing = (id: string): { doing: Doing; mode: ModeId | null } => { const c = online(id); return !c ? { doing: "off", mode: null } : !c.room ? { doing: "menu", mode: null } : { doing: c.room.phase === "lobby" ? "lobby" : "match", mode: c.room.opts.mode }; };
const face = ({ name, code, level, color, guest }: Known): Person => ({ name, code, level, color, guest });
/** Sends someone their friends and requests. The list comes from the database once; after that only what friends are doing changes. */
async function tellFriends(c: Client, fresh = false) {
  if (!c.row || c.row.temp) return; if (fresh || !c.bonds) c.bonds = await store.bonds(c.row.id); c.stale = false; const b = c.bonds;
  send(c, { t: "friends", friends: b.filter((x) => x.ok).map((x) => ({ ...face(x), ...doing(x.id) })), asks: b.filter((x) => !x.ok && !x.mine).map(face), sent: b.filter((x) => !x.ok && x.mine).map(face) });
}
const refresh = async (...ids: string[]) => { for (const id of ids) { const c = online(id); if (c) await tellFriends(c, true).catch(() => {}); } };
const bondTo = (c: Client, id: string) => { if (id === c.row!.id) return "self" as const; const b = c.bonds?.find((x) => x.id === id); return !b ? ("none" as const) : b.ok ? ("friend" as const) : b.mine ? ("sent" as const) : ("asked" as const); };
const invited = new Map<string, number>();

async function people(c: Client, me: Row, msg: Extract<ToServer, { t: "friends" | "friend" | "find" | "card" | "invite" }>) {
  const no = (why: string) => send(c, { t: "no", why }); if (me.temp) { if (msg.t !== "friends") no("Friends can't be reached right now. Try again in a minute."); return; } if (!c.bonds) c.bonds = await store.bonds(me.id);
  if (msg.t === "friends") return tellFriends(c);
  if (msg.t === "find") { const q = String(msg.q ?? "").trim().slice(0, 16); const list = /^[A-Za-z0-9_.-]{2,16}$/.test(q) ? await store.find(q, 8) : []; return send(c, { t: "found", q, people: list.map((p) => ({ ...face(p), bond: bondTo(c, p.id) })) }); }
  const code = String(msg.code ?? "").toUpperCase().trim().slice(0, 6), seat = "seat" in msg && Number.isInteger(msg.seat) ? c.room?.members.find((m) => m.id === msg.seat && !m.bot) : undefined;
  const row = seat ? rowOf.get(seat) ?? null : code === me.code ? me : code.length === 6 ? online(c.bonds.find((b) => b.code === code)?.id ?? "")?.row ?? (await store.byCode(code)) : null;
  if (msg.t === "card") { if (!row || row.temp) return send(c, { t: "card", card: null }); const live = online(row.id)?.row ?? row, p = live.profile; return send(c, { t: "card", card: { ...face({ id: "", name: p.name, code: live.code, level: 0, color: p.look.trail, guest: !live.account }), level: levelOf(p.xp), bond: bondTo(c, row.id), doing: doing(row.id).doing, since: live.since, profile: p } }); }
  if (!row || row.temp) return no("No rider has that friend code. Check it with your friend.");
  if (msg.t === "invite") {
    const room = c.room, to = online(row.id), key = me.id + row.id; if (bondTo(c, row.id) !== "friend") return no("You can invite people on your friends list."); if (!room || room.kind !== "private") return no("Make a private room first, then invite people to it.");
    if (!to) return no(`${row.profile.name} isn't online.`); if (to.room === room) return; if (Date.now() - (invited.get(key) ?? 0) < 5000) return; if (invited.size > 2000) invited.clear(); invited.set(key, Date.now());
    return send(to, { t: "invite", from: face({ id: "", name: me.profile.name, code: me.code, level: levelOf(me.profile.xp), color: me.profile.look.trail, guest: !me.account }), room: room.code, mode: room.opts.mode });
  }
  if (row.id === me.id) return no("That's you."); const name = row.profile.name;
  switch (msg.do) {
    case "ask": { const r = await store.ask(me.id, row.id); if (r === "full") return no("Your list is full. Remove someone, or take back a request."); if (r === "gone") return no("That rider is gone."); if (r === "friends") no(`You and ${name} are friends now.`); break; }
    case "accept": { const r = await store.accept(me.id, row.id); if (r === "full") return no("Your friends list is full. Remove someone first."); break; }
    case "reject": case "remove": await store.unbind(me.id, row.id); break;
    default: return;
  }
  await refresh(me.id, row.id);
}
/** Who is around, for the menus. */
function crowd(): Extract<ToClient, { t: "crowd" }> { const count: Partial<Record<ModeId, number>> = {}; for (const m of modes) if (m.open) count[m.id] = 0; for (const r of rooms.values()) if (r.kind === "public") count[r.opts.mode] = (count[r.opts.mode] ?? 0) + r.here.length; return { t: "crowd", online: [...clients].filter((c) => c.row).length, modes: count }; }

/* ---------- the clock ---------- */

let last = performance.now(), owed = 0;
/** Runs after waiting messages have been read. Otherwise a server that was held up for a moment would play the missed time without the controls people sent for it. */
const turn = () => {
  const now = performance.now();
  owed = Math.min(0.25, owed + (now - last) / 1000); last = now;
  while (owed >= DT) {
    owed -= DT;
    for (const r of rooms.values()) { try { r.step(); } catch (e) { console.error("room failed", r.code, e); rooms.delete(r.code); } }
  }
  for (const [code, r] of rooms) if (r.empty > 30) rooms.delete(code);
};
const loop = setInterval(() => setImmediate(turn), 1000 / 120);
let ticks = 0;
const second = setInterval(() => {
  ticks++; const changed = new Set<string>();
  for (const c of clients) { c.tokens = Math.min(60, c.tokens + 40); if (!c.row) continue; const d = doing(c.row.id), now = d.doing + d.mode; if (now !== c.told) { c.told = now; changed.add(c.row.id); } }
  for (const id of gone) changed.add(id); gone.clear();
  if (changed.size) for (const c of clients) if (c.bonds?.some((b) => b.ok && changed.has(b.id))) c.stale = true;
  for (const c of clients) if (c.stale) void tellFriends(c).catch(() => {});
  if (ticks % 3 === 0) { const m = crowd(); for (const c of clients) if (c.row && (!c.room || c.room.phase === "lobby")) send(c, m); }
  if (ticks % 20 === 0) for (const c of clients) if (c.row?.temp && !c.room && c.token) void store.byToken(c.token).then((r) => r && c.ws.close(1012, "saved again"), () => {}); // the database is back: come in again as yourself
}, 1000);
const beat = setInterval(() => { for (const c of clients) { if (!c.alive) { c.ws.terminate(); continue; } c.alive = false; c.ws.ping(); } }, 15000);

http.listen(PORT, () => console.log(`Vitrane is running at http://localhost:${PORT}`));
const stop = () => { clearInterval(loop); clearInterval(second); clearInterval(beat); for (const c of clients) c.ws.close(1012, "restarting"); http.close(); store.close(); process.exit(0); };
process.on("SIGTERM", stop); process.on("SIGINT", stop);
