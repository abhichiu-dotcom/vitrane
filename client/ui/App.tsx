import { useEffect, useState, type CSSProperties } from "react";
import { rulesOf } from "../../shared/modes.ts";
import { game, useGame } from "../game/game.ts";
import { sound } from "../audio/sound.ts";
import { Fatal } from "./Catch.tsx";
import { Boards } from "./Boards.tsx";
import { Garage } from "./Garage.tsx";
import { Hud } from "./Hud.tsx";
import { Lobby } from "./Lobby.tsx";
import { Chip, Help, Home, Play } from "./Menu.tsx";
import { Account, CardOver, Friends, Profile, Recovery } from "./Profile.tsx";
import { SettingsForm } from "./Settings.tsx";
import { Page, hexOf } from "./parts.tsx";

const screens = { title: () => null, home: Home, play: Play, garage: Garage, boards: Boards, profile: Profile, friends: Friends, account: Account, settings: () => <Page title="Settings"><SettingsForm /></Page>, help: Help, room: Lobby };
export function App() {
  const s = useGame(), Screen = screens[s.screen];
  useEffect(() => { // a quiet tick when the pointer reaches something you can press
    let last: Element | null = null; const f = (e: PointerEvent) => { const b = e.pointerType === "mouse" && e.target instanceof Element ? e.target.closest("button:not(:disabled)") : null; if (b && b !== last && !b.closest(".touch")) sound.over(); last = b; }; addEventListener("pointerover", f); return () => removeEventListener("pointerover", f);
  }, []);
  if (s.broken) return s.broken === "files" ? <Fatal title="The game couldn't load" text="Some of its files didn't arrive, even after a few tries. Check your connection, then try again." /> : <Fatal title="The 3D graphics stopped" text="Your graphics card let go of the game. That can happen after a driver update or with many 3D pages open. Reloading brings it back, and a match keeps your seat for 25 seconds." />;
  if (s.loading !== null) return null; // the front page shows how far it is
  return (
    <div className="ui" style={{ "--c": hexOf(s.profile.look.trail) } as CSSProperties}>
      {s.playing ? <Hud /> : <div className={`menu at-${s.screen}`} key={s.screen}><Screen /></div>}
      {!s.playing && s.screen !== "room" && s.screen !== "title" && s.screen !== "profile" && s.screen !== "account" && <Chip />}
      <CardOver /><Recovery />
      {s.conn === "moved" && !s.playing && <div className="veil"><p className="big">Vitrane is open in another tab</p><p>You can only ride in one tab at a time.</p><button className="go" autoFocus onClick={() => game.connect()}>Play here instead</button></div>}
      {s.playing && s.conn === "down" && !game.isLocal && <Back what="Your bike rides on by itself. Your seat is held for 25 seconds." />}
      {!s.playing && s.room && s.conn === "down" && !game.isLocal && <Back what="Your place in the lobby is held for 25 seconds." />}
      {s.invite && (!s.playing || s.results || game.isLocal) && <div className="invite" role="alertdialog" aria-label="Invitation" key={s.invite.key}><p><b>{s.invite.from.name}</b> invites you to {rulesOf(s.invite.mode).name}</p><div className="row"><button className="go tiny" onClick={() => game.answer(true)}>Join</button><button className="soft tiny" onClick={() => game.answer(false)}>Not now</button></div><i /></div>}
      {s.notice && <div className="toast" role="status">{s.notice}</div>}
    </div>
  );
}
/** The connection is gone. Counts down the time the server keeps your seat. */
function Back({ what }: { what: string }) { const [left, set] = useState(25); useEffect(() => { const t = setInterval(() => set((n) => Math.max(0, n - 1)), 1000); return () => clearInterval(t); }, []); return <div className="veil" role="alert"><p className="big">Reconnecting</p><p>{left ? what : "This is taking longer than your seat can wait, but it keeps trying."}</p><p className="count">{left || ""}</p><button className="soft" onClick={() => game.quit(false)}>Back to the menu</button></div>; }
