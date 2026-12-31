/** Leaderboards. Everything but level comes from public matches the server ran, and the best rider's bike stands beside them. */
import { useEffect, useState } from "react";
import { COUNTED, RATING, type Look } from "../../shared/progress.ts";
import { api, game, noServer, useGame } from "../game/game.ts";
import { read } from "../game/settings.ts";
import { Page, Seg, css, hexOf, n } from "./parts.tsx";

type Top = { name: string; level: number; value: number; look: Look; code: string };
type Data = { rows: Top[]; you: (Top & { rank: number }) | null };
type By = "points" | "rating" | "wins" | "shatters" | "bestScore" | "winRate" | "xp"; type Span = "day" | "week" | "all";
const kinds: [By, string][] = [["points", "Points"], ["rating", "Rating"], ["wins", "Wins"], ["shatters", "Eliminations"], ["bestScore", "High score"], ["winRate", "Win rate"], ["xp", "Level"]];
const enough = { day: 3, week: 5, all: 10 };

export function Boards() {
  const { conn, myCode, friends } = useGame(), [by, setBy] = useState<By>("points"), [span, setSpan] = useState<Span>("week"), [who, setWho] = useState<"world" | "friends">("world"), [data, setData] = useState<Data | null | "bad">(null), spans = by !== "rating" && by !== "xp";
  useEffect(() => {
    if (noServer) return; let on = true; setData(null); const q = `?by=${by}&span=${spans ? span : "all"}&me=${myCode}`;
    (who === "friends" ? fetch(api("/friends" + q), { headers: { "x-token": read<string>("token") ?? "" } }) : fetch(api("/leaderboard" + q))).then((r) => { if (!r.ok) throw 0; return r.json(); }).then((d: Data) => { if (!on) return; setData(d); if (d.rows[0]) game.view?.showOff(d.rows[0].look); }, () => on && setData("bad")); return () => { on = false; };
  }, [by, span, who, conn, myCode, friends.length]);
  const show = (r: Top) => (by === "xp" ? `${n(r.value)} XP` : by === "winRate" ? `${r.value}%` : n(r.value)), now = new Date(), end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + (span === "week" ? 7 - ((now.getUTCDay() + 6) % 7) : 1)), h = Math.ceil((end - now.getTime()) / 3.6e6), left = h > 48 ? `${Math.floor(h / 24)} days` : `${h} ${h === 1 ? "hour" : "hours"}`;
  const about = { points: `Your best ${COUNTED[span]} public matches ${span === "day" ? "today" : span === "week" ? "this week" : "ever"}, added up. A bad match never costs you anything.`, rating: `Skill, not time spent. It only moves in public matches against real people, and counts after ${RATING.settle} of them.`, wins: "Public matches won.", shatters: "Riders eliminated in public matches.", bestScore: "The best score in a single public match.", winRate: `Share of public matches won, after at least ${enough[span]}.`, xp: "Everything earned by riding, private matches included." }[by];
  const line = (r: Top, rank: number, key: string | number) => <li key={key} className={`${r.code && r.code === myCode ? "you" : ""} ${rank <= 3 ? "top" + rank : ""}`} style={css({ "--k": hexOf(r.look.trail) })}><i>{rank}</i><button className="who" disabled={!r.code || conn !== "on"} onClick={() => game.look({ code: r.code })}><b>{r.name}</b></button><span>Level {r.level}</span><em>{show(r)}</em></li>;
  return (
    <Page title="Leaderboards">
      {noServer ? <p className="note">Leaderboards live on the game server, and this copy doesn't have one.</p> : <>
        <div className="dense"><Seg label="Ranked by" quiet value={by} options={kinds} onChange={setBy} /></div>
        <div className="pair">{spans && <Seg label="Time" quiet value={span} options={[["day", "Today"], ["week", "This week"], ["all", "All time"]]} onChange={setSpan} />}<Seg label="Who" quiet value={who} options={[["world", "Everyone"], ["friends", "Friends"]]} onChange={setWho} /></div>
        <p className="note">{about}{spans && span !== "all" ? ` Starts over in ${left}.` : ""}</p>
        {data === null ? <p className="note">Loading</p> : data === "bad" ? <p className="note">The game server can't be reached right now.</p> : !data.rows.length ? <p className="note">{who === "friends" ? "Nobody you know is on this board yet." : "Nobody is on this board yet. Finish a public match to be the first."}</p> : <>
          <ol className="board">{data.rows.map((r, i) => line(r, i + 1, i))}</ol>{data.you && data.you.rank > data.rows.length && <ol className="board"><li className="gap" aria-hidden="true" />{line(data.you, data.you.rank, "you")}</ol>}</>}
      </>}
    </Page>
  );
}
