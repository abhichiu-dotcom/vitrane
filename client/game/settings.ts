/** Things remembered in this browser. Reading or writing can fail in private windows, so it's always guarded. */
import { allowedLook, cleanFeats, cleanName, fresh, type Profile } from "../../shared/progress.ts";
import type { Quality, Tuning } from "./stage.ts";
import type { Palette } from "./view.ts";

export type Action = "left" | "right" | "boost" | "slow" | "break" | "back" | "board";
export const actions: { id: Action; label: string }[] = [{ id: "left", label: "Steer left (hold)" }, { id: "right", label: "Steer right (hold)" }, { id: "boost", label: "Boost (hold)" }, { id: "slow", label: "Slow down (hold)" }, { id: "break", label: "Break through glass" }, { id: "back", label: "Look behind (hold)" }, { id: "board", label: "Scoreboard (hold)" }];
export const defaultKeys: Record<Action, string[]> = { left: ["KeyA", "ArrowLeft"], right: ["KeyD", "ArrowRight"], boost: ["KeyW", "ArrowUp"], slow: ["KeyS", "ArrowDown"], break: ["Space", ""], back: ["KeyC", ""], board: ["Tab", "KeyQ"] };
export type Settings = {
  quality: "auto" | Quality; /** share of the full drawing size */ scale: number; shadows: "auto" | "off" | "low" | "high"; detail: "auto" | "low" | "high"; post: "auto" | "off" | "low" | "high"; mirror: "auto" | "off" | "low" | "high";
  master: number; music: number; effects: number; ambience: number;
  shake: number; blur: boolean; fov: number; dist: number; grip: number; steer: number; names: boolean; map: boolean; fps: boolean; hints: boolean;
  palette: Palette; calm: boolean; soft: boolean; ui: number; contrast: boolean;
  keys: Record<Action, string[]>;
};
/** steer: how quickly the bars reach full lock with keys held; 1 is at once. */
export const defaults: Settings = { quality: "auto", scale: 1, shadows: "auto", detail: "auto", post: "auto", mirror: "auto", master: 0.8, music: 0.7, effects: 0.8, ambience: 0.7, shake: 1, blur: true, fov: 62, dist: 1, grip: 1, steer: 1, names: true, map: true, fps: false, hints: true, palette: "own", calm: false, soft: false, ui: 1, contrast: false, keys: defaultKeys };
/** What the picture settings mean for the renderer. "auto" leaves a value to the graphics level. */
export const tuningOf = (s: Settings): Tuning => ({
  scale: s.scale === 1 ? undefined : s.scale, shadow: s.shadows === "auto" ? undefined : { off: 0, low: 1024, high: 4096 }[s.shadows],
  debris: s.detail === "auto" ? undefined : { low: 500, high: 4000 }[s.detail], motes: s.detail === "auto" ? undefined : { low: 0, high: 900 }[s.detail],
  bloom: s.post === "auto" ? undefined : { off: 0, low: 0.5, high: 1 }[s.post], samples: s.post === "auto" ? undefined : { off: 0, low: 2, high: 4 }[s.post], mirror: s.mirror === "auto" ? undefined : { off: 0, low: 0.4, high: 0.75 }[s.mirror],
});

export const read = <T,>(k: string): T | null => { try { return JSON.parse(localStorage.getItem("vitrane." + k) ?? "null"); } catch { return null; } };
export const write = (k: string, v: unknown) => { try { localStorage.setItem("vitrane." + k, JSON.stringify(v)); } catch { /* nothing to do */ } };

export const loadSettings = (): Settings => { const s = read<Partial<Settings>>("settings") ?? {}; return { ...defaults, ...s, keys: { ...defaultKeys, ...s.keys } }; };
/** Progress for playing without a server. */
export function loadLocal(): Profile {
  const base = fresh(`Rider ${Math.floor(100 + Math.random() * 900)}`), p = read<Partial<Profile>>("profile"); if (!p) return base;
  const out = { ...base }; for (const k of Object.keys(base) as (keyof Profile)[]) if (typeof p[k] === typeof base[k]) (out as Record<string, unknown>)[k] = p[k];
  out.feats = cleanFeats(out.feats); out.name = cleanName(out.name) || base.name; out.look = allowedLook(out.look, out); return out;
}
export const keyName = (c: string) => !c ? "Not set" : ({ ArrowLeft: "Left arrow", ArrowRight: "Right arrow", ArrowUp: "Up arrow", ArrowDown: "Down arrow", Space: "Space", ShiftLeft: "Left shift", ShiftRight: "Right shift", ControlLeft: "Left ctrl", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", Enter: "Enter", Tab: "Tab" } as Record<string, string>)[c] ?? c.replace(/^(Key|Digit)/, "").replace("Numpad", "Numpad ");
