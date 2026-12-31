/** Dressing the bike. The camera goes to whatever part is being changed; locked parts can be tried on. */
import { useEffect, useState } from "react";
import { owns, partNames, parts, wants, type Item, type Look } from "../../shared/progress.ts";
import { game, useGame } from "../game/game.ts";
import { sound } from "../audio/sound.ts";
import { Page, css } from "./parts.tsx";

const order: (keyof Look)[] = ["bike", "color", "paint", "trail", "glass", "wheels", "glow", "fx"];
export function Garage() {
  const { profile: p } = useGame(), [look, setLook] = useState<Look>(p.look), [part, setPart] = useState<keyof Look>("bike"), list = parts[part], locked = order.filter((k) => !owns(p, parts[k][look[k]]));
  useEffect(() => { game.view?.showOff(look); if (!locked.length && JSON.stringify(look) !== JSON.stringify(game.state.profile.look)) { const t = setTimeout(() => game.dress(p.name, look), 250); return () => clearTimeout(t); } }, [look]);
  useEffect(() => { if (game.view) { game.view.part = part === "color" || part === "paint" ? null : part; } }, [part]);
  useEffect(() => {
    let x: number | null = null; const c = document.getElementById("lake")!, v = game.view!;
    const d = (e: PointerEvent) => { x = e.clientX; }, m = (e: PointerEvent) => { if (x !== null) { const k = (x - e.clientX) * 0.007; v.spin += k; v.spinV = k * 30; x = e.clientX; } }, u = () => { x = null; }, w = (e: WheelEvent) => { v.zoom = Math.max(0.62, Math.min(1.45, v.zoom * Math.exp(e.deltaY * 0.0012))); };
    c.addEventListener("pointerdown", d); c.addEventListener("wheel", w, { passive: true }); addEventListener("pointermove", m); addEventListener("pointerup", u); return () => { c.removeEventListener("pointerdown", d); c.removeEventListener("wheel", w); removeEventListener("pointermove", m); removeEventListener("pointerup", u); };
  }, []);
  const pick = (i: number) => { if (owns(p, list[i])) sound.pick(); else sound.tap(); setLook({ ...look, [part]: i }); }, now = list[look[part]], swatch = part === "color" || part === "trail" || part === "wheels", tone = (x: Item) => css({ background: x.hex! });
  return (
    <Page title="Garage">
      <div className="partsnav" role="tablist" aria-label="Parts of the bike">{order.map((k) => <button key={k} role="tab" aria-selected={k === part} onClick={() => { sound.tap(); setPart(k); }}><span>{partNames[k]}</span><b>{parts[k][look[k]].hex && <i style={tone(parts[k][look[k]])} />}{parts[k][look[k]].name}</b></button>)}</div>
      <div className={swatch ? "swatches" : "choices"} role="group" aria-label={partNames[part]} key={part}>{list.map((x, i) => { const has = owns(p, x); return <button key={x.name} aria-pressed={look[part] === i} className={has ? "" : "locked"} aria-label={`${x.name}${has ? "" : `, locked. ${wants(x)}`}`} title={swatch ? x.name : undefined} onClick={() => pick(i)} style={swatch ? tone(x) : undefined}>{swatch ? (has ? "" : <Lock />) : <><b>{x.name}</b><span>{has ? x.line : <><Lock />{wants(x)}</>}</span></>}</button>; })}</div>
      {swatch && <p className="now"><b>{now.name}</b>{!owns(p, now) && <span><Lock />{wants(now)}</span>}</p>}
      <p className="note" role="status">{locked.length ? `Trying on ${locked.map((k) => parts[k][look[k]].name).join(" and ")}. Your bike keeps what it had until you unlock ${locked.length > 1 ? "them" : "it"}.` : "Drag to turn the bike, scroll to come closer. Every bike rides the same; only the looks differ, and nothing is for sale."}</p>
      {locked.length > 0 && <button className="soft" onClick={() => { sound.tap(); setLook(game.state.profile.look); }}>Back to what I had</button>}
      <button className="soft" onClick={() => { const r = Object.fromEntries(order.map((k) => { const own = parts[k].map((x, i) => [x, i] as const).filter(([x]) => owns(p, x)); return [k, own[Math.floor(Math.random() * own.length)][1]]; })) as Look; sound.pick(); setLook(r); }}>Surprise me</button>
    </Page>
  );
}
const Lock = () => <svg className="lock" viewBox="0 0 10 12" aria-hidden="true"><path d="M2.4 5V3.4a2.6 2.6 0 0 1 5.2 0V5M1 5h8v6H1z" /></svg>;
