/** The front page: what the game is, and the button that starts it. The page itself is plain HTML in index.html, so it's there before anything has loaded. */
import { game } from "../game/game.ts";
import { shot } from "../game/files.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
export function front() {
  const page = $("front"), start = $<HTMLButtonElement>("start"), again = $<HTMLButtonElement>("again"), label = start.querySelector("span")!, bar = start.querySelector("i")!, aside = $("aside"), usual = aside.textContent!;
  for (const i of page.querySelectorAll<HTMLImageElement>("img[data-shot]")) { i.loading = "lazy"; i.decoding = "async"; shot(i, i.dataset.shot!); }
  const play = () => { if (game.state.loading === null && !game.state.broken) game.enter(); }; start.onclick = again.onclick = play;
  addEventListener("keydown", (e) => { if (game.state.screen === "title" && e.key === "Enter" && !(e.target instanceof HTMLAnchorElement) && !(e.target instanceof HTMLButtonElement)) play(); });
  const pads = setInterval(() => { if (game.state.screen !== "title") return clearInterval(pads); if (navigator.getGamepads?.().some((g) => g?.buttons.some((b) => b.pressed))) play(); }, 80);
  // the 3D picture behind it can rest while something else covers it
  page.addEventListener("scroll", () => { game.covered = page.scrollTop > page.clientHeight * 1.02; }, { passive: true });
  let was = ""; const draw = () => {
    const { loading, conn, code, screen, broken } = game.state, ready = loading === null, to = code ? `Join room ${code}` : "Play", now = [Math.round((loading ?? 1) * 100), conn, code, screen, broken].join(); if (now === was) return; was = now;
    const here = screen === "title" && !broken; if (page.hidden === here) { page.hidden = !here; game.covered = false; } if (!here) return; if (ready && start.disabled) { start.disabled = again.disabled = false; if (page.scrollTop < 40) start.focus({ preventScroll: true }); }
    label.textContent = ready ? to : `Loading ${Math.round(loading * 100)}%`; bar.style.transform = `scaleX(${loading ?? 1})`; again.textContent = to; page.classList.toggle("ready", ready);
    aside.textContent = code ? "A friend is waiting for you. No sign\u2011up, nothing to install." : ready && conn === "down" ? "The game server can't be reached right now. You can practice while it keeps trying." : usual;
  };
  game.subscribe(draw); draw();
}
