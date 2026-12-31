/** Levels, unlocks and rewards. Looks only: nothing here changes how a bike rides. */
export type Look = { bike: number; color: number; glass: number; glow: number };
export type Stats = { xp: number; matches: number; wins: number; losses: number; shatters: number; time: number; bestTime: number; bestShatters: number; streak: number; bestStreak: number };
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
export const teamColors = ["#ff8a2b", "#5b7bff"];
export const teamNames = ["Amber", "Cobalt"];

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

export type Outcome = { won: boolean; place: number; of: number; kills: number; humanKills: number; time: number };
export function reward(o: Outcome, streak: number) {
  const parts = [
    { label: "Finished a match", xp: 20 },
    { label: o.won ? "Won" : `Placed ${ordinal(o.place)}`, xp: o.won ? 70 : Math.round(34 * (1 - (o.place - 1) / Math.max(1, o.of - 1))) },
    { label: "Shattered riders", xp: o.humanKills * 25 + (o.kills - o.humanKills) * 12 },
    { label: "Time on the lake", xp: Math.min(40, Math.round(o.time / 2.5)) },
    { label: `${streak} wins in a row`, xp: o.won && streak > 1 ? Math.min(50, streak * 10) : 0 },
  ].filter((p) => p.xp > 0);
  return { parts, total: parts.reduce((s, p) => s + p.xp, 0) };
}
export const ordinal = (n: number) => n + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th");

export const fresh = (name: string): Profile => ({ name, look: { bike: 0, color: Math.floor(Math.random() * 5), glass: 0, glow: 0 }, xp: 0, matches: 0, wins: 0, losses: 0, shatters: 0, time: 0, bestTime: 0, bestShatters: 0, streak: 0, bestStreak: 0 });
/** Adds one match to a profile and says what it earned. */
export function record(p: Profile, o: Outcome) {
  p.matches++; p.shatters += o.kills; p.time += o.time;
  if (o.won) { p.wins++; p.streak++; p.bestStreak = Math.max(p.bestStreak, p.streak); } else { p.losses++; p.streak = 0; }
  p.bestTime = Math.max(p.bestTime, o.time); p.bestShatters = Math.max(p.bestShatters, o.kills);
  const before = levelOf(p.xp), r = reward(o, p.streak);
  p.xp += r.total;
  return { ...r, before, after: levelOf(p.xp), xp: p.xp };
}
