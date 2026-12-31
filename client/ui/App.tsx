import { useEffect, type CSSProperties } from "react";
import { rulesOf } from "../../shared/modes.ts";
import { game, useGame } from "../game/game.ts";
import { sound } from "../audio/sound.ts";
import { Boards } from "./Boards.tsx";
import { Garage } from "./Garage.tsx";
import { Hud } from "./Hud.tsx";
import { Lobby } from "./Lobby.tsx";
import { Chip, Help, Home, Play, Title } from "./Menu.tsx";
import { Account, CardOver, Friends, Profile, Recovery } from "./Profile.tsx";
import { SettingsForm } from "./Settings.tsx";
import { Mark, Page, hexOf } from "./parts.tsx";

const screens = { title: Title, home: Home, play: Play, garage: Garage, boards: Boards, profile: Profile, friends: Friends, account: Account, settings: () => <Page title="Settings"><SettingsForm /></Page>, help: Help, room: Lobby };
export function App() {
  const s = useGame(), Screen = screens[s.screen];
  useEffect(() => { // a quiet tick when the pointer reaches something you can press
    let last: Element | null = null; const f = (e: PointerEvent) => { const b = e.pointerType === "mouse" && e.target instanceof Element ? e.target.closest("button:not(:disabled)") : null; if (b && b !== last && !b.closest(".touch")) sound.over(); last = b; }; addEventListener("pointerover", f); return () => removeEventListener("pointerover", f);
  }, []);
  if (s.broken) return <div className="fatal"><h1>The game couldn't load</h1><p>Some of its files didn't arrive. Check your connection and reload the page.</p></div>;
  if (s.loading !== null) return <div className="loading"><Mark /><h1>Vitrane</h1><span className="track"><i style={{ transform: `scaleX(${s.loading})` }} /></span><p>{s.loading < 0.5 ? "Raising the arena" : s.loading < 0.95 ? "Rolling out the bikes" : "Lighting the lamps"}</p></div>;
  return (
    <div className="ui" style={{ "--c": hexOf(s.profile.look.trail) } as CSSProperties}>
      {s.playing ? <Hud /> : <div className={`menu at-${s.screen}`} key={s.screen}><Screen /></div>}
      {!s.playing && s.screen !== "room" && s.screen !== "title" && s.screen !== "profile" && s.screen !== "account" && <Chip />}
      <CardOver /><Recovery />
      {s.conn === "moved" && !s.playing && <div className="veil"><p className="big">Vitrane is open in another tab</p><p>You can only ride in one tab at a time.</p><button className="go" autoFocus onClick={() => game.connect()}>Play here instead</button></div>}
      {s.playing && s.conn === "down" && !game.isLocal && <div className="veil"><p className="big">Reconnecting</p><p>Your seat is held for 25 seconds.</p></div>}
      {!s.playing && s.room && s.conn === "down" && !game.isLocal && <div className="veil"><p className="big">Reconnecting</p><p>Your place in the lobby is held for 25 seconds.</p></div>}
      {s.invite && (!s.playing || s.results || game.isLocal) && <div className="invite" role="alertdialog" aria-label="Invitation" key={s.invite.key}><p><b>{s.invite.from.name}</b> invites you to {rulesOf(s.invite.mode).name}</p><div className="row"><button className="go tiny" onClick={() => game.answer(true)}>Join</button><button className="soft tiny" onClick={() => game.answer(false)}>Not now</button></div><i /></div>}
      {s.notice && <div className="toast" role="status">{s.notice}</div>}
    </div>
  );
}
