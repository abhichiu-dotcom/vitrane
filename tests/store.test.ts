import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { allowedLook, fresh, levelOf, owns, paints, rate, record, xpFor, type Outcome } from "../shared/progress.ts";
import { postgresDb } from "../server/postgres.ts";
import { SqlStore, monday, openSqlite, type Result, type Store } from "../server/store.ts";

const pg = new PGlite(), q = async (s: string, a?: unknown[]) => ({ rows: (await pg.query<Record<string, any>>(s, a as any[])).rows });
const o = (x: Partial<Outcome>): Outcome => ({ mode: "arcade", won: false, place: 4, of: 6, score: 900, kills: 3, humanKills: 1, deaths: 2, assists: 1, bestStreak: 2, time: 61.5, life: 40, people: 3, left: false, ...x });
const res = (id: string, points: number, day = "2026-12-31"): Result => ({ id, day, mode: "arcade", points, score: 900, kills: 3, deaths: 2, won: true });
for (const [name, store] of [["SQLite", openSqlite(":memory:")], ["PostgreSQL", new SqlStore(postgresDb(q, async (f) => { await pg.exec("BEGIN"); try { await f(q); await pg.exec("COMMIT"); } catch (e) { await pg.exec("ROLLBACK"); throw e; } }, () => void pg.close()))]] as [string, Store][]) {
  test(`players, matches and boards are kept in ${name}`, async () => {
    const a = await store.create(fresh("Ada")), b = await store.create(fresh("O'Brien; DROP")), c = await store.create(fresh("Cy"));
    record(a.row.profile, o({ won: true, place: 1 }), "2026-12-31"); await store.finish(a.row, res("m1.a", 150)); record(b.row.profile, o({ time: 80.25, deaths: 7 })); await store.finish(b.row, res("m1.b", 40)); await store.finish(b.row, res("m1.b", 40));
    assert.deepEqual((await store.byToken(a.token))!.profile, a.row.profile); assert.equal((await store.byToken(a.token))!.code, a.row.code); assert.match(a.row.code, /^[A-Z2-9]{6}$/); assert.equal(await store.byToken("wrong"), null);
    assert.deepEqual((await store.top("xp", 10)).map((r) => r.name), ["Ada", "O'Brien; DROP"]); assert.equal((await store.top("shatters", 10))[0].value, 3);
    // boards: best five a day, best fifteen a week, and the same match never counts twice
    const day = { span: "day" as const, today: "2026-12-31" }; assert.deepEqual((await store.top("points", 9, day)).map((r) => [r.name, r.value]), [["Ada", 150], ["O'Brien; DROP", 40]]);
    for (let i = 0; i < 8; i++) await store.finish(b.row, res(`x${i}.b`, 10 + i * 10)); assert.equal((await store.top("points", 1, day))[0].value, 80 + 70 + 60 + 50 + 40); assert.equal((await store.top("points", 1, { span: "week", today: "2026-12-31" }))[0].value, 360 + 40);
    await store.finish(c.row, res("old.c", 200, "2026-12-27")); assert.equal((await store.top("points", 9, { span: "week", today: "2026-12-31" })).some((r) => r.name === "Cy"), false, "last week is over"); assert.equal((await store.top("points", 9)).some((r) => r.name === "Cy"), true); assert.equal((await store.top("points", 9, { span: "day", today: "2027-01-01" })).length, 0);
    assert.equal((await store.top("winRate", 9)).length, 0, "ten matches before it counts"); await store.finish(b.row, { ...res("lost.b", 5), won: false }); const wr = (await store.top("winRate", 9))[0]; assert.equal(wr.name, "O'Brien; DROP"); assert.equal(wr.value, 90);
    a.row.profile.rating = 1240; a.row.profile.rated = 4; await store.save(a.row); assert.equal((await store.top("rating", 9)).length, 0, "not before five ranked matches"); a.row.profile.rated = 5; await store.save(a.row); assert.equal((await store.top("rating", 9))[0].value, 1240);
    // requests: asking twice is one request, asking each other is a yes, and nothing is ever doubled
    const [A, B, C] = [a.row.id, b.row.id, c.row.id]; assert.equal(await store.ask(A, A), "gone"); assert.equal(await store.ask(A, "nobody"), "gone"); assert.equal(await store.ask(A, C), "asked"); assert.equal(await store.ask(A, C), "already"); assert.equal(await store.accept(A, C), "gone", "you can't accept your own request"); assert.deepEqual((await store.bonds(C)).map((x) => [x.name, x.ok, x.mine]), [["Ada", false, false]]);
    assert.equal(await store.ask(C, A), "friends"); assert.deepEqual((await store.bonds(A)).map((x) => [x.name, x.ok]), [["Cy", true]]); assert.deepEqual(new Set((await store.top("points", 9, { friendsOf: A })).map((r) => r.name)), new Set(["Ada", "Cy"])); assert.equal((await store.top("points", 9, { friendsOf: B })).length, 1);
    const both = await Promise.all([store.ask(A, B), store.ask(B, A)]); assert.ok(both.includes("asked")); assert.equal((await store.bonds(A)).length, 2); await store.unbind(B, A); await store.unbind(A, C); assert.equal((await store.bonds(A)).length, 0);
    // accounts
    const key = "k".repeat(43), other = "z".repeat(43), xp = a.row.profile.xp, made = await store.register(a.row, "Ada_L", key); assert.ok(typeof made === "object"); assert.equal(a.row.account, "Ada_L"); assert.equal(await store.register(a.row, "Again", key), "already"); assert.equal(await store.register(b.row, "ADA_l", key), "taken", "whatever the case");
    assert.equal(await store.login("ada_l", other), null); assert.equal(await store.login("nobody", key), null); const l = (await store.login("ADA_L", key))!, back = (await store.byToken(l.token))!; assert.equal(back.id, A); assert.equal(back.account, "Ada_L"); assert.equal(back.profile.xp, xp, "a guest's progress comes along"); assert.ok(await store.byToken(a.token), "the first browser stays signed in");
    assert.equal(await store.rekey(back, other, key, l.token), null); const re = (await store.rekey(back, key, other, l.token))!; assert.equal(await store.byToken(a.token), null, "a new password signs out the others"); assert.ok(await store.byToken(l.token)); assert.equal(await store.login("Ada_L", key), null);
    assert.equal(await store.recover("Ada_L", (made as { recovery: string }).recovery, key), null, "the old code is used up"); const got = (await store.recover("ada_l", re.recovery, key))!; assert.equal(await store.byToken(l.token), null); assert.ok(await store.byToken(got.token)); assert.equal(await store.recover("Ada_L", re.recovery, key), null, "each code works once");
    assert.deepEqual((await store.find("ad", 5)).map((x) => x.name), ["Ada_L"]); assert.equal((await store.find("cy", 5)).length, 0, "guests can't be searched for"); assert.equal((await store.find("%", 5)).length, 0);
    await store.logout(got.token); assert.equal(await store.byToken(got.token), null); assert.equal(await store.erase(back, other), false); assert.equal(await store.erase(back, key), true); assert.equal((await store.top("points", 9)).some((r) => r.name === "Ada_L"), false); assert.equal(await store.taken("ada_l"), false);
    store.close();
  });
}
test("weeks start on Monday", () => { assert.equal(monday("2026-12-31"), "2026-12-28"); assert.equal(monday("2026-12-28"), "2026-12-28"); assert.equal(monday("2027-01-03"), "2026-12-28"); });
test("a database from the previous version keeps its players and learns the new columns", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "vt-")), "old.db"), db = new DatabaseSync(file); db.exec("CREATE TABLE follows (player TEXT, friend TEXT, PRIMARY KEY (player, friend))"); db.exec("CREATE TABLE players (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, name TEXT NOT NULL, look TEXT NOT NULL, xp INTEGER NOT NULL, matches INTEGER NOT NULL, wins INTEGER NOT NULL, losses INTEGER NOT NULL, shatters INTEGER NOT NULL, time REAL NOT NULL, best_time REAL NOT NULL, best_shatters INTEGER NOT NULL, streak INTEGER NOT NULL, best_streak INTEGER NOT NULL, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
  db.prepare("INSERT INTO players (id, token_hash, name, look, xp, matches, wins, losses, shatters, time, best_time, best_shatters, streak, best_streak) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run("p1", createHash("sha256").update("tok").digest("hex"), "Old hand", '{"bike":1,"color":2,"glass":0,"glow":0}', 900, 12, 5, 7, 20, 700, 90, 4, 2, 3); db.prepare("INSERT INTO players SELECT 'p2', 'h2', 'Pal', look, 5, 1, 0, 1, 0, 1, 1, 0, 0, 0, created, seen FROM players").run(); db.exec("INSERT INTO follows VALUES ('p1','p2'),('p2','p1')"); db.close();
  for (let i = 0; i < 2; i++) { const s = openSqlite(file), r = (await s.byToken("tok"))!; assert.equal(r.profile.name, "Old hand"); assert.equal(r.profile.look.trail, 2, "the trail keeps the bike's color"); assert.deepEqual((await s.bonds("p1")).map((x) => [x.name, x.ok]), [["Pal", true]]); assert.equal(r.profile.wins, 5 + i); if (!i) assert.equal(r.profile.deaths, 0); assert.match(r.code, /^[A-Z2-9]{6}$/); if (!i) { record(r.profile, o({ won: true })); await s.finish(r, null); } else assert.equal(r.profile.matches, 13); s.close(); }
});
test("ratings: upsets move more, everyone starts even, and losing to a stronger rider costs little", () => {
  const up = rate(1000, 20, [{ rating: 1300, beat: 1 }]) - 1000, down = 1000 - rate(1000, 20, [{ rating: 1300, beat: 0 }]), even = rate(1000, 20, [{ rating: 1000, beat: 1 }]) - 1000; assert.ok(up > even && even > down && down > 0); assert.equal(rate(1000, 20, []), 1000); assert.equal(rate(1000, 20, [{ rating: 1000, beat: 0.5 }]), 1000); assert.equal(rate(110, 0, [{ rating: 110, beat: 0 }]), 100);
});
test("achievements are earned once, pay once, and open looks that nothing else opens", () => {
  const p = fresh("F"), e = record(p, o({ won: true, place: 1, deaths: 0, kills: 6, bestStreak: 6, life: 130 }), "2026-12-31"); for (const f of ["firstBreak", "firstWin", "hatTrick", "five", "longLife", "unbeaten"] as const) assert.ok(e.feats.includes(f), f); assert.ok(e.unlocks.some((u) => u.part === "paint" && paints[u.i].name === "Obsidian")); assert.equal(e.total, e.parts.reduce((s, x) => s + x.xp, 0)); assert.equal(p.xp, e.total);
  assert.equal(record(p, o({ won: true, place: 1, deaths: 0, kills: 6, bestStreak: 6 }), "2026-12-31").feats.length, 0); const q = fresh("Q"); assert.equal(record(q, o({ won: false, left: true, kills: 9 })).feats.length, 0, "walking out earns nothing"); assert.equal(q.xp, 0);
  const cheat = { bike: 2, color: 9, paint: 4, trail: 11, wheels: 99, glass: "3", glow: -1, fx: 4 }; assert.deepEqual(allowedLook(cheat, { xp: 0, feats: {} }), { bike: 0, color: 0, paint: 0, trail: 0, wheels: 0, glass: 0, glow: 0, fx: 0 }); assert.equal(allowedLook(cheat, { xp: xpFor(20), feats: { tenWins: "x" } }).paint, 4); assert.equal(owns({ xp: 1e6, feats: {} }, paints[3]), false); assert.ok(levelOf(p.xp) >= 2);
});

test("a backup holds everything and goes into an empty database only", async () => {
  const a = openSqlite(":memory:"), x = await a.create(fresh("Ann")), y = await a.create(fresh("Bob")); await a.register(x.row, "Ann.B", "k".repeat(43)); await a.ask(x.row.id, y.row.id); x.row.profile.xp = 321; await a.finish(x.row, { id: "r1", day: "2026-12-31", mode: "arcade", points: 50, score: 900, kills: 3, deaths: 1, won: true });
  const copy = JSON.parse(JSON.stringify(await a.dump())), b = openSqlite(":memory:"); assert.deepEqual(await b.restore(copy), { players: 2, sessions: 2, bonds: 1, results: 1 }); assert.equal((await b.byToken(x.token))!.profile.xp, 321); assert.ok(await b.login("ann.b", "k".repeat(43))); assert.equal((await b.bonds(y.row.id)).length, 1); assert.equal((await b.top("points", 5))[0].name, "Ann.B"); await assert.rejects(() => b.restore(copy), /already has players/);
});

test("the database itself refuses impossible values, and forgets a player completely", async () => {
  const a = openSqlite(":memory:"), x = await a.create(fresh("Ann")), bad = { id: "r", day: "2026-12-31", mode: "arcade" as const, points: 5000, score: 1, kills: 1, deaths: 1, won: true }; await assert.rejects(() => a.finish(x.row, bad)); await assert.rejects(() => a.finish({ ...x.row, id: "nobody" }, { ...bad, points: 5 })); x.row.profile.xp = -5; await assert.rejects(() => a.save(x.row)); x.row.profile.xp = 5; await a.save(x.row);
  await a.register(x.row, "Annie", "k".repeat(43)); for (let i = 0; i < 20; i++) await a.login("annie", "k".repeat(43)); assert.equal((await a.dump()).sessions.length, 12); await a.finish(x.row, { ...bad, points: 5 }); await a.finish(x.row, { ...bad, points: 5 }); assert.equal((await a.dump()).results.length, 1, "the same match counts once"); assert.ok(await a.erase(x.row, "k".repeat(43))); const left = await a.dump(); assert.deepEqual(Object.values(left).map((t) => t.length), [0, 0, 0, 0]);
});
