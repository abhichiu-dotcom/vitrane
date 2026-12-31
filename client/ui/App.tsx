import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { arenas } from "../../shared/arenas.ts";
import { bikes, cleanName, colors, glasses, glows, levelOf, ordinal, teamColors, teamNames, xpFor, COUNTED, type Look, type Profile } from "../../shared/progress.ts";
import { lengths, modes, roundCounts, rulesOf } from "../../shared/modes.ts";
import { kd } from "../../shared/score.ts";
import type { Options, Seat } from "../../shared/protocol.ts";
import { api, game, noServer, useGame, type Screen } from "../game/game.ts";
import { actions, defaultKeys, keyName, type Action, type Settings } from "../game/settings.ts";
import { sound } from "../audio/sound.ts";
import { read } from "../game/settings.ts";
import { FriendButton, Hud } from "./Hud.tsx";

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function App() {
  const s = useGame(), hex = colors[s.profile.look.color].hex;
  useEffect(() => { // a quiet tick when the pointer reaches something you can press
    let last: Element | null = null; const f = (e: PointerEvent) => { const b = e.pointerType === "mouse" && e.target instanceof Element ? e.target.closest("button:not(:disabled)") : null; if (b && b !== last && !b.closest(".touch")) sound.over(); last = b; }; addEventListener("pointerover", f); return () => removeEventListener("pointerover", f);
  }, []);
  if (s.broken) return <div className="fatal"><h1>The game couldn't load</h1><p>Some of its files didn't arrive. Check your connection and reload the page.</p></div>;
  if (s.loading !== null) return <div className="loading"><Mark /><h1>Vitrane</h1><span className="track"><i style={{ transform: `scaleX(${s.loading})` }} /></span><p>{s.loading < 0.5 ? "Raising the arena" : s.loading < 0.95 ? "Rolling out the bikes" : "Lighting the lamps"}</p></div>;
  return (
    <div className="ui" style={{ "--c": hex } as CSSProperties}>
      {s.playing ? <Hud /> : (
        <div className={`menu at-${s.screen}`}>
          {s.screen === "home" ? <Home /> : s.screen === "play" ? <Play /> : s.screen === "garage" ? <Garage /> : s.screen === "boards" ? <Boards /> : s.screen === "stats" ? <Stats /> : s.screen === "settings" ? <Page title="Settings"><SettingsForm /></Page> : s.screen === "help" ? <Help /> : <Lobby />}
        </div>
      )}
      {!s.playing && s.screen !== "room" && <Chip />}
      {s.conn === "moved" && !s.playing && <div className="veil"><p className="big">Vitrane is open in another tab</p><p>You can only ride in one tab at a time.</p><button className="go" onClick={() => game.connect()}>Play here instead</button></div>}
      {s.playing && s.conn === "down" && !game.isLocal && <div className="veil"><p className="big">Reconnecting</p><p>Your seat is held for 25 seconds.</p></div>}
      {s.notice && <div className="toast" role="status">{s.notice}</div>}
    </div>
  );
}

export const Mark = () => (
  <svg className="mark" viewBox="0 0 120 64" aria-hidden="true"><path d="M4 6h20l30 52H36z" /><path d="M116 6H96L58 58h20z" /><path className="hot" d="M60 6h5L56 50l-3-6z" /></svg>
);

function Chip() {
  const { profile: p, conn, online } = useGame(), l = levelOf(p.xp), a = xpFor(l), b = xpFor(l + 1);
  return (
    <div className="chip">
      <button onClick={() => game.go("stats")}><i className="dot" style={{ background: colors[p.look.color].hex }} /><b>{p.name}</b><span>Level {l}</span><span className="bar"><i style={{ width: `${((p.xp - a) / (b - a)) * 100}%` }} /></span></button>
      <p className={`conn ${conn}`}>{conn === "on" ? (online > 1 ? `${online} riders online` : "Online") : conn === "connecting" ? "Connecting. A free server can take a minute to wake up." : conn === "none" ? "Practice copy: no server" : "Offline. Practice still works."}</p>
    </div>
  );
}

function Home() {
  const items: [Screen, string][] = [["garage", "Garage"], ["boards", "Leaderboards"], ["stats", "Your record"], ["help", "How to ride"], ["settings", "Settings"]];
  return (
    <main className="home">
      <header><Mark /><h1>Vitrane</h1></header>
      <button className="ride" onClick={() => game.go("play")}>Ride<i /></button>
      <nav>{items.map(([k, t]) => <button key={k} onClick={() => game.go(k)}>{t}</button>)}</nav>
    </main>
  );
}

export function Page({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
  return <main className={wide ? "page wide" : "page"}><div className="top"><button className="back" onClick={() => game.go("home")}>Back</button><h2>{title}</h2></div><div className="body">{children}</div></main>;
}

function Seg<T extends string>({ label, value, options, onChange, disabled, quiet }: { label: string; quiet?: boolean; value: T; options: [T, string][]; onChange: (v: T) => void; disabled?: boolean }) {
  return <fieldset className="seg" disabled={disabled} aria-label={label}>{!quiet && <legend>{label}</legend>}<div>{options.map(([v, t]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => { sound.tap(); onChange(v); }}>{t}</button>)}</div></fieldset>;
}
function OptionsForm({ o, set, disabled }: { o: Options; set: (p: Partial<Options>) => void; disabled?: boolean }) {
  const R = rulesOf(o.mode);
  return (
    <>
      <div className="modes" role="group" aria-label="Mode">{modes.map((m) => <button key={m.id} disabled={disabled} aria-pressed={m.id === o.mode} onClick={() => { sound.tap(); set({ mode: m.id }); }}><b>{m.name}</b><span>{m.line}</span></button>)}</div>
      {R.timed ? <Seg label="Length" value={String(o.minutes)} options={lengths.map((n) => [String(n), `${n} minutes`])} onChange={(n) => set({ minutes: Number(n) })} disabled={disabled} /> : <Seg label="Rounds" value={String(o.rounds)} options={roundCounts.map((n) => [String(n), n === 1 ? "One round" : `Best of ${n}`])} onChange={(n) => set({ rounds: Number(n) })} disabled={disabled} />}
      {R.sides > 0 && <Seg label="Your own side's glass" value={o.friendly ? "y" : "n"} options={[["n", "Ride through it"], ["y", "It can hurt you"]]} onChange={(v) => set({ friendly: v === "y" })} disabled={disabled} />}
      <div className="arenas" role="group" aria-label="Arena">{arenas.map((a) => <button key={a.id} disabled={disabled} aria-pressed={a.id === o.arena} onClick={() => { sound.tap(); set({ arena: a.id }); }} style={{ backgroundImage: `linear-gradient(rgba(6,8,11,.05), rgba(6,8,11,.82)), url(${import.meta.env.BASE_URL}sky/${a.id}_t.webp)` }}><b>{a.name}</b><span>{a.line}</span></button>)}</div>
      <Seg label="Computer riders" value={String(o.bots)} options={["0", "1", "3", "5", "7"].map((n) => [n, n])} onChange={(n) => set({ bots: Number(n) })} disabled={disabled} />
      <Seg label="How good they are" value={o.skill} options={[["easy", "Easy"], ["normal", "Normal"], ["hard", "Hard"]]} onChange={(skill) => set({ skill })} disabled={disabled} />
    </>
  );
}

function Play() {
  const { conn, next } = useGame(), [code, setCode] = useState(""), [solo, setSolo] = useState(!!next), off = conn !== "on";
  const [o, setO] = useState<Options>({ mode: "arcade", arena: arenas[0].id, bots: 5, skill: "easy", minutes: 3, rounds: 3, friendly: false, ...next });
  useEffect(() => { if (next) game.set({ next: null }); }, []);
  if (solo) return <main className="page"><div className="top"><button className="back" onClick={() => { sound.close(); setSolo(false); }}>Back</button><h2>Practice</h2></div><div className="body"><OptionsForm o={o} set={(p) => setO({ ...o, ...p })} /><p className="note">{conn === "on" ? "Practice doesn't earn XP while you're online. Online matches do." : "Progress from practice is saved in this browser only."}</p><button className="go" onClick={() => game.practice({ ...o, bots: Math.max(1, o.bots) })}>Start practice</button></div></main>;
  return (
    <Page title="Ride">
      <div className="ways">
        {modes.filter((m) => m.open).map((m, i) => <button key={m.id} className={`way ${"abc"[i]}`} disabled={off} onClick={() => game.quick(m.id)}><b>{m.name}</b><span>{m.line}</span></button>)}
        <button className="way c" onClick={() => { sound.open(); setSolo(true); }}><b>Practice</b><span>Any mode against the computer, right away.</span></button>
      </div>
      <div className="private">
        <h3>Play with friends</h3>
        <div className="row"><button className="soft" disabled={off} onClick={() => game.create()}>Make a private room</button>
          <form onSubmit={(e) => { e.preventDefault(); if (code.length === 4) game.join(code); }}><label htmlFor="code">or enter a code</label><input id="code" value={code} disabled={off} maxLength={4} autoComplete="off" spellCheck={false} placeholder="ABCD" onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))} /><button className="soft" disabled={off || code.length !== 4}>Join</button></form></div>
      </div>
      {off && <p className="note">{noServer ? "This copy has no game server, so only practice works here. Run the full game to play online." : conn === "connecting" ? "Connecting to the game server. Practice works in the meantime." : "The game server can't be reached. It keeps trying. Practice works in the meantime."}</p>}
    </Page>
  );
}

function Lobby() {
  const { room } = useGame(), [now, tick] = useState(performance.now()), [copied, setCopied] = useState(false);
  useEffect(() => { const t = setInterval(() => tick(performance.now()), 200); return () => clearInterval(t); }, []);
  if (!room) return null;
  const me = room.seats.find((x) => x.id === room.you), pub = room.kind === "public", link = `${location.origin}${location.pathname}?room=${room.code}`, people = room.seats.filter((x) => !x.bot);
  const ready = () => { sound.tap(); game.send({ t: "ready", v: !me?.ready }); };
  const seat = (x: Seat) => <li key={x.id} className={x.away ? "away" : ""}><i className="dot" style={{ background: colors[x.look.color].hex }} /><b>{x.name}{x.id === room.you ? " (you)" : ""}</b><span>{bikes[x.look.bike].name}, level {x.level}</span>{x.id !== room.you && x.person && <FriendButton seat={x.id} name={x.name} />}<em>{x.away ? "Reconnecting" : x.host && !pub ? "Host" : x.ready ? "Ready" : ""}</em></li>;
  return (
    <main className="page wide">
      <div className="top"><button className="back" onClick={() => { sound.tap(); game.quit(); game.go("play"); }}>Leave</button><h2>{pub ? rulesOf(room.opts.mode).name : "Private room"}</h2></div>
      <div className="body two">
        <section>
          {pub ? <p className="count">{room.startsAt ? <>Starting in <b>{Math.max(0, Math.ceil((room.startsAt - now) / 1000))}</b></> : "Starting"}</p> : (
            <div className="code"><span>Room code</span><b>{room.code}</b><button className="soft" onClick={() => { sound.tap(); navigator.clipboard?.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); }, () => game.say(link)); }}>{copied ? "Link copied" : "Copy invite link"}</button></div>
          )}
          {rulesOf(room.opts.mode).sides > 0 && !pub ? <div className="sides">{[0, 1].map((t) => <div key={t} style={{ borderColor: teamColors[t] }}><h3>{teamNames[t]}</h3><ul className="seats">{people.filter((x) => x.team === t).map(seat)}</ul>{me?.team !== t && <button className="soft" onClick={() => { sound.tap(); game.send({ t: "team", team: t }); }}>Switch to {teamNames[t]}</button>}</div>)}</div> : <ul className="seats">{people.map(seat)}</ul>}
          <p className="note">{pub ? "Computer riders fill the empty seats. If everyone is ready, the match starts at once." : me?.host ? "Send the link or the code to your friends, then start when you like." : "The host starts the match."}</p>
          {pub && people.length > 1 && <button className="go" onClick={ready}>{me?.ready ? "Not ready" : "Ready"}</button>}
          {!pub && me?.host && <button className="go" onClick={() => { sound.pick(); game.send({ t: "start" }); }}>Start match</button>}
          {!pub && !me?.host && <button className="go" onClick={ready}>{me?.ready ? "Not ready" : "Ready"}</button>}
        </section>
        {!pub && <section><OptionsForm o={room.opts} disabled={!me?.host} set={(opts) => game.send({ t: "opts", opts })} /></section>}
      </div>
    </main>
  );
}

function Garage() {
  const { profile: p } = useGame(), level = levelOf(p.xp), [name, setName] = useState(p.name), [look, setLook] = useState<Look>(p.look);
  const locked = [bikes[look.bike], colors[look.color], glasses[look.glass], glows[look.glow]].filter((x) => x.level > level);
  useEffect(() => { game.view?.showOff(look); if (!locked.length && JSON.stringify(look) !== JSON.stringify(game.state.profile.look)) game.dress(name, look); if (locked.length) game.view?.showOff(look); }, [look]);
  useEffect(() => {
    let x: number | null = null; const c = document.getElementById("lake")!;
    const d = (e: PointerEvent) => { x = e.clientX; }, m = (e: PointerEvent) => { if (x !== null && game.view) { const k = (x - e.clientX) * 0.007; game.view.spin += k; game.view.spinV = k * 30; x = e.clientX; } }, u = () => { x = null; };
    c.addEventListener("pointerdown", d); addEventListener("pointermove", m); addEventListener("pointerup", u);
    return () => { c.removeEventListener("pointerdown", d); removeEventListener("pointermove", m); removeEventListener("pointerup", u); };
  }, []);
  const save = () => { if (cleanName(name) && cleanName(name) !== p.name) game.dress(name, p.look); setName(cleanName(name) || p.name); };
  const pick = (k: keyof Look, i: number) => { sound.tap(); setLook({ ...look, [k]: i }); };
  const row = (k: keyof Look, title: string, list: { name: string; line?: string; level: number; hex?: string }[]) => (
    <fieldset className={`pick ${k}`}><legend>{title}</legend><div>{list.map((x, i) => <button key={x.name} aria-pressed={look[k] === i} className={x.level > level ? "locked" : ""} title={x.hex ? x.name : undefined} aria-label={`${x.name}${x.level > level ? `, unlocks at level ${x.level}` : ""}`} onClick={() => pick(k, i)} style={x.hex ? { background: x.hex } : undefined}>{x.hex ? (x.level > level ? x.level : "") : <><b>{x.name}</b><span>{x.level > level ? `Level ${x.level}` : x.line}</span></>}</button>)}</div></fieldset>
  );
  return (
    <Page title="Garage">
      <label className="name">Rider name<input value={name} maxLength={16} onChange={(e) => setName(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} /></label>
      {row("bike", "Bike", bikes)}{row("color", `Color: ${colors[look.color].name}`, colors)}{row("glass", "Glass", glasses)}{row("glow", "Light", glows)}
      <p className="note">{locked.length ? `Trying on: ${locked.map((x) => `${x.name} unlocks at level ${x.level}`).join(", ")}.` : "Drag the scene to turn the bike. Every bike rides the same; only the looks differ."}</p>
    </Page>
  );
}

type Top = { name: string; level: number; value: number; color: number; code: string };
type By = "points" | "xp" | "wins" | "shatters" | "bestScore" | "bestRun" | "bestTime";
/** What the boards say. Daily, weekly and all-time points come from matches against strangers; friends see only each other. */
function Boards() {
  const records: [By, string][] = [["xp", "Level"], ["wins", "Wins"], ["shatters", "Eliminations"], ["bestScore", "Best score"], ["bestRun", "Kill streak"], ["bestTime", "Longest ride"]];
  const { conn, profile, myCode, friends } = useGame(), [tab, setTab] = useState<"day" | "week" | "all" | "records">("day"), [rec, setRec] = useState<By>("xp"), [who, setWho] = useState<"world" | "friends">("world"), [rows, setRows] = useState<Top[] | null | "bad">(null), [code, setCode] = useState("");
  const by = tab === "records" ? rec : "points", span = tab === "records" ? "all" : tab;
  useEffect(() => { if (conn === "on") game.send({ t: "friends" }); }, [conn]);
  useEffect(() => { if (noServer) return; let on = true; setRows(null); const q = `?by=${by}&span=${span}`; (who === "friends" ? fetch(api("/friends" + q), { headers: { "x-token": read<string>("token") ?? "" } }) : fetch(api("/leaderboard" + q))).then((r) => { if (!r.ok) throw 0; return r.json(); }).then((r) => on && setRows(r), () => on && setRows("bad")); return () => { on = false; }; }, [by, span, who, conn, friends.length]);
  const show = (r: Top) => (by === "xp" ? `${r.value.toLocaleString("en-US")} XP` : by === "bestTime" ? clock(r.value) : r.value.toLocaleString("en-US")), now = new Date(), end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + (tab === "week" ? 7 - ((now.getUTCDay() + 6) % 7) : 1)), h = Math.ceil((end - now.getTime()) / 3.6e6);
  return (
    <Page title="Leaderboards">
      {noServer ? <p className="note">Leaderboards live on the game server, and this copy doesn't have one.</p> : <>
        <Seg label="Span" quiet value={tab} options={[["day", "Today"], ["week", "This week"], ["all", "All time"], ["records", "Records"]]} onChange={setTab} />
        {tab === "records" && <Seg label="Record" quiet value={rec} options={records} onChange={setRec} />}
        <Seg label="Who" quiet value={who} options={[["world", "Everyone"], ["friends", "Friends"]]} onChange={setWho} />
        {tab !== "records" && <p className="note">{`Your best ${COUNTED[tab]} online matches ${tab === "day" ? "today" : tab === "week" ? "this week" : "ever"}, added up. A bad match never costs you anything.`}{tab !== "all" && ` Starts over in ${h > 48 ? `${Math.floor(h / 24)} days` : `${h} ${h === 1 ? "hour" : "hours"}`}.`}</p>}
        {rows === null ? <p className="note">Loading</p> : rows === "bad" ? <p className="note">The game server can't be reached right now.</p> : !rows.length ? <p className="note">{who === "friends" ? "None of your friends are on this board yet." : "Nobody is on this board yet. Finish an online match to be the first."}</p> :
          <ol className="board">{rows.map((r, i) => <li key={i} className={`${r.code === myCode ? "you" : ""} ${i < 3 ? "top" + (i + 1) : ""}`} style={{ "--k": colors[r.color]?.hex } as CSSProperties}><i>{i + 1}</i><b>{r.name}</b><span>Level {r.level}</span><em>{show(r)}</em></li>)}</ol>}
        {who === "friends" && <div className="friends">
          <p>Your friend code is <b className="fc">{myCode || "not ready yet"}</b></p>
          <form className="row" onSubmit={(e) => { e.preventDefault(); if (code.length === 6) { sound.tap(); game.send({ t: "friend", code, v: true }); setCode(""); } }}><label htmlFor="fcode">Add someone by code</label><input id="fcode" value={code} maxLength={6} autoComplete="off" spellCheck={false} placeholder="ABC234" onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} /><button className="soft" disabled={code.length !== 6 || conn !== "on"}>Add</button></form>
          <ul>{friends.map((f) => <li key={f.code}><b>{f.name}</b><span>Level {f.level}{f.online ? ", online now" : ""}</span><button className="add" aria-label={`Remove ${f.name}`} onClick={() => { sound.tap(); game.send({ t: "friend", code: f.code, v: false }); }}>Remove</button></li>)}</ul>
        </div>}
      </>}
    </Page>
  );
}

const span = (s: number) => (s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);
function Stats() {
  const { profile: p, conn, myCode } = useGame(), l = levelOf(p.xp), next = [...bikes, ...colors, ...glasses, ...glows].filter((x) => x.level > l).sort((a, b) => a.level - b.level)[0], n = (v: number) => v.toLocaleString("en-US");
  const rows: [string, string][] = [["Matches", n(p.matches)], ["Wins", n(p.wins)], ["Win rate", p.matches ? `${Math.round((p.wins / p.matches) * 100)}%` : "–"], ["Eliminations", n(p.shatters)], ["Crashes", n(p.deaths)], ["Ratio", p.shatters || p.deaths ? kd(p.shatters, p.deaths) : "–"], ["Best kill streak", n(p.bestRun)], ["Best score", n(p.bestScore)], ["Most in one match", n(p.bestShatters)], ["Assists", n(p.assists)], ["Time riding", span(p.time)], ["Wins in a row", `${p.streak} (best ${p.bestStreak})`]];
  return (
    <Page title={p.name}>
      <div className="lvl"><b>Level {l}</b><em>{n(p.xp)} XP</em><span className="bar"><i style={{ width: `${((p.xp - xpFor(l)) / (xpFor(l + 1) - xpFor(l))) * 100}%` }} /></span><span>{n(xpFor(l + 1) - p.xp)} XP to level {l + 1}{next ? `. ${next.name} unlocks at level ${next.level}.` : "."}</span></div>
      <dl className="stats">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <p className="note">{conn === "on" ? <>Kept on the server and tied to this browser. Your friend code is <b className="fc">{myCode}</b></> : "Kept in this browser only."}</p>
    </Page>
  );
}

export function SettingsForm() {
  const { settings: s } = useGame(), [wait, setWait] = useState<[Action, number] | null>(null);
  useEffect(() => {
    if (!wait) return; const f = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation(); if (e.code !== "Escape") {
        const keys = Object.fromEntries(Object.entries(s.keys).map(([a, k]) => [a, k.map((c) => (c === e.code ? "" : c))])) as Settings["keys"]; keys[wait[0]][wait[1]] = e.code === "Backspace" ? "" : e.code; game.change({ keys });
      } setWait(null);
    }; addEventListener("keydown", f, true); return () => removeEventListener("keydown", f, true);
  }, [wait, s.keys]);
  const slide = (k: "master" | "music" | "effects" | "ambience" | "shake" | "fov", label: string, min = 0, max = 1, step = 0.05) => <label className="slide" key={k}><span>{label}</span><input type="range" min={min} max={max} step={step} value={s[k]} onChange={(e) => game.change({ [k]: Number(e.target.value) })} /><output>{k === "fov" ? s.fov : Math.round(s[k] * 100)}</output></label>;
  const check = (k: "names" | "map" | "fps", label: string) => <label className="check" key={k}><input type="checkbox" checked={s[k]} onChange={(e) => game.change({ [k]: e.target.checked })} />{label}</label>;
  return (
    <div className="settings">
      <Seg label="Graphics" value={s.quality} options={[["auto", "Automatic"], ["low", "Low"], ["medium", "Medium"], ["high", "High"], ["ultra", "Ultra"]]} onChange={(quality) => game.change({ quality })} />
      {slide("master", "Volume")}{slide("music", "Music")}{slide("effects", "Sound effects")}{slide("ambience", "Ambience")}{slide("shake", "Camera shake")}{slide("fov", "Field of view", 55, 85, 1)}
      <div className="checks">{check("names", "Names above riders")}{check("map", "Map")}{check("fps", "Frame rate and ping")}</div>
      <table className="keys"><caption>Controls</caption><tbody>{actions.map((a) => <tr key={a.id}><th>{a.label}</th>{[0, 1].map((i) => <td key={i}><button className={wait?.[0] === a.id && wait[1] === i ? "wait" : ""} onClick={() => setWait([a.id, i])}>{wait?.[0] === a.id && wait[1] === i ? "Press a key" : keyName(s.keys[a.id][i])}</button></td>)}</tr>)}</tbody></table>
      <button className="soft" onClick={() => { sound.tap(); game.change({ keys: structuredClone(defaultKeys) }); }}>Reset controls</button>
    </div>
  );
}

function Help() {
  const { settings: { keys: k } } = useGame(), key = (a: Action) => <kbd>{keyName(k[a].find(Boolean) ?? "")}</kbd>;
  return (
    <Page title="How to ride">
      <dl className="help">
        <div><dt>Stay off the glass</dt><dd>Your bike pours a wall behind it. Touch any wall, a pillar or the rim and you shatter. Hold {key("left")} or {key("right")} to lean into a turn. The faster you go, the wider it gets, and the wall follows every curve you ride.</dd></div>
        <div><dt>Ride close for heat</dt><dd>Skim along a wall, anyone's wall, and you speed up while your heat fills. The closer, the faster. Let go of the bars beside a wall and the bike straightens itself along it.</dd></div>
        <div><dt>Spend heat to boost</dt><dd>Hold {key("boost")} to pull ahead and cut someone off. Hold {key("slow")} to brake: slower means tighter.</dd></div>
        <div><dt>Break through</dt><dd>With enough heat, press {key("break")} just before a wall to punch one hole in it. It costs over half your heat.</dd></div>
        <div><dt>Playing with a controller</dt><dd>Steer with the left stick, boost with the right trigger, brake with the left one. The bottom face button breaks through, and a shoulder button looks back.</dd></div>
        <div><dt>Scoring</dt><dd>An elimination is worth 100, an assist 50, and every 30 seconds in one life 25. Two, three, five or eight eliminations without crashing pay a bonus. Beating the same rider over and over pays less each time. Hold {key("board")} to see everyone's numbers.</dd></div>
        <div><dt>Arcade and Team battle</dt><dd>Crash and you're back in three seconds, protected for three more. Protected riders pass through glass but don't lay any. Old glass keeps standing and keeps scoring for its owner until the oldest part melts. When time runs out, the highest score wins.</dd></div>
        <div><dt>Classic</dt><dd>One life a round, best of three. When someone shatters, their whole wall comes down. After 55 seconds the edge starts closing in.</dd></div>
      </dl>
    </Page>
  );
}
export { ordinal };
export type { Profile };
