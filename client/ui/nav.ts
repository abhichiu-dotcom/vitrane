/** Moving through the menus with arrow keys or a controller: from where you are to the nearest thing in that direction. */
import { sound } from "../audio/sound.ts";
import { game } from "../game/game.ts";
import { typing } from "../game/input.ts";

const can = 'button:not(:disabled), input:not(:disabled), summary, a[href]';
/** Menus only. While riding, the same keys steer. */
const idle = () => !game.state.playing || !!game.state.results || game.state.paused || !!game.state.invite;
function scope(): ParentNode { const all = [...document.querySelectorAll(".veil, .invite")].filter((e) => (e as HTMLElement).offsetParent !== null); return all.at(-1) ?? document; }
const seen = (e: Element) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden" && !e.closest(".touch"); };
export function move(dx: number, dy: number) {
  const list = [...scope().querySelectorAll<HTMLElement>(can)].filter(seen), at = document.activeElement as HTMLElement | null; if (!list.length) return;
  if (!at || !list.includes(at)) { (list.find((e) => e.matches(".ride, .go")) ?? list[0]).focus(); sound.over(); return; }
  const a = at.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2; let best: HTMLElement | null = null, score = Infinity;
  for (const e of list) {
    if (e === at) continue; const r = e.getBoundingClientRect(), x = dx ? r.left + r.width / 2 - ax : Math.max(0, r.left - a.right, a.left - r.right), y = dy ? r.top + r.height / 2 - ay : Math.max(0, r.top - a.bottom, a.top - r.bottom), along = dx ? x * dx : y * dy, off = dx ? y : x; if (along < 4) continue;
    const s = along + off * 3.2; if (s < score) { score = s; best = e; }
  }
  if (best) { best.focus(); best.scrollIntoView({ block: "nearest" }); sound.over(); }
}
export function back() { const b = [...scope().querySelectorAll<HTMLElement>(".back")].filter(seen).at(-1); if (b) b.click(); }
export function listenNav() {
  addEventListener("keydown", (e) => {
    if (!idle() || game.state.screen === "title" || e.metaKey || e.ctrlKey || e.altKey) return; const t = e.target as HTMLElement, range = t instanceof HTMLInputElement && t.type === "range";
    if (e.code === "Escape") { if (game.state.playing && !game.state.results) return; e.preventDefault(); if (typing(e)) t.blur(); else back(); return; }
    const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.code]; if (!d || (typing(e) && d[0]) || (range && d[0])) return; e.preventDefault(); move(d[0], d[1]);
  });
  let was = "", since = 0;
  setInterval(() => {
    const p = navigator.getGamepads?.().find((g) => g?.connected && g.mapping === "standard"); if (!p || !idle() || game.state.screen === "title") { was = ""; return; }
    const b = (i: number) => p.buttons[i]?.pressed, x = p.axes[0] ?? 0, y = p.axes[1] ?? 0, now = b(12) || y < -0.6 ? "up" : b(13) || y > 0.6 ? "down" : b(14) || x < -0.6 ? "left" : b(15) || x > 0.6 ? "right" : b(0) ? "a" : b(1) ? "b" : ""; const t = performance.now();
    if (now === was && !(now.length > 1 && t - since > 380)) return; if (now !== was) since = t; else since = t - 260; was = now; sound.wake();
    if (now === "a") { const e = document.activeElement as HTMLElement | null; if (e && e !== document.body) e.click(); else move(0, 1); } else if (now === "b") back(); else if (now) { const e = document.activeElement; if (e instanceof HTMLInputElement && e.type === "range" && (now === "left" || now === "right")) { e.stepUp(now === "right" ? 1 : -1); e.dispatchEvent(new Event("input", { bubbles: true })); } else move(now === "left" ? -1 : now === "right" ? 1 : 0, now === "up" ? -1 : now === "down" ? 1 : 0); }
  }, 60);
}
