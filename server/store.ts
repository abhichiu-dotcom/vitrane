/**
 * Saved players. The game only talks to the Store interface, so moving to PostgreSQL later
 * means writing one more class with these methods. The SQL below is plain enough to reuse.
 */
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { allowedLook, levelOf, type Profile } from "../shared/progress.ts";

export type Row = { id: string; profile: Profile };
export type Board = "xp" | "wins" | "bestStreak" | "bestTime" | "shatters";
export interface Store {
  byToken(token: string): Promise<Row | null>;
  create(profile: Profile): Promise<{ row: Row; token: string }>;
  save(row: Row): Promise<void>;
  top(board: Board, n: number): Promise<{ name: string; level: number; value: number; color: number }[]>;
  close(): void;
}

const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const cols = { xp: "xp", wins: "wins", bestStreak: "best_streak", bestTime: "best_time", shatters: "shatters" } as const;

export class SqliteStore implements Store {
  private db: DatabaseSync;
  constructor(file: string) {
    if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`${file === ":memory:" ? "" : "PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;"}
      CREATE TABLE IF NOT EXISTS players (
        id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, name TEXT NOT NULL, look TEXT NOT NULL,
        xp INTEGER NOT NULL, matches INTEGER NOT NULL, wins INTEGER NOT NULL, losses INTEGER NOT NULL, shatters INTEGER NOT NULL,
        time REAL NOT NULL, best_time REAL NOT NULL, best_shatters INTEGER NOT NULL, streak INTEGER NOT NULL, best_streak INTEGER NOT NULL,
        created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
      CREATE INDEX IF NOT EXISTS players_xp ON players (xp DESC);`);
  }
  private read(r: Record<string, any>): Row {
    return { id: r.id, profile: { name: r.name, look: allowedLook(JSON.parse(r.look), levelOf(r.xp)), xp: r.xp, matches: r.matches, wins: r.wins, losses: r.losses, shatters: r.shatters, time: r.time, bestTime: r.best_time, bestShatters: r.best_shatters, streak: r.streak, bestStreak: r.best_streak } };
  }
  async byToken(token: string) { const r = this.db.prepare("SELECT * FROM players WHERE token_hash = ?").get(hash(token)); return r ? this.read(r) : null; }
  async create(p: Profile) {
    const token = randomBytes(24).toString("base64url"), id = randomBytes(9).toString("base64url");
    this.db.prepare("INSERT INTO players (id, token_hash, name, look, xp, matches, wins, losses, shatters, time, best_time, best_shatters, streak, best_streak) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, hash(token), p.name, JSON.stringify(p.look), p.xp, p.matches, p.wins, p.losses, p.shatters, p.time, p.bestTime, p.bestShatters, p.streak, p.bestStreak);
    return { row: { id, profile: p }, token };
  }
  async save({ id, profile: p }: Row) {
    this.db.prepare("UPDATE players SET name=?, look=?, xp=?, matches=?, wins=?, losses=?, shatters=?, time=?, best_time=?, best_shatters=?, streak=?, best_streak=?, seen=CURRENT_TIMESTAMP WHERE id=?")
      .run(p.name, JSON.stringify(p.look), p.xp, p.matches, p.wins, p.losses, p.shatters, p.time, p.bestTime, p.bestShatters, p.streak, p.bestStreak, id);
  }
  async top(board: Board, n: number) {
    const c = cols[board];
    return this.db.prepare(`SELECT name, xp, look, ${c} AS value FROM players WHERE matches > 0 AND ${c} > 0 ORDER BY ${c} DESC, seen ASC LIMIT ?`).all(n)
      .map((r: any) => ({ name: r.name, level: levelOf(r.xp), value: r.value, color: JSON.parse(r.look).color ?? 0 }));
  }
  close() { this.db.close(); }
}
