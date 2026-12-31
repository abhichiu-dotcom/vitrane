/** The one object that ties everything together: connection, current screen, match and settings. */
import { useSyncExternalStore } from "react";
import { DT, TICK } from "../../shared/config.ts";
import { Room, type Member } from "../../shared/room.ts";
import { allowedLook, cleanName, fresh, ordinal, record, type Look, type Profile } from "../../shared/progress.ts";
import { featOf } from "../../shared/feats.ts";
import { AWARDS, reasonName, type AwardId, type Gain } from "../../shared/score.ts";
import { rulesOf, type ModeId } from "../../shared/modes.ts";
import type { AccountOp, Bond, Earned, Friend, Kind, Options, Person, Phase, Placing, PublicProfile, Seat, ToClient, ToServer } from "../../shared/protocol.ts";
import { decode } from "../../shared/wire.ts";
import { keyFor } from "./secret.ts";
import { sound } from "../audio/sound.ts";
import { loadLocal, loadSettings, read, tuningOf, write, type Action, type Settings } from "./settings.ts";
import { View, type Scene } from "./view.ts";
import { World } from "./world.ts";
import type { Quality } from "./stage.ts";
import { pad } from "./input.ts";
import { assets, load, sky } from "./assets.ts";
import { arenas } from "../../shared/arenas.ts";

export type Screen = "title" | "home" | "play" | "garage" | "boards" | "profile" | "friends" | "account" | "settings" | "help" | "room";
const scenes: Record<Screen, Scene> = { title: "title", home: "home", play: "away", garage: "garage", boards: "hall", profile: "hall", friends: "hall", account: "hall", settings: "away", help: "away", room: "lobby" };
export type RoomState = { code: string; kind: Kind; phase: Phase; you: number; seats: Seat[]; opts: Options; startsAt: number | null; people: boolean; /** when you came in */ since: number };
export type Feed = { key: number; text: { name: string; hex: string; you: boolean } | null; verb: string; other: { name: string; hex: string; you: boolean } | null };
/** The one line in the middle of the screen when something happens to you. */
export type Call = { key: number; big: string; small: string; hex: string };
/** Points just earned, beside your score. */
export type Pop = { key: number; points: number; what: string; who: string };
export type Award = { key: number; id: AwardId };
export type Results = { winner: number; placings: Placing[]; sides: number[]; time: number; mode: ModeId; until: number };
export type RoundState = { winner: number; round: number; rounds: number; sides: number[]; until: number };
type State = { screen: Screen; conn: "none" | "connecting" | "on" | "down" | /** playing in another tab */ "moved"; online: number; profile: Profile; room: RoomState | null; playing: boolean; paused: boolean; results: Results | null; round: RoundState | null; pops: Pop[]; award: Award | null; /** what your last life was worth, while you wait to come back */ life: number; board: boolean; /** goes up when someone joins or leaves */ cast: number; friends: Friend[]; asks: Person[]; sent: Person[]; myCode: string;
  /** your username, or null while you're a guest */ account: string | null; saved: boolean; keeps: boolean; crowd: { online: number; modes: Partial<Record<ModeId, number>> }; found: { q: string; people: (Person & { bond: Bond })[] } | null; card: PublicProfile | null | "gone"; invite: { from: Person; room: string; mode: ModeId; key: number } | null;
  /** the answer to the last account request */ reply: { op: AccountOp; why: string | null; busy: boolean } | null; /** shown until you say you have written it down */ recovery: string | null; /** someone else's profile is open */ looking: boolean; next: Partial<Options> | null; earned: Earned | null; notice: string | null; feed: Feed[]; call: Call | null; settings: Settings; watching: number | null; ping: number; code: string | null; loading: number | null; /** why the game can't go on: its files didn't arrive, or the graphics card gave up */ broken: "files" | "graphics" | null; /** nothing has arrived for a moment while riding */ weak: boolean };

/** Empty means: the same address the page came from. "none" builds a practice-only copy. */
const SERVER = (import.meta as unknown as { env: Record<string, string | undefined> }).env.VITE_SERVER_URL ?? "";
export const noServer = SERVER === "none";
const base = SERVER ? SERVER.replace(/\/$/, "") : "";
const socketUrl = () => (base ? base.replace(/^http/, "ws") : location.origin.replace(/^http/, "ws")) + "/play";
export const api = (path: string) => base + "/api" + path;

class Game {
  state: State; view: View | null = null; world: World | null = null;
  /** Something opaque lies over the picture, so it needn't be drawn. */ covered = false;
  /** The screen's own drawing code, called once per frame. */ hud: ((dt: number) => void) | null = null; fps = 60;
  private listeners = new Set<() => void>(); private ws: WebSocket | null = null; private tries = 0; private retry = 0; private rtts: number[] = []; private local: { room: Room; me: Member; owed: number } | null = null;
  private feedKey = 1; private lastFrame = 0; private slowFrames = 0; private level: Quality = "high"; private guard = 0; private noticeTimer = 0; private times: number[] = [];

  constructor() {
    const profile = loadLocal(), code = new URLSearchParams(location.search).get("room");
    this.state = { screen: "title", conn: noServer ? "none" : "connecting", online: 0, profile, room: null, playing: false, paused: false, results: null, round: null, pops: [], award: null, life: 0, board: false, cast: 0, friends: [], asks: [], sent: [], myCode: "", account: null, saved: true, keeps: true, crowd: { online: 0, modes: {} }, found: null, card: null, invite: null, reply: null, recovery: null, looking: false, next: null, earned: null, notice: null, feed: [], call: null, settings: loadSettings(), watching: null, ping: 0, code: code ? code.toUpperCase().slice(0, 4) : null, loading: 0, broken: null, weak: false };
  }
  set(p: Partial<State>) { this.state = { ...this.state, ...p }; this.listeners.forEach((f) => f()); }
  subscribe = (f: () => void) => { this.listeners.add(f); return () => void this.listeners.delete(f); };

  private begun = false; small = false;
  async start(canvas: HTMLCanvasElement) {
    if (this.begun) return; this.begun = true;
    const q = this.state.settings.quality, small = matchMedia("(pointer: coarse)").matches || (navigator.hardwareConcurrency ?? 8) <= 4;
    this.level = q === "auto" ? (small ? "medium" : "high") : q;
    this.small = this.level === "low" || Math.min(screen.width, screen.height) < 700; 
    try { await load((loading) => this.set({ loading: Math.min(0.99, loading) }), arenas[0].id, this.small); await Promise.all(["300", "600"].map((w) => document.fonts?.load(`${w} 20px "Saira Variable"`))).catch(() => {}); this.view = new View(canvas, this.level, tuningOf(this.state.settings)); }
    catch (e) { console.error(e); this.set({ broken: assets.ready ? "graphics" : "files" }); this.begun = false; return; }
    sound.preload(); // after the pictures, so they don't wait for the music
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.set({ broken: "graphics" }); if (!this.local) this.ws?.close(); }); // a driver update, a laptop switching graphics cards, or too many 3D tabs
    setTimeout(() => this.set({ loading: null }), 60); for (const a of arenas.slice(1)) void sky(a.id, this.small).catch(() => {}); this.view.showOff(this.state.profile.look); this.apply();
    this.view.onOut = (r, by, cause) => {
      const a = this.view!.actors.get(r.id), b = by ? this.view!.actors.get(by.id) : null, me = this.world?.me?.id, side = (id: number, x: typeof a) => (x ? { name: x.name, hex: x.hex, you: id === me } : null);
      const f: Feed = { key: this.feedKey++, text: b ? side(by!.id, b) : side(r.id, a), verb: b ? "shattered" : cause === "own" ? "hit their own glass" : cause === "edge" ? "hit the rim" : cause === "pillar" ? "hit the stone" : cause === "left" ? "left" : "crashed", other: b ? side(r.id, a) : null };
      if (!f.other && f.text?.you) f.verb = f.verb.replace("their", "your");
      const w = this.world, left = w?.living.length ?? 0, R = w?.rules;
      if (w && r === w.me) { this.set({ life: this.earning }); this.earning = 0; this.shout(R?.respawn ? "Eliminated" : `${ordinal(left + 1)} of ${w.racers.length}`, b ? `${b.name} got you` : cause === "own" ? "You met your own glass" : cause === "edge" ? "You ran out of arena" : cause === "pillar" ? "You hit the stone" : "You're out", a?.hex ?? "#fff"); }
      else if (!R?.respawn && left === 2 && w?.me?.alive && !w.teams) this.shout("Last two", `You and ${this.view!.actors.get(w.living.find((x) => x !== w.me)!.id)?.name}`, "#fff");
      this.set({ feed: [...this.state.feed.slice(-3), f] }); setTimeout(() => this.set({ feed: this.state.feed.filter((x) => x.key !== f.key) }), 5200);
    };
    this.view.onGain = (l) => this.gain(l); this.view.onChange = () => this.set({ cast: this.state.cast + 1 });
    sound.music((q) => q.menu()); this.lastFrame = performance.now(); requestAnimationFrame(this.frame);
    if (!noServer) { this.connect(); document.addEventListener("visibilitychange", () => { clearTimeout(this.nap); if (document.hidden) this.nap = window.setTimeout(() => this.rest(), 10 * 60e3); else if (this.napping) { this.napping = false; this.connect(); } }); }
  }
  private nap = 0; private napping = false;
  /** A tab nobody has looked at for ten minutes lets go of the server. It comes back when the tab does. */
  private rest() { const ws = this.ws; if (!ws || this.state.room) return; this.napping = true; this.ws = null; clearTimeout(this.retry); clearInterval(this.pinger); ws.close(); this.set({ conn: "down" }); }
  private apply() { const s = this.state.settings; sound.setVolume({ master: s.master, music: s.music, effects: s.effects, ambience: s.ambience }); document.documentElement.style.setProperty("--ui", String(s.ui)); document.documentElement.classList.toggle("contrast", s.contrast); document.documentElement.classList.toggle("calm", s.calm); if (this.view) { const o = this.view.opts; o.shake = s.calm ? 0 : s.shake; o.fov = s.fov; o.calm = s.calm ? 0 : 1; o.flash = s.soft ? 0.25 : 1; o.fx = s.soft ? 0.4 : 1; o.dist = s.dist; o.grip = s.grip; this.view.palette = s.palette; this.view.stage.blur = s.blur && !s.calm ? 1 : 0; this.view.stage.jolt = o.flash; } }
  change(p: Partial<Settings>) {
    const settings = { ...this.state.settings, ...p }; write("settings", settings); this.set({ settings }); this.apply();
    if ((p.scale ?? p.shadows ?? p.detail ?? p.post ?? p.mirror) !== undefined && this.view) this.view.setLevel(this.level, tuningOf(settings));
    if (p.quality && this.view) { this.level = p.quality === "auto" ? "high" : p.quality; this.slowFrames = 0; this.view.setLevel(this.level); }
  }
  private earning = 0; private awards: AwardId[] = []; private awardTimer = 0;
  /** Points from the server. Yours are shown and heard; the rest only move the scoreboard. */
  private gain(list: Gain[]) {
    const w = this.world, me = w?.me?.id; if (!w || me === undefined) return; let heard = false;
    for (const [id, points, why, other] of list) {
      if (id !== me) continue; this.earning += points; const p: Pop = { key: this.feedKey++, points, what: reasonName(why), who: why === "kill" || why === "assist" || why === "betray" ? this.view?.actors.get(other)?.name ?? "" : "" };
      this.set({ pops: [...this.state.pops.slice(-4), p] }); setTimeout(() => this.set({ pops: this.state.pops.filter((x) => x.key !== p.key) }), 2600); if (why in AWARDS) this.awards.push(why as AwardId); else if (!heard) { sound.point(w.cards.get(me)?.streak ?? 0); heard = true; }
    }
    if (this.awards.length && !this.state.award) this.showAward();
  }
  /** One at a time, the biggest first. Small ones give way when there's a crowd. */
  private showAward() {
    clearTimeout(this.awardTimer); this.awards.sort((a, b) => AWARDS[b].big - AWARDS[a].big); const id = this.awards.shift(); if (this.awards.length > 2) this.awards.length = 2; if (!id) { this.set({ award: null }); return; }
    sound.award(AWARDS[id].big); this.set({ award: { key: this.feedKey++, id } }); this.awardTimer = window.setTimeout(() => this.showAward(), this.awards.length ? 1300 : 2300);
  }
  private shout(big: string, small: string, hex: string) { const call = { key: this.feedKey++, big, small, hex }; this.set({ call }); setTimeout(() => this.state.call === call && this.set({ call: null }), 2300); }
  say(notice: string) { this.set({ notice }); clearTimeout(this.noticeTimer); this.noticeTimer = window.setTimeout(() => this.set({ notice: null }), 5000); }

  /** From the title into the game. The first press is also what lets a browser play sound. */
  enter() { if (this.state.screen !== "title") return; sound.wake(); sound.enter(); this.set({ screen: "home" }); if (this.view) this.view.scene = "home"; const c = this.state.code; if (c && this.state.conn === "on") { this.send({ t: "join", code: c }); this.dropCode(); } }
  private dropCode() { this.set({ code: null }); try { history.replaceState(null, "", location.pathname + (new URLSearchParams(location.search).has("debug") ? "?debug" : "")); } catch { /* fine */ } }
  go(screen: Screen) {
    sound.wake(); if (screen === "home") sound.close(); else sound.open(); this.set({ screen, reply: null, found: null, looking: false, card: null }); const v = this.view; if (!v) return;
    v.scene = scenes[screen]; v.part = null; v.zoom = 1; v.spin = 0; v.spinV = 0; if (screen !== "garage") v.showOff(this.state.profile.look);
  }
  /** Opens a profile: by code, by seat in this room, or your own without either. */
  private from: Screen = "home";
  look(who?: { code?: string; seat?: number }) { if (!who || who.code === this.state.myCode) { this.go("profile"); return; } sound.open(); this.set({ looking: true, card: null }); this.send({ t: "card", ...who }); if (!this.state.room) { this.from = this.state.screen; this.set({ screen: "profile" }); if (this.view) this.view.scene = "hall"; } }
  unlook() { if (!this.state.room) { this.go(this.from); return; } sound.close(); this.set({ looking: false, card: null }); }

  /* ---------- accounts and friends ---------- */

  async account(op: AccountOp, o: { name?: string; password?: string; next?: string; code?: string } = {}) {
    if (this.state.reply?.busy) return; this.set({ reply: { op, why: null, busy: true } }); const name = (o.name ?? this.state.account ?? "").trim();
    try {
      if (this.state.conn !== "on") throw new Error("offline"); const key = o.password ? await keyFor(name, o.password) : undefined, next = o.next ? await keyFor(name, o.next) : undefined; this.send({ t: "account", op, name, key, next, code: o.code });
      setTimeout(() => { if (this.state.reply?.busy) this.set({ reply: { op, why: "No answer from the server. Try again.", busy: false } }); }, 15000);
    } catch (e) { this.set({ reply: { op, why: (e as Error).message === "insecure" ? "Passwords need a secure (https) page." : "You're offline right now.", busy: false } }); }
  }
  /** Comes back as whoever this browser is signed in as now. */
  private again() { const ws = this.ws; this.ws = null; clearTimeout(this.retry); clearInterval(this.pinger); ws?.close(); if (this.state.room && !this.local) this.quit(false); this.tries = 0; this.connect(); }
  friend(act: "ask" | "accept" | "reject" | "remove", who: { code?: string; seat?: number }) { sound.tap(); this.send({ t: "friend", do: act, ...who }); const { code } = who, b: Bond = act === "ask" ? "sent" : act === "accept" ? "friend" : "none", f = this.state.found, c = this.state.card; if (f && code) this.set({ found: { ...f, people: f.people.map((p) => (p.code === code ? { ...p, bond: b } : p)) } }); if (c && c !== "gone" && (c.code === code || who.seat !== undefined)) this.set({ card: { ...c, bond: b } }); }
  answer(yes: boolean) { const i = this.state.invite; this.set({ invite: null }); if (!i) return; if (yes) { if (this.state.playing && !this.local) this.quit(); else if (this.local) this.quit(false); this.join(i.room); } else sound.close(); }

  /* ---------- connection ---------- */

  private heardAt = 0; private restarted = false;
  connect() {
    clearTimeout(this.retry); if (noServer || this.ws) return;
    if (this.state.conn !== "down") this.set({ conn: "connecting" });
    let ws: WebSocket; try { ws = new WebSocket(socketUrl()); } catch { this.set({ conn: "down" }); return; }
    ws.binaryType = "arraybuffer"; this.ws = ws; const slow = setTimeout(() => ws.close(), 65000); // a sleeping free host can take a minute to wake
    ws.onopen = () => { clearTimeout(slow); this.tries = 0; const p = this.state.profile; ws.send(JSON.stringify({ t: "hello", token: read<string>("token") ?? undefined, name: p.name, look: p.look } satisfies ToServer)); };
    ws.onmessage = (e) => { try { this.heardAt = performance.now(); this.hear(typeof e.data === "string" ? JSON.parse(e.data) : decode(e.data)); } catch (err) { console.error(err); } };
    ws.onclose = (e) => {
      clearTimeout(slow); if (this.ws !== ws) return; this.ws = null; if (e.code === 1012 && e.reason === "restarting") this.restarted = true; this.set({ conn: "down" });
      this.retry = window.setTimeout(() => this.connect(), Math.min(10000, 700 * 1.7 ** this.tries++) + Math.random() * 300);
    };
  }
  send(m: ToServer) { if (this.local && m.t !== "ping" && m.t !== "profile") this.local.room.handle(this.local.me, m); else if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }

  private hear(m: ToClient) {
    const s = this.state, w = this.world;
    switch (m.t) {
      case "hello": {
        if (m.token) write("token", m.token); this.set({ conn: "on", online: m.online, profile: m.profile, myCode: m.code, account: m.account, saved: m.saved, keeps: m.keeps }); if (!s.looking) this.view?.showOff(m.profile.look); this.ping();
        if (s.room && !this.local) { clearTimeout(this.guard); this.guard = window.setTimeout(() => { this.quit(false); this.say(this.restarted ? "The game was updated, so that match had to end. Your progress is safe." : "The match ended while you were away."); this.restarted = false; }, 900); }
        else if (s.code && s.screen !== "title") { this.send({ t: "join", code: s.code }); this.dropCode(); }
        break;
      }
      case "pong": { const r = (performance.now() - m.c) / 1000; this.rtts = [...this.rtts.slice(-7), r]; const best = [...this.rtts].sort((a, b) => a - b)[Math.floor(this.rtts.length / 3)]; if (w && !this.local) w.rtt = best; this.set({ ping: Math.round(best * 1000) }); break; }
      case "crowd": this.set({ crowd: { online: m.online, modes: m.modes }, online: m.online }); break;
      case "found": if (this.state.screen === "friends") this.set({ found: { q: m.q, people: m.people } }); break;
      case "card": if (s.looking) { this.set({ card: m.card ?? "gone" }); if (m.card && !s.room) this.view?.showOff(m.card.profile.look); } break;
      case "invite": { const key = this.feedKey++; sound.invite(); this.set({ invite: { from: m.from, room: m.room, mode: m.mode, key } }); setTimeout(() => this.state.invite?.key === key && this.set({ invite: null }), 25000); break; }
      case "account": {
        if (m.why) { sound.empty(); this.set({ reply: { op: m.op, why: m.why, busy: false } }); break; } this.set({ reply: { op: m.op, why: null, busy: false }, ...(m.recovery ? { recovery: m.recovery } : {}) }); if (m.op !== "logout" && m.op !== "delete") sound.feat(1);
        if (m.token !== undefined) { write("token", m.token); if (m.token === null) this.set({ profile: fresh(`Rider ${Math.floor(100 + Math.random() * 900)}`), account: null, friends: [], asks: [], sent: [] }); this.again(); this.say({ login: "Signed in.", recover: "Signed in with a new password.", logout: "Signed out. You're a guest now.", delete: "Your account and everything in it is gone." }[m.op as "login"] ?? "Done."); if (m.op === "login" || m.op === "logout" || m.op === "delete") this.go("home"); } break;
      }
      case "room": {
        if (!this.local) clearTimeout(this.guard); const room = { ...m, startsAt: m.startsIn === null ? null : performance.now() + m.startsIn * 1000, since: s.room?.code === m.code && s.room.phase === "lobby" ? s.room.since : performance.now() }, crew = (x: Seat[]) => x.filter((q) => !q.bot).length;
        if (m.phase === "lobby" && !s.playing) { if (!s.room) sound.found(); else if (crew(m.seats) > crew(s.room.seats)) sound.join(); }
        const back = m.phase === "lobby" && s.playing; if (back) this.view?.end(); if (back) this.world = null; if (m.phase === "lobby") { sound.still(true); sound.music((q) => q.lobby()); }
        if (this.view) { this.view.scene = "lobby"; this.view.meet(m.seats); if (m.phase === "lobby" && !this.local) this.view.lineup(m.seats.filter((x) => !x.bot), m.you, rulesOf(m.opts.mode).sides > 0 && m.kind === "private"); }
        this.set({ room, screen: "room", playing: back ? false : s.playing, results: back || (m.phase === "countdown" && s.results) ? null : s.results, round: m.phase === "countdown" || back ? null : s.round }); break;
      }
      case "go": {
        const me = this.state.room!.you; Object.assign(this.held, NONE); this.earning = 0; this.awards = []; this.lastTick = 99; const world = this.world = new World(m, me); world.rtt = this.local ? 0 : (this.rtts.length ? Math.min(...this.rtts) : 0.05);
        world.send = (k, c) => this.send({ t: "in", k, s: c.steer, b: c.boost, d: c.slow });
        const seats = this.state.room!.seats; this.view?.begin(world, seats);
        if (!assets.sky.has(m.arena)) void sky(m.arena, this.small).then(() => { if (this.world === world) this.view?.stage.setLevel(this.view.stage.level); }); sound.still(false); { const until = performance.now() + m.count * 1000; sound.music((q) => q.race(Math.max(0, (until - performance.now()) / 1000))); } this.set({ playing: true, results: null, earned: null, feed: [], call: null, pops: [], award: null, round: null, life: 0, board: false, watching: null, paused: false }); break;
      }
      case "s": w?.snapshot(m); break;
      case "round": { const mine = w?.me, won = m.winner >= 0 && !!mine && (w!.teams ? m.winner === mine.team : m.winner === mine.id); if (w) w.sides = m.sides; if (m.winner !== -2) sound.round(); this.set({ round: { winner: m.winner, round: m.round, rounds: m.rounds, sides: m.sides, until: performance.now() + m.next * 1000 }, call: null }); if (this.view && m.winner !== -2) { this.view.ended = true; this.view.winner = w!.teams ? w!.living.find((r) => r.team === m.winner)?.id ?? -1 : m.winner; } sound.ride(false); void won; break; }
      case "friends": if (m.asks.length > s.asks.length && s.conn === "on" && s.myCode) { const who = m.asks.find((a) => !s.asks.some((b) => b.code === a.code)); if (who && !s.playing && s.screen !== "title") { sound.invite(); this.say(`${who.name} wants to be friends.`); } } this.set({ friends: m.friends, asks: m.asks, sent: m.sent }); break;
      case "end": {
        this.set({ results: { winner: m.winner, placings: m.placings, sides: m.sides, time: m.time, mode: m.mode, until: performance.now() + m.next * 1000 }, round: null, award: null, pops: [], call: null, board: false }); clearTimeout(this.awardTimer); this.awards = []; if (!w) break;
        const me = m.placings.find((p) => p.id === s.room?.you); if (this.view) { this.view.ended = true; this.view.winner = m.placings.find((p) => p.won && w.get(p.id)?.alive)?.id ?? -1; }
        sound.ride(false); { const won = me ? me.won : true; sound.music((q) => q.finish(won)); } break;
      }
      case "earned": if (m.earned) { this.set({ earned: m.earned, profile: m.profile }); if (m.earned.after > m.earned.before) setTimeout(() => sound.level(), 900); if (m.earned.feats.length) setTimeout(() => sound.feat(Math.max(...m.earned!.feats.map((f) => featOf(f).big))), 3400); } else this.set({ profile: m.profile }); break;
      case "left": if (this.state.room && !this.local && (m.gone || !this.state.playing)) this.quit(false); break;
      case "no": if (m.moved) { const ws = this.ws; this.ws = null; clearTimeout(this.retry); clearInterval(this.pinger); ws?.close(); if (!this.local) this.quit(false); this.set({ conn: "moved" }); break; } // stay away until asked, or two tabs would take the seat from each other forever
        this.say(m.why); if (this.state.screen === "room" && !this.state.room) this.go("play"); break;
    }
  }
  private ping() { clearInterval(this.pinger); const f = () => this.ws?.readyState === 1 && this.ws.send(JSON.stringify({ t: "ping", c: performance.now() } satisfies ToServer)); f(); setTimeout(f, 250); setTimeout(f, 500); this.pinger = window.setInterval(() => { if (this.world || ++this.pings % 5 === 0) f(); }, 2000); }
  private pinger = 0; private pings = 0; private lastTick = 99;

  /* ---------- ways to play ---------- */

  quick(mode: ModeId | "any", people = false) { sound.wake(); sound.pick(); this.send({ t: "play", mode, people }); }
  create() { sound.wake(); sound.pick(); this.send({ t: "create", opts: { mode: "arcade", bots: 3, skill: "normal" } }); }
  invite(code: string) { sound.tap(); this.send({ t: "invite", code }); }
  join(code: string) { sound.wake(); sound.pick(); this.send({ t: "join", code }); }
  practice(opts: Partial<Options>) {
    sound.wake(); sound.pick(); if (this.state.room && !this.local) this.send({ t: "leave" });
    const p = this.state.profile, room = new Room("", "practice", opts), later: ToClient[] = [];
    this.local = null; let ready = false; const me = room.add(p, (m) => (ready ? this.hear(m) : later.push(m)));
    this.local = { room, me, owed: 0 }; ready = true; later.forEach((m) => this.hear(m));
    room.onResult = (_m, o) => { // online accounts only grow from matches the server ran itself
      if (this.state.conn === "on") return; const q = { ...this.state.profile }, earned = record(q, o); me.profile = q; write("profile", q); this.hear({ t: "earned", earned, profile: q });
    };
    room.begin();
  }
  /** After a match: the same people, another mode. Between strangers it means looking for a new match. */
  switchMode(mode: ModeId) {
    const room = this.state.room; if (!room) return; sound.pick();
    if (this.local) { this.local.room.handle(this.local.me, { t: "opts", opts: { mode } }); this.local.room.begin(); }
    else if (room.kind === "public") { const people = room.people; this.leaveMatch(); this.send({ t: "play", mode, people }); }
    else this.send({ t: "opts", opts: { mode } });
  }
  /** Out of the results, back to where matches are set up. */
  toLobby() {
    const room = this.state.room; if (!room) return; sound.close(); if (this.local) { const next = { ...room.opts }; this.quit(); this.set({ next, screen: "play" }); if (this.view) this.view.scene = "away"; }
    else if (room.kind === "private") this.send({ t: "lobby" }); else { this.quit(); this.go("play"); }
  }
  private leaveMatch() { this.world = null; this.view?.end(); this.set({ playing: false, results: null, round: null, earned: null, feed: [], pops: [], award: null, call: null, watching: null }); }
  get isLocal() { return !!this.local; }
  rematch(v = true) { sound.pick(); if (this.local) this.local.room.begin(); else this.send({ t: "ready", v }); }
  quit(tell = true) {
    if (this.local) this.local = null; else if (tell) this.send({ t: "leave" });
    this.world = null; this.view?.end(); sound.still(true); sound.music((q) => q.menu()); Object.assign(this.held, NONE); if (this.view) { this.view.lookBack = false; this.view.lineup([], -1, false); this.view.showOff(this.state.profile.look); }
    this.set({ room: null, playing: false, paused: false, results: null, round: null, pops: [], award: null, call: null, board: false, earned: null, feed: [], watching: null, screen: "home" }); if (this.view) this.view.scene = "home";
  }
  pause(v: boolean) { if (!this.state.playing || this.state.results) return; if (v) sound.open(); else sound.close(); this.set({ paused: v }); if (v) Object.assign(this.held, NONE); }

  dress(name: string, look: Look) {
    const p = { ...this.state.profile }; p.name = cleanName(name) || p.name; p.look = allowedLook(look, p); this.set({ profile: p }); this.view?.showOff(p.look);
    if (this.state.conn === "on") this.send({ t: "profile", name: p.name, look: p.look }); else write("profile", p);
  }

  /* ---------- controls ---------- */

  /** What the player is holding down. dir is the latest of left and right; stick is an analog steering position. */
  held = { left: false, right: false, dir: 0, boost: false, slow: false, stick: 0 };
  private bar = 0;
  /** Keys go straight to full lock, or build up to it if the player likes softer steering. Quarter steps keep the messages few. */
  private steering(dt: number) { const h = this.held, want = h.left || h.right ? (h.left && h.right ? h.dir : h.left ? -1 : 1) : 0; if (!want) { this.bar = 0; return h.stick; } const s = this.state.settings.steer; if (s >= 1) return want; if (Math.sign(this.bar) !== want) this.bar = want * 0.25; this.bar += want * dt * (1.2 + s * 5); if (Math.abs(this.bar) > 1) this.bar = want; return Math.round(this.bar * 4) / 4; }
  act(a: Action, down: boolean) {
    const w = this.world; if (!w || this.state.results) return; if (this.state.paused && down) return;
    if (a === "board") { if (down !== this.state.board) this.set({ board: down }); return; }
    if (a === "back") { if (this.view) this.view.lookBack = down && !!w.me?.alive; return; }
    if (!w.me?.alive) { if (a === "left" || a === "right" || a === "boost" || a === "slow") { this.held[a as "left"] = down; if (down && (a === "left" || a === "right")) this.held.dir = a === "left" ? -1 : 1; } if (down && w.me?.back == null && (a === "left" || a === "right")) this.view?.next(a === "left" ? -1 : 1); return; }
    if (a === "left" || a === "right") { this.held[a] = down; if (down) this.held.dir = a === "left" ? -1 : 1; }
    else if (a === "break") { if (down) { if (w.me.heat >= 55) this.send({ t: "break" }); else sound.empty(); } }
    else this.held[a] = down;
  }

  /* ---------- every frame ---------- */

  private frame = (t: number) => {
    requestAnimationFrame(this.frame); const raw = (t - this.lastFrame) / 1000; this.lastFrame = t; if (!(raw > 0)) return;
    const dt = Math.min(0.1, raw), l = this.local, view = this.view!; this.times.push(raw); if (this.times.length > 40) this.times.shift(); this.fps = this.times.length / this.times.reduce((a, b) => a + b, 0);
    const stop = this.state.paused && !!l;
    if (l && !stop) { l.owed += dt; while (l.owed >= DT && this.local === l) { l.owed -= DT; l.room.step(); } }
    if (this.world && !stop) { pad(); this.world.control({ steer: this.steering(dt), boost: this.held.boost, slow: this.held.slow }); this.world.update(dt); }
    if (!this.covered) view.frame(dt, stop); this.hud?.(dt);
    const weak = !!this.world && !l && this.state.conn === "on" && !this.state.results && !this.state.round && performance.now() - this.heardAt > 700; if (weak !== this.state.weak) this.set({ weak });
    const watch = view.watching ? view.followId : null; if (watch !== this.state.watching) this.set({ watching: watch });
    if (this.world?.started && !this.state.results) { // the score follows the match: fewer riders, closer walls and more speed all raise it
      const w = this.world, f = view.focus, n = w.racers.length, gone = w.rules.timed ? 1 - (w.remaining ?? 0) / Math.max(1, (w.end ?? 1) / TICK) : n > 2 ? 1 - (w.living.length - 2) / (n - 2) : 1, T = w.remaining, last = w.rules.timed ? T !== null && T < 32 : (w.living.length <= 2 && n > 2) || (w.living.length <= 2 && w.time > 20) || w.half < w.arena.half * 0.62;
      if (T !== null && T <= 10.05 && !w.overtime) { const s = Math.ceil(T); if (s < this.lastTick && s > 0) sound.bell(false); this.lastTick = Math.min(this.lastTick, s); }
      sound.score?.feel(Math.min(1, 0.12 + Math.min(1, w.time / 40) * 0.18 + gone * 0.45 + (f?.alive ? (f.boost ? 0.3 : 0) + f.drafting * 0.3 : 0)), last, dt);
    }
    if (this.state.settings.quality === "auto" && raw < 0.25 && !document.hidden) { // step the graphics down if this computer struggles
      this.slowFrames = this.fps < 42 ? this.slowFrames + raw : Math.max(0, this.slowFrames - raw);
      if (this.slowFrames > 3 && this.level !== "low") { this.level = this.level === "high" ? "medium" : "low"; this.slowFrames = 0; view.setLevel(this.level); }
    }
  };
  get graphics() { return this.level; }
}
const NONE = { left: false, right: false, dir: 0, boost: false, slow: false, stick: 0 };
export const game = new Game();
export const useGame = () => useSyncExternalStore(game.subscribe, () => game.state);
