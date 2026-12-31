/** The same Store, kept in PostgreSQL. Used when DATABASE_URL is set, for hosts that erase their disk. */
import { createHash, randomBytes } from "node:crypto";
import { allowedLook, levelOf, type Profile } from "../shared/progress.ts";
import type { Board, Row, Store } from "./store.ts";

export type Query = (sql: string, args?: unknown[]) => Promise<{ rows: Record<string, any>[] }>;
const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const cols: Record<Board, string> = { xp: "xp", wins: "wins", bestStreak: "best_streak", bestTime: "best_time", shatters: "shatters" };
const values = (p: Profile) => [p.name, JSON.stringify(p.look), p.xp, p.matches, p.wins, p.losses, p.shatters, p.time, p.bestTime, p.bestShatters, p.streak, p.bestStreak];

export class PostgresStore implements Store {
  private ready: Promise<unknown> | null = null;
  constructor(private query: Query, private end: () => void = () => {}) {}
  /** Makes the table on first use. If the database is asleep or unreachable, the next call tries again. */
  private async run(sql: string, args?: unknown[]) {
    this.ready ??= this.query(`CREATE TABLE IF NOT EXISTS players (
      id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, name TEXT NOT NULL, look TEXT NOT NULL,
      xp INTEGER NOT NULL, matches INTEGER NOT NULL, wins INTEGER NOT NULL, losses INTEGER NOT NULL, shatters INTEGER NOT NULL,
      time DOUBLE PRECISION NOT NULL, best_time DOUBLE PRECISION NOT NULL, best_shatters INTEGER NOT NULL, streak INTEGER NOT NULL, best_streak INTEGER NOT NULL,
      created TIMESTAMPTZ NOT NULL DEFAULT now(), seen TIMESTAMPTZ NOT NULL DEFAULT now())`).catch((e) => { this.ready = null; throw e; });
    await this.ready;
    return (await this.query(sql, args)).rows;
  }
  async byToken(token: string): Promise<Row | null> {
    const [r] = await this.run("SELECT * FROM players WHERE token_hash = $1", [hash(token)]); if (!r) return null;
    return { id: r.id, profile: { name: r.name, look: allowedLook(JSON.parse(r.look), levelOf(r.xp)), xp: r.xp, matches: r.matches, wins: r.wins, losses: r.losses, shatters: r.shatters, time: r.time, bestTime: r.best_time, bestShatters: r.best_shatters, streak: r.streak, bestStreak: r.best_streak } };
  }
  async create(p: Profile) {
    const token = randomBytes(24).toString("base64url"), id = randomBytes(9).toString("base64url");
    await this.run("INSERT INTO players (name, look, xp, matches, wins, losses, shatters, time, best_time, best_shatters, streak, best_streak, id, token_hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)", [...values(p), id, hash(token)]);
    return { row: { id, profile: p }, token };
  }
  async save({ id, profile }: Row) { await this.run("UPDATE players SET name=$1, look=$2, xp=$3, matches=$4, wins=$5, losses=$6, shatters=$7, time=$8, best_time=$9, best_shatters=$10, streak=$11, best_streak=$12, seen=now() WHERE id=$13", [...values(profile), id]); }
  async top(board: Board, n: number) {
    const c = cols[board]; // from the fixed list above, never from the request
    return (await this.run(`SELECT name, xp, look, ${c} AS value FROM players WHERE matches > 0 AND ${c} > 0 ORDER BY ${c} DESC, seen ASC LIMIT $1`, [n])).map((r) => ({ name: r.name, level: levelOf(r.xp), value: r.value, color: JSON.parse(r.look).color ?? 0 }));
  }
  close() { this.end(); }
}

export async function openPostgres(url: string) {
  const { default: pg } = await import("pg"), pool = new pg.Pool({ connectionString: url, max: 4, connectionTimeoutMillis: 15000 });
  pool.on("error", (e) => console.error("database connection lost", e.message)); // the pool opens a new one by itself
  return new PostgresStore((sql, args) => pool.query(sql, args), () => void pool.end());
}
