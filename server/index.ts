import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { randomInt } from "node:crypto";
import { extname, join, normalize, resolve } from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import { DT } from "../shared/config.ts";
import { Room, type Member } from "../shared/room.ts";
import { allowedLook, cleanName, fresh, levelOf, record } from "../shared/progress.ts";
import type { Mode, Options, ToClient, ToServer } from "../shared/protocol.ts";
import { openPostgres } from "./postgres.ts";
import { SqliteStore, type Board, type Row, type Store } from "./store.ts";

const PORT = Number(process.env.PORT ?? 8787);
const MAX_ROOMS = Number(process.env.MAX_ROOMS ?? 40);
/** Sites allowed to connect, separated by commas. Empty allows any, which suits local play. */
const ORIGINS = (process.env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
/** A PostgreSQL address in DATABASE_URL wins; otherwise players live in one SQLite file. */
const store: Store = process.env.DATABASE_URL ? await openPostgres(process.env.DATABASE_URL) : new SqliteStore(process.env.DATABASE_FILE ?? "data/vitrane.db");
const dist = resolve("dist");

type Client = { ws: WebSocket; row: Row | null; room: Room | null; member: Member | null; tokens: number; alive: boolean; ip: string; busy: boolean };
const clients = new Set<Client>();
const rooms = new Map<string, Room>();
/** Seats held for people whose connection dropped, by player id. */
const seats = new Map<string, { room: Room; member: Member }>();

/* ---------- web pages and leaderboards ---------- */

const types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png", ".webp": "image/webp", ".json": "application/json", ".glb": "model/gltf-binary", ".mp3": "audio/mpeg" };
const boards: Board[] = ["xp", "wins", "bestStreak", "bestTime", "shatters"];

const http = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const json = (code: number, body: unknown) => { res.writeHead(code, { "content-type": "application/json", "access-control-allow-origin": "*", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
  try {
    if (url.pathname === "/api/health") return json(200, { ok: true, players: clients.size, rooms: rooms.size });
    if (url.pathname === "/api/leaderboard") {
      const by = url.searchParams.get("by") as Board;
      return json(200, await store.top(boards.includes(by) ? by : "xp", 50));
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

function makeRoom(kind: "public" | "private", opts: Partial<Options>) {
  if (rooms.size >= MAX_ROOMS) return null;
  const room = new Room(newCode(), kind, opts);
  room.onResult = async (m, o) => {
    const row = rowOf.get(m);
    if (!row) return;
    const earned = record(row.profile, o);
    m.send({ t: "earned", earned, profile: row.profile });
    await store.save(row);
  };
  rooms.set(room.code, room);
  return room;
}
const rowOf = new WeakMap<Member, Row>();

function enter(c: Client, room: Room) {
  leave(c);
  const m = room.add(c.row!.profile, (msg) => send(c, msg));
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

const wss = new WebSocketServer({ server: http, path: "/play", maxPayload: 2048, verifyClient: ({ origin }: { origin: string }) => !ORIGINS.length || ORIGINS.includes(origin) });

wss.on("connection", (ws, req) => {
  const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "").split(",")[0].trim();
  if ([...clients].filter((c) => c.ip === ip).length >= 24) { ws.close(1008, "Too many connections"); return; }
  const c: Client = { ws, row: null, room: null, member: null, tokens: 60, alive: true, ip, busy: false };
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
    clients.delete(c);
    if (c.room && c.member) { if (c.row) seats.set(c.row.id, { room: c.room, member: c.member }); c.room.drop(c.member); }
  });
});

async function handle(c: Client, msg: ToServer) {
  if (msg.t === "ping") return send(c, { t: "pong", c: Number(msg.c) || 0 });
  if (msg.t === "hello") {
    if (c.row || c.busy) return;
    c.busy = true;
    let row = typeof msg.token === "string" && msg.token.length < 100 ? await store.byToken(msg.token) : null, token: string | undefined;
    if (row && [...clients].some((o) => o !== c && o.row?.id === row!.id)) { // the same player in a second tab
      const other = [...clients].find((o) => o !== c && o.row?.id === row!.id)!;
      row = other.row; if (other.room && other.member) { seats.set(row!.id, { room: other.room, member: other.member }); other.room.drop(other.member); }
      other.room = null; other.member = null; send(other, { t: "no", why: "You opened the game in another tab, so this one stopped." }); other.ws.close(4001, "moved");
    }
    if (!row) { const p = fresh(cleanName(msg.name) || `Rider ${randomInt(100, 999)}`); p.look = allowedLook(msg.look, 1); ({ row, token } = await store.create(p)); }
    c.row = row;
    send(c, { t: "hello", profile: row!.profile, token, online: clients.size });
    const seat = seats.get(row!.id);
    if (seat && rooms.get(seat.room.code) === seat.room && seat.room.members.includes(seat.member)) { c.room = seat.room; c.member = seat.member; rowOf.set(seat.member, row!); seat.member.profile = row!.profile; seat.room.back(seat.member, (m) => send(c, m)); }
    seats.delete(row!.id);
    return;
  }
  if (!c.row) return;
  switch (msg.t) {
    case "play": {
      const mode: Mode = msg.mode === "teams" ? "teams" : "ffa";
      // Prefer a lobby that hasn't started, then the fullest running room.
      const fit = [...rooms.values()].filter((r) => r.kind === "public" && r.opts.mode === mode && r.open && r !== c.room);
      fit.sort((a, b) => Number(b.phase === "lobby") - Number(a.phase === "lobby") || b.here.length - a.here.length);
      const room = fit[0] ?? makeRoom("public", { mode });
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
      const p = c.row.profile;
      p.name = cleanName(msg.name) || p.name; p.look = allowedLook(msg.look, levelOf(p.xp));
      await store.save(c.row); send(c, { t: "earned", earned: null, profile: p }); c.room?.tell();
      return;
    }
    default: if (c.room && c.member) c.room.handle(c.member, msg);
  }
}

/* ---------- the clock ---------- */

let last = performance.now(), owed = 0;
const loop = setInterval(() => {
  const now = performance.now();
  owed = Math.min(0.25, owed + (now - last) / 1000); last = now;
  while (owed >= DT) {
    owed -= DT;
    for (const r of rooms.values()) { try { r.step(); } catch (e) { console.error("room failed", r.code, e); rooms.delete(r.code); } }
  }
  for (const [code, r] of rooms) if (r.empty > 30) rooms.delete(code);
}, 1000 / 120);
const second = setInterval(() => { for (const c of clients) c.tokens = Math.min(60, c.tokens + 40); }, 1000);
const beat = setInterval(() => { for (const c of clients) { if (!c.alive) { c.ws.terminate(); continue; } c.alive = false; c.ws.ping(); } }, 15000);

http.listen(PORT, () => console.log(`Vitrane is running at http://localhost:${PORT}`));
const stop = () => { clearInterval(loop); clearInterval(second); clearInterval(beat); for (const c of clients) c.ws.close(1012, "restarting"); http.close(); store.close(); process.exit(0); };
process.on("SIGTERM", stop); process.on("SIGINT", stop);
