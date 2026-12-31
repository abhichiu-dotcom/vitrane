/**
 * Points, streaks and awards. The room feeds this with what the rules decided; clients only ever hear the result.
 * Every number that shapes scoring is in POINTS and AWARDS.
 */
import type { Out } from "./sim.ts";
import type { Rules } from "./modes.ts";

export const POINTS = {
  kill: 100, assist: 50, round: 250, match: 500,
  /** for every so many seconds in one life */ survive: 25, surviveEvery: 30,
  /** your glass took out someone on your side (only with friendly fire on) */ betray: -50,
  /** beating the same rider again and again without anyone else in between pays less each time */ repeat: [1, 1, 0.5, 0.25, 0.1],
  /** a person who never touched the controls in that life */ idle: 0.25,
};
export type AwardId = "double" | "triple" | "dominating" | "unstoppable" | "first" | "payback" | "shutdown" | "survivor" | "untouchable" | "lastSecond";
/** streak: eliminations without dying. big: how loudly it is celebrated, 1 to 3. */
export const AWARDS: Record<AwardId, { name: string; line: string; points: number; big: number; streak?: number }> = {
  double: { name: "Double", line: "Two without dying", points: 50, big: 1, streak: 2 },
  triple: { name: "Triple", line: "Three without dying", points: 100, big: 2, streak: 3 },
  dominating: { name: "Dominating", line: "Five without dying", points: 200, big: 3, streak: 5 },
  unstoppable: { name: "Unstoppable", line: "Eight without dying", points: 300, big: 3, streak: 8 },
  first: { name: "First break", line: "First elimination of the match", points: 25, big: 1 },
  payback: { name: "Payback", line: "You got the one who got you", points: 25, big: 1 },
  shutdown: { name: "Shutdown", line: "Ended a streak of three or more", points: 50, big: 2 },
  survivor: { name: "Survivor", line: "A full minute in one life", points: 50, big: 2 },
  untouchable: { name: "Untouchable", line: "Won without being eliminated", points: 150, big: 3 },
  lastSecond: { name: "Last second", line: "In the final ten seconds", points: 50, big: 2 },
};
export type Reason = AwardId | "kill" | "assist" | "survive" | "round" | "match" | "betray";
export const reasonName = (r: Reason) => (r in AWARDS ? AWARDS[r as AwardId].name : { kill: "Elimination", assist: "Assist", survive: "Survival", round: "Round won", match: "Match won", betray: "Your own side" }[r as "kill"]);

export type Card = { id: number; team: number; score: number; kills: number; deaths: number; assists: number; streak: number; bestStreak: number; rounds: number; /** seconds ridden */ time: number; /** longest single life, in seconds */ life: number; awards: Partial<Record<AwardId, number>>; left: boolean };
/** What travels: id, team, score, kills, deaths, assists, streak, best streak, rounds, left */
export type CardRow = [number, number, number, number, number, number, number, number, number, 0 | 1];
export type Gain = [id: number, points: number, why: Reason, other: number];
type Inner = Card & { bornAt: number; /** time up to here is already in the books */ clockAt: number; paid: number; row: number[]; nemesis: number; people: number; minute: boolean };

export class Tally {
  cards = new Map<number, Inner>(); /** since the last drain() */ gains: Gain[] = []; private dirty = new Set<number>(); private blood = false;
  constructor(public rules: Rules) {}
  enter(id: number, team: number, now: number) { let c = this.cards.get(id); if (c) { c.bornAt = c.clockAt = now; c.paid = 0; c.team = team; c.left = false; } else { c = { id, team, score: 0, kills: 0, deaths: 0, assists: 0, streak: 0, bestStreak: 0, rounds: 0, time: 0, life: 0, awards: {}, left: false, bornAt: now, clockAt: now, paid: 0, row: [], nemesis: -1, people: 0, minute: false }; this.cards.set(id, c); } this.dirty.add(id); }
  leave(id: number) { const c = this.cards.get(id); if (c) { c.left = true; this.dirty.add(id); } }
  /** Back on the bike, or a new round. */
  born(id: number, now: number) { const c = this.cards.get(id); if (c) { c.bornAt = c.clockAt = now; c.paid = 0; } }

  private give(c: Inner, points: number, why: Reason, other = -1) { points = Math.round(points); if (!points) return; c.score = Math.max(0, c.score + points); this.gains.push([c.id, points, why, other]); this.dirty.add(c.id); }
  private award(c: Inner, a: AwardId, other = -1) { c.awards[a] = (c.awards[a] ?? 0) + 1; this.give(c, AWARDS[a].points, a, other); }

  /** Everyone who went out in one tick. Credits come first and losses second, so two riders who take each other out are both paid. */
  outs(list: Out[], now: number, left: number | null) {
    const ended = new Map(list.map((o) => [o.id, this.cards.get(o.id)?.streak ?? 0]));
    for (const o of list) {
      if (o.cause === "left") continue; const v = this.cards.get(o.id), k = o.by >= 0 && o.by !== o.id ? this.cards.get(o.by) : undefined; if (!v) continue;
      if (k && !k.left) {
        if (this.rules.sides && k.team === v.team) this.give(k, POINTS.betray, "betray", v.id);
        else {
          let run = 0; for (let i = k.row.length - 1; i >= 0 && k.row[i] === v.id; i--) run++; k.row = [...k.row.slice(-8), v.id];
          k.kills++; if (!o.bot) k.people++; this.give(k, POINTS.kill * POINTS.repeat[Math.min(run, POINTS.repeat.length - 1)] * (o.idle ? POINTS.idle : 1), "kill", v.id);
          if (!this.blood) { this.blood = true; this.award(k, "first", v.id); }
          if (k.nemesis === v.id) { k.nemesis = -1; this.award(k, "payback", v.id); }
          if (ended.get(v.id)! >= 3) this.award(k, "shutdown", v.id);
          if (left !== null && left <= 10) this.award(k, "lastSecond", v.id);
          if (o.byAlive && run < 3 && !o.idle) { k.streak++; k.bestStreak = Math.max(k.bestStreak, k.streak); const a = (Object.keys(AWARDS) as AwardId[]).find((x) => AWARDS[x].streak === k.streak); if (a) this.award(k, a); }
          v.nemesis = k.id;
        }
      }
      for (const id of o.helped) { const h = this.cards.get(id); if (h && !h.left && id !== o.by && id !== o.id && !(this.rules.sides && h.team === v.team)) { h.assists++; this.give(h, POINTS.assist, "assist", v.id); } }
    }
    for (const o of list) { const v = this.cards.get(o.id); if (!v) continue; v.time += Math.max(0, now - v.clockAt); v.clockAt = now; v.life = Math.max(v.life, now - v.bornAt); if (o.cause !== "left") v.deaths++; v.streak = 0; this.dirty.add(v.id); }
  }
  /** Points for staying on the bike. Call it with everyone who is riding. */
  survive(ids: Iterable<number>, now: number) {
    for (const id of ids) { const c = this.cards.get(id); if (!c) continue; const n = Math.floor((now - c.bornAt) / POINTS.surviveEvery); if (n > c.paid) { c.paid = n; this.give(c, POINTS.survive, "survive"); } if (!c.minute && now - c.bornAt >= 60) { c.minute = true; this.award(c, "survivor"); } }
  }
  /** Ends the current life for the books without it being a death. */
  rest(ids: Iterable<number>, now: number) { for (const id of ids) { const c = this.cards.get(id); if (c) { c.time += Math.max(0, now - c.clockAt); c.clockAt = now; c.life = Math.max(c.life, now - c.bornAt); } } }

  roundWon(ids: number[]) { for (const id of ids) { const c = this.cards.get(id); if (c) { c.rounds++; this.give(c, POINTS.round, "round"); } } }
  /** Best first. Rounds decide before points where there are rounds. Ties go to more eliminations, then fewer crashes. */
  ranking(): Card[] { return [...this.cards.values()].sort((a, b) => Number(a.left) - Number(b.left) || (this.rules.timed ? 0 : b.rounds - a.rounds) || b.score - a.score || b.kills - a.kills || a.deaths - b.deaths); }
  team(t: number) { let n = 0; for (const c of this.cards.values()) if (c.team === t) n += c.score; return n; }
  teamRounds(t: number) { let n = 0; for (const c of this.cards.values()) if (c.team === t) n = Math.max(n, c.rounds); return n; }
  /** Whether first place is shared right now. */
  tied() { if (this.rules.sides) { const s = this.sideScores(); s.sort((a, b) => b - a); return s[0] === s[1]; } const r = this.ranking().filter((c) => !c.left); return r.length > 1 && r[0].score === r[1].score; }
  sideScores() { return Array.from({ length: this.rules.sides }, (_, t) => this.team(t)); }
  /** The winning rider or side, or -1 when nothing separates the best two. */
  winner(sideRounds?: number[]): number {
    if (this.rules.sides) { const s = this.sideScores(), key = (t: number) => (sideRounds ? sideRounds[t] * 1e7 : 0) + s[t], o = s.map((_, t) => t).sort((a, b) => key(b) - key(a)); return key(o[0]) === key(o[1]) ? -1 : o[0]; }
    const r = this.ranking().filter((c) => !c.left); if (!r.length) return -1; const [a, b] = r; return b && (this.rules.timed || a.rounds === b.rounds) && a.score === b.score && a.kills === b.kills && a.deaths === b.deaths ? -1 : a.id;
  }
  matchWon(ids: number[]) { for (const id of ids) { const c = this.cards.get(id); if (!c || c.left) continue; this.give(c, POINTS.match, "match"); if (!c.deaths && c.kills > 0) this.award(c, "untouchable"); } }

  row(c: Card): CardRow { return [c.id, c.team, c.score, c.kills, c.deaths, c.assists, c.streak, c.bestStreak, c.rounds, c.left ? 1 : 0]; }
  rows() { return [...this.cards.values()].map((c) => this.row(c)); }
  drain() { const cards = [...this.dirty].map((id) => this.row(this.cards.get(id)!)), gains = this.gains; this.dirty.clear(); this.gains = []; return { cards, gains }; }
}
export const kd = (kills: number, deaths: number) => (kills / Math.max(1, deaths)).toFixed(1);
