/**
 * Saved players, their matches and who follows whom. The game only talks to the Store interface.
 * One set of SQL runs on both databases: SQLite in a file, or PostgreSQL when DATABASE_URL is set.
 */
import { createHash, randomBytes, randomInt } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { COUNTED, allowedLook, levelOf, type Profile, type Stats } from "../shared/progress.ts";
import type { ModeId } from "../shared/modes.ts";

export type Row = { id: string; code: string; profile: Profile };
/** One finished match of one player. id is unique per player and match, so saving it twice changes nothing. */
export type Result = { id: string; day: string; mode: ModeId; points: number; score: number; kills: number; deaths: number; won: boolean };
export type Board = "points" | "xp" | "wins" | "bestStreak" | "bestTime" | "shatters" | "bestScore" | "bestRun";
export type Span = "day" | "week" | "all";
export type Top = { name: string; level: number; value: number; color: number; code: string };
export type Friend = { name: string; code: string; level: number; id: string };
export interface Store {
  byToken(token: string): Promise<Row | null>;
  create(profile: Profile): Promise<{ row: Row; token: string }>;
  save(row: Row): Promise<void>;
  /** Saves the player and the match together. */
  finish(row: Row, result: Result | null): Promise<void>;
  top(board: Board, n: number, o?: { span?: Span; today?: string; friendsOf?: string }): Promise<Top[]>;
  follow(id: string, code: string, on: boolean): Promise<"ok" | "nobody" | "self" | "full">;
  friends(id: string): Promise<Friend[]>;
  close(): void;
}

/** Every number kept for a player: its name in the game, in the table, and its type there. */
const kept: [keyof Stats, string, string][] = [["xp", "xp", "INTEGER"], ["matches", "matches", "INTEGER"], ["wins", "wins", "INTEGER"], ["losses", "losses", "INTEGER"], ["shatters", "shatters", "INTEGER"], ["time", "time", "REAL"], ["bestTime", "best_time", "REAL"], ["bestShatters", "best_shatters", "INTEGER"], ["streak", "streak", "INTEGER"], ["bestStreak", "best_streak", "INTEGER"]];
/** Added later. Tables made by an older version get these columns the first time they are opened. */
const added: [keyof Stats, string, string][] = [["deaths", "deaths", "INTEGER"], ["assists", "assists", "INTEGER"], ["bestRun", "best_run", "INTEGER"], ["bestScore", "best_score", "INTEGER"], ["lastWin", "last_win", "TEXT"]];
const all = [...kept, ...added];
const boardColumn: Record<Exclude<Board, "points">, string> = { xp: "xp", wins: "wins", bestStreak: "best_streak", bestTime: "best_time", shatters: "shatters", bestScore: "best_score", bestRun: "best_run" };
const hash = (t: string) => createHash("sha256").update(t).digest("hex"), letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newCode = () => Array.from({ length: 6 }, () => letters[randomInt(letters.length)]).join("");
/** Monday of the week a day is in. Weeks and days are counted in UTC, the same for everyone. */
export const monday = (day: string) => { const d = new Date(day + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };

/** sql uses $1, $2 ... Several statements given to `together` must all happen or none. */
export type Db = { run(sql: string, args?: unknown[]): Promise<Record<string, any>[]>; together(list: [sql: string, args: unknown[]][]): Promise<void>; columns(table: string): Promise<string[]>; close(): void; real: string };

export class SqlStore implements Store {
  private ready: Promise<unknown> | null = null;
  constructor(private db: Db) {}
  /** Makes or updates the tables on first use. If the database is asleep or unreachable, the next call tries again. */
  private open() { return (this.ready ??= this.setup().catch((e) => { this.ready = null; throw e; })); }
  private async setup() {
    const { db } = this, type = (t: string) => (t === "REAL" ? db.real : t);
    await db.run(`CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, name TEXT NOT NULL, look TEXT NOT NULL, ${kept.map(([, c, t]) => `${c} ${type(t)} NOT NULL`).join(", ")}, created TEXT, seen TEXT)`);
    const have = await db.columns("players"); for (const [, c, t] of added) if (!have.includes(c)) await db.run(`ALTER TABLE players ADD COLUMN ${c} ${type(t)} NOT NULL DEFAULT ${t === "TEXT" ? "''" : 0}`);
    if (!have.includes("code")) await db.run("ALTER TABLE players ADD COLUMN code TEXT"); await db.run("CREATE UNIQUE INDEX IF NOT EXISTS players_code ON players (code)");
    for (const c of ["xp"]) await db.run(`CREATE INDEX IF NOT EXISTS players_${c} ON players (${c})`);
    await db.run(`CREATE TABLE IF NOT EXISTS results (id TEXT PRIMARY KEY, player TEXT NOT NULL, day TEXT NOT NULL, mode TEXT NOT NULL, points INTEGER NOT NULL, score INTEGER NOT NULL, kills INTEGER NOT NULL, deaths INTEGER NOT NULL, won INTEGER NOT NULL)`);
    await db.run("CREATE INDEX IF NOT EXISTS results_day ON results (day)"); await db.run("CREATE INDEX IF NOT EXISTS results_player ON results (player, points)");
    await db.run("CREATE TABLE IF NOT EXISTS follows (player TEXT NOT NULL, friend TEXT NOT NULL, PRIMARY KEY (player, friend))");
  }
  private async run(sql: string, args?: unknown[]) { await this.open(); return this.db.run(sql, args); }

  async byToken(token: string): Promise<Row | null> {
    const [r] = await this.run("SELECT * FROM players WHERE token_hash = $1", [hash(token)]); if (!r) return null;
    const stats = Object.fromEntries(all.map(([k, c]) => [k, r[c]])) as Stats; let code: string = r.code;
    for (let i = 0; !code && i < 5; i++) { const c = newCode(); try { await this.run("UPDATE players SET code=$1 WHERE id=$2 AND code IS NULL", [c, r.id]); code = c; } catch { /* taken: draw again */ } } // players from before friend codes
    return { id: r.id, code, profile: { name: r.name, look: allowedLook(JSON.parse(r.look), levelOf(r.xp)), ...stats } };
  }
  async create(p: Profile) {
    const token = randomBytes(24).toString("base64url"), id = randomBytes(9).toString("base64url"), now = new Date().toISOString(); let code = "";
    for (let i = 0; ; i++) { code = newCode(); if (!(await this.run("SELECT id FROM players WHERE code=$1", [code])).length || i > 8) break; }
    await this.run(`INSERT INTO players (id, token_hash, code, name, look, created, seen, ${all.map((k) => k[1]).join(", ")}) VALUES (${Array.from({ length: 7 + all.length }, (_, i) => "$" + (i + 1)).join(", ")})`, [id, hash(token), code, p.name, JSON.stringify(p.look), now, now, ...all.map(([k]) => p[k])]);
    return { row: { id, code, profile: p }, token };
  }
  private update({ id, profile: p }: Row): [string, unknown[]] { return [`UPDATE players SET name=$1, look=$2, seen=$3, ${all.map(([, c], i) => `${c}=$${i + 4}`).join(", ")} WHERE id=$${all.length + 4}`, [p.name, JSON.stringify(p.look), new Date().toISOString(), ...all.map(([k]) => p[k]), id]]; }
  async save(row: Row) { const [sql, args] = this.update(row); await this.run(sql, args); }
  async finish(row: Row, r: Result | null) {
    await this.open(); const list = [this.update(row)]; if (r) list.push(["INSERT INTO results (id, player, day, mode, points, score, kills, deaths, won) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (id) DO NOTHING", [r.id, row.id, r.day, r.mode, r.points, r.score, r.kills, r.deaths, r.won ? 1 : 0]]);
    await this.db.together(list);
  }

  async top(board: Board, n: number, o: { span?: Span; today?: string; friendsOf?: string } = {}): Promise<Top[]> {
    const args: unknown[] = [], put = (v: unknown) => "$" + args.push(v), span = o.span ?? "all", today = o.today ?? new Date().toISOString().slice(0, 10), circle = (col: string) => { if (!o.friendsOf) return ""; const me = put(o.friendsOf), too = put(o.friendsOf); return ` AND (${col} = ${me} OR ${col} IN (SELECT friend FROM follows WHERE player = ${too}))`; };
    let rows: Record<string, any>[];
    if (board === "points") { // the sum of each player's best few matches in that span
      const since = span === "day" ? ` AND day = ${put(today)}` : span === "week" ? ` AND day >= ${put(monday(today))} AND day <= ${put(today)}` : "", who = circle("player");
      rows = await this.run(`SELECT p.name, p.xp, p.look, p.code, t.value FROM (SELECT player, SUM(points) AS value FROM (SELECT player, points, ROW_NUMBER() OVER (PARTITION BY player ORDER BY points DESC, id) AS n FROM results WHERE points > 0${since}${who}) ranked WHERE n <= ${put(COUNTED[span])} GROUP BY player) t JOIN players p ON p.id = t.player ORDER BY t.value DESC, p.seen ASC LIMIT ${put(n)}`, args);
    } else { const c = boardColumn[board]; rows = await this.run(`SELECT name, xp, look, code, ${c} AS value FROM players WHERE matches > 0 AND ${c} > 0${circle("id")} ORDER BY ${c} DESC, seen ASC LIMIT ${put(n)}`, args); } // the column comes from the fixed list above, never from a request
    return rows.map((r) => ({ name: r.name, level: levelOf(r.xp), value: Number(r.value), color: JSON.parse(r.look).color ?? 0, code: r.code ?? "" }));
  }
  async follow(id: string, code: string, on: boolean) {
    const [f] = await this.run("SELECT id FROM players WHERE code = $1", [code]); if (!f) return "nobody"; if (f.id === id) return "self";
    if (!on) { await this.run("DELETE FROM follows WHERE player=$1 AND friend=$2", [id, f.id]); return "ok"; }
    const [{ n }] = await this.run("SELECT COUNT(*) AS n FROM follows WHERE player=$1", [id]); if (Number(n) >= 100) return "full";
    await this.run("INSERT INTO follows (player, friend) VALUES ($1,$2) ON CONFLICT DO NOTHING", [id, f.id]); return "ok";
  }
  async friends(id: string) { return (await this.run("SELECT p.id, p.name, p.code, p.xp FROM follows f JOIN players p ON p.id = f.friend WHERE f.player = $1 ORDER BY p.name", [id])).map((r) => ({ id: r.id, name: r.name, code: r.code, level: levelOf(r.xp) })); }
  close() { this.db.close(); }
}

export function openSqlite(file: string) {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true }); const db = new DatabaseSync(file); if (file !== ":memory:") db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
  /** $1 may be used in any order here because every query numbers its values from left to right. */
  const run = (sql: string, args: unknown[] = []) => db.prepare(sql.replace(/\$\d+/g, "?")).all(...(args as any[])) as Record<string, any>[];
  return new SqlStore({ real: "REAL", run: async (q, a) => run(q, a), columns: async (t) => run(`PRAGMA table_info(${t})`).map((c) => c.name), together: async (l) => { db.exec("BEGIN"); try { for (const [q, a] of l) run(q, a); db.exec("COMMIT"); } catch (e) { db.exec("ROLLBACK"); throw e; } }, close: () => db.close() });
}
