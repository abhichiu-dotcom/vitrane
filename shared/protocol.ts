import type { Dir } from "./config.ts";
import type { Ev } from "./sim.ts";
import type { Look, Profile } from "./progress.ts";
import type { Skill } from "./ai.ts";

export type Mode = "ffa" | "teams";
export type Kind = "public" | "private" | "practice";
export type Phase = "lobby" | "countdown" | "live" | "over";
export type Options = { mode: Mode; arena: string; bots: number; skill: Skill };

export type Seat = { id: number; name: string; look: Look; level: number; team: number; bot: boolean; ready: boolean; away: boolean; host: boolean; wins: number };
/** id, x, z, direction, speed, heat, flags (1 boost, 2 breaking, 4 waiting on a crash), turns */
export type Row = [number, number, number, Dir, number, number, number, number];
export type Placing = { id: number; name: string; look: Look; team: number; bot: boolean; place: number; kills: number; time: number; won: boolean };
export type Earned = { parts: { label: string; xp: number }[]; total: number; before: number; after: number; xp: number };

export type ToClient =
  | { t: "hello"; profile: Profile; token?: string; online: number }
  | { t: "room"; code: string; kind: Kind; phase: Phase; you: number; seats: Seat[]; opts: Options; startsIn: number | null }
  | { t: "go"; arena: string; mode: Mode; riders: { id: number; team: number; x: number; z: number; dir: Dir }[]; count: number; tick: number; half: number; walls?: [number, number, number, number, number, number][]; corners?: [number, [number, number][]][] }
  | { t: "s"; k: number; h: number; r: Row[]; e?: Ev[] }
  | { t: "end"; winner: number; placings: Placing[]; next: number }
  | { t: "earned"; earned: Earned | null; profile: Profile }
  | { t: "pong"; c: number }
  | { t: "left" }
  | { t: "no"; why: string };

export type ToServer =
  | { t: "hello"; token?: string; name: string; look: Look }
  | { t: "play"; mode: Mode }
  | { t: "create"; opts: Partial<Options> }
  | { t: "join"; code: string }
  | { t: "leave" }
  | { t: "opts"; opts: Partial<Options> }
  | { t: "team"; team: number }
  | { t: "ready"; v: boolean }
  | { t: "start" }
  | { t: "profile"; name: string; look: Look }
  | { t: "turn"; s: -1 | 1; at: number }
  | { t: "hold"; b: boolean; s: boolean }
  | { t: "break" }
  | { t: "ping"; c: number };
