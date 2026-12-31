/**
 * Passwords and who may try them how often.
 *
 * The browser stretches the password (PBKDF2, 600,000 rounds) and sends only the result, so the password itself never
 * reaches this server. Here that result is salted and hashed again with scrypt before it is stored. Someone who stole
 * the database would have to do both for every guess, and could not sign in with what they found.
 * The slow part runs on the player's computer on purpose: this server also runs the matches, on very little hardware.
 */
import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";

const COST = { N: 4096, r: 8, p: 1 };
const work = (key: string, salt: Buffer, o: typeof COST) => new Promise<Buffer>((yes, no) => scrypt(key, salt, 32, o, (e, d) => (e ? no(e) : yes(d))));
export const isKey = (k: unknown): k is string => typeof k === "string" && /^[A-Za-z0-9_-]{43}$/.test(k);
export async function lock(key: string) { const salt = randomBytes(16); return ["s1", COST.N, COST.r, COST.p, salt.toString("base64url"), (await work(key, salt, COST)).toString("base64url")].join("$"); }
const dummy = await lock("nobody");
/** Checks a key against what was stored. With nothing stored it does the same work, so the time taken tells nobody whether a name exists. */
export async function opens(key: string, stored: string | null) {
  const [v, N, r, p, salt, hash] = (stored || dummy).split("$"); if (v !== "s1") return false; const have = Buffer.from(hash, "base64url"), got = await work(key, Buffer.from(salt, "base64url"), { N: Number(N), r: Number(r), p: Number(p) }); return timingSafeEqual(have, got) && !!stored;
}
const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** Twenty letters, about 100 bits: far too many to guess, so a plain hash is enough to store it. */
export const newRecovery = () => Array.from({ length: 5 }, () => Array.from({ length: 4 }, () => letters[randomInt(letters.length)]).join("")).join("-");
export const plain = (code: unknown) => String(code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 40);
export const digest = (t: string) => createHash("sha256").update(t).digest("hex");

/** Counts tries per name and per address, and forgets them after a while. */
export class Limit {
  private seen = new Map<string, { n: number; until: number }>();
  constructor(private most: number, private ms: number) {}
  /** Seconds to wait, or 0 when another try is fine. */
  wait(...keys: string[]) { const now = Date.now(); let w = 0; for (const k of keys) { const s = this.seen.get(k); if (s && s.until > now && s.n >= this.most) w = Math.max(w, Math.ceil((s.until - now) / 1000)); } return w; }
  hit(...keys: string[]) { const now = Date.now(); if (this.seen.size > 5000) for (const [k, s] of this.seen) if (s.until <= now) this.seen.delete(k); for (const k of keys) { const s = this.seen.get(k); if (!s || s.until <= now) this.seen.set(k, { n: 1, until: now + this.ms }); else s.n++; } }
  clear(...keys: string[]) { for (const k of keys) this.seen.delete(k); }
}
