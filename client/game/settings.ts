/** Things remembered in this browser. Reading or writing can fail in private windows, so it's always guarded. */
import { allowedLook, cleanName, fresh, levelOf, type Profile } from "../../shared/progress.ts";
import type { Quality } from "./stage.ts";

export type Action = "left" | "right" | "boost" | "slow" | "break" | "back" | "board";
export const actions: { id: Action; label: string }[] = [{ id: "left", label: "Steer left (hold)" }, { id: "right", label: "Steer right (hold)" }, { id: "boost", label: "Boost (hold)" }, { id: "slow", label: "Slow down (hold)" }, { id: "break", label: "Break through glass" }, { id: "back", label: "Look behind (hold)" }, { id: "board", label: "Scoreboard (hold)" }];
export const defaultKeys: Record<Action, string[]> = { left: ["KeyA", "ArrowLeft"], right: ["KeyD", "ArrowRight"], boost: ["KeyW", "ArrowUp"], slow: ["KeyS", "ArrowDown"], break: ["Space", ""], back: ["KeyC", ""], board: ["Tab", "KeyQ"] };
export type Settings = { quality: "auto" | Quality; master: number; music: number; effects: number; ambience: number; shake: number; fov: number; names: boolean; map: boolean; fps: boolean; keys: Record<Action, string[]> };
export const defaults: Settings = { quality: "auto", master: 0.8, music: 0.7, effects: 0.8, ambience: 0.7, shake: 1, fov: 62, names: true, map: true, fps: false, keys: defaultKeys };

export const read = <T,>(k: string): T | null => { try { return JSON.parse(localStorage.getItem("vitrane." + k) ?? "null"); } catch { return null; } };
export const write = (k: string, v: unknown) => { try { localStorage.setItem("vitrane." + k, JSON.stringify(v)); } catch { /* nothing to do */ } };

export const loadSettings = (): Settings => { const s = read<Partial<Settings>>("settings") ?? {}; return { ...defaults, ...s, keys: { ...defaultKeys, ...s.keys } }; };
/** Progress for playing without a server. */
export function loadLocal(): Profile {
  const base = fresh(`Rider ${Math.floor(100 + Math.random() * 900)}`), p = read<Partial<Profile>>("profile"); if (!p) return base;
  const out = { ...base }; for (const k of Object.keys(base) as (keyof Profile)[]) if (typeof p[k] === typeof base[k]) (out as Record<string, unknown>)[k] = p[k];
  out.name = cleanName(out.name) || base.name; out.look = allowedLook(out.look, levelOf(out.xp)); return out;
}
export const keyName = (c: string) => !c ? "Not set" : ({ ArrowLeft: "Left arrow", ArrowRight: "Right arrow", ArrowUp: "Up arrow", ArrowDown: "Down arrow", Space: "Space", ShiftLeft: "Left shift", ShiftRight: "Right shift", ControlLeft: "Left ctrl", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", Enter: "Enter", Tab: "Tab" } as Record<string, string>)[c] ?? c.replace(/^(Key|Digit)/, "").replace("Numpad", "Numpad ");
