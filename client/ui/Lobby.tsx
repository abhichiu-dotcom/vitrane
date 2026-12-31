/** Waiting for a match: everyone on their own bike in the hall, and the room's settings beside them. */
import { useEffect, useState } from "react";
import { rulesOf, teamColors, teamNames } from "../../shared/modes.ts";
import type { Seat } from "../../shared/protocol.ts";
import { game, useGame } from "../game/game.ts";
import { sound } from "../audio/sound.ts";
import { OptionsForm } from "./Menu.tsx";
import { Guest, Seg, clock, css, hexOf } from "./parts.tsx";

export function Lobby() {
  const { room, friends, crowd } = useGame(), [now, tick] = useState(performance.now()), [copied, setCopied] = useState(""), [tab, setTab] = useState<"riders" | "match">("riders"), [sent, setSent] = useState<string[]>([]);
  useEffect(() => { const t = setInterval(() => tick(performance.now()), 200); return () => clearInterval(t); }, []);
  if (!room) return null;
  const me = room.seats.find((x) => x.id === room.you), pub = room.kind === "public", R = rulesOf(room.opts.mode), link = `${location.origin}${location.pathname}?room=${room.code}`, people = room.seats.filter((x) => !x.bot), sides = R.sides > 0 && !pub, wait = room.startsAt ? Math.max(0, Math.ceil((room.startsAt - now) / 1000)) : null, waited = (now - room.since) / 1000, alone = room.people && people.length < 2;
  const ready = () => { sound.tap(); game.send({ t: "ready", v: !me?.ready }); }, copy = (what: string, text: string) => { sound.tap(); navigator.clipboard?.writeText(text).then(() => { setCopied(what); setTimeout(() => setCopied(""), 1800); }, () => game.say(text)); };
  const seat = (x: Seat) => <li key={x.id} className={x.away ? "away" : ""}><i className="dot" style={{ background: sides ? teamColors[x.team] : hexOf(x.look.trail) }} /><button className="who" onClick={() => game.look({ seat: x.id })}><b>{x.name}</b>{x.guest && <Guest />}</button><span>Level {x.level}</span>{me?.host && !pub && x.id !== me.id && <button className="add" onClick={() => { sound.tap(); game.send({ t: "kick", seat: x.id }); }} aria-label={`Remove ${x.name} from the room`}>Remove</button>}<em>{x.away ? "Reconnecting" : x.host && !pub ? "Host" : x.ready ? "Ready" : x.id === room.you ? "You" : ""}</em></li>;
  const around = friends.filter((f) => f.doing !== "off" && !people.some((p) => p.name === f.name));
  return <>
    <main className="page lobby">
      <div className="top"><button className="back" onClick={() => { sound.tap(); game.quit(); game.go("play"); }}>{pub ? "Stop looking" : "Leave room"}</button><h2>{pub ? R.name : "Private room"}</h2></div>
      <div className="body">
        {pub ? <div className="wait" role="status">{wait !== null ? <><b>{wait}</b><span>{people.length > 1 ? `${people.length} riders found` : "Starting"}</span></> : <><b>{clock(waited)}</b><span>{alone ? "Waiting for a second rider" : "Looking for riders"}</span></>}</div>
          : <div className="code"><span>Room code</span><b>{room.code}</b><div className="row"><button className="soft" onClick={() => copy("code", room.code)}>{copied === "code" ? "Copied" : "Copy code"}</button><button className="soft" onClick={() => ("share" in navigator && matchMedia("(pointer: coarse)").matches ? void navigator.share({ title: "Vitrane", text: `Ride with me. Room ${room.code}`, url: link }).catch(() => {}) : copy("link", link))}>{copied === "link" ? "Copied" : "Copy invite link"}</button></div></div>}
        {!pub && <Seg label="Room" quiet value={tab} options={[["riders", "Riders"], ["match", "Match settings"]]} onChange={setTab} />}
        {tab === "riders" || pub ? <>
          {sides ? <div className="sides">{[0, 1].map((t) => <div key={t} style={{ borderColor: teamColors[t] }}><h3>{teamNames[t]}</h3><ul className="seats">{people.filter((x) => x.team === t).map(seat)}</ul>{me?.team !== t && <button className="soft" onClick={() => { sound.tap(); game.send({ t: "team", team: t }); }}>Switch to {teamNames[t]}</button>}</div>)}</div> : <ul className="seats">{people.map(seat)}</ul>}
          {!pub && around.length > 0 && <div><h3>Friends around</h3><ul className="seats">{around.map((f) => <li key={f.code}><i className="dot" style={{ background: hexOf(f.color) }} /><b>{f.name}</b><span>{f.doing === "match" ? "In a match" : f.doing === "lobby" ? "In a lobby" : "In the menus"}</span><button className="soft tiny" disabled={sent.includes(f.code)} onClick={() => { game.invite(f.code); setSent([...sent, f.code]); setTimeout(() => setSent((s) => s.filter((c) => c !== f.code)), 6000); }}>{sent.includes(f.code) ? "Invited" : "Invite"}</button></li>)}</ul></div>}
          <p className="note">{pub ? (room.people ? "Real riders only. The match starts as soon as a second person joins." : "Computer riders take the empty seats, marked AI. If everyone is ready, it starts at once.") : me?.host ? "Send the code or the link to your friends, or invite them from the list. Start when you like." : "The host starts the match."}</p>
          {alone && waited > 20 && <button className="soft" onClick={() => game.quick(room.opts.mode)}>Ride with computer riders instead</button>}
        </> : <OptionsForm o={room.opts} disabled={!me?.host} set={(opts) => game.send({ t: "opts", opts })} />}
      </div>
      {(!pub || people.length > 1) && <div className="act">{!pub && me?.host ? <button className="go" onClick={() => { sound.pick(); game.send({ t: "start" }); }}>Start match</button> : <button className="go" onClick={ready}>{me?.ready ? "Not ready" : "Ready"}</button>}</div>}
      {pub && <p className="conn" aria-hidden="true">{crowd.online} online</p>}
    </main>
    <Names />
  </>;
}
/** Each name floats over its bike. */
function Names() {
  const { room } = useGame(); useEffect(() => { game.hud = () => { const box = document.getElementById("spots"); if (!box || !game.view) return; for (const s of game.view.spots()) { const el = box.querySelector<HTMLElement>(`[data-id="${s.id}"]`); if (el) { el.style.transform = `translate(${s.x * innerWidth}px, ${s.y * innerHeight}px) translate(-50%, -100%)`; el.style.opacity = s.on ? "1" : "0"; } } }; return () => { game.hud = null; }; }, []);
  return <div id="spots" className="spots" aria-hidden="true">{room?.seats.filter((x) => !x.bot).map((x) => <span key={x.id} data-id={x.id} style={css({ "--k": rulesOf(room.opts.mode).sides && room.kind === "private" ? teamColors[x.team] : hexOf(x.look.trail), opacity: 0 })}><b>{x.name}</b>{x.ready && <em>Ready</em>}</span>)}</div>;
}
