import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { fresh, record } from "../shared/progress.ts";
import { PostgresStore } from "../server/postgres.ts";
import { SqliteStore, type Store } from "../server/store.ts";

const pg = new PGlite();
for (const [name, store] of [["SQLite", new SqliteStore(":memory:")], ["PostgreSQL", new PostgresStore(async (q, a) => ({ rows: (await pg.query<Record<string, any>>(q, a as any[])).rows }), () => void pg.close())]] as [string, Store][]) {
  test(`players and leaderboards are kept in ${name}`, async () => {
    const a = await store.create(fresh("Ada")), b = await store.create(fresh("O'Brien; DROP"));
    record(a.row.profile, { won: true, place: 1, of: 6, kills: 2, humanKills: 1, time: 61.5 }); await store.save(a.row);
    record(b.row.profile, { won: false, place: 4, of: 6, kills: 0, humanKills: 0, time: 80.25 }); await store.save(b.row);
    assert.deepEqual((await store.byToken(a.token))?.profile, a.row.profile);
    assert.equal(await store.byToken("wrong"), null);
    assert.deepEqual((await store.top("xp", 10)).map((r) => r.name), ["Ada", "O'Brien; DROP"]);
    assert.deepEqual((await store.top("bestTime", 1)).map((r) => [r.name, r.value]), [["O'Brien; DROP", 80.25]]);
    assert.equal((await store.top("wins", 10)).length, 1);
    store.close();
  });
}
