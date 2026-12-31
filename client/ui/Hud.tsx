import { useEffect, useRef, useState } from "react";
import { SHRINK } from "../../shared/config.ts";
import { modes, rulesOf, teamColors, teamNames } from "../../shared/modes.ts";
import { AWARDS, kd, type AwardId, type Card } from "../../shared/score.ts";
import { ordinal, parts, partNames, xpFor } from "../../shared/progress.ts";
import { FEATS } from "../../shared/feats.ts";
import type { Placing } from "../../shared/protocol.ts";
import { game, useGame } from "../game/game.ts";
import { keyName } from "../game/settings.ts";
import { sound } from "../audio/sound.ts";
import { SettingsForm } from "./Settings.tsx";
import { BondButton } from "./Profile.tsx";
import { FeatEmblem, Shards, clock, css, hexOf as tone } from "./parts.tsx";

const touch = matchMedia("(pointer: coarse)").matches;
/** Runs this part of the screen again a few times a second. */
function useTick(ms: number) { const [, set] = useState(0); useEffect(() => { const t = setInterval(() => set((x) => x + 1), ms); return () => clearInterval(t); }, [ms]); }
/** A number that counts up to where it's going. */
export function Num({ v }: { v: number }) {
  const el = useRef<HTMLSpanElement>(null), at = useRef(v);
  useEffect(() => { const from = at.current, t0 = performance.now(); if (from === v) return; let id = 0; const f = (t: number) => { const k = Math.min(1, (t - t0) / 520), n = Math.round(from + (v - from) * (1 - (1 - k) ** 3)); at.current = n; if (el.current) el.current.textContent = n.toLocaleString("en-US"); if (k < 1) id = requestAnimationFrame(f); }; id = requestAnimationFrame(f); return () => cancelAnimationFrame(id); }, [v]);
  return <span ref={el} className="num">{at.current.toLocaleString("en-US")}</span>;
}
const hexOf = (id: number) => game.view?.actors.get(id)?.hex ?? "#fff", nameOf = (id: number) => game.view?.actors.get(id)?.name ?? "Rider";
/** Computer riders say so wherever their name stands. */
const isBot = (id: number) => game.state.room?.seats.find((s) => s.id === id)?.bot ?? false;
const AI = ({ id }: { id: number }) => (isBot(id) ? <small className="ai" title="Computer rider">AI</small> : null);

export function Hud() {
  const s = useGame(), k = s.settings.keys, w = game.world;
  const heat = useRef<HTMLDivElement>(null), speed = useRef<HTMLElement>(null), time = useRef<HTMLElement>(null), left = useRef<HTMLElement>(null), big = useRef<HTMLDivElement>(null), map = useRef<HTMLCanvasElement>(null), names = useRef<HTMLDivElement>(null), info = useRef<HTMLDivElement>(null), warn = useRef<HTMLDivElement>(null), ward = useRef<HTMLDivElement>(null);
  const [first] = useState(() => s.profile.matches < 3 && s.settings.hints);

  useEffect(() => {
    let n = 0, wide = "", lastCount = -1, goAt = 0, world = game.world;
    game.hud = () => {
      const w = game.world, v = game.view; if (!w || !v) return; n++; if (w !== world) { world = w; lastCount = -1; goAt = 0; }
      const me = w.me, show = me?.alive ? me : w.get(v.followId), T = w.remaining;
      if (heat.current && show) { const h = heat.current; h.style.setProperty("--h", String(show.heat / 100)); h.classList.toggle("ready", show.heat >= 55); h.classList.toggle("draft", show.drafting > 0.15); h.classList.toggle("boost", show.boost); }
      if (speed.current && show) speed.current.textContent = String(Math.round((show.alive && w.started ? show.speed : 0) * 5));
      const t = T === null ? w.time : Math.ceil(T), text = clock(Math.max(0, t)); if (time.current && wide !== text) { time.current.textContent = wide = text; time.current.parentElement!.classList.toggle("late", T !== null && T <= 10 && w.started); }
      if (left.current) left.current.textContent = String(w.living.length);
      if (big.current) {
        const c = w.started ? 0 : Math.ceil(w.count - 0.2);
        if (c !== lastCount) { big.current.textContent = c > 0 && c <= 3 ? String(c) : c === 0 && w.started && w.time < 3 ? "Ride" : ""; big.current.classList.remove("pop"); void big.current.offsetWidth; big.current.classList.add("pop"); if (c === 0 && w.started) goAt = w.now; if (w.started || c > 0) lastCount = c; }
        if (goAt && w.now - goAt > 0.9) { big.current.textContent = ""; goAt = 0; }
      }
      if (warn.current) { const closing = w.half < w.arena.half - 0.1, soon = SHRINK.start - w.time; warn.current.textContent = w.overtime ? "Overtime. The next point wins" : !w.rules.shrink ? "" : closing ? (w.half > SHRINK.min + 0.1 ? "The arena is closing in" : "") : soon < 6 && soon > 0 && w.started ? `The edge moves in ${Math.ceil(soon)}` : ""; }
      if (ward.current) { const left = me?.alive ? (me.safe - w.clock) / 180 : 0; ward.current.classList.toggle("on", left > 0 && w.started); ward.current.style.setProperty("--w", String(Math.max(0, Math.min(1, left)))); }
      if (names.current) for (const r of w.racers) {
        const el = names.current.children[r.slot] as HTMLElement | undefined; if (!el) continue; const p = r.alive && r !== show && game.state.settings.names && w.started && !v.ended ? v.label(r) : null;
        if (!p || p.d > 130) el.style.opacity = "0"; else { el.style.opacity = String(Math.min(1, 1.4 - p.d / 110)); el.style.transform = `translate(${p.x * innerWidth}px, ${p.y * innerHeight}px) translate(-50%, -100%)`; }
      }
      if (n % 12 === 0 && info.current) info.current.textContent = game.state.settings.fps ? `${Math.round(game.fps)} fps${game.isLocal ? "" : `, ${game.state.ping} ms`}, ${game.graphics}` : "";
      if (n % 3 === 0 && map.current && game.state.settings.map) drawMap(map.current);
    };
    return () => { game.hud = null; };
  }, []);

  if (!w) return null;
  const watched = s.watching !== null ? nameOf(s.watching) : null, live = !s.results && !s.round, R = w.rules;
  return (
    <div className={`hud ${s.results ? "done" : ""} ${s.round ? "resting" : ""}`} key={w.round}>
      <Top time={time} left={left} />
      <div className="warn" ref={warn} role="status" />
      {s.weak && live && <p className="weak" role="status">Weak connection</p>}
      {live && !s.board && <Standings />}
      {(s.board || s.round) && !s.results && <Board />}
      <ul className="feed">{s.feed.map((f) => <li key={f.key} className={f.text?.you || f.other?.you ? "mine" : ""}><b style={{ color: f.text?.hex }}>{f.text?.you ? "You" : f.text?.name}</b> {f.verb}{f.other && <> <b style={{ color: f.other.hex }}>{f.other.you ? "you" : f.other.name}</b></>}</li>)}</ul>
      <div className="names" ref={names} aria-hidden="true">{w.racers.map((r) => <span key={r.id} style={{ color: hexOf(r.id) }}>{nameOf(r.id)}{isBot(r.id) && <small className="ai">AI</small>}</span>)}</div>
      <div className="big" ref={big} aria-live="assertive" />
      {s.call && live && <div className="call" key={s.call.key} style={css({ "--k": s.call.hex })} role="status"><b>{s.call.big}</b><span>{s.call.small}</span></div>}
      {s.award && live && <AwardBanner key={s.award.key} id={s.award.id} />}
      {live && R.respawn && <Back />}
      <div className="dash">
        <Mine />
        <div className="speed"><b ref={speed}>0</b><span>km/h</span></div>
        <div className="furnace" ref={heat}><span className="tube">{Array.from({ length: 20 }, (_, i) => <i key={i} style={css({ "--n": i / 20 })} />)}</span><small className="l">Heat</small><small className="r">Break</small></div>
      </div>
      <div className="ward" ref={ward}><i /><span>Protected</span></div>
      {s.settings.map && <canvas className="map" ref={map} width={360} height={360} aria-hidden="true" />}
      <div className="info" ref={info} />
      {!w.me && live && <p className="spec">You ride in the next {R.timed ? "match" : "round"}.</p>}
      {w.me && watched && live && <p className="spec">Watching {watched}. <kbd>{keyName(k.left[0])}</kbd> <kbd>{keyName(k.right[0])}</kbd> to switch.</p>}
      {first && !touch && live && w.me?.alive && <Hints />}
      {touch && live && <Touch />}
      {!s.paused && live && <button className="esc" onClick={() => game.pause(true)}>{touch ? "Menu" : "Menu (Esc)"}</button>}
      {s.round && !s.results && <Between />}
      {s.paused && !s.results && <Pause />}
      {s.results && <Results />}
    </div>
  );
}

/* ---------- during a match ---------- */

function Top({ time, left }: { time: React.RefObject<HTMLElement | null>; left: React.RefObject<HTMLElement | null> }) {
  useTick(250); const w = game.world!, R = w.rules, s = R.sides ? [w.side(0), w.side(1)] : null, best = s ? Math.max(1, ...s) : 1;
  const mid = <div className="clock"><b ref={time}>0:00</b><span>{w.overtime ? "Overtime" : R.timed ? R.name : <>Round {w.round} of {w.rounds}, <b ref={left}>{w.living.length}</b> riding</>}</span></div>;
  if (!s) return mid;
  return <div className="versus">{[0, 1].map((t) => <div key={t} className={`side s${t} ${w.me?.team === t ? "ours" : ""}`} style={css({ "--k": teamColors[t], "--f": s[t] / best })}><small>{teamNames[t]}{w.me?.team === t ? ", your side" : ""}</small><b><Num v={s[t]} /></b><i /></div>)}{mid}</div>;
}
const ROW = 27;
/** The score at a glance. Rows glide when places change. */
function Standings() {
  useTick(200); const w = game.world!, all = w.ranking(), mine = w.me?.id, place = new Map(all.map((c, i) => [c.id, i])), few = touch || innerHeight < 520, list = few ? all.filter((c, i) => i < 3 || c.id === mine).slice(0, 4) : all, order = new Map(list.map((c, i) => [c.id, i])); // small screens: the front, and you
  return (
    <ol className="stand" style={{ height: list.length * ROW }} aria-label="Standings">
      {[...list].sort((a, b) => a.id - b.id).map((c) => { const r = w.get(c.id), i = order.get(c.id)!; return (
        <li key={c.id} className={`${c.id === mine ? "me" : ""} ${r?.alive ? "" : "out"}`} style={css({ transform: `translateY(${i * ROW}px)`, "--k": hexOf(c.id) })}>
          <em>{place.get(c.id)! + 1}</em><i /><span>{nameOf(c.id)}<AI id={c.id} /></span>{c.streak > 1 && <small>{c.streak}</small>}{!w.rules.timed && <Pips n={w.rules.sides ? w.sides[c.team] ?? 0 : c.rounds} of={Math.floor(w.rounds / 2) + 1} />}<b><Num v={c.score} /></b>
        </li>); })}
    </ol>
  );
}
const Pips = ({ n, of }: { n: number; of: number }) => (of > 1 ? <u className="pips" aria-label={`${n} rounds won`}>{Array.from({ length: of }, (_, i) => <s key={i} className={i < n ? "won" : ""} />)}</u> : null);

/** Everything about everyone. Shown while the key is held, and between rounds. */
function Board() {
  useTick(200); const w = game.world!, list = w.ranking(), groups = w.rules.sides ? [0, 1].sort((a, b) => w.side(b) - w.side(a)).map((t) => ({ t, list: list.filter((c) => c.team === t) })) : [{ t: -1, list }];
  return (
    <div className="board2" role="table" aria-label="Scoreboard">
      <div className="hd" role="row"><span>Rider</span><span>Score</span><span>Eliminations</span><span>Crashes</span><span>Ratio</span><span>Assists</span><span>Streak</span></div>
      {groups.map((g) => <div key={g.t} className="grp" role="rowgroup">{g.t >= 0 && <h4 style={css({ "--k": teamColors[g.t] })}>{teamNames[g.t]}<b>{w.side(g.t).toLocaleString("en-US")}</b></h4>}{g.list.map((c) => <BoardRow key={c.id} c={c} place={list.indexOf(c) + 1} />)}</div>)}
    </div>
  );
}
function BoardRow({ c, place }: { c: Card; place: number }) {
  const w = game.world!, r = w.get(c.id); return <div role="row" className={`rw ${c.id === w.me?.id ? "me" : ""} ${r?.alive ? "" : "out"}`} style={css({ "--k": hexOf(c.id) })}><span><em>{place}</em><i />{nameOf(c.id)}<AI id={c.id} />{!w.rules.timed && !w.rules.sides && <Pips n={c.rounds} of={Math.floor(w.rounds / 2) + 1} />}</span><b><Num v={c.score} /></b><span>{c.kills}</span><span>{c.deaths}</span><span>{kd(c.kills, c.deaths)}</span><span>{c.assists}</span><span>{c.streak || "–"}</span></div>;
}

/** Your own score, and what just added to it. */
function Mine() {
  const s = useGame(); useTick(200); const w = game.world!, c = w.me && w.cards.get(w.me.id); if (!c) return null; const place = w.ranking().findIndex((x) => x.id === c.id) + 1;
  return <div className="own"><ul className="pops">{s.pops.map((p) => <li key={p.key} className={p.points < 0 ? "bad" : ""}><b>{p.points > 0 ? "+" : ""}{p.points}</b>{p.what}{p.who && <span>{p.who}</span>}</li>)}</ul><div className="pts"><b><Num v={c.score} /></b><span>{ordinal(Math.max(1, place))}</span></div></div>;
}

export const Emblem = ({ id }: { id: AwardId }) => <Shards n={{ 1: 3, 2: 5, 3: 8 }[AWARDS[id].big]!} seed={Object.keys(AWARDS).indexOf(id)} />;
function AwardBanner({ id }: { id: AwardId }) { const a = AWARDS[id]; return <div className={`award b${a.big}`} role="status"><Emblem id={id} /><div><b>{a.name}</b><span>{a.line}</span></div><em>+{a.points}</em></div>; }

/** Out, but not for long. */
function Back() {
  const s = useGame(), w = game.world!, me = w.me; useTick(50); if (!me || me.alive || me.back === null || !w.started) return null; const t = (me.back - w.clock) / 60, n = Math.ceil(t), first = me.outAt < 0;
  return (
    <div className="back2" role="status">
      <svg viewBox="-60 -60 120 120" aria-hidden="true"><circle r="52" /><circle r="52" className="run" pathLength={1} style={{ strokeDashoffset: Math.max(0, Math.min(1, 1 - t / 3)) }} /></svg>
      <b key={n}>{t > 0 ? n : ""}</b><p>{t > 0 ? (first ? "Joining the match" : "Back on the bike") : "Finding a clear spot"}</p>{!first && <small>{s.life > 0 ? `That life earned ${s.life.toLocaleString("en-US")}` : "No points that life"}</small>}
    </div>
  );
}

function Hints() {
  const { settings: { keys: k } } = useGame(), [i, set] = useState(0), key = (c: string[]) => <kbd>{keyName(c.find(Boolean) ?? "")}</kbd>;
  useEffect(() => { const t = setInterval(() => game.world?.started && set((x) => x + 1), 5200); return () => clearInterval(t); }, []);
  const list = [<>Hold {key(k.left)} or {key(k.right)} to lean into a turn. Don't touch the glass.</>, <>{key(k.slow)} slows you down for a tighter turn.</>, <>Skim close to a wall to speed up and fill your heat.</>, <>Hold {key(k.boost)} to spend heat and boost.</>, <>When heat passes the mark, {key(k.break)} breaks through a wall.</>, <>Hold {key(k.board)} for the full scoreboard.</>];
  if (!game.world?.started) return null; return i < list.length ? <p className="hint" key={i}>{list[i]}</p> : null;
}

function Touch() {
  const p = (a: "left" | "right" | "boost" | "break" | "board", label: string) => <button className={`t-${a}`} aria-label={label} onPointerDown={(e) => { e.preventDefault(); game.act(a, true); }} onPointerUp={() => game.act(a, false)} onPointerCancel={() => game.act(a, false)} onContextMenu={(e) => e.preventDefault()}>{a === "boost" ? "Boost" : a === "break" ? "Break" : a === "board" ? "Scores" : ""}</button>;
  return <div className="touch">{p("left", "Steer left")}{p("right", "Steer right")}{p("boost", "Boost")}{p("break", "Break through glass")}{p("board", "Scoreboard")}</div>;
}

function Pause() {
  const [set, open] = useState(false);
  return (
    <div className="veil"><div className={set ? "card tall" : "card"}>
      <h2>{set ? "Settings" : game.isLocal ? "Paused" : "Menu"}</h2>
      {set ? <SettingsForm /> : !game.isLocal && <p>The match keeps going while this is open. Leaving early counts as a loss.</p>}
      <div className="col"><button className="go" onClick={() => game.pause(false)}>Keep riding</button><button className="soft" onClick={() => { sound.tap(); open(!set); }}>{set ? "Close settings" : "Settings"}</button><button className="soft" onClick={() => game.quit()}>Leave match</button></div>
    </div></div>
  );
}

function Between() {
  const s = useGame(), r = s.round!, w = game.world!; useTick(200); const secs = Math.max(0, Math.ceil((r.until - performance.now()) / 1000));
  const who = r.winner === -2 ? "" : r.winner < 0 ? "Nobody" : w.rules.sides ? teamNames[r.winner] : r.winner === w.me?.id ? "You" : nameOf(r.winner), hex = r.winner < 0 ? "#fff" : w.rules.sides ? teamColors[r.winner] : hexOf(r.winner);
  return <div className="between" style={css({ "--k": hex })}>{who && <h2>{who} {who === "You" ? "take" : "takes"} round {r.round}</h2>}{w.rules.sides > 0 && <p className="sc">{[0, 1].map((t) => <b key={t} style={{ color: teamColors[t] }}>{r.sides[t] ?? 0}</b>)}</p>}<p>Next round in {secs}</p></div>;
}

/* ---------- after a match ---------- */

/** Ready for Enter, without scrolling the winner out of sight on a low screen. */
const focusOnce = (b: HTMLButtonElement | null) => { if (b && !touch) b.focus({ preventScroll: true }); };
function Results() {
  const s = useGame(), r = s.results!, room = s.room!, me = r.placings.find((p) => p.id === room.you), R = rulesOf(r.mode), e = s.earned, [pick, setPick] = useState(false); useTick(250);
  const win = r.placings.find((p) => p.won), side = R.sides && r.winner >= 0, title = !win ? "A dead heat" : side ? `${teamNames[r.winner]} wins` : me?.won ? "Victory" : `${win.name} wins`, hex = side ? teamColors[r.winner] : win ? hexOf(win.id) : "#fff";
  const mine = room.seats.find((x) => x.id === room.you), humans = room.seats.filter((x) => !x.bot && !x.away), secs = Math.max(0, Math.ceil((r.until - performance.now()) / 1000)), a = e ? xpFor(e.after) : 0, b = e ? xpFor(e.after + 1) : 1, host = !!mine?.host, hero = win ?? r.placings[0], top = <K extends keyof Placing>(k: K) => Math.max(...r.placings.map((p) => Number(p[k])));
  const badges = me ? (Object.entries(me.awards) as [AwardId, number][]) : [], canMode = room.kind !== "private" || host, friend = (p: Placing) => !p.bot && p.id !== room.you && room.kind !== "practice" && !!room.seats.find((x) => x.id === p.id);
  return (
    <><div className="crown" style={css({ "--k": hex })} aria-hidden="true"><b>{title}</b></div>
    <div className="results"><div className="sheet" style={css({ "--k": hex })}>
      <header className="hero"><div><h2>{title}</h2><p className="sub">{R.name}, {clock(r.time)}{me ? `. You came ${ordinal(me.place)}${me.won && !side ? "" : ` of ${r.placings.filter((p) => !p.left).length}`}.` : "."}</p></div>{side ? <p className="sc">{[0, 1].map((t) => <b key={t} style={{ color: teamColors[t] }}>{(r.sides[t] ?? 0).toLocaleString("en-US")}</b>)}</p> : hero && <p className="tot"><b><Count v={hero.score} /></b><span>points</span></p>}</header>
      <div className="fin" role="table" aria-label="Final standings">
        <div className="hd" role="row"><span>Rider</span><span>Score</span><span>Elim.</span><span>Crashes</span><span>Ratio</span><span>Streak</span></div>
        {r.placings.map((p, i) => <div key={p.id} role="row" className={`rw ${p.id === room.you ? "me" : ""} ${p.left ? "out" : ""} ${i === 0 && win ? "one" : ""}`} style={css({ "--k": side || R.sides ? teamColors[p.team] : hexOf(p.id) ?? tone(p.look.trail), "--i": i })}>
          <span><em>{p.place}</em><i />{p.bot ? p.name : <button className="who" disabled={room.kind === "practice"} onClick={() => game.look({ seat: p.id })}>{p.name}</button>}{p.bot ? <small className="ai">AI</small> : p.left ? <small>left</small> : friend(p) ? <AddSeat p={p} /> : null}{!R.timed && !R.sides && <Pips n={p.rounds} of={Math.floor(room.opts.rounds / 2) + 1} />}</span><b>{p.score.toLocaleString("en-US")}</b><span className={p.kills && p.kills === top("kills") ? "top" : ""}>{p.kills}</span><span>{p.deaths}</span><span>{kd(p.kills, p.deaths)}</span><span className={p.bestStreak > 1 && p.bestStreak === top("bestStreak") ? "top" : ""}>{p.bestStreak}</span></div>)}
      </div>
      {badges.length > 0 && <ul className="badges">{badges.sort((x, y) => AWARDS[y[0]].big - AWARDS[x[0]].big).map(([id, n]) => <li key={id} title={AWARDS[id].line}><Emblem id={id} />{AWARDS[id].name}{n > 1 && <b>{n}</b>}</li>)}</ul>}
      <Earnings />
      {e && <div className="xp"><div className="lvl"><b>Level {e.after}{e.after > e.before ? ", up from " + e.before : ""}</b><em>+<Count v={e.total} /> XP</em><span className="bar"><i style={{ width: `${((e.xp - a) / (b - a)) * 100}%` }} /></span></div><ul>{e.parts.map((p) => <li key={p.label}>{p.label}<b>+{p.xp}</b></li>)}{e.rating && <li className="lp">Rating<b>{e.rating.rated < 5 ? `${5 - e.rating.rated} to go` : <>{e.rating.after} ({e.rating.after >= e.rating.before ? "+" : ""}{e.rating.after - e.rating.before})</>}</b></li>}{e.points !== null && <li className="lp">Leaderboard points<b>{e.points}</b></li>}{e.bests.map((x) => <li key={x} className="lp">{x} so far</li>)}</ul></div>}
      {game.isLocal && s.conn === "on" && <p className="note">Practice doesn't earn XP while you're online.</p>}
      <div className="row acts"><button className="go" ref={focusOnce} onClick={() => game.rematch(!mine?.ready)}>{game.isLocal || !mine?.ready ? "Play again" : "Waiting for the others"}</button>{canMode && <button className="soft" aria-expanded={pick} onClick={() => { sound.tap(); setPick(!pick); }}>Change mode</button>}{(room.kind !== "private" || host) && <button className="soft" onClick={() => game.toLobby()}>{room.kind === "private" ? "Return to lobby" : room.kind === "practice" ? "Practice setup" : "Return to lobby"}</button>}<button className="soft" onClick={() => game.quit()}>Leave</button></div>
      {pick && <div className="modes sm">{modes.filter((m) => m.open || room.kind !== "public").map((m) => <button key={m.id} aria-pressed={m.id === room.opts.mode} onClick={() => { setPick(false); game.switchMode(m.id); }}><b>{m.name}</b><span>{m.line}</span></button>)}</div>}
      {!game.isLocal && <p className="note">{room.kind === "public" ? `Next match in ${secs}` : `Back to the room in ${secs}`}{room.kind === "private" && room.opts.mode !== r.mode ? `. Next up: ${rulesOf(room.opts.mode).name}` : ""}{humans.length > 1 ? `. ${humans.filter((x) => x.ready).length} of ${humans.length} ready.` : "."}</p>}
    </div></div></>
  );
}
/** Counts up once, when the results slide in. */
function Count({ v }: { v: number }) { const [n, set] = useState(0); useEffect(() => { const t = setTimeout(() => set(v), 2300); return () => clearTimeout(t); }, [v]); return <Num v={n} />; }
/** Asks someone from this match, unless you already know each other. */
function AddSeat({ p }: { p: Placing }) { const { friends, sent } = useGame(), [done, set] = useState(false), known = friends.some((f) => f.name === p.name); return <span onClick={() => set(true)}><BondButton seat={p.id} name={p.name} bond={known ? "friend" : done || sent.some((f) => f.name === p.name) ? "sent" : "none"} /></span>; }
/** What this match opened: achievements first, then looks. */
function Earnings() {
  const e = useGame().earned; if (!e || !(e.feats.length + e.unlocks.length)) return null;
  return <ul className="won">{e.feats.map((id, i) => <li key={id} className={`b${FEATS[id].big}`} style={css({ "--i": i })}><FeatEmblem id={id} /><div><small>Achievement</small><b>{FEATS[id].name}</b><span>{FEATS[id].line}</span></div></li>)}{e.unlocks.map((u, i) => { const x = parts[u.part][u.i]; return <li key={u.part + u.i} style={css({ "--i": i + e.feats.length })}><i className="chipc" style={{ background: x.hex }} /><div><small>New in the garage</small><b>{x.name}</b><span>{u.part === "color" ? "Color" : partNames[u.part]}</span></div></li>; })}</ul>;
}

function drawMap(c: HTMLCanvasElement) {
  const w = game.world!, g = c.getContext("2d")!, R = w.arena.half, k = 170 / R, X = (x: number) => 180 - x * k, Z = (z: number) => 180 - z * k; g.clearRect(0, 0, 360, 360);
  const ring = (h: number) => { const q = h * (w.arena.cut - 1); g.beginPath(); for (const [i, [x, z]] of [[h, q], [q, h], [-q, h], [-h, q], [-h, -q], [-q, -h], [q, -h], [h, -q]].entries()) i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z)); g.closePath(); };
  ring(R); g.fillStyle = "rgba(8,11,15,.55)"; g.fill(); ring(w.half); g.strokeStyle = w.half < R ? "#ff5a36" : "rgba(225,235,245,.4)"; g.lineWidth = 2.5; g.stroke();
  g.fillStyle = "rgba(225,235,245,.28)"; for (const b of w.arena.blocks) g.fillRect(X(b.x + b.w / 2), Z(b.z + b.d / 2), b.w * k, b.d * k);
  g.lineWidth = 2.6; g.lineJoin = "round";
  for (const { trail: t, r, fell } of w.glass) { if (fell !== null) continue; const live = r.alive && t === r.trail; g.globalAlpha = live ? 0.9 : 0.5; g.strokeStyle = hexOf(r.id); g.beginPath(); let on = false; for (const l of [t.pts, live ? r.tail : []]) for (const p of l) { const open = p[3] < t.gone || t.cuts.some(([lo, hi]) => p[3] > lo && p[3] < hi); if (on && !open) g.lineTo(X(p[0]), Z(p[1])); else g.moveTo(X(p[0]), Z(p[1])); on = !open; } g.stroke(); } g.globalAlpha = 1;
  for (const r of w.living) { const me = r === w.me; g.fillStyle = me ? "#fff" : hexOf(r.id); g.save(); g.translate(X(r.x), Z(r.z)); g.rotate(-r.yaw); g.beginPath(); const s = me ? 11 : 8; g.moveTo(0, -s); g.lineTo(s * 0.7, s * 0.7); g.lineTo(-s * 0.7, s * 0.7); g.fill(); if (w.n < r.safe) { g.beginPath(); g.arc(0, 0, s + 6, 0, 7); g.lineWidth = 2; g.strokeStyle = "rgba(255,255,255,.7)"; g.stroke(); g.lineWidth = 2.6; } g.restore(); }
}
