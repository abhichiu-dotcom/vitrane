import type { Ev } from "./sim.ts";
import type { Pt } from "./trail.ts";
import type { Look, Profile } from "./progress.ts";
import type { AwardId, CardRow, Gain } from "./score.ts";
import type { ModeId } from "./modes.ts";
import type { Skill } from "./ai.ts";

export type Kind = "public" | "private" | "practice";
/** break: the pause between two rounds */
export type Phase = "lobby" | "countdown" | "live" | "break" | "over";
/** minutes counts where the mode is timed, rounds where it isn't. friendly: your own side's glass can hurt you. */
export type Options = { mode: ModeId; arena: string; bots: number; skill: Skill; minutes: number; rounds: number; friendly: boolean };

export type Seat = { id: number; name: string; look: Look; level: number; team: number; bot: boolean; ready: boolean; away: boolean; host: boolean; wins: number; /** can be added as a friend */ person: boolean };
/** id, x, z, heading, turning rate, handlebar, speed, heat, meters of trail, steering, flags (1 boost, 2 nose is hot, 4 slowing, 8 protected) */
export type Row = [number, number, number, number, number, number, number, number, number, number, number];
export type Placing = { id: number; name: string; look: Look; team: number; bot: boolean; place: number; won: boolean; score: number; kills: number; deaths: number; assists: number; bestStreak: number; rounds: number; time: number; awards: Partial<Record<AwardId, number>>; left: boolean };
export type Earned = { parts: { label: string; xp: number }[]; total: number; before: number; after: number; xp: number; /** what this match adds to the leaderboards, if it counts */ points: number | null; /** personal bests just beaten */ bests: string[] };
export type TrailState = [id: number, owner: number, pts: Pt[], cuts: [number, number][], gone: number];
export type Entry = { id: number; team: number; x: number; z: number; yaw: number; alive: boolean; trail: number; /** tick they come back, if waiting */ back: number | null };

export type ToClient =
  | { t: "hello"; profile: Profile; code: string; token?: string; online: number }
  | { t: "room"; code: string; kind: Kind; phase: Phase; you: number; seats: Seat[]; opts: Options; startsIn: number | null }
  | { t: "go"; arena: string; mode: ModeId; friendly: boolean; riders: Entry[]; count: number; tick: number; half: number; round: number; rounds: number; /** rounds won by each side */ sides: number[]; /** tick the clock runs out */ end: number | null; cards: CardRow[]; trails?: TrailState[] }
  | { t: "s"; k: number; h: number; r: Row[]; e?: Ev[]; c?: CardRow[]; g?: Gain[]; /** the clock moved: overtime */ x?: number }
  | { t: "round"; winner: number; round: number; rounds: number; sides: number[]; next: number }
  | { t: "end"; winner: number; placings: Placing[]; sides: number[]; next: number; time: number; mode: ModeId }
  | { t: "earned"; earned: Earned | null; profile: Profile }
  | { t: "friends"; friends: { name: string; code: string; level: number; online: boolean }[] }
  | { t: "pong"; c: number }
  | { t: "left" }
  | { t: "no"; why: string; /** the same player went on in another tab. Said in words because hosts may not pass on a close code. */ moved?: true };

export type ToServer =
  | { t: "hello"; token?: string; name: string; look: Look }
  | { t: "play"; mode: ModeId }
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
  | { t: "friend"; code?: string; seat?: number; v: boolean }
  | { t: "profile"; name: string; look: Look }
  /** the controls from tick k on: steering from -1 (left) to 1 (right), boost, slow */
  | { t: "in"; k: number; s: number; b: boolean; d: boolean }
  | { t: "break" }
  | { t: "ping"; c: number };
