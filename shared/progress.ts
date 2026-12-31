/** Levels, unlocks and rewards. Looks only: nothing here changes how a bike rides. */
import type { ModeId } from "./modes.ts";
import { FEATS, featIds, featOf, featXp, isFeat, type FeatId } from "./feats.ts";
/** Every part is a number: a place in the lists below. color is the body, trail the glass you pour, wheels their glow. */
export type Look = { bike: number; color: number; paint: number; trail: number; wheels: number; glass: number; glow: number; fx: number };
/** shatters: eliminations. streak: matches won in a row. bestRun: most eliminations without dying. bestTime: longest time ridden in one match. bestLife: longest single life. lastWin: the day of the latest win. rated: how many matches the rating is built on. */
export type Stats = { xp: number; matches: number; wins: number; losses: number; shatters: number; deaths: number; assists: number; time: number; bestTime: number; bestLife: number; bestShatters: number; bestRun: number; bestScore: number; streak: number; bestStreak: number; rating: number; rated: number; lastWin: string };
/** feats: achievements, and the day each was earned. */
export type Profile = { name: string; look: Look; feats: Partial<Record<FeatId, string>> } & Stats;

/** Something you can wear. It opens at a level, or with an achievement. Nothing is ever for sale, and nothing changes how a bike rides. */
export type Item = { name: string; line?: string; hex?: string; level?: number; feat?: FeatId };
export const bikes: Item[] = [
  { name: "Heron", line: "Long neck, high tail.", level: 1 },
  { name: "Scarab", line: "Low, wide, twin front wheels.", level: 3 },
  { name: "Lancet", line: "All nose, split fins.", level: 7 },
];
export const colors: (Item & { hex: string })[] = [
  { name: "Ember", hex: "#ff6a2b", level: 1 }, { name: "Rose", hex: "#ff4f8b", level: 1 }, { name: "Jade", hex: "#2fe39a", level: 1 },
  { name: "Lapis", hex: "#4a7dff", level: 1 }, { name: "Honey", hex: "#ffc53d", level: 1 }, { name: "Violet", hex: "#a868ff", level: 2 },
  { name: "Pearl", hex: "#ffe6d2", level: 4 }, { name: "Lime", hex: "#b7f23a", level: 5 }, { name: "Ruby", hex: "#ff2e3f", level: 8 }, { name: "Lagoon", hex: "#12b5d6", level: 10 },
  { name: "Frost", hex: "#b5e4ff", level: 12 }, { name: "Orchid", hex: "#ff5cf0", level: 14 },
];
export const paints: Item[] = [
  { name: "Gloss", line: "Deep lacquer.", level: 1 }, { name: "Satin", line: "Soft, no shine.", level: 4 }, { name: "Candy", line: "Shifts as you move around it.", level: 9 },
  { name: "Obsidian", line: "Black, with color in the edges.", feat: "unbeaten" }, { name: "Mercury", line: "Poured metal.", feat: "tenWins" },
];
export const glasses: Item[] = [
  { name: "Clear", line: "Smooth panes with a hot rim.", level: 1 }, { name: "Leaded", line: "Cut into stained-glass shapes.", level: 2 },
  { name: "Ribbed", line: "Fluted, like an old window.", level: 6 }, { name: "Veined", line: "Threads of fire that never cool.", level: 9 },
];
export const glows: Item[] = [
  { name: "Steady", line: "Constant light.", level: 1 }, { name: "Breathing", line: "Swells and fades.", level: 3 }, { name: "Running", line: "Light runs nose to tail.", level: 5 }, { name: "Heartbeat", line: "Two beats, then rest.", level: 11 },
];
export const effects: Item[] = [
  { name: "None", line: "Just the bike.", level: 1 }, { name: "Embers", line: "Sparks drift off the tail.", level: 4 }, { name: "Static", line: "Charge crawls on the ground.", level: 8 },
  { name: "Splinters", line: "Slivers of your own glass.", feat: "streak" }, { name: "Comet", line: "A long tail of light.", feat: "hundred" },
];
/** What the garage offers, by part of the look. */
export const parts: Record<keyof Look, Item[]> = { bike: bikes, color: colors, paint: paints, trail: colors, wheels: colors, glass: glasses, glow: glows, fx: effects };
export const partNames: Record<keyof Look, string> = { bike: "Bike", color: "Body", paint: "Finish", trail: "Trail", wheels: "Wheels", glass: "Glass", glow: "Lights", fx: "Effect" };
export type Earner = { xp: number; feats: Profile["feats"] };
export const owns = (p: Earner, i: Item) => (i.feat ? !!p.feats[i.feat] : (i.level ?? 1) <= levelOf(p.xp));
export const wants = (i: Item) => (i.feat ? FEATS[i.feat].line.replace(/\.$/, "") : `Level ${i.level ?? 1}`);
export { teamColors, teamNames } from "./modes.ts";

export const xpFor = (level: number) => Math.round(120 * (level - 1) + 55 * (level - 1) * (level - 2)); // total needed to reach a level
export function levelOf(xp: number) { let l = 1; while (l < 99 && xp >= xpFor(l + 1)) l++; return l; }

/** Turns anything into a look this player is allowed to use. Looks saved before trails and wheels had their own colors take them from the body. */
export function allowedLook(raw: unknown, p: Earner): Look {
  const l = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>, has = (k: keyof Look, v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < parts[k].length && owns(p, parts[k][v]);
  const pick = (k: keyof Look, or = 0) => (has(k, l[k]) ? (l[k] as number) : or), color = pick("color"), trail = pick("trail", l.trail === undefined ? color : 0);
  return { bike: pick("bike"), color, paint: pick("paint"), trail, wheels: pick("wheels", l.wheels === undefined ? trail : 0), glass: pick("glass"), glow: pick("glow"), fx: pick("fx") };
}
export const cleanFeats = (raw: unknown): Profile["feats"] => Object.fromEntries(Object.entries(raw && typeof raw === "object" ? raw : {}).filter(([k, v]) => isFeat(k) && typeof v === "string"));
export const cleanName = (raw: unknown) => (typeof raw === "string" ? raw : "").normalize("NFKC").replace(/[^\p{L}\p{N} _.\-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 16);
/** Usernames are unique, whatever the case, and plain enough to type on any keyboard. */
export const isUsername = (n: string) => /^[A-Za-z0-9](?:[A-Za-z0-9]|[_.-](?=[A-Za-z0-9])){2,15}$/.test(n);

/** One person's match, as the server saw it. people: how many real players rode. left: they walked out before the end. */
export type Outcome = { mode: ModeId; won: boolean; place: number; of: number; score: number; kills: number; humanKills: number; deaths: number; assists: number; bestStreak: number; time: number; /** longest single life */ life: number; people: number; left: boolean; /** the real opponents of a ranked match, and how you did against each: 1 beat them, 0.5 even, 0 lost */ field?: { rating: number; beat: number }[] };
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
/** Skill, separate from XP. Beating someone rated above you moves it more than beating someone below. Computer riders and private matches never touch it. */
export const RATING = { start: 1000, floor: 100, /** matches before it shows */ settle: 5 };
export function rate(rating: number, rated: number, field: { rating: number; beat: number }[]) {
  if (!field.length) return rating; const K = rated < 10 ? 56 : 30, n = field.length, sum = field.reduce((s, f) => s + f.beat - 1 / (1 + 10 ** ((f.rating - rating) / 400)), 0);
  return Math.max(RATING.floor, Math.round(rating + (K * sum) / Math.sqrt(n)));
}
/** How many of your matches count on each board. */
export const COUNTED = { day: 5, week: 15, all: 40 };
export const ordinal = (n: number) => n + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th");

export const plainLook = (c: number): Look => ({ bike: 0, color: c, paint: 0, trail: c, wheels: c, glass: 0, glow: 0, fx: 0 });
export const fresh = (name: string): Profile => ({ name, look: plainLook(Math.floor(Math.random() * 5)), feats: {}, xp: 0, matches: 0, wins: 0, losses: 0, shatters: 0, deaths: 0, assists: 0, time: 0, bestTime: 0, bestLife: 0, bestShatters: 0, bestRun: 0, bestScore: 0, streak: 0, bestStreak: 0, rating: RATING.start, rated: 0, lastWin: "" });
/** Adds one match to a profile and says what it earned. Walking out counts as a loss and earns nothing. */
export function record(p: Profile, o: Outcome, today = dayOf()) {
  const seen = p.matches > 0, bests: string[] = [], best = (k: "bestScore" | "bestShatters" | "bestRun", v: number, label: string) => { if (v > p[k]) { if (seen) bests.push(label); p[k] = v; } };
  p.matches++; p.shatters += o.kills; p.deaths += o.deaths; p.assists += o.assists; p.time += o.time; const first = p.lastWin !== today;
  if (o.won) { p.wins++; p.streak++; p.bestStreak = Math.max(p.bestStreak, p.streak); p.lastWin = today; } else { p.losses++; p.streak = 0; }
  p.bestTime = Math.max(p.bestTime, o.time); p.bestLife = Math.max(p.bestLife, o.life); best("bestScore", o.score, "Best score"); best("bestShatters", o.kills, "Most eliminations"); best("bestRun", o.bestStreak, "Best kill streak");
  let rating: { before: number; after: number; rated: number } | null = null; if (o.field?.length) { const was = p.rating; p.rating = rate(p.rating, p.rated, o.field); p.rated++; rating = { before: was, after: p.rating, rated: p.rated }; }
  const had = { xp: p.xp, feats: { ...p.feats } }, before = levelOf(p.xp), r = reward(o, p.streak, first), feats: FeatId[] = []; p.xp += r.total;
  if (!o.left) for (const id of featIds) if (!p.feats[id] && featOf(id).done(p, o)) { p.feats[id] = today; feats.push(id); const xp = featXp(id); p.xp += xp; r.total += xp; r.parts.push({ label: FEATS[id].name, xp }); }
  const unlocks = (Object.keys(parts) as (keyof Look)[]).filter((k) => k !== "trail" && k !== "wheels").flatMap((k) => parts[k].flatMap((x, i) => (owns(p, x) && !owns(had, x) ? [{ part: k, i }] : [])));
  return { ...r, before, after: levelOf(p.xp), xp: p.xp, points: null as number | null, bests, feats, unlocks, rating };
}
