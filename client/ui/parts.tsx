/** Small pieces every screen is made of. */
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { colors, levelOf, xpFor, type Earner } from "../../shared/progress.ts";
import { FEATS, type FeatId } from "../../shared/feats.ts";
import { game, type Screen } from "../game/game.ts";
import { sound } from "../audio/sound.ts";

export const css = (o: Record<string, string | number>) => o as CSSProperties;
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
export const span = (s: number) => (s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);
export const n = (v: number) => v.toLocaleString("en-US");
export const hexOf = (color: number) => colors[color]?.hex ?? "#fff";
export const Mark = () => <svg className="mark" viewBox="0 0 120 64" aria-hidden="true"><path d="M4 6h20l30 52H36z" /><path d="M116 6H96L58 58h20z" /><path className="hot" d="M60 6h5L56 50l-3-6z" /></svg>;
export const Guest = () => <small className="tag">Guest</small>;

/** Every award and achievement is its own cut of glass: more shards, bigger feat. */
export function Shards({ n, seed, off }: { n: number; seed: number; off?: boolean }) {
  return <svg className={off ? "emblem off" : "emblem"} viewBox="-50 -50 100 100" aria-hidden="true">{Array.from({ length: n }, (_, i) => { const a = (i / n) * 360 + seed * 17, l = 40 - ((i * 7 + seed * 5) % 11), q = 9 + ((i * 5 + seed) % 5); return <path key={i} style={css({ "--i": i })} transform={`rotate(${a})`} d={`M0 -10 L${q} -${l * 0.62} L0 -${l} L-${q * 0.55} -${l * 0.7} Z`} />; })}</svg>;
}
export const FeatEmblem = ({ id, off }: { id: FeatId; off?: boolean }) => <Shards n={[0, 5, 7, 12][FEATS[id].big]} seed={Object.keys(FEATS).indexOf(id) + 3} off={off} />;

export function Page({ title, children, wide, back = "home", tail }: { title: ReactNode; children: ReactNode; wide?: boolean; back?: Screen | (() => void); tail?: ReactNode }) {
  return <main className={wide ? "page wide" : "page"}><div className="top"><button className="back" onClick={() => (typeof back === "function" ? back() : game.go(back))}>Back</button><h2>{title}</h2>{tail}</div><div className="body">{children}</div></main>;
}
export function Seg<T extends string>({ label, value, options, onChange, disabled, quiet, note }: { label: string; quiet?: boolean; value: T; options: [T, string][]; onChange: (v: T) => void; disabled?: boolean; note?: string }) {
  return <fieldset className="seg" disabled={disabled} aria-label={label}>{!quiet && <legend>{label}</legend>}<div>{options.map(([v, t]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => { sound.tap(); onChange(v); }}>{t}</button>)}</div>{note && <p className="note">{note}</p>}</fieldset>;
}
export function Level({ p }: { p: Earner }) { const l = levelOf(p.xp), a = xpFor(l), b = xpFor(l + 1); return <div className="lvl"><b>Level {l}</b><em>{n(p.xp)} XP</em><span className="bar"><i style={{ width: `${((p.xp - a) / (b - a)) * 100}%` }} /></span><span>{n(b - p.xp)} XP to level {l + 1}</span></div>; }
/** Asks before something that can't be undone, without a browser dialog. */
export function Sure({ children, ask, onYes }: { children: ReactNode; ask: string; onYes: () => void }) { const d = useRef<HTMLDetailsElement>(null); return <details className="sure" ref={d}><summary className="add">{children}</summary><div>{ask} <button className="add" onClick={() => { d.current!.open = false; onYes(); }}>Yes</button> <button className="add" onClick={() => (d.current!.open = false)}>No</button></div></details>; }
export function useKey(f: (e: KeyboardEvent) => void) { const r = useRef(f); r.current = f; useEffect(() => { const h = (e: KeyboardEvent) => r.current(e); addEventListener("keydown", h); return () => removeEventListener("keydown", h); }, []); }
