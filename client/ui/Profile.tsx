/** Who you are and who you know: profiles, achievements, friends, and signing in. */
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { RATING, levelOf, owns, partNames, parts, wants, type Item, type Look, type Profile as P } from "../../shared/progress.ts";
import { FEATS, featIds, featOf, featXp } from "../../shared/feats.ts";
import { kd } from "../../shared/score.ts";
import { rulesOf } from "../../shared/modes.ts";
import type { Bond, Friend, Person, PublicProfile } from "../../shared/protocol.ts";
import { game, noServer, useGame } from "../game/game.ts";
import { weak } from "../game/secret.ts";
import { sound } from "../audio/sound.ts";
import { FeatEmblem, Guest, Level, Page, Seg, Sure, css, hexOf, n, span } from "./parts.tsx";

const where = (f: { doing: Friend["doing"]; mode?: Friend["mode"] }) => (f.doing === "match" ? `Riding${f.mode ? ` ${rulesOf(f.mode).name}` : ""}` : f.doing === "lobby" ? "In a lobby" : f.doing === "menu" ? "Online" : "Offline");
/** Ask, accept, or see that it's already settled. */
export function BondButton({ who, bond, seat, name }: { who?: string; seat?: number; bond: Bond; name: string }) {
  const at = seat !== undefined ? { seat } : { code: who }; if (bond === "self") return null; if (bond === "friend") return <span className="said">Friends</span>; if (bond === "sent") return <span className="said">Asked</span>;
  return <button className="add" aria-label={bond === "asked" ? `Accept ${name}'s request` : `Ask ${name} to be friends`} onClick={() => game.friend(bond === "asked" ? "accept" : "ask", at)}>{bond === "asked" ? "Accept" : "Add friend"}</button>;
}

function Record({ p }: { p: P }) {
  const rate = p.matches ? `${Math.round((p.wins / p.matches) * 100)}%` : "–", rows: [string, string][] = [["Matches", n(p.matches)], ["Wins", n(p.wins)], ["Losses", n(p.losses)], ["Win rate", rate], ["Eliminations", n(p.shatters)], ["Crashes", n(p.deaths)], ["Ratio", p.shatters || p.deaths ? kd(p.shatters, p.deaths) : "–"], ["Assists", n(p.assists)], ["Best kill streak", n(p.bestRun)], ["Best score", n(p.bestScore)], ["Most in one match", n(p.bestShatters)], ["Longest life", span(p.bestLife)], ["Wins in a row", `${p.streak} (best ${p.bestStreak})`], ["Time riding", span(p.time)]];
  return <dl className="stats">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}
function Rating({ p }: { p: P }) { const left = RATING.settle - p.rated; return <div className="rating"><b>{left > 0 ? "–" : n(p.rating)}</b><span>Rating</span><small>{left > 0 ? `${left} more ranked ${left > 1 ? "matches" : "match"} to go` : `From ${n(p.rated)} matches against real riders`}</small></div>; }
function Feats({ p }: { p: P }) {
  const got = featIds.filter((f) => p.feats[f]).length;
  return <><p className="note">{got} of {featIds.length} earned</p><ul className="feats">{[...featIds].sort((a, b) => Number(!!p.feats[b]) - Number(!!p.feats[a])).map((id) => { const f = featOf(id), day = p.feats[id], so = !day && f.so ? f.so(p) : null; return <li key={id} className={day ? `got b${f.big}` : ""}><FeatEmblem id={id} off={!day} /><div><b>{f.name}</b><span>{f.line}</span>{so && so[1] > 1 && so[0] > 0 && <span className="bar"><i style={{ width: `${(so[0] / so[1]) * 100}%` }} /></span>}</div><em>{day ? new Date(day + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : so && so[1] > 1 ? `${n(so[0])} of ${n(so[1])}` : `${featXp(id)} XP`}</em></li>; })}</ul></>;
}
/** What the next levels and achievements open. */
function Road({ p }: { p: P }) {
  const all = (["bike", "color", "paint", "glass", "glow", "fx"] as (keyof Look)[]).flatMap((k) => parts[k].map((x) => [k, x] as [keyof Look, Item])), row = ([k, x]: [keyof Look, Item]) => <li key={k + x.name} className={owns(p, x) ? "got" : ""}>{x.hex ? <i style={css({ background: x.hex })} /> : <i />}<b>{x.name}</b><span>{k === "color" ? "Color for body, trail and wheels" : partNames[k]}</span><em>{owns(p, x) ? "Yours" : wants(x)}</em></li>;
  const next = all.filter(([, x]) => !owns(p, x) && x.level).sort((a, b) => a[1].level! - b[1].level!), feats = all.filter(([, x]) => x.feat && !owns(p, x)); return <><h3>By level</h3><ul className="road">{next.length ? next.map(row) : <li>Everything that comes with levels is yours.</li>}</ul>{feats.length > 0 && <><h3>By achievement</h3><ul className="road">{feats.map(row)}</ul></>}</>;
}

export function Profile() {
  const { profile: p, account, myCode, conn, keeps, looking, card } = useGame(), [tab, setTab] = useState<"record" | "feats" | "road">("record");
  if (looking) return <Page title={card && card !== "gone" ? card.name : "Rider"} back={() => game.unlook()}><Card c={card} /></Page>;
  return (
    <Page title={p.name} tail={<p className="sub">{account ? "Rider" : noServer ? "Practice rider" : <><Guest /> <button className="add" onClick={() => game.go("account")}>Create an account to keep this</button></>}{myCode && <>, friend code <b className="fc">{myCode}</b></>}</p>}>
      <div className="heads"><Level p={p} /><Rating p={p} /></div>
      <Seg label="Section" quiet value={tab} options={[["record", "Record"], ["feats", "Achievements"], ["road", "Unlocks"]]} onChange={setTab} />
      {tab === "record" ? <Record p={p} /> : tab === "feats" ? <Feats p={p} /> : <Road p={p} />}
      <p className="note">{noServer || conn === "none" ? "Kept in this browser only." : conn !== "on" ? "You're offline, so this may be out of date." : !keeps ? "This server doesn't have its database yet, so everything here starts over when it restarts." : "Counted by the server. Private matches count here, but never for the leaderboards or your rating."}</p>
      {conn === "on" && <button className="soft" onClick={() => game.go("account")}>{account ? "Account and password" : "Create an account or sign in"}</button>}
    </Page>
  );
}
/** Someone else, as anyone may see them. */
export function Card({ c }: { c: PublicProfile | null | "gone" }) {
  const [tab, setTab] = useState<"record" | "feats">("record"); if (!c) return <p className="note">Loading</p>; if (c === "gone") return <p className="note">This rider can't be found. They may be riding without a saved profile.</p>;
  return <><div className="row"><span className="said">{where(c)}</span>{c.guest && <Guest />}{c.since && <span className="said">Riding since {new Date(c.since + "T12:00:00").toLocaleDateString("en-US", { month: "long", year: "numeric" })}</span>}<BondButton who={c.code} bond={c.bond} name={c.name} /></div><div className="heads"><Level p={c.profile} /><Rating p={c.profile} /></div><Seg label="Section" quiet value={tab} options={[["record", "Record"], ["feats", "Achievements"]]} onChange={setTab} />{tab === "record" ? <Record p={c.profile} /> : <Feats p={c.profile} />}</>;
}
/** The same, over a lobby or the results. */
export function CardOver() { const { card, looking, room } = useGame(); if (!looking || !room) return null; return <div className="veil side" onClick={(e) => e.target === e.currentTarget && game.unlook()}><div className="card tall"><div className="top"><button className="back" onClick={() => game.unlook()}>Close</button><h2>{card && card !== "gone" ? card.name : "Rider"}</h2></div><Card c={card} /></div></div>; }

export function Friends() {
  const { friends, asks, sent, found, conn, myCode, account, room } = useGame(), [q, setQ] = useState(""), on = conn === "on";
  useEffect(() => { if (on) game.send({ t: "friends" }); }, [on]);
  useEffect(() => { if (q.length < 2) { game.set({ found: null }); return; } const t = setTimeout(() => game.send({ t: "find", q }), 260); return () => clearTimeout(t); }, [q, friends.length, asks.length, sent.length]);
  const person = (x: Person, more: ReactNode, line?: ReactNode) => <li key={x.code}><i className="dot" style={{ background: hexOf(x.color) }} /><button className="who" onClick={() => game.look({ code: x.code })}><b>{x.name}</b>{x.guest && <Guest />}</button><span>{line ?? `Level ${x.level}`}</span>{more}</li>;
  const rank = { match: 0, lobby: 1, menu: 2, off: 3 }, sorted = [...friends].sort((a, b) => rank[a.doing] - rank[b.doing] || a.name.localeCompare(b.name));
  if (noServer) return <Page title="Friends"><p className="note">Friends live on the game server, and this copy doesn't have one.</p></Page>;
  return (
    <Page title="Friends">
      <form className="find" onSubmit={(e) => { e.preventDefault(); if (/^[A-Z2-9]{6}$/i.test(q)) { game.friend("ask", { code: q.toUpperCase() }); } }}><label htmlFor="find">Find a rider by username, or enter a friend code</label><div className="row"><input id="find" value={q} maxLength={16} disabled={!on} autoComplete="off" spellCheck={false} placeholder="Username or code" onChange={(e) => setQ(e.target.value.trim())} />{/^[A-Z2-9]{6}$/i.test(q) && <button className="soft tiny">Add by code</button>}</div></form>
      {q.length >= 2 && found && (found.people.length ? <ul className="seats">{found.people.map((x) => person(x, <BondButton who={x.code} bond={x.bond} name={x.name} />))}</ul> : <p className="note">No username starts with “{found.q}”. Guests can't be searched for, but you can add them by friend code.</p>)}
      {asks.length > 0 && <div><h3>Want to be friends</h3><ul className="seats">{asks.map((x) => person(x, <><button className="soft tiny" onClick={() => game.friend("accept", { code: x.code })}>Accept</button><button className="add" onClick={() => game.friend("reject", { code: x.code })}>Decline</button></>))}</ul></div>}
      <div><h3>{friends.length ? `${friends.length} ${friends.length > 1 ? "friends" : "friend"}` : "No friends yet"}</h3>{friends.length ? <ul className="seats">{sorted.map((f) => person(f, <Sure ask={`Remove ${f.name}?`} onYes={() => game.friend("remove", { code: f.code })}>Remove</Sure>, <em className={`do is-${f.doing}`}>{where(f)}</em>))}</ul> : <p className="note">Search for a username above, share your friend code, or add people you've just ridden with from the results.</p>}</div>
      {sent.length > 0 && <div><h3>Waiting for an answer</h3><ul className="seats">{sent.map((x) => person(x, <button className="add" onClick={() => game.friend("remove", { code: x.code })}>Take back</button>))}</ul></div>}
      <p className="note">{on ? <>Your friend code is <b className="fc">{myCode}</b>.{!account && " With an account, people can also find you by username."}</> : "Friends show up again when you're online."}</p>
      {on && friends.some((f) => f.doing !== "off") && !room && <button className="go" onClick={() => game.create()}>Make a room and invite them</button>}
    </Page>
  );
}

/* ---------- accounts ---------- */

const Field = ({ label, id, ...x }: { label: string; id: string } & React.InputHTMLAttributes<HTMLInputElement>) => <label className="field" htmlFor={id}>{label}<input id={id} {...x} className="text" spellCheck={false} /></label>;
export function Account() {
  const { account, reply, conn, keeps, saved, profile } = useGame(), [tab, setTab] = useState<"new" | "in" | "lost">("new"), [name, setName] = useState(""), [pass, setPass] = useState(""), [again, setAgain] = useState(""), [code, setCode] = useState(""), [own, setOwn] = useState(""), busy = !!reply?.busy, on = conn === "on";
  useEffect(() => { if (reply && !reply.busy && !reply.why) { setPass(""); setAgain(""); setCode(""); } }, [reply]);
  if (noServer) return <Page title="Account"><p className="note">Accounts live on the game server, and this copy doesn't have one.</p></Page>;
  const fresh = account ?? name.trim(), bad = pass ? weak(fresh, pass) : "", differs = again && again !== pass ? "The two passwords aren't the same." : "", fail = (e: FormEvent, why: string, f: () => void) => { e.preventDefault(); if (why) { sound.empty(); setOwn(why); return; } setOwn(""); f(); };
  const said = own || (reply?.why ?? ""), note = !keeps ? <p className="alert">This server has no database yet. Accounts work, but everyone is forgotten when it restarts, which it does whenever nobody plays for a while. Don't use a password you need elsewhere.</p> : !saved ? <p className="alert">Accounts can't be reached right now. Try again in a minute.</p> : null, both = <><Field id="pw" label={account || tab === "lost" ? "New password" : "Password"} type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} />{bad && <p className="hintline">{bad}</p>}<Field id="pw2" label="The same password again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />{differs && <p className="hintline">{differs}</p>}</>;
  if (account) return (
    <Page title="Account" back="profile">
      <p className="note">Signed in as <b className="fc">{account}</b>. No email, no real name: a username and a password are all the game keeps about you.</p>{note}
      <form className="form" onSubmit={(e) => fail(e, !code ? "Enter your current password." : bad || differs || (!pass ? "Choose a new password." : ""), () => void game.account("password", { password: code, next: pass }))}><h3>Change password</h3><Field id="cur" label="Current password" type="password" autoComplete="current-password" value={code} onChange={(e) => setCode(e.target.value)} />{both}<button className="soft" disabled={busy || !on}>{busy ? "One moment" : "Change password"}</button><p className="hintline" role="alert">{said}</p><p className="note">You get a new recovery code, and every other browser is signed out.</p></form>
      <div className="row"><button className="soft" onClick={() => { sound.tap(); void game.account("logout"); }}>Sign out</button></div>
      <details className="danger"><summary>Delete this account</summary><p className="note">This erases your profile, matches and friends for good.</p><form className="form" onSubmit={(e) => fail(e, !code ? "Enter your current password above first." : "", () => void game.account("delete", { password: code }))}><button className="soft">Delete {account} forever</button><p className="note">It uses the current password typed above.</p></form></details>
    </Page>
  );
  return (
    <Page title="Account">
      <Seg label="Account" quiet value={tab} options={[["new", "Create"], ["in", "Sign in"], ["lost", "Lost password"]]} onChange={(t) => { setTab(t); setOwn(""); game.set({ reply: null }); }} />{note}
      {tab === "new" ? <form className="form" onSubmit={(e) => fail(e, !/^[A-Za-z0-9](?:[A-Za-z0-9]|[_.-](?=[A-Za-z0-9])){2,15}$/.test(name.trim()) ? "Usernames are 3 to 16 letters and numbers. Dots, dashes and underscores can go in between." : !pass ? "Choose a password." : bad || differs || (!again ? "Type the password once more." : ""), () => void game.account("register", { name, password: pass }))}>
        <Field id="un" label="Username" autoComplete="username" maxLength={16} value={name} onChange={(e) => setName(e.target.value)} />{both}<button className="go" disabled={busy || !on}>{busy ? "One moment" : "Create account"}</button><p className="hintline" role="alert">{said}</p>
        <p className="note">{profile.matches ? `Everything you've earned as a guest comes with you: level ${levelOf(profile.xp)}, ${n(profile.matches)} matches.` : "Anything you earn as a guest comes with you."} No email needed. Other riders see your username, your bike and your record.</p></form>
      : tab === "in" ? <form className="form" onSubmit={(e) => fail(e, !name.trim() || !pass ? "Enter your username and password." : "", () => void game.account("login", { name, password: pass }))}><Field id="un" label="Username" autoComplete="username" maxLength={16} value={name} onChange={(e) => setName(e.target.value)} /><Field id="pw" label="Password" type="password" autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} /><button className="go" disabled={busy || !on}>{busy ? "One moment" : "Sign in"}</button><p className="hintline" role="alert">{said}</p>{profile.matches > 0 && <p className="note">What this guest has earned stays behind. To keep it, create an account instead.</p>}</form>
      : <form className="form" onSubmit={(e) => fail(e, !name.trim() || !code ? "Enter your username and recovery code." : bad || differs || (!pass ? "Choose a new password." : ""), () => void game.account("recover", { name, code, next: pass }))}><Field id="un" label="Username" autoComplete="username" maxLength={16} value={name} onChange={(e) => setName(e.target.value)} /><Field id="rc" label="Recovery code" autoComplete="off" maxLength={30} placeholder="ABCD-EFGH-JKLM-NPQR-STUV" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />{both}<button className="go" disabled={busy || !on}>{busy ? "One moment" : "Set new password"}</button><p className="hintline" role="alert">{said}</p><p className="note">You were shown this code when you made the account. Without an email address there is no other way back in.</p></form>}
      {!on && <p className="note">You're offline right now, so this has to wait.</p>}
    </Page>
  );
}
/** The one time the recovery code is on screen. */
export function Recovery() {
  const { recovery, account } = useGame(), [done, setDone] = useState(false); if (!recovery) return null;
  return <div className="veil"><div className="card"><h2>Write this down</h2><p>If you ever forget your password, this code gets you back in. It's shown only once, and nobody can look it up for you.</p><p className="codeword">{recovery}</p><div className="col"><button className="soft" onClick={() => { sound.tap(); void navigator.clipboard?.writeText(`Vitrane, ${account ?? "your account"}, recovery code: ${recovery}`).then(() => setDone(true), () => {}); }}>{done ? "Copied" : "Copy it"}</button><button className="go" onClick={() => { sound.pick(); setDone(false); game.set({ recovery: null }); }}>I've saved it</button></div></div></div>;
}
