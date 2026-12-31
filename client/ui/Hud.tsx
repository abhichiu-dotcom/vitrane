import { useEffect, useRef, useState, type CSSProperties } from "react";
import { SHRINK } from "../../shared/config.ts";
import { colors, ordinal, teamColors, teamNames, xpFor } from "../../shared/progress.ts";
import { game, useGame } from "../game/game.ts";
import { keyName } from "../game/settings.ts";
import { sound } from "../audio/sound.ts";
import { SettingsForm, clock } from "./App.tsx";

const touch = matchMedia("(pointer: coarse)").matches;

export function Hud() {
  const s = useGame(), k = s.settings.keys, w = game.world;
  const heat = useRef<HTMLDivElement>(null), speed = useRef<HTMLElement>(null), time = useRef<HTMLElement>(null), left = useRef<HTMLElement>(null), big = useRef<HTMLDivElement>(null), map = useRef<HTMLCanvasElement>(null), names = useRef<HTMLDivElement>(null), info = useRef<HTMLDivElement>(null), warn = useRef<HTMLDivElement>(null), list = useRef<HTMLUListElement>(null);
  const [first] = useState(() => s.profile.matches < 3);

  useEffect(() => {
    let n = 0, wide = "", lastCount = -1, goAt = 0;
    game.hud = () => {
      const w = game.world, v = game.view; if (!w || !v) return; n++;
      const me = w.me, show = me?.alive ? me : w.get(v.followId);
      if (heat.current && show) { const h = heat.current; h.style.setProperty("--h", String(show.heat / 100)); h.classList.toggle("ready", show.heat >= 55); h.classList.toggle("draft", show.drafting > 0.15); h.classList.toggle("boost", show.boost); }
      if (speed.current && show) speed.current.textContent = String(Math.round((show.alive && w.started ? show.speed : 0) * 5));
      const t = Math.max(0, w.time); if (time.current && wide !== clock(t)) time.current.textContent = wide = clock(t);
      if (left.current) left.current.textContent = String(w.living.length);
      if (big.current) {
        const c = w.started ? 0 : Math.ceil(w.count - 0.2);
        if (c !== lastCount) { big.current.textContent = c > 0 && c <= 3 ? String(c) : c === 0 && w.started && w.time < 3 ? "Ride" : ""; big.current.classList.remove("pop"); void big.current.offsetWidth; big.current.classList.add("pop"); if (c === 0 && w.started) goAt = w.now; if (w.started || c > 0) lastCount = c; }
        if (goAt && w.now - goAt > 0.9) { big.current.textContent = ""; goAt = 0; }
      }
      if (warn.current) { const closing = w.half < w.arena.half - 0.1, soon = SHRINK.start - w.time; warn.current.textContent = closing ? (w.half > SHRINK.min + 0.1 ? "The arena is closing in" : "") : soon < 6 && soon > 0 && w.started ? `The edge moves in ${Math.ceil(soon)}` : ""; }
      if (names.current) for (const r of w.racers) {
        const el = names.current.children[r.slot] as HTMLElement | undefined; if (!el) continue; const p = r.alive && r !== show && game.state.settings.names && w.started && !v.ended ? v.label(r) : null;
        if (!p || p.d > 130) el.style.opacity = "0"; else { el.style.opacity = String(Math.min(1, 1.4 - p.d / 110)); el.style.transform = `translate(${p.x * innerWidth}px, ${p.y * innerHeight}px) translate(-50%, -100%)`; }
      }
      if (n % 12 === 0) {
        if (list.current) for (const r of w.racers) { const el = list.current.children[r.slot] as HTMLElement | undefined; if (el) { el.classList.toggle("out", !r.alive); el.lastElementChild!.textContent = r.kills ? String(r.kills) : ""; } }
        if (info.current) info.current.textContent = game.state.settings.fps ? `${Math.round(game.fps)} fps${game.isLocal ? "" : `, ${game.state.ping} ms`}, ${game.graphics}` : "";
      }
      if (n % 3 === 0 && map.current && game.state.settings.map) drawMap(map.current);
    };
    return () => { game.hud = null; };
  }, []);

  if (!w) return null;
  const spectating = !w.me && !s.results, watched = s.watching !== null ? s.room?.seats.find((x) => x.id === s.watching)?.name : null, a = game.view!.actors;
  return (
    <div className={`hud ${s.results ? "done" : ""}`}>
      <div className="clock"><b ref={time}>0:00</b><span><b ref={left}>{w.racers.length}</b> riding</span></div>
      <div className="warn" ref={warn} role="status" />
      <ul className="riders" ref={list}>{w.racers.map((r) => <li key={r.id} className={r === w.me ? "me" : ""}><i style={{ background: a.get(r.id)?.hex }} /><span>{a.get(r.id)?.name}</span><b /></li>)}</ul>
      <ul className="feed">{s.feed.map((f) => <li key={f.key} className={f.text?.you || f.other?.you ? "mine" : ""}><b style={{ color: f.text?.hex }}>{f.text?.you ? "You" : f.text?.name}</b> {f.verb}{f.other && <> <b style={{ color: f.other.hex }}>{f.other.you ? "you" : f.other.name}</b></>}</li>)}</ul>
      <div className="names" ref={names} aria-hidden="true">{w.racers.map((r) => <span key={r.id} style={{ color: a.get(r.id)?.hex }}>{a.get(r.id)?.name}</span>)}</div>
      <div className="big" ref={big} aria-live="assertive" />
      {s.call && !s.results && <div className="call" key={s.call.key} style={{ "--k": s.call.hex } as CSSProperties} role="status"><b>{s.call.big}</b><span>{s.call.small}</span></div>}
      <div className="dash">
        <div className="speed"><b ref={speed}>0</b><span>km/h</span></div>
        <div className="furnace" ref={heat}><span className="tube">{Array.from({ length: 20 }, (_, i) => <i key={i} style={{ "--n": i / 20 } as CSSProperties} />)}</span><small className="l">Heat</small><small className="r">Break</small></div>
      </div>
      {s.settings.map && <canvas className="map" ref={map} width={360} height={360} aria-hidden="true" />}
      <div className="info" ref={info} />
      {spectating && <p className="spec">You ride in the next match.</p>}
      {watched && !s.results && <p className="spec">Watching {watched}. <kbd>{keyName(k.left[0])}</kbd> <kbd>{keyName(k.right[0])}</kbd> to switch.</p>}
      {first && !touch && !s.results && w.me?.alive && <Hints />}
      {touch && !s.results && <Touch />}
      {!s.paused && !s.results && <button className="esc" onClick={() => game.pause(true)}>{touch ? "Menu" : "Menu (Esc)"}</button>}
      {s.paused && !s.results && <Pause />}
      {s.results && <Results />}
    </div>
  );
}

function Hints() {
  const { settings: { keys: k } } = useGame(), [i, set] = useState(0), key = (c: string[]) => <kbd>{keyName(c.find(Boolean) ?? "")}</kbd>;
  useEffect(() => { const t = setInterval(() => game.world?.started && set((x) => x + 1), 5200); return () => clearInterval(t); }, []);
  const list = [<>Hold {key(k.left)} or {key(k.right)} to lean into a turn. Don't touch the glass.</>, <>{key(k.slow)} slows you down for a tighter turn.</>, <>Skim close to a wall to speed up and fill your heat.</>, <>Hold {key(k.boost)} to spend heat and boost.</>, <>When heat passes the mark, {key(k.break)} breaks through a wall.</>];
  if (!game.world?.started) return null;
  return i >= 0 && i < list.length ? <p className="hint" key={i}>{list[i]}</p> : null;
}

function Touch() {
  const p = (a: "left" | "right" | "boost" | "break", label: string) => <button className={`t-${a}`} aria-label={label} onPointerDown={(e) => { e.preventDefault(); game.act(a, true); }} onPointerUp={() => game.act(a, false)} onPointerCancel={() => game.act(a, false)} onContextMenu={(e) => e.preventDefault()}>{a === "boost" ? "Boost" : a === "break" ? "Break" : ""}</button>;
  return <div className="touch">{p("left", "Steer left")}{p("right", "Steer right")}{p("boost", "Boost")}{p("break", "Break through glass")}</div>;
}

function Pause() {
  const [set, open] = useState(false);
  return (
    <div className="veil"><div className={set ? "card tall" : "card"}>
      <h2>{set ? "Settings" : game.isLocal ? "Paused" : "Menu"}</h2>
      {set ? <SettingsForm /> : !game.isLocal && <p>The match keeps going while this is open.</p>}
      <div className="col"><button className="go" onClick={() => game.pause(false)}>Keep riding</button><button className="soft" onClick={() => { sound.tap(); open(!set); }}>{set ? "Close settings" : "Settings"}</button><button className="soft" onClick={() => game.quit()}>Leave match</button></div>
    </div></div>
  );
}

function Results() {
  const s = useGame(), r = s.results!, room = s.room!, me = r.placings.find((p) => p.id === room.you), teams = room.opts.mode === "teams", [now, tick] = useState(performance.now()), e = s.earned;
  useEffect(() => { const t = setInterval(() => tick(performance.now()), 250); return () => clearInterval(t); }, []);
  const win = r.placings.find((p) => p.won), title = !win ? "Nobody left standing" : teams ? `${teamNames[r.winner]} wins` : me?.won ? "Last one riding" : `${win.name} wins`;
  const mine = room.seats.find((x) => x.id === room.you), humans = room.seats.filter((x) => !x.bot && !x.away), a = e ? xpFor(e.after) : 0, b = e ? xpFor(e.after + 1) : 1, secs = Math.max(0, Math.ceil((r.until - now) / 1000));
  return (
    <><div className="crown" style={{ "--k": win ? game.view?.actors.get(win.id)?.hex ?? "#fff" : "#fff" } as CSSProperties} aria-hidden="true"><b>{title}</b></div>
    <div className="results">
      <div className="sheet">
        <h2>{title}</h2>
        {me && <p className="sub">{me.won ? (me.kills ? `You shattered ${me.kills} and rode for ${clock(me.time)}.` : `You outlasted everyone for ${clock(me.time)}.`) : `You came ${ordinal(me.place)} after ${clock(me.time)}${me.kills ? ` and shattered ${me.kills}` : ""}.`}</p>}
        <table><thead><tr><th>Place</th><th>Rider</th><th>Shattered</th><th>Rode for</th></tr></thead><tbody>{r.placings.map((p) => <tr key={p.id} className={p.id === room.you ? "me" : ""}><td>{p.place}</td><td><i className="dot" style={{ background: game.view?.actors.get(p.id)?.hex ?? (teams ? teamColors[p.team] : colors[p.look.color].hex) }} />{p.name}{p.bot ? <small> computer</small> : null}</td><td>{p.kills}</td><td>{clock(p.time)}</td></tr>)}</tbody></table>
        {e && <div className="xp"><div className="lvl"><b>Level {e.after}{e.after > e.before ? ", up from " + e.before : ""}</b><span className="bar"><i style={{ width: `${((e.xp - a) / (b - a)) * 100}%` }} /></span></div><ul>{e.parts.map((p) => <li key={p.label}>{p.label}<b>+{p.xp}</b></li>)}</ul></div>}
        {game.isLocal && s.conn === "on" && <p className="note">Practice doesn't earn XP while you're online.</p>}
        <div className="row"><button className="go" autoFocus onClick={() => game.rematch(!mine?.ready)}>{game.isLocal ? "Ride again" : mine?.ready ? "Waiting for the others" : room.kind === "public" ? "Next match" : "Rematch"}</button><button className="soft" onClick={() => game.quit()}>Leave</button>
          {!game.isLocal && <span className="note">{room.kind === "public" ? `Next match in ${secs}` : `Back to the room in ${secs}`}{humans.length > 1 ? `. ${humans.filter((x) => x.ready).length} of ${humans.length} ready.` : ""}</span>}</div>
      </div>
    </div></>
  );
}

function drawMap(c: HTMLCanvasElement) {
  const w = game.world!, g = c.getContext("2d")!, R = w.arena.half, k = 170 / R, X = (x: number) => 180 - x * k, Z = (z: number) => 180 - z * k, a = game.view!.actors; g.clearRect(0, 0, 360, 360);
  const ring = (h: number) => { const q = h * (w.arena.cut - 1); g.beginPath(); for (const [i, [x, z]] of [[h, q], [q, h], [-q, h], [-h, q], [-h, -q], [-q, -h], [q, -h], [h, -q]].entries()) i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z)); g.closePath(); };
  ring(R); g.fillStyle = "rgba(8,11,15,.55)"; g.fill(); ring(w.half); g.strokeStyle = w.half < R ? "#ff5a36" : "rgba(225,235,245,.4)"; g.lineWidth = 2.5; g.stroke();
  g.fillStyle = "rgba(225,235,245,.28)"; for (const b of w.arena.blocks) g.fillRect(X(b.x + b.w / 2), Z(b.z + b.d / 2), b.w * k, b.d * k);
  g.lineWidth = 2.6; g.lineJoin = "round"; g.globalAlpha = 0.85;
  for (const r of w.living) { g.strokeStyle = a.get(r.id)?.hex ?? "#fff"; g.beginPath(); let on = false; for (const l of [r.trail.pts, r.tail]) for (const p of l) { const open = r.trail.cuts.some(([lo, hi]) => p[3] > lo && p[3] < hi); if (on && !open) g.lineTo(X(p[0]), Z(p[1])); else g.moveTo(X(p[0]), Z(p[1])); on = !open; } g.stroke(); } g.globalAlpha = 1;
  for (const r of w.living) { const me = r === w.me; g.fillStyle = me ? "#fff" : a.get(r.id)?.hex ?? "#fff"; g.save(); g.translate(X(r.x), Z(r.z)); g.rotate(-r.yaw); g.beginPath(); const s = me ? 11 : 8; g.moveTo(0, -s); g.lineTo(s * 0.7, s * 0.7); g.lineTo(-s * 0.7, s * 0.7); g.fill(); g.restore(); }
}
