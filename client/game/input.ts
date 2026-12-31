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
  addEventListener("blur", () => { for (const a of ["left", "right", "boost", "slow", "back", "board"] as const) game.act(a, false); if (game.isLocal) game.pause(true); });
  addEventListener("pointerdown", () => sound.wake());
}

/** Controllers: left stick or d-pad steers, right trigger boosts, left trigger slows, A breaks, a shoulder button looks back, View shows the scoreboard. */
let was = { boost: false, slow: false, break: false, back: false, board: false, menu: false };
export function pad() {
  const p = navigator.getGamepads?.().find((g) => g?.connected && g.mapping === "standard"); if (!p) { game.held.stick = 0; return; }
  const b = (i: number) => p.buttons[i]?.pressed ?? false, x = p.axes[0] ?? 0, dead = 0.14, s = b(14) ? -1 : b(15) ? 1 : Math.abs(x) < dead ? 0 : Math.sign(x) * ((Math.abs(x) - dead) / (1 - dead)) ** 1.35; game.held.stick = Math.round(s * 10) / 10;
  const now = { boost: (p.buttons[7]?.value ?? 0) > 0.3, slow: (p.buttons[6]?.value ?? 0) > 0.3, break: b(0), back: b(4) || b(5), board: b(8), menu: b(9) }; for (const a of ["boost", "slow", "break", "back", "board"] as const) if (now[a] !== was[a]) { sound.wake(); game.act(a, now[a]); } if (now.menu && !was.menu) game.pause(!game.state.paused); was = now;
}
