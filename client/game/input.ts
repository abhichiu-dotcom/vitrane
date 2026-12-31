import { sound } from "../audio/sound.ts";
import { game } from "./game.ts";
import type { Action } from "./settings.ts";

const find = (code: string) => (Object.entries(game.state.settings.keys) as [Action, string[]][]).find(([, k]) => k.includes(code))?.[0];
export const typing = (e: Event) => e.target instanceof HTMLInputElement && e.target.type !== "range";

export function listen() {
  addEventListener("keydown", (e) => {
    sound.wake(); if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!game.state.playing || game.state.results) return;
    if (e.code === "Escape") { game.pause(!game.state.paused); e.preventDefault(); return; }
    const a = find(e.code); if (!a || game.state.paused) return; e.preventDefault(); if (!e.repeat) game.act(a, true);
  });
  addEventListener("keyup", (e) => { const a = find(e.code); if (a && game.state.playing) game.act(a, false); });
  addEventListener("blur", () => { for (const a of ["boost", "slow", "back"] as const) game.act(a, false); if (game.isLocal) game.pause(true); });
  addEventListener("pointerdown", () => sound.wake());
}
