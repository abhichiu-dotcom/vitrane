/** Every setting, saved in this browser the moment it changes. */
import { useEffect, useState } from "react";
import { game, useGame } from "../game/game.ts";
import { actions, defaultKeys, defaults, keyName, type Action, type Settings } from "../game/settings.ts";
import { sound } from "../audio/sound.ts";
import { Seg } from "./parts.tsx";

type Tab = "graphics" | "audio" | "gameplay" | "access" | "controls";
type Num = { [K in keyof Settings]: Settings[K] extends number ? K : never }[keyof Settings]; type Flag = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];
export function SettingsForm() {
  const { settings: s } = useGame(), [tab, setTab] = useState<Tab>("graphics"), [wait, setWait] = useState<[Action, number] | null>(null);
  useEffect(() => {
    if (!wait) return; const f = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation(); if (e.code !== "Escape") {
        const keys = Object.fromEntries(Object.entries(s.keys).map(([a, k]) => [a, k.map((c) => (c === e.code ? "" : c))])) as Settings["keys"]; keys[wait[0]][wait[1]] = e.code === "Backspace" ? "" : e.code; game.change({ keys });
      } setWait(null);
    }; addEventListener("keydown", f, true); return () => removeEventListener("keydown", f, true);
  }, [wait, s.keys]);
  const slide = (k: Num, label: string, min = 0, max = 1, step = 0.05, unit: (v: number) => string = (v) => String(Math.round(v * 100))) => <label className="slide" key={k}><span>{label}</span><input type="range" min={min} max={max} step={step} value={s[k]} onChange={(e) => game.change({ [k]: Number(e.target.value) })} /><output>{unit(s[k])}</output></label>;
  const check = (k: Flag, label: string, line?: string) => <label className="check" key={k}><input type="checkbox" checked={s[k]} onChange={(e) => { sound.tap(); game.change({ [k]: e.target.checked }); }} /><span>{label}{line && <small>{line}</small>}</span></label>;
  const level = <K extends "shadows" | "detail" | "post" | "mirror">(k: K, label: string, off = true) => <Seg label={label} value={s[k] as string} options={[["auto", "Same as above"], ...(off ? [["off", "Off"] as [string, string]] : []), ["low", "Low"], ["high", "High"]]} onChange={(v) => game.change({ [k]: v } as Partial<Settings>)} />;
  const pct = (v: number) => `${Math.round(v * 100)}%`, reset = (keys: (keyof Settings)[]) => <button className="soft" onClick={() => { sound.tap(); game.change(Object.fromEntries(keys.map((k) => [k, structuredClone(defaults[k])])) as Partial<Settings>); }}>Reset these</button>;
  return (
    <div className="settings">
      <Seg label="Section" quiet value={tab} options={[["graphics", "Graphics"], ["audio", "Audio"], ["gameplay", "Gameplay"], ["access", "Accessibility"], ["controls", "Controls"]]} onChange={setTab} />
      {tab === "graphics" && <>
        <Seg label="Quality" value={s.quality} options={[["auto", "Automatic"], ["low", "Low"], ["medium", "Medium"], ["high", "High"], ["ultra", "Ultra"]]} onChange={(quality) => game.change({ quality })} note={s.quality === "auto" ? `Steps down by itself if the game runs slowly. Right now: ${game.graphics}.` : undefined} />
        {slide("scale", "Resolution", 0.5, 1, 0.05, pct)}{level("shadows", "Shadows")}{level("mirror", "Floor reflections")}{level("detail", "Particles and dust", false)}{level("post", "Glow and edge smoothing")}
        <div className="checks">{check("fps", "Show frame rate and ping")}</div>{reset(["quality", "scale", "shadows", "mirror", "detail", "post", "fps"])}</>}
      {tab === "audio" && <>{slide("master", "Volume")}{slide("music", "Music")}{slide("effects", "Sound effects")}{slide("ambience", "Ambience")}{reset(["master", "music", "effects", "ambience"])}</>}
      {tab === "gameplay" && <>
        {slide("dist", "Camera distance", 0.8, 1.35, 0.05, pct)}{slide("fov", "Field of view", 55, 85, 1, String)}{slide("grip", "Camera speed", 0.6, 1.5, 0.05, pct)}{slide("steer", "Steering speed", 0.2, 1, 0.1, pct)}
        <p className="note">At full steering speed a key press is full lock at once. Lower it for gentler turns; it never makes a bike turn tighter. The game doesn't use the mouse while you ride.</p>
        {slide("shake", "Camera shake")}
        <div className="checks">{check("blur", "Motion blur", "Streaks at the edge of the picture at high speed.")}{check("names", "Names above riders")}{check("map", "Map")}{check("hints", "Riding tips in your first matches")}</div>{reset(["dist", "fov", "grip", "steer", "shake", "blur", "names", "map", "hints"])}</>}
      {tab === "access" && <>
        <Seg label="Rider colors" value={s.palette} options={[["own", "As chosen"], ["clear", "Color-blind safe"], ["rival", "You against them"]]} onChange={(palette) => game.change({ palette })} note={{ own: "Everyone rides in the colors they picked.", clear: "Eight colors that stay apart with any kind of color vision. You ride in white.", rival: "You in blue, everyone else in orange." }[s.palette] + " It takes effect in your next match. Team matches always use orange and blue."} />
        <div className="checks">{check("calm", "Reduced camera movement", "No shake, tilt, zoom or blur, and calmer menus.")}{check("soft", "Reduced flashes and effects", "Dimmer crashes and fewer particles.")}{check("contrast", "Higher contrast text", "Brighter text on darker backgrounds.")}</div>{slide("ui", "Text and button size", 0.85, 1.4, 0.05, pct)}{reset(["palette", "calm", "soft", "contrast", "ui"])}</>}
      {tab === "controls" && <>
        <table className="keys"><caption>Choose a key to change it. Backspace clears one.</caption><tbody>{actions.map((a) => <tr key={a.id}><th>{a.label}</th>{[0, 1].map((i) => <td key={i}><button className={wait?.[0] === a.id && wait[1] === i ? "wait" : ""} aria-label={`${a.label}, ${i ? "second" : "first"} key: ${keyName(s.keys[a.id][i])}`} onClick={() => setWait([a.id, i])}>{wait?.[0] === a.id && wait[1] === i ? "Press a key" : keyName(s.keys[a.id][i])}</button></td>)}</tr>)}</tbody></table>
        <dl className="fixed"><div><dt>Menu</dt><dd><kbd>Esc</kbd></dd></div><div><dt>Move and choose in menus</dt><dd><kbd>Arrow keys</kbd> <kbd>Enter</kbd></dd></div><div><dt>Controller</dt><dd>Left stick steers, right trigger boosts, left trigger slows, A breaks through, a shoulder button looks back, View shows the scores</dd></div></dl>
        <button className="soft" onClick={() => { sound.tap(); game.change({ keys: structuredClone(defaultKeys) }); }}>Reset controls</button></>}
    </div>
  );
}
