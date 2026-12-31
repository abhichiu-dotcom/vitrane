import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { fresh, record, type Outcome } from "../shared/progress.ts";
import { postgresDb } from "../server/postgres.ts";
import { SqlStore, monday, openSqlite, type Result, type Store } from "../server/store.ts";

const pg = new PGlite(), q = async (s: string, a?: unknown[]) => ({ rows: (await pg.query<Record<string, any>>(s, a as any[])).rows });
const o = (x: Partial<Outcome>): Outcome => ({ mode: "arcade", won: false, place: 4, of: 6, score: 900, kills: 3, humanKills: 1, deaths: 2, assists: 1, bestStreak: 2, time: 61.5, people: 3, left: false, ...x });
const res = (id: string, points: number, day = "2026-12-31"): Result => ({ id, day, mode: "arcade", points, score: 900, kills: 3, deaths: 2, won: true });
for (const [name, store] of [["SQLite", openSqlite(":memory:")], ["PostgreSQL", new SqlStore(postgresDb(q, async (f) => { await pg.exec("BEGIN"); try { await f(q); await pg.exec("COMMIT"); } catch (e) { await pg.exec("ROLLBACK"); throw e; } }, () => void pg.close()))]] as [string, Store][]) {
  test(`players, matches and boards are kept in ${name}`, async () => {
    const a = await store.create(fresh("Ada")), b = await store.create(fresh("O'Brien; DROP")), c = await store.create(fresh("Cy"));
    record(a.row.profile, o({ won: true, place: 1 }), "2026-12-31"); await store.finish(a.row, res("m1.a", 150)); record(b.row.profile, o({ time: 80.25, deaths: 7 })); await store.finish(b.row, res("m1.b", 40)); await store.finish(b.row, res("m1.b", 40));
    assert.deepEqual((await store.byToken(a.token))!.profile, a.row.profile); assert.equal((await store.byToken(a.token))!.code, a.row.code); assert.match(a.row.code, /^[A-Z2-9]{6}$/); assert.equal(await store.byToken("wrong"), null);
    assert.deepEqual((await store.top("xp", 10)).map((r) => r.name), ["Ada", "O'Brien; DROP"]); assert.deepEqual((await store.top("bestTime", 1)).map((r) => [r.name, r.value]), [["O'Brien; DROP", 80.25]]); assert.equal((await store.top("wins", 10)).length, 1);
    // boards: best five a day, best fifteen a week, and the same match never counts twice
    const day = { span: "day" as const, today: "2026-12-31" }; assert.deepEqual((await store.top("points", 9, day)).map((r) => [r.name, r.value]), [["Ada", 150], ["O'Brien; DROP", 40]]);
    for (let i = 0; i < 8; i++) await store.finish(b.row, res(`x${i}.b`, 10 + i * 10)); assert.equal((await store.top("points", 1, day))[0].value, 80 + 70 + 60 + 50 + 40); assert.equal((await store.top("points", 1, { span: "week", today: "2026-12-31" }))[0].value, 360 + 40);
    await store.finish(c.row, res("old.c", 200, "2026-12-27")); assert.equal((await store.top("points", 9, { span: "week", today: "2026-12-31" })).some((r) => r.name === "Cy"), false, "last week is over"); assert.equal((await store.top("points", 9)).some((r) => r.name === "Cy"), true); assert.equal((await store.top("points", 9, { span: "day", today: "2027-01-01" })).length, 0);
    // friends
    assert.equal(await store.follow(a.row.id, "NOPE99", true), "nobody"); assert.equal(await store.follow(a.row.id, a.row.code, true), "self"); assert.equal(await store.follow(a.row.id, c.row.code, true), "ok"); assert.equal(await store.follow(a.row.id, c.row.code, true), "ok"); assert.deepEqual((await store.friends(a.row.id)).map((f) => f.name), ["Cy"]); assert.deepEqual(new Set((await store.top("points", 9, { friendsOf: a.row.id })).map((r) => r.name)), new Set(["Ada", "Cy"])); assert.equal((await store.top("points", 9, { friendsOf: b.row.id })).length, 1); await store.follow(a.row.id, c.row.code, false); assert.equal((await store.friends(a.row.id)).length, 0);
    store.close();
  });
}
test("weeks start on Monday", () => { assert.equal(monday("2026-12-31"), "2026-12-28"); assert.equal(monday("2026-12-28"), "2026-12-28"); assert.equal(monday("2027-01-03"), "2026-12-28"); });
test("a database from the previous version keeps its players and learns the new columns", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "vt-")), "old.db"), db = new DatabaseSync(file); db.exec("CREATE TABLE players (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, name TEXT NOT NULL, look TEXT NOT NULL, xp INTEGER NOT NULL, matches INTEGER NOT NULL, wins INTEGER NOT NULL, losses INTEGER NOT NULL, shatters INTEGER NOT NULL, time REAL NOT NULL, best_time REAL NOT NULL, best_shatters INTEGER NOT NULL, streak INTEGER NOT NULL, best_streak INTEGER NOT NULL, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
  db.prepare("INSERT INTO players (id, token_hash, name, look, xp, matches, wins, losses, shatters, time, best_time, best_shatters, streak, best_streak) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run("p1", createHash("sha256").update("tok").digest("hex"), "Old hand", '{"bike":1,"color":2,"glass":0,"glow":0}', 900, 12, 5, 7, 20, 700, 90, 4, 2, 3); db.close();
  for (let i = 0; i < 2; i++) { const s = openSqlite(file), r = (await s.byToken("tok"))!; assert.equal(r.profile.name, "Old hand"); assert.equal(r.profile.wins, 5 + i); if (!i) assert.equal(r.profile.deaths, 0); assert.match(r.code, /^[A-Z2-9]{6}$/); if (!i) { record(r.profile, o({ won: true })); await s.finish(r, null); } else assert.equal(r.profile.matches, 13); s.close(); }
});
