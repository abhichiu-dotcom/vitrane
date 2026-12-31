/**
 * Saved players, their matches and who follows whom. The game only talks to the Store interface.
 * One set of SQL runs on both databases: SQLite in a file, or PostgreSQL when DATABASE_URL is set.
 */
import { randomBytes, randomInt } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { digest, lock, newRecovery, opens, plain } from "./accounts.ts";
import { COUNTED, RATING, allowedLook, cleanFeats, levelOf, type Look, type Profile, type Stats } from "../shared/progress.ts";
import type { ModeId } from "../shared/modes.ts";

/** account: the username, or null for a guest. temp: made up on the spot because the database couldn't be reached; never saved. */
export type Row = { id: string; code: string; account: string | null; since: string; profile: Profile; temp?: boolean };
/** One finished match of one player. id is unique per player and match, so saving it twice changes nothing. */
export type Result = { id: string; day: string; mode: ModeId; points: number; score: number; kills: number; deaths: number; won: boolean };
/** Everything but xp and rating is worked out from public matches only, so friends in a private room can't push each other up. */
export type Board = "points" | "rating" | "wins" | "shatters" | "bestScore" | "winRate" | "xp";
export const boards: Board[] = ["points", "rating", "wins", "shatters", "bestScore", "winRate", "xp"];
/** Guests, and signed-in browsers, that nobody has used for this many days are forgotten. Accounts stay. */ export const FORGET = 180;
/** Browsers one player can be signed in on. The oldest makes room. */ const SIGNED_IN = 12;
/** Matches it takes to appear under win rate. */ export const ENOUGH = { day: 3, week: 5, all: 10 };
export type Span = "day" | "week" | "all";
export type Top = { id: string; name: string; level: number; value: number; look: Look; code: string };
export type Known = { id: string; name: string; code: string; level: number; color: number; guest: boolean };
/** ok: friends. Otherwise asker says who asked. */
export type Bond = Known & { ok: boolean; mine: boolean };
export interface Store {
  byToken(token: string): Promise<Row | null>;
  byCode(code: string): Promise<Row | null>;
  create(profile: Profile): Promise<{ row: Row; token: string }>;
  save(row: Row): Promise<void>;
  /** Saves the player and the match together. */
  finish(row: Row, result: Result | null): Promise<void>;
  /** Best first. rows leaves out nobody but those beyond n. */
  top(board: Board, n: number, o?: { span?: Span; today?: string; friendsOf?: string }): Promise<Top[]>;

  /** Turns a guest into an account. Nothing they have earned changes. */
  register(row: Row, name: string, key: string): Promise<{ recovery: string } | "taken" | "already">;
  login(name: string, key: string): Promise<{ token: string } | null>;
  recover(name: string, code: string, key: string): Promise<{ token: string; recovery: string } | null>;
  /** Changes the password and signs out everywhere else. */
  rekey(row: Row, key: string, next: string, keep: string): Promise<{ recovery: string } | null>;
  logout(token: string): Promise<void>;
  /** Erases a player and everything about them. */
  erase(row: Row, key: string): Promise<boolean>;
  taken(name: string): Promise<boolean>;

  find(q: string, n: number): Promise<Known[]>;
  /** Everyone tied to a player: friends, and requests in both directions. */
  bonds(id: string): Promise<Bond[]>;
  ask(id: string, other: string): Promise<"asked" | "friends" | "already" | "full" | "gone">;
  accept(id: string, other: string): Promise<"ok" | "full" | "gone">;
  /** Ends a friendship, takes back a request, or turns one down. */
  unbind(id: string, other: string): Promise<void>;
  /** Housekeeping, once a day. */
  daily(): Promise<void>;
  dump(): Promise<Record<string, Record<string, any>[]>>;
  restore(data: Record<string, Record<string, any>[]>): Promise<Record<string, number>>;
  close(): Promise<void> | void;
}

/** Every number kept for a player: its name in the game, in the table, and its type there. */
const kept: [keyof Stats, string, string][] = [["xp", "xp", "INTEGER"], ["matches", "matches", "INTEGER"], ["wins", "wins", "INTEGER"], ["losses", "losses", "INTEGER"], ["shatters", "shatters", "INTEGER"], ["time", "time", "REAL"], ["bestTime", "best_time", "REAL"], ["bestShatters", "best_shatters", "INTEGER"], ["streak", "streak", "INTEGER"], ["bestStreak", "best_streak", "INTEGER"]];
/** Added later. Tables made by an older version get these columns the first time they are opened. */
const added: [keyof Stats, string, string][] = [["deaths", "deaths", "INTEGER"], ["assists", "assists", "INTEGER"], ["bestRun", "best_run", "INTEGER"], ["bestScore", "best_score", "INTEGER"], ["lastWin", "last_win", "TEXT"], ["bestLife", "best_life", "REAL"], ["rating", "rating", "INTEGER"], ["rated", "rated", "INTEGER"]];
const all = [...kept, ...added];
const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newCode = () => Array.from({ length: 6 }, () => letters[randomInt(letters.length)]).join("");
/** Monday of the week a day is in. Weeks and days are counted in UTC, the same for everyone. */
export const monday = (day: string) => { const d = new Date(day + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };

/** sql uses $1, $2 ... Several statements given to `together` must all happen or none. */
export type Db = { run(sql: string, args?: unknown[]): Promise<Record<string, any>[]>; together(list: [sql: string, args: unknown[]][]): Promise<void>; columns(table: string): Promise<string[]>; close(): Promise<void> | void; real: string; /** how to compare text byte by byte, so a search can use the index */ exact: string };

/** In the order they have to be filled. */ const TABLES = ["players", "sessions", "bonds", "results"];
export class SqlStore implements Store {
  private ready: Promise<unknown> | null = null;
  constructor(private db: Db) {}
  /** Makes or updates the tables on first use. If the database is asleep or unreachable, the next call tries again. */
  private open() { return (this.ready ??= this.setup().catch((e) => { this.ready = null; throw e; })); }
  private async setup() {
    const { db } = this, type = (t: string) => (t === "REAL" ? db.real : t);
    await db.run(`CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, name TEXT NOT NULL, look TEXT NOT NULL, ${kept.map(([, c, t]) => `${c} ${type(t)} NOT NULL CHECK (${c} >= 0)`).join(", ")}, created TEXT, seen TEXT)`);
    const have = await db.columns("players"); for (const [, c, t] of added) if (!have.includes(c)) await db.run(`ALTER TABLE players ADD COLUMN ${c} ${type(t)} NOT NULL DEFAULT ${t === "TEXT" ? "''" : `${c === "rating" ? RATING.start : 0} CHECK (${c} >= 0)`}`);
    for (const [c, t] of [["code", "TEXT"], ["handle", "TEXT" + db.exact], ["pass", "TEXT"], ["recovery", "TEXT"], ["feats", "TEXT"]]) if (!have.includes(c)) await db.run(`ALTER TABLE players ADD COLUMN ${c} ${t}`);
    for (const q of ["UNIQUE INDEX IF NOT EXISTS players_code ON players (code)", "UNIQUE INDEX IF NOT EXISTS players_handle ON players (handle)", "INDEX IF NOT EXISTS players_xp ON players (xp)", "INDEX IF NOT EXISTS players_rating ON players (rating)"]) await db.run("CREATE " + q);
    await db.run(`CREATE TABLE IF NOT EXISTS results (id TEXT PRIMARY KEY, player TEXT NOT NULL REFERENCES players (id) ON DELETE CASCADE, day TEXT NOT NULL, mode TEXT NOT NULL, points INTEGER NOT NULL CHECK (points BETWEEN 0 AND 200), score INTEGER NOT NULL CHECK (score >= 0), kills INTEGER NOT NULL CHECK (kills >= 0), deaths INTEGER NOT NULL CHECK (deaths >= 0), won INTEGER NOT NULL CHECK (won IN (0, 1)))`);
    await db.run("CREATE INDEX IF NOT EXISTS results_day ON results (day)"); await db.run("CREATE INDEX IF NOT EXISTS results_player ON results (player, points)");
    // one row per signed-in browser. Tables from before accounts kept a single one with the player.
    if (!(await db.columns("sessions")).length) { await db.run("CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, player TEXT NOT NULL REFERENCES players (id) ON DELETE CASCADE, created TEXT)"); await db.run("CREATE INDEX IF NOT EXISTS sessions_player ON sessions (player)"); await db.run("INSERT INTO sessions (hash, player, created) SELECT token_hash, id, created FROM players WHERE true ON CONFLICT DO NOTHING"); }
    if (!(await db.columns("sessions")).includes("seen")) { await db.run("ALTER TABLE sessions ADD COLUMN seen TEXT"); await db.run("UPDATE sessions SET seen = $1", [new Date().toISOString()]); }
    // one row per pair, the smaller id first, so the same two people can never be tied twice
    if (!(await db.columns("bonds")).length) {
      await db.run(`CREATE TABLE IF NOT EXISTS bonds (a TEXT NOT NULL REFERENCES players (id) ON DELETE CASCADE, b TEXT NOT NULL REFERENCES players (id) ON DELETE CASCADE, asker TEXT NOT NULL, ok INTEGER NOT NULL CHECK (ok IN (0, 1)), since TEXT, PRIMARY KEY (a, b), CHECK (a < b${db.exact}), CHECK (asker IN (a, b)))`); await db.run("CREATE INDEX IF NOT EXISTS bonds_b ON bonds (b)");
      if ((await db.columns("follows")).length) for (const f of await db.run("SELECT player, friend FROM follows")) await this.tie(f.player, f.friend, true); // lists from before requests existed
    }
    await this.tidy();
  }
  /** Runs when the server starts and once a day. Guests who only looked around go after two weeks, the rest after half a year without a visit. */
  private async tidy() {
    const { db } = this, ago = (days: number) => new Date(Date.now() - days * 864e5).toISOString(); await db.run("DELETE FROM sessions WHERE seen < $1", [ago(FORGET)]);
    await db.run("DELETE FROM players WHERE handle IS NULL AND ((matches = 0 AND seen < $1) OR seen < $2) AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.player = players.id AND s.seen >= $3)", [ago(14), ago(FORGET), ago(14)]);
    for (const [t, c] of [["sessions", "player"], ["results", "player"], ["bonds", "a"], ["bonds", "b"]]) await db.run(`DELETE FROM ${t} WHERE NOT EXISTS (SELECT 1 FROM players p WHERE p.id = ${t}.${c})`); // tables from before the database did this by itself
  }
  async daily() { await this.open(); await this.tidy(); }
  /** Everything, for a backup file. */
  async dump() { await this.open(); const out: Record<string, Record<string, any>[]> = {}; for (const t of TABLES) out[t] = await this.db.run(`SELECT * FROM ${t}`); return out; }
  /** Puts a backup into an empty database, all of it or nothing. */
  async restore(data: Record<string, Record<string, any>[]>) {
    await this.open(); const [{ n }] = await this.db.run("SELECT COUNT(*) AS n FROM players"); if (Number(n)) throw new Error("This database already has players. Restore into an empty one."); const list: [string, unknown[]][] = [];
    for (const t of TABLES) { const have = await this.db.columns(t); for (const r of data[t] ?? []) { const cols = Object.keys(r).filter((c) => have.includes(c)); list.push([`INSERT INTO ${t} (${cols.join(", ")}) VALUES (${cols.map((_, i) => "$" + (i + 1)).join(", ")})`, cols.map((c) => r[c])]); } }
    await this.db.together(list); return Object.fromEntries(TABLES.map((t) => [t, data[t]?.length ?? 0]));
  }
  private async run(sql: string, args?: unknown[]) { await this.open(); return this.db.run(sql, args); }

  private row(r: Record<string, any>): Row {
    const stats = Object.fromEntries(all.map(([k, c]) => [k, r[c]])) as Stats, feats = cleanFeats(JSON.parse(r.feats || "{}"));
    return { id: r.id, code: r.code ?? "", account: r.pass ? r.name : null, since: String(r.created ?? "").slice(0, 10), profile: { name: r.name, look: allowedLook(JSON.parse(r.look), { xp: r.xp, feats }), feats, ...stats } };
  }
  async byToken(token: string): Promise<Row | null> {
    const [r] = await this.run("SELECT p.*, s.seen AS s_seen FROM sessions s JOIN players p ON p.id = s.player WHERE s.hash = $1", [digest(token)]); if (!r) return null; const now = new Date().toISOString(); if (String(r.s_seen ?? "").slice(0, 10) !== now.slice(0, 10)) await this.run("UPDATE sessions SET seen=$1 WHERE hash=$2", [now, digest(token)]); // once a day is enough to know they're still around
    for (let i = 0; !r.code && i < 5; i++) { const c = newCode(); try { await this.run("UPDATE players SET code=$1 WHERE id=$2 AND code IS NULL", [c, r.id]); r.code = c; } catch { /* taken: draw again */ } } // players from before friend codes
    return this.row(r);
  }
  async byCode(code: string) { const [r] = await this.run("SELECT * FROM players WHERE code = $1", [code]); return r ? this.row(r) : null; }
  private async session(player: string) { const token = randomBytes(24).toString("base64url"); const now = new Date().toISOString(); await this.run("INSERT INTO sessions (hash, player, created, seen) VALUES ($1,$2,$3,$4)", [digest(token), player, now, now]);
    const old = (await this.run("SELECT hash FROM sessions WHERE player=$1 ORDER BY seen DESC, created DESC", [player])).slice(SIGNED_IN); for (const { hash } of old) await this.run("DELETE FROM sessions WHERE hash=$1", [hash]); return token; }
  async create(p: Profile) {
    const id = randomBytes(9).toString("base64url"), now = new Date().toISOString(); let code = "";
    for (let i = 0; ; i++) { code = newCode(); if (!(await this.run("SELECT id FROM players WHERE code=$1", [code])).length || i > 8) break; }
    await this.run(`INSERT INTO players (id, token_hash, code, name, look, feats, created, seen, ${all.map((k) => k[1]).join(", ")}) VALUES (${Array.from({ length: 8 + all.length }, (_, i) => "$" + (i + 1)).join(", ")})`, [id, "-" + id, code, p.name, JSON.stringify(p.look), JSON.stringify(p.feats), now, now, ...all.map(([k]) => p[k])]);
    return { row: { id, code, account: null, since: now.slice(0, 10), profile: p }, token: await this.session(id) };
  }

  /* ---------- accounts ---------- */

  async taken(name: string) { return !!(await this.run("SELECT 1 AS x FROM players WHERE handle = $1", [name.toLowerCase()])).length; }
  async register(row: Row, name: string, key: string) {
    if (row.account) return "already"; if (await this.taken(name)) return "taken"; const pass = await lock(key), recovery = newRecovery();
    try { const r = await this.run("UPDATE players SET handle=$1, name=$2, pass=$3, recovery=$4 WHERE id=$5 AND pass IS NULL RETURNING id", [name.toLowerCase(), name, pass, digest(plain(recovery)), row.id]); if (!r.length) return "already"; }
    catch (e) { if (await this.taken(name)) return "taken"; throw e; } // two people asked for the same name at once
    row.account = row.profile.name = name; return { recovery };
  }
  private async holder(name: string) { return (await this.run("SELECT id, pass, recovery FROM players WHERE handle = $1", [name.toLowerCase()]))[0] as { id: string; pass: string; recovery: string } | undefined; }
  async login(name: string, key: string) { const r = await this.holder(name); return (await opens(key, r?.pass ?? null)) ? { token: await this.session(r!.id) } : null; }
  async recover(name: string, code: string, key: string) {
    const r = await this.holder(name); if (!r || r.recovery !== digest(plain(code))) return null; const recovery = newRecovery();
    await this.run("UPDATE players SET pass=$1, recovery=$2 WHERE id=$3", [await lock(key), digest(plain(recovery)), r.id]); await this.run("DELETE FROM sessions WHERE player=$1", [r.id]); return { token: await this.session(r.id), recovery };
  }
  async rekey(row: Row, key: string, next: string, keep: string) {
    const r = row.account ? await this.holder(row.account) : undefined; if (!r || !(await opens(key, r.pass))) return null; const recovery = newRecovery();
    await this.run("UPDATE players SET pass=$1, recovery=$2 WHERE id=$3", [await lock(next), digest(plain(recovery)), r.id]); await this.run("DELETE FROM sessions WHERE player=$1 AND hash<>$2", [r.id, digest(keep)]); return { recovery };
  }
  async logout(token: string) { await this.run("DELETE FROM sessions WHERE hash=$1", [digest(token)]); }
  async erase(row: Row, key: string) {
    const r = row.account ? await this.holder(row.account) : undefined; if (!r || !(await opens(key, r.pass))) return false; await this.open();
    await this.db.together([["DELETE FROM results WHERE player=$1", [r.id]], ["DELETE FROM bonds WHERE a=$1 OR b=$2", [r.id, r.id]], ["DELETE FROM sessions WHERE player=$1", [r.id]], ["DELETE FROM players WHERE id=$1", [r.id]]]); return true;
  }

  /* ---------- progress ---------- */

  private update({ id, profile: p }: Row): [string, unknown[]] { return [`UPDATE players SET name=$1, look=$2, feats=$3, seen=$4, ${all.map(([, c], i) => `${c}=$${i + 5}`).join(", ")} WHERE id=$${all.length + 5}`, [p.name, JSON.stringify(p.look), JSON.stringify(p.feats), new Date().toISOString(), ...all.map(([k]) => p[k]), id]]; }
  async save(row: Row) { if (row.temp) return; const [sql, args] = this.update(row); await this.run(sql, args); }
  async finish(row: Row, r: Result | null) { if (row.temp) return;
    await this.open(); const list = [this.update(row)]; if (r) list.push(["INSERT INTO results (id, player, day, mode, points, score, kills, deaths, won) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (id) DO NOTHING", [r.id, row.id, r.day, r.mode, r.points, r.score, r.kills, r.deaths, r.won ? 1 : 0]]);
    await this.db.together(list);
  }

  async top(board: Board, n: number, o: { span?: Span; today?: string; friendsOf?: string } = {}): Promise<Top[]> {
    const args: unknown[] = [], put = (v: unknown) => "$" + args.push(v), span = o.span ?? "all", today = o.today ?? new Date().toISOString().slice(0, 10);
    const circle = (col: string) => { if (!o.friendsOf) return ""; const [a, b, c] = [put(o.friendsOf), put(o.friendsOf), put(o.friendsOf)]; return ` AND (${col} = ${a} OR ${col} IN (SELECT b FROM bonds WHERE a = ${b} AND ok = 1) OR ${col} IN (SELECT a FROM bonds WHERE b = ${c} AND ok = 1))`; };
    let rows: Record<string, any>[]; const who = "p.id, p.name, p.xp, p.look, p.feats, p.code";
    if (board === "rating" || board === "xp") rows = await this.run(`SELECT ${who}, p.${board} AS value FROM players p WHERE ${board === "rating" ? `p.rated >= ${put(RATING.settle)}` : "p.matches > 0 AND p.xp > 0"}${circle("p.id")} ORDER BY p.${board} DESC, p.seen ASC LIMIT ${put(n)}`, args);
    else {
      const since = span === "day" ? ` AND day = ${put(today)}` : span === "week" ? ` AND day >= ${put(monday(today))} AND day <= ${put(today)}` : "", mine = circle("player");
      // points add up the best few matches only; everything else is a plain sum over the same matches
      const t = board === "points" ? `SELECT player, SUM(points) AS value, COUNT(*) AS n FROM (SELECT player, points, ROW_NUMBER() OVER (PARTITION BY player ORDER BY points DESC, id) AS k FROM results WHERE points > 0${since}${mine}) ranked WHERE k <= ${put(COUNTED[span])} GROUP BY player`
        : `SELECT player, ${{ wins: "SUM(won)", shatters: "SUM(kills)", bestScore: "MAX(score)", winRate: "100.0 * SUM(won) / COUNT(*)" }[board]} AS value, COUNT(*) AS n FROM results WHERE 1 = 1${since}${mine} GROUP BY player${board === "winRate" ? ` HAVING COUNT(*) >= ${put(ENOUGH[span])}` : ""}`;
      rows = await this.run(`SELECT ${who}, t.value FROM (${t}) t JOIN players p ON p.id = t.player WHERE t.value > 0 ORDER BY t.value DESC, t.n DESC, p.seen ASC LIMIT ${put(n)}`, args);
    }
    return rows.map((r) => ({ id: r.id, name: r.name, level: levelOf(r.xp), value: Math.round(Number(r.value) * 10) / 10, look: allowedLook(JSON.parse(r.look), { xp: r.xp, feats: cleanFeats(JSON.parse(r.feats || "{}")) }), code: r.code ?? "" }));
  }

  /* ---------- people ---------- */

  private known(r: Record<string, any>): Known { const l = JSON.parse(r.look); return { id: r.id, name: r.name, code: r.code ?? "", level: levelOf(r.xp), color: l.trail ?? l.color ?? 0, guest: !r.pass }; }
  /** Accounts whose name starts with q. A range instead of LIKE, so the index does the work. */
  async find(q: string, n: number) { const k = q.toLowerCase(); return (await this.run("SELECT id, name, code, xp, look, pass FROM players WHERE handle >= $1 AND handle < $2 ORDER BY handle LIMIT $3", [k, k + "~", n])).map((r) => this.known(r)); }
  async bonds(id: string) { return (await this.run("SELECT p.id, p.name, p.code, p.xp, p.look, p.pass, t.ok, t.asker FROM (SELECT b AS other, ok, asker FROM bonds WHERE a = $1 UNION ALL SELECT a AS other, ok, asker FROM bonds WHERE b = $2) t JOIN players p ON p.id = t.other ORDER BY p.name", [id, id])).map((r) => ({ ...this.known(r), ok: !!r.ok, mine: r.asker === id })); }
  private async count(id: string, asked: boolean) { const [{ n }] = await this.run(asked ? "SELECT COUNT(*) AS n FROM bonds WHERE asker = $1 AND ok = 0" : "SELECT COUNT(*) AS n FROM bonds WHERE (a = $1 OR b = $2) AND ok = 1", asked ? [id] : [id, id]); return Number(n); }
  private async tie(from: string, to: string, quiet = false): Promise<"asked" | "friends" | "already"> {
    const [a, b] = from < to ? [from, to] : [to, from], run = quiet ? this.db.run.bind(this.db) : this.run.bind(this), now = new Date().toISOString();
    if ((await run("INSERT INTO bonds (a, b, asker, ok, since) VALUES ($1,$2,$3,0,$4) ON CONFLICT DO NOTHING RETURNING a", [a, b, from, now])).length) return "asked";
    return (await run("UPDATE bonds SET ok = 1, since = $1 WHERE a = $2 AND b = $3 AND asker = $4 AND ok = 0 RETURNING a", [now, a, b, to])).length ? "friends" : "already"; // they had asked first: that settles it
  }
  async ask(id: string, other: string) { if (id === other || !(await this.run("SELECT 1 AS x FROM players WHERE id=$1", [other])).length) return "gone"; if ((await this.count(id, false)) >= 100 || (await this.count(id, true)) >= 30) return "full"; return this.tie(id, other); }
  async accept(id: string, other: string) { if ((await this.count(id, false)) >= 100) return "full"; const [a, b] = id < other ? [id, other] : [other, id]; return (await this.run("UPDATE bonds SET ok = 1, since = $1 WHERE a = $2 AND b = $3 AND asker = $4 AND ok = 0 RETURNING a", [new Date().toISOString(), a, b, other])).length ? "ok" : "gone"; }
  async unbind(id: string, other: string) { const [a, b] = id < other ? [id, other] : [other, id]; await this.run("DELETE FROM bonds WHERE a=$1 AND b=$2", [a, b]); }
  close() { return this.db.close(); }
}

export function openSqlite(file: string) {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true }); const db = new DatabaseSync(file); if (file !== ":memory:") db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 4000;"); db.exec("PRAGMA foreign_keys = ON");
  /** $1 may be used in any order here because every query numbers its values from left to right. */
  const run = (sql: string, args: unknown[] = []) => db.prepare(sql.replace(/\$\d+/g, "?")).all(...(args as any[])) as Record<string, any>[];
  return new SqlStore({ real: "REAL", exact: "", run: async (q, a) => run(q, a), columns: async (t) => run(`PRAGMA table_info(${t})`).map((c) => c.name), together: async (l) => { db.exec("BEGIN"); try { for (const [q, a] of l) run(q, a); db.exec("COMMIT"); } catch (e) { db.exec("ROLLBACK"); throw e; } }, close: () => db.close() });
}
