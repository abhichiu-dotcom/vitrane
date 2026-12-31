/** Levels, unlocks and rewards. Looks only: nothing here changes how a bike rides. */
import type { ModeId } from "./modes.ts";
export type Look = { bike: number; color: number; glass: number; glow: number };
/** shatters: eliminations. streak: matches won in a row. bestRun: most eliminations without dying. bestTime: longest time ridden in one match. lastWin: the day of the latest win. */
export type Stats = { xp: number; matches: number; wins: number; losses: number; shatters: number; deaths: number; assists: number; time: number; bestTime: number; bestShatters: number; bestRun: number; bestScore: number; streak: number; bestStreak: number; lastWin: string };
export type Profile = { name: string; look: Look } & Stats;

export const bikes = [
  { name: "Heron", line: "Long neck, high tail.", level: 1 },
  { name: "Scarab", line: "Low, wide, twin front wheels.", level: 3 },
  { name: "Lancet", line: "All nose, split fins.", level: 7 },
];
export const colors = [
  { name: "Ember", hex: "#ff6a2b", level: 1 }, { name: "Rose", hex: "#ff4f8b", level: 1 }, { name: "Jade", hex: "#2fe39a", level: 1 },
  { name: "Lapis", hex: "#4a7dff", level: 1 }, { name: "Honey", hex: "#ffc53d", level: 1 }, { name: "Violet", hex: "#a868ff", level: 2 },
  { name: "Pearl", hex: "#ffe6d2", level: 4 }, { name: "Lime", hex: "#b7f23a", level: 5 }, { name: "Ruby", hex: "#ff2e3f", level: 8 }, { name: "Lagoon", hex: "#12b5d6", level: 10 },
];
export const glasses = [
  { name: "Clear", line: "Smooth panes with a hot rim.", level: 1 }, { name: "Leaded", line: "Cut into stained-glass shapes.", level: 2 },
  { name: "Ribbed", line: "Fluted, like an old window.", level: 6 }, { name: "Veined", line: "Threads of fire that never cool.", level: 9 },
];
export const glows = [
  { name: "Steady", line: "Constant light.", level: 1 }, { name: "Breathing", line: "Swells and fades.", level: 3 }, { name: "Running", line: "Light runs nose to tail.", level: 5 },
];
export { teamColors, teamNames } from "./modes.ts";

export const xpFor = (level: number) => Math.round(120 * (level - 1) + 55 * (level - 1) * (level - 2)); // total needed to reach a level
export function levelOf(xp: number) { let l = 1; while (l < 99 && xp >= xpFor(l + 1)) l++; return l; }

const int = (v: unknown, n: number) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v < n ? v : 0);
/** Turns anything into a look this level is allowed to use. */
export function allowedLook(raw: unknown, level: number): Look {
  const l = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const pick = (v: unknown, list: { level: number }[]) => { const i = int(v, list.length); return list[i].level <= level ? i : 0; };
  return { bike: pick(l.bike, bikes), color: pick(l.color, colors), glass: pick(l.glass, glasses), glow: pick(l.glow, glows) };
}
export const cleanName = (raw: unknown) => (typeof raw === "string" ? raw : "").normalize("NFKC").replace(/[^\p{L}\p{N} _.\-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 16);

/** One person's match, as the server saw it. people: how many real players rode. left: they walked out before the end. */
export type Outcome = { mode: ModeId; won: boolean; place: number; of: number; score: number; kills: number; humanKills: number; deaths: number; assists: number; bestStreak: number; time: number; people: number; left: boolean };
export const dayOf = (d = new Date()) => d.toISOString().slice(0, 10);
export function reward(o: Outcome, streak: number, firstToday: boolean) {
  if (o.left) return { parts: [], total: 0 };
  const parts = [
    { label: "Finished a match", xp: Math.min(40, 10 + Math.round(o.time / 8)) },
    { label: o.won ? "Won" : `Placed ${ordinal(o.place)}`, xp: o.won ? 60 : Math.round(34 * (1 - (o.place - 1) / Math.max(1, o.of - 1))) },
    { label: "Score", xp: Math.min(160, Math.round(o.score / 14)) },
    { label: "Eliminated real players", xp: Math.min(120, o.humanKills * 12) },
    { label: `${streak} wins in a row`, xp: o.won && streak > 1 ? Math.min(50, streak * 10) : 0 },
    { label: "First win of the day", xp: o.won && firstToday ? 80 : 0 },
  ].filter((p) => p.xp > 0);
  return { parts, total: parts.reduce((s, p) => s + p.xp, 0) };
}
/**
 * What a match against strangers adds to the leaderboards, 0 to 200. It measures how you did against that field, so a
 * short round and a long one are worth the same, and beating people counts for more than beating the computer.
 * Boards add up your best matches only: a bad one, or trying a new mode, never costs you anything.
 */
export function boardPoints(o: Outcome) {
  if (o.left || o.of < 2) return 0; const beat = 1 - (o.place - 1) / (o.of - 1), field = Math.min(1, 0.45 + 0.55 * ((o.people - 1) / Math.max(1, o.of - 1)));
  return Math.round((beat * 110 + (o.won ? 40 : 0) + Math.min(50, (o.kills / (o.kills + o.deaths + 2)) * 80)) * field);
}
/** How many of your matches count on each board. */
export const COUNTED = { day: 5, week: 15, all: 40 };
export const ordinal = (n: number) => n + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th");

export const fresh = (name: string): Profile => ({ name, look: { bike: 0, color: Math.floor(Math.random() * 5), glass: 0, glow: 0 }, xp: 0, matches: 0, wins: 0, losses: 0, shatters: 0, deaths: 0, assists: 0, time: 0, bestTime: 0, bestShatters: 0, bestRun: 0, bestScore: 0, streak: 0, bestStreak: 0, lastWin: "" });
/** Adds one match to a profile and says what it earned. Walking out counts as a loss and earns nothing. */
export function record(p: Profile, o: Outcome, today = dayOf()) {
  const seen = p.matches > 0, bests: string[] = [], best = (k: "bestScore" | "bestShatters" | "bestRun", v: number, label: string) => { if (v > p[k]) { if (seen) bests.push(label); p[k] = v; } };
  p.matches++; p.shatters += o.kills; p.deaths += o.deaths; p.assists += o.assists; p.time += o.time; const first = p.lastWin !== today;
  if (o.won) { p.wins++; p.streak++; p.bestStreak = Math.max(p.bestStreak, p.streak); p.lastWin = today; } else { p.losses++; p.streak = 0; }
  p.bestTime = Math.max(p.bestTime, o.time); best("bestScore", o.score, "Best score"); best("bestShatters", o.kills, "Most eliminations"); best("bestRun", o.bestStreak, "Best kill streak");
  const before = levelOf(p.xp), r = reward(o, p.streak, first); p.xp += r.total;
  return { ...r, before, after: levelOf(p.xp), xp: p.xp, points: null as number | null, bests };
}
