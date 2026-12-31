/** The way in, the main menu, and choosing what to play. */
import { useEffect, useState } from "react";
import { arenas } from "../../shared/arenas.ts";
import { lengths, modes, roundCounts, rulesOf } from "../../shared/modes.ts";
import { levelOf, xpFor } from "../../shared/progress.ts";
import type { Options } from "../../shared/protocol.ts";
import { game, noServer, useGame, type Screen } from "../game/game.ts";
import { keyName, read, write, type Action } from "../game/settings.ts";
import { sound } from "../audio/sound.ts";
import { Guest, Mark, Page, Seg, hexOf, n } from "./parts.tsx";

const touch = matchMedia("(pointer: coarse)").matches;

/** Any key, tap or controller button. It also gives the browser the press it needs before it plays sound. */
export function Title() {
  const { code } = useGame();
  useEffect(() => {
    const go = (e: Event) => { if (e instanceof KeyboardEvent && (e.metaKey || e.ctrlKey || e.altKey || e.key === "Tab")) return; e.preventDefault(); game.enter(); }; addEventListener("keydown", go); addEventListener("pointerup", go);
    const pads = setInterval(() => { if (navigator.getGamepads?.().some((g) => g?.buttons.some((b) => b.pressed))) game.enter(); }, 80); return () => { removeEventListener("keydown", go); removeEventListener("pointerup", go); clearInterval(pads); };
  }, []);
  return <main className="title"><h1>Vitrane</h1><button autoFocus onClick={() => game.enter()}>{code ? `${touch ? "Tap" : "Press any key"} to join room ${code}` : touch ? "Tap to enter" : "Press any key"}</button></main>;
}

export function Chip() {
  const { profile: p, conn, crowd, account, saved } = useGame(), l = levelOf(p.xp), a = xpFor(l), b = xpFor(l + 1), on = conn === "on";
  return (
    <div className="chip">
      <button onClick={() => game.go("profile")} aria-label={`${p.name}, level ${l}. Open your profile`}><i className="dot" style={{ background: hexOf(p.look.trail) }} /><b>{p.name}</b><span>Level {l}</span><span className="bar"><i style={{ width: `${((p.xp - a) / (b - a)) * 100}%` }} /></span></button>
      {on && !account && <button className="add" onClick={() => game.go("account")}>Playing as a guest. Create an account</button>}
      <p className={`conn ${conn}`}><i />{on ? (!saved ? "Online, but progress isn't being saved right now" : crowd.online > 1 ? `${n(crowd.online)} riders online` : "Online") : conn === "connecting" ? "Connecting. A free server can take a minute to wake up" : conn === "none" ? "Practice copy: no server" : conn === "moved" ? "Open in another tab" : "Offline. Practice still works"}</p>
    </div>
  );
}

export function Home() {
  const { friends, asks } = useGame(), here = friends.filter((f) => f.doing !== "off").length, items: [Screen, string, string?][] = [["garage", "Garage"], ["boards", "Leaderboards"], ["profile", "Profile"], ["friends", "Friends", asks.length ? `${asks.length} new` : here ? `${here} online` : undefined], ["settings", "Settings"]];
  return (
    <main className="home">
      <header><Mark /><h1>Vitrane</h1></header>
      <button className="ride" autoFocus={!touch} onClick={() => game.go("play")}>Play<i /></button>
      <nav aria-label="Main menu">{items.map(([k, t, x]) => <button key={k} onClick={() => game.go(k)}>{t}{x && <em className={asks.length && k === "friends" ? "new" : ""}>{x}</em>}</button>)}</nav>
      <button className="small" onClick={() => game.go("help")}>How to ride</button>
    </main>
  );
}

export function OptionsForm({ o, set, disabled }: { o: Options; set: (p: Partial<Options>) => void; disabled?: boolean }) {
  const R = rulesOf(o.mode);
  return (
    <>
      <div className="modes" role="group" aria-label="Mode">{modes.map((m) => <button key={m.id} disabled={disabled} aria-pressed={m.id === o.mode} onClick={() => { sound.tap(); set({ mode: m.id }); }}><b>{m.name}</b><span>{m.line}</span></button>)}</div>
      {R.timed ? <Seg label="Length" value={String(o.minutes)} options={lengths.map((x) => [String(x), `${x} minutes`])} onChange={(x) => set({ minutes: Number(x) })} disabled={disabled} /> : <Seg label="Rounds" value={String(o.rounds)} options={roundCounts.map((x) => [String(x), x === 1 ? "One round" : `Best of ${x}`])} onChange={(x) => set({ rounds: Number(x) })} disabled={disabled} />}
      {R.sides > 0 && <Seg label="Your own side's glass" value={o.friendly ? "y" : "n"} options={[["n", "Ride through it"], ["y", "It can hurt you"]]} onChange={(v) => set({ friendly: v === "y" })} disabled={disabled} />}
      <div className="arenas" role="group" aria-label="Arena">{arenas.map((a) => <button key={a.id} disabled={disabled} aria-pressed={a.id === o.arena} onClick={() => { sound.tap(); set({ arena: a.id }); }} style={{ backgroundImage: `linear-gradient(rgba(6,8,11,.05), rgba(6,8,11,.82)), url(${import.meta.env.BASE_URL}sky/${a.id}_t.webp)` }}><b>{a.name}</b><span>{a.line}</span></button>)}</div>
      <Seg label="Computer riders" value={String(o.bots)} options={["0", "1", "3", "5", "7"].map((x) => [x, x])} onChange={(x) => set({ bots: Number(x) })} disabled={disabled} />
      <Seg label="How good they are" value={o.skill} options={[["easy", "Easy"], ["normal", "Normal"], ["hard", "Hard"]]} onChange={(skill) => set({ skill })} disabled={disabled} />
    </>
  );
}

export function Play() {
  const { conn, next, crowd } = useGame(), [code, setCode] = useState(""), [solo, setSolo] = useState(!!next), off = conn !== "on", [people, setPeople] = useState(() => read<boolean>("people") ?? false);
  const [o, setO] = useState<Options>({ mode: "arcade", arena: arenas[0].id, bots: 5, skill: "easy", minutes: 3, rounds: 3, friendly: false, ...next });
  useEffect(() => { if (next) game.set({ next: null }); }, []);
  if (solo) return <Page title="Practice" back={() => { sound.close(); setSolo(false); }}><OptionsForm o={o} set={(p) => setO({ ...o, ...p })} /><p className="note">{conn === "on" ? "Practice doesn't earn XP while you're online. Online matches do." : "Progress from practice is saved in this browser only."}</p><button className="go" onClick={() => game.practice({ ...o, bots: Math.max(1, o.bots) })}>Start practice</button></Page>;
  const riding = (id: string) => crowd.modes[id as "arcade"] ?? 0;
  return (
    <Page title="Play">
      <div className="ways">
        <button className="way a" disabled={off} onClick={() => game.quick("any", people)}><b>Quick match</b><span>The first match with people in it, whatever the mode.</span></button>
        {modes.filter((m) => m.open).map((m) => <button key={m.id} className="way" disabled={off} onClick={() => game.quick(m.id, people)}><b>{m.name}{riding(m.id) > 0 && <em>{riding(m.id)} riding</em>}</b><span>{m.line}</span></button>)}
      </div>
      <Seg label="Empty seats" value={people ? "p" : "c"} options={[["c", "Computer riders fill them"], ["p", "Wait for real riders"]]} onChange={(v) => { setPeople(v === "p"); write("people", v === "p"); }} disabled={off} note={people ? "Only real people. With few riders around, this can take a while." : undefined} />
      <div className="private">
        <h3>With friends, or alone</h3>
        <div className="row"><button className="soft" disabled={off} onClick={() => game.create()}>Make a private room</button><button className="soft" onClick={() => { sound.open(); setSolo(true); }}>Practice</button>
          <form onSubmit={(e) => { e.preventDefault(); if (code.length === 4) game.join(code); }}><label htmlFor="code">Room code</label><input id="code" value={code} disabled={off} maxLength={4} autoComplete="off" spellCheck={false} placeholder="ABCD" onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))} /><button className="soft" disabled={off || code.length !== 4}>Join</button></form></div>
      </div>
      {off && <p className="note">{noServer ? "This copy has no game server, so only practice works here. Run the full game to play online." : conn === "connecting" ? "Connecting to the game server. Practice works in the meantime." : "The game server can't be reached. It keeps trying. Practice works in the meantime."}</p>}
    </Page>
  );
}

export function Help() {
  const { settings: { keys: k } } = useGame(), key = (a: Action) => <kbd>{keyName(k[a].find(Boolean) ?? "")}</kbd>;
  return (
    <Page title="How to ride">
      <dl className="help">
        <div><dt>Stay off the glass</dt><dd>Your bike pours a wall behind it. Touch any wall, a pillar or the rim and you shatter. Hold {key("left")} or {key("right")} to lean into a turn. The faster you go, the wider it gets, and the wall follows every curve you ride.</dd></div>
        <div><dt>Ride close for heat</dt><dd>Skim along a wall, anyone's wall, and you speed up while your heat fills. The closer, the faster. Let go of the bars beside a wall and the bike straightens itself along it.</dd></div>
        <div><dt>Spend heat to boost</dt><dd>Hold {key("boost")} to pull ahead and cut someone off. Hold {key("slow")} to brake: slower means tighter.</dd></div>
        <div><dt>Break through</dt><dd>With enough heat, press {key("break")} just before a wall to punch one hole in it. It costs over half your heat.</dd></div>
        <div><dt>Playing with a controller</dt><dd>Steer with the left stick, boost with the right trigger, brake with the left one. The bottom face button breaks through, and a shoulder button looks back. In the menus, the d-pad moves, the bottom button chooses and the right one goes back.</dd></div>
        <div><dt>Playing on a phone</dt><dd>Turn it sideways. Hold the left or right half of the screen to steer; Boost and Break have their own buttons. It works, but a computer with a keyboard is what the game is made for.</dd></div>
        <div><dt>Scoring</dt><dd>An elimination is worth 100, an assist 50, and every 30 seconds in one life 25. Two, three, five or eight eliminations without crashing pay a bonus. Beating the same rider over and over pays less each time. Hold {key("board")} to see everyone's numbers.</dd></div>
        <div><dt>Arcade and Team battle</dt><dd>Crash and you're back in three seconds, protected for three more. Protected riders pass through glass but don't lay any. Old glass keeps standing and keeps scoring for its owner until the oldest part melts. When time runs out, the highest score wins.</dd></div>
        <div><dt>Classic</dt><dd>One life a round, best of three. When someone shatters, their whole wall comes down. After 55 seconds the edge starts closing in.</dd></div>
        <div><dt>XP, points and rating</dt><dd>XP raises your level and opens new looks. Leaderboard points add up your best public matches. Your rating is your skill: it only moves when you ride against real people in public matches, and it shows after five of them.</dd></div>
      </dl>
    </Page>
  );
}
