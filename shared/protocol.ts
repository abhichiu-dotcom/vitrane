import type { Ev } from "./sim.ts";
import type { Pt } from "./trail.ts";
import type { Look, Profile } from "./progress.ts";
import type { FeatId } from "./feats.ts";
import type { AwardId, CardRow, Gain } from "./score.ts";
import type { ModeId } from "./modes.ts";
import type { Skill } from "./ai.ts";

export type Kind = "public" | "private" | "practice";
/** break: the pause between two rounds */
export type Phase = "lobby" | "countdown" | "live" | "break" | "over";
/** minutes counts where the mode is timed, rounds where it isn't. friendly: your own side's glass can hurt you. */
export type Options = { mode: ModeId; arena: string; bots: number; skill: Skill; minutes: number; rounds: number; friendly: boolean };
/** What anyone may know about a player. code is public: it only finds them. */
export type Person = { name: string; code: string; level: number; color: number; guest: boolean };
export type Doing = "off" | "menu" | "lobby" | "match";
export type Friend = Person & { doing: Doing; mode: ModeId | null };
/** how you stand to someone: sent means you asked, asked means they did */
export type Bond = "self" | "none" | "sent" | "asked" | "friend";
export type PublicProfile = Person & { bond: Bond; doing: Doing; since: string; profile: Profile };
export type AccountOp = "register" | "login" | "recover" | "logout" | "password" | "delete";

export type Seat = { id: number; name: string; look: Look; level: number; team: number; bot: boolean; ready: boolean; away: boolean; host: boolean; wins: number; /** can be added as a friend */ person: boolean; guest: boolean };
/** id, x, z, heading, turning rate, handlebar, speed, heat, meters of trail, steering, flags (1 boost, 2 nose is hot, 4 slowing, 8 protected) */
export type Row = [number, number, number, number, number, number, number, number, number, number, number];
export type Placing = { id: number; name: string; look: Look; team: number; bot: boolean; place: number; won: boolean; score: number; kills: number; deaths: number; assists: number; bestStreak: number; rounds: number; time: number; awards: Partial<Record<AwardId, number>>; left: boolean };
export type Earned = { parts: { label: string; xp: number }[]; total: number; before: number; after: number; xp: number; /** what this match adds to the leaderboards, if it counts */ points: number | null; /** personal bests just beaten */ bests: string[]; feats: FeatId[]; unlocks: { part: keyof Look; i: number }[]; rating: { before: number; after: number; rated: number } | null };
export type TrailState = [id: number, owner: number, pts: Pt[], cuts: [number, number][], gone: number];
export type Entry = { id: number; team: number; x: number; z: number; yaw: number; alive: boolean; trail: number; /** tick they come back, if waiting */ back: number | null };

export type ToClient =
  | { t: "hello"; profile: Profile; code: string; token?: string; online: number; /** the username, or null for a guest */ account: string | null; /** false while the database can't be reached: you can play, but nothing is kept */ saved: boolean; /** false when this server forgets everyone on a restart */ keeps: boolean }
  /** who is around, sent to people in the menus */
  | { t: "crowd"; online: number; modes: Partial<Record<ModeId, number>> }
  | { t: "room"; code: string; kind: Kind; phase: Phase; you: number; seats: Seat[]; opts: Options; startsIn: number | null; /** waiting for real riders only */ people: boolean }
  | { t: "go"; arena: string; mode: ModeId; friendly: boolean; riders: Entry[]; count: number; tick: number; half: number; round: number; rounds: number; /** rounds won by each side */ sides: number[]; /** tick the clock runs out */ end: number | null; cards: CardRow[]; trails?: TrailState[] }
  | { t: "s"; k: number; h: number; r: Row[]; e?: Ev[]; c?: CardRow[]; g?: Gain[]; /** the clock moved: overtime */ x?: number }
  | { t: "round"; winner: number; round: number; rounds: number; sides: number[]; next: number }
  | { t: "end"; winner: number; placings: Placing[]; sides: number[]; next: number; time: number; mode: ModeId }
  | { t: "earned"; earned: Earned | null; profile: Profile }
  | { t: "friends"; friends: Friend[]; asks: Person[]; sent: Person[] }
  | { t: "found"; q: string; people: (Person & { bond: Bond })[] }
  | { t: "card"; card: PublicProfile | null }
  | { t: "invite"; from: Person; room: string; mode: ModeId }
  /** the answer to an account request. A new token means: come back as this player. */
  | { t: "account"; op: AccountOp; why?: string; token?: string | null; /** shown once, to get back in without the password */ recovery?: string }
  | { t: "pong"; c: number }
  /** gone: the match itself broke or left you behind, so don't wait for its results */
  | { t: "left"; gone?: true }
  | { t: "no"; why: string; /** the same player went on in another tab. Said in words because hosts may not pass on a close code. */ moved?: true };

export type ToServer =
  | { t: "hello"; token?: string; name: string; look: Look }
  | { t: "play"; mode: ModeId | "any"; /** wait for real riders instead of filling up with computer ones */ people?: boolean }
  | { t: "create"; opts: Partial<Options> }
  | { t: "join"; code: string }
  | { t: "leave" }
  | { t: "opts"; opts: Partial<Options> }
  | { t: "team"; team: number }
  | { t: "ready"; v: boolean }
  | { t: "start" }
  /** the host takes everyone back to the room after a match */
  | { t: "lobby" }
  | { t: "friends" }
  /** by code, or by seat number for someone in the same room */
  | { t: "friend"; code?: string; seat?: number; do: "ask" | "accept" | "reject" | "remove" }
  | { t: "find"; q: string }
  | { t: "card"; code?: string; seat?: number }
  | { t: "invite"; code: string }
  /** key is worked out from the password in the browser, so the password itself never travels */
  | { t: "account"; op: AccountOp; name?: string; key?: string; next?: string; code?: string }
  /** the host sends someone out of a private room */
  | { t: "kick"; seat: number }
  | { t: "profile"; name: string; look: Look }
  /** the controls from tick k on: steering from -1 (left) to 1 (right), boost, slow */
  | { t: "in"; k: number; s: number; b: boolean; d: boolean }
  | { t: "break" }
  | { t: "ping"; c: number };
