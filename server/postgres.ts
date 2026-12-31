/** Connects the store to PostgreSQL. Used when DATABASE_URL is set, for hosts that erase their disk. */
import { SqlStore, type Db } from "./store.ts";

export type Query = (sql: string, args?: unknown[]) => Promise<{ rows: Record<string, any>[] }>;
/** transact runs its argument on one connection, between BEGIN and COMMIT. */
export function postgresDb(query: Query, transact: (f: (q: Query) => Promise<void>) => Promise<void>, close: () => Promise<void> | void = () => {}): Db {
  return { real: "DOUBLE PRECISION", exact: ' COLLATE "C"', run: async (q, a) => (await query(q, a)).rows, columns: async (t) => (await query("SELECT column_name FROM information_schema.columns WHERE table_name = $1 AND table_schema = current_schema()", [t])).rows.map((r) => r.column_name), together: (l) => transact(async (q) => { for (const [s, a] of l) await q(s, a); }), close };
}
export async function openPostgres(url: string) {
  const { default: pg } = await import("pg"), pool = new pg.Pool({ connectionString: url, max: 4, connectionTimeoutMillis: 15000, query_timeout: 12000, statement_timeout: 12000, idleTimeoutMillis: 20000, keepAlive: true });
  pool.on("error", (e) => console.error("database connection lost", e.message)); // the pool opens a new one by itself
  return new SqlStore(postgresDb((s, a) => pool.query(s, a), async (f) => { const c = await pool.connect(); try { await c.query("BEGIN"); await f((s, a) => c.query(s, a)); await c.query("COMMIT"); } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { c.release(); } }, () => pool.end()));
}
