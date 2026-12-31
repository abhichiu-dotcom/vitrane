/** Achievements. The server checks them after every match; each one pays XP once, and some unlock a look. */
import type { Outcome, Profile } from "./progress.ts";
export type FeatId = keyof typeof FEATS;
type Feat = { name: string; line: string; /** 1 to 3: how much of an occasion it is */ big: 1 | 2 | 3; done: (p: Profile, o: Outcome) => boolean; /** how far along someone is, for the ones that count up */ so?: (p: Profile) => [number, number] };
const count = (get: (p: Profile) => number, goal: number) => ({ done: (p: Profile) => get(p) >= goal, so: (p: Profile): [number, number] => [Math.min(goal, get(p)), goal] });
const feat = (name: string, line: string, big: 1 | 2 | 3, how: Pick<Feat, "done" | "so">): Feat => ({ name, line, big, ...how });
export const FEATS = {
  firstBreak: feat("First elimination", "Send someone into your glass.", 1, count((p) => p.shatters, 1)),
  firstWin: feat("First victory", "Win a match.", 1, count((p) => p.wins, 1)),
  hatTrick: feat("Hat trick", "Three eliminations in one life.", 1, count((p) => p.bestRun, 3)),
  five: feat("High five", "Five eliminations in one match.", 1, count((p) => p.bestShatters, 5)),
  longLife: feat("Long way round", "Stay on the bike for two minutes in one life.", 1, count((p) => Math.floor(p.bestLife), 120)),
  side: feat("Shoulder to shoulder", "Win a team match.", 1, { done: (_, o) => o.won && (o.mode === "teams" || o.mode === "squads") }),
  regular: feat("Regular", "Finish 25 matches.", 1, count((p) => p.matches, 25)),
  threeWins: feat("On a roll", "Win three matches in a row.", 2, count((p) => p.bestStreak, 3)),
  tenWins: feat("Ten victories", "Win ten matches.", 2, count((p) => p.wins, 10)),
  unbeaten: feat("Unbeaten", "Win a match without crashing once.", 2, { done: (_, o) => o.won && o.deaths === 0 }),
  streak: feat("Streak master", "Eight eliminations in one life.", 2, count((p) => p.bestRun, 8)),
  flesh: feat("Flesh and glass", "Eliminate three real players in one match.", 2, { done: (_, o) => o.humanKills >= 3 }),
  rich: feat("Full score", "Score 2,000 points in one match.", 2, count((p) => p.bestScore, 2000)),
  hundred: feat("A hundred broken", "Eliminate 100 riders.", 2, count((p) => p.shatters, 100)),
  ten: feat("Clean sweep", "Ten eliminations in one match.", 3, count((p) => p.bestShatters, 10)),
  fiftyWins: feat("Fifty victories", "Win fifty matches.", 3, count((p) => p.wins, 50)),
  thousand: feat("A thousand broken", "Eliminate 1,000 riders.", 3, count((p) => p.shatters, 1000)),
  fiveHours: feat("Glassblower", "Ride for five hours.", 3, count((p) => Math.floor(p.time / 60), 300)),
} satisfies Record<string, Feat>;
export const featIds = Object.keys(FEATS) as FeatId[];
export const isFeat = (x: unknown): x is FeatId => typeof x === "string" && Object.hasOwn(FEATS, x);
export const featOf = (id: FeatId): Feat => FEATS[id];
export const featXp = (id: FeatId) => [0, 50, 120, 300][FEATS[id].big];
