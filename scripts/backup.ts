/**
 * Copies every player to one file, or puts such a file into an empty database.
 *
 *   npm run backup                      writes backups/vitrane-DATE.json.gz
 *   npm run restore -- FILE             fills the empty database that DATABASE_URL (or DATABASE_FILE) points to
 *
 * The file holds hashed passwords and everyone's statistics. Keep it private, and never put it in the repository.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { openPostgres } from "../server/postgres.ts";
import { openSqlite } from "../server/store.ts";

const [what, file] = process.argv.slice(2), { DATABASE_URL: url, DATABASE_FILE: local } = process.env;
const store = url ? await openPostgres(url) : openSqlite(local ?? "data/vitrane.db"), where = url ? "the online database" : local ?? "data/vitrane.db";
try {
  if (what === "restore") {
    if (!file) throw new Error("Say which file: npm run restore -- backups/vitrane-2027-01-01.json.gz"); const data = JSON.parse(gunzipSync(readFileSync(file)).toString()); if (data.vitrane !== 1) throw new Error("That isn't a Vitrane backup.");
    console.log(`Restored into ${where}:`, await store.restore(data.tables));
  } else {
    const tables = await store.dump(), out = file ?? `backups/vitrane-${new Date().toISOString().slice(0, 16).replace(":", "")}.json.gz`; if (!file) mkdirSync("backups", { recursive: true });
    writeFileSync(out, gzipSync(JSON.stringify({ vitrane: 1, at: new Date().toISOString(), tables })), { mode: 0o600 }); console.log(`Saved ${tables.players.length} players and ${tables.results.length} results from ${where} to ${out}`);
  }
} catch (e) { console.error((e as Error).message); process.exitCode = 1; } finally { await store.close(); }
