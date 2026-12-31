/** The one object that ties everything together: connection, current screen, match and settings. */
import { useSyncExternalStore } from "react";
import { DT } from "../../shared/config.ts";
import { Room, type Member } from "../../shared/room.ts";
import { allowedLook, cleanName, levelOf, record, type Look, type Profile } from "../../shared/progress.ts";
import type { Earned, Kind, Mode, Options, Phase, Placing, Seat, ToClient, ToServer } from "../../shared/protocol.ts";
import { sound } from "../audio/sound.ts";
import { loadLocal, loadSettings, read, write, type Action, type Settings } from "./settings.ts";
import { View } from "./view.ts";
import { World } from "./world.ts";
import type { Quality } from "./stage.ts";
import { assets, load, sky } from "./assets.ts";
import { arenas } from "../../shared/arenas.ts";

export type Screen = "home" | "play" | "garage" | "boards" | "stats" | "settings" | "help" | "room";
export type RoomState = { code: string; kind: Kind; phase: Phase; you: number; seats: Seat[]; opts: Options; startsAt: number | null };
export type Feed = { key: number; text: { name: string; hex: string; you: boolean } | null; verb: string; other: { name: string; hex: string; you: boolean } | null };
type State = { screen: Screen; conn: "none" | "connecting" | "on" | "down"; online: number; profile: Profile; room: RoomState | null; playing: boolean; paused: boolean; results: { winner: number; placings: Placing[]; until: number } | null; earned: Earned | null; notice: string | null; feed: Feed[]; settings: Settings; watching: number | null; ping: number; code: string | null; loading: number | null; broken: boolean };

/** Empty means: the same address the page came from. "none" builds a practice-only copy. */
const SERVER = (import.meta as unknown as { env: Record<string, string | undefined> }).env.VITE_SERVER_URL ?? "";
export const noServer = SERVER === "none";
const base = SERVER ? SERVER.replace(/\/$/, "") : "";
const socketUrl = () => (base ? base.replace(/^http/, "ws") : location.origin.replace(/^http/, "ws")) + "/play";
export const api = (path: string) => base + "/api" + path;

class Game {
  state: State; view: View | null = null; world: World | null = null;
  /** The screen's own drawing code, called once per frame. */ hud: ((dt: number) => void) | null = null; fps = 60;
  private listeners = new Set<() => void>(); private ws: WebSocket | null = null; private tries = 0; private retry = 0; private rtts: number[] = []; private local: { room: Room; me: Member; owed: number } | null = null;
  private feedKey = 1; private lastFrame = 0; private slowFrames = 0; private level: Quality = "high"; private guard = 0; private noticeTimer = 0; private times: number[] = [];

  constructor() {
    const profile = loadLocal(), code = new URLSearchParams(location.search).get("room");
    this.state = { screen: "home", conn: noServer ? "none" : "connecting", online: 0, profile, room: null, playing: false, paused: false, results: null, earned: null, notice: null, feed: [], settings: loadSettings(), watching: null, ping: 0, code: code ? code.toUpperCase().slice(0, 4) : null, loading: 0, broken: false };
  }
  set(p: Partial<State>) { this.state = { ...this.state, ...p }; this.listeners.forEach((f) => f()); }
  subscribe = (f: () => void) => { this.listeners.add(f); return () => void this.listeners.delete(f); };

  private begun = false; small = false;
  async start(canvas: HTMLCanvasElement) {
    if (this.begun) return; this.begun = true;
    const q = this.state.settings.quality, small = matchMedia("(pointer: coarse)").matches || (navigator.hardwareConcurrency ?? 8) <= 4;
    this.level = q === "auto" ? (small ? "medium" : "high") : q;
    this.small = this.level === "low" || Math.min(screen.width, screen.height) < 700; sound.preload();
    try { await load((loading) => this.set({ loading: Math.min(0.99, loading) }), arenas[0].id, this.small); await Promise.all(["300", "600"].map((w) => document.fonts?.load(`${w} 20px "Saira Variable"`))).catch(() => {}); this.view = new View(canvas, this.level); }
    catch (e) { console.error(e); this.set({ broken: true }); return; }
    setTimeout(() => this.set({ loading: null }), 60); for (const a of arenas.slice(1)) void sky(a.id, this.small).catch(() => {}); this.view.showOff(this.state.profile.look); this.apply();
    this.view.onOut = (r, by, cause) => {
      const a = this.view!.actors.get(r.id), b = by ? this.view!.actors.get(by.id) : null, me = this.world?.me?.id, side = (id: number, x: typeof a) => (x ? { name: x.name, hex: x.hex, you: id === me } : null);
      const f: Feed = { key: this.feedKey++, text: b ? side(by!.id, b) : side(r.id, a), verb: b ? "shattered" : cause === "own" ? "hit their own glass" : cause === "edge" ? "rode off the lake" : cause === "pillar" ? "hit the stone" : cause === "left" ? "left" : "crashed", other: b ? side(r.id, a) : null };
      if (!f.other && f.text?.you) f.verb = f.verb.replace("their", "your");
      this.set({ feed: [...this.state.feed.slice(-3), f] }); setTimeout(() => this.set({ feed: this.state.feed.filter((x) => x.key !== f.key) }), 5200);
    };
    this.lastFrame = performance.now(); requestAnimationFrame(this.frame);
    if (!noServer) this.connect();
  }
  private apply() { const s = this.state.settings; sound.setVolume({ master: s.master, music: s.music, effects: s.effects }); if (this.view) { this.view.opts.shake = s.shake; this.view.opts.fov = s.fov; } }
  change(p: Partial<Settings>) {
    const settings = { ...this.state.settings, ...p }; write("settings", settings); this.set({ settings }); this.apply();
    if (p.quality && this.view) { this.level = p.quality === "auto" ? "high" : p.quality; this.slowFrames = 0; this.view.setLevel(this.level); }
  }
  say(notice: string) { this.set({ notice }); clearTimeout(this.noticeTimer); this.noticeTimer = window.setTimeout(() => this.set({ notice: null }), 5000); }

  go(screen: Screen) { sound.wake(); sound.tap(); this.set({ screen }); if (this.view) { this.view.scene = screen === "garage" ? "garage" : screen === "home" ? "home" : "away"; if (screen !== "garage") { this.view.spin = this.view.spin % (Math.PI * 2); this.view.showOff(this.state.profile.look); } } }

  /* ---------- connection ---------- */

  connect() {
    clearTimeout(this.retry); if (noServer || this.ws) return;
    if (this.state.conn !== "down") this.set({ conn: "connecting" });
    let ws: WebSocket; try { ws = new WebSocket(socketUrl()); } catch { this.set({ conn: "down" }); return; }
    this.ws = ws; const slow = setTimeout(() => ws.close(), 65000); // a sleeping free host can take a minute to wake
    ws.onopen = () => { clearTimeout(slow); this.tries = 0; const p = this.state.profile; ws.send(JSON.stringify({ t: "hello", token: read<string>("token") ?? undefined, name: p.name, look: p.look } satisfies ToServer)); };
    ws.onmessage = (e) => { try { this.hear(JSON.parse(e.data)); } catch (err) { console.error(err); } };
    ws.onclose = (e) => {
      clearTimeout(slow); if (this.ws !== ws) return; this.ws = null; this.set({ conn: "down" });
      if (e.code === 4001) return; // moved to another tab
      this.retry = window.setTimeout(() => this.connect(), Math.min(10000, 700 * 1.7 ** this.tries++) + Math.random() * 300);
    };
  }
  send(m: ToServer) { if (this.local && m.t !== "ping" && m.t !== "profile") this.local.room.handle(this.local.me, m); else if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }

  private hear(m: ToClient) {
    const s = this.state, w = this.world;
    switch (m.t) {
      case "hello": {
        if (m.token) write("token", m.token); this.set({ conn: "on", online: m.online, profile: m.profile }); this.view?.showOff(m.profile.look); this.ping();
        if (s.room && !this.local) { clearTimeout(this.guard); this.guard = window.setTimeout(() => { this.quit(false); this.say("The match ended while you were away."); }, 900); }
        else if (s.code) { this.send({ t: "join", code: s.code }); this.set({ code: null }); try { history.replaceState(null, "", location.pathname); } catch { /* fine */ } }
        break;
      }
      case "pong": { const r = (performance.now() - m.c) / 1000; this.rtts = [...this.rtts.slice(-7), r]; const best = [...this.rtts].sort((a, b) => a - b)[Math.floor(this.rtts.length / 3)]; if (w && !this.local) w.rtt = best; this.set({ ping: Math.round(best * 1000) }); break; }
      case "room": {
        if (!this.local) clearTimeout(this.guard); const room = { ...m, startsAt: m.startsIn === null ? null : performance.now() + m.startsIn * 1000 };
        const back = m.phase === "lobby" && s.playing; if (back) this.view?.end(); if (back) this.world = null;
        if (this.view) this.view.scene = "away";
        this.set({ room, screen: "room", playing: back ? false : s.playing, results: back || (m.phase === "countdown" && s.results) ? null : s.results }); break;
      }
      case "go": {
        const me = this.state.room!.you, world = this.world = new World(m, me); world.rtt = this.local ? 0 : (this.rtts.length ? Math.min(...this.rtts) : 0.05);
        world.sendTurn = (side, at) => this.send({ t: "turn", s: side, at }); world.hold = this.held;
        const seats = this.state.room!.seats; this.view?.begin(world, seats);
        if (!assets.sky.has(m.arena)) void sky(m.arena, this.small).then(() => { if (this.world === world) this.view?.stage.setLevel(this.view.stage.level); }); sound.setMood("ride"); this.set({ playing: true, results: null, earned: null, feed: [], watching: null, paused: false }); break;
      }
      case "s": w?.snapshot(m); break;
      case "end": {
        this.set({ results: { winner: m.winner, placings: m.placings, until: performance.now() + m.next * 1000 } }); if (!w) break;
        const me = m.placings.find((p) => p.id === s.room?.you); if (this.view) { this.view.ended = true; this.view.winner = m.placings.find((p) => p.won && w.get(p.id)?.alive)?.id ?? -1; }
        sound.ride(false); sound.setMood("menu"); if (me?.won) sound.win(); else sound.lose(); break;
      }
      case "earned": if (m.earned) { this.set({ earned: m.earned, profile: m.profile }); if (m.earned.after > m.earned.before) setTimeout(() => sound.level(), 900); } else this.set({ profile: m.profile }); break;
      case "left": break;
      case "no": this.say(m.why); if (this.state.screen === "room" && !this.state.room) this.go("play"); break;
    }
  }
  private ping() { clearInterval(this.pinger); const f = () => this.ws?.readyState === 1 && this.ws.send(JSON.stringify({ t: "ping", c: performance.now() } satisfies ToServer)); f(); setTimeout(f, 250); setTimeout(f, 500); this.pinger = window.setInterval(f, 2000); }
  private pinger = 0;

  /* ---------- ways to play ---------- */

  quick(mode: Mode) { sound.wake(); sound.pick(); this.send({ t: "play", mode }); }
  create() { sound.wake(); sound.pick(); this.send({ t: "create", opts: { mode: "ffa", bots: 3, skill: "normal" } }); }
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
  get isLocal() { return !!this.local; }
  rematch(v = true) { sound.pick(); if (this.local) this.local.room.begin(); else this.send({ t: "ready", v }); }
  quit(tell = true) {
    if (this.local) this.local = null; else if (tell) this.send({ t: "leave" });
    this.world = null; this.view?.end(); sound.setMood("menu"); this.held.boost = this.held.slow = false; if (this.view) this.view.lookBack = false;
    this.set({ room: null, playing: false, paused: false, results: null, earned: null, feed: [], watching: null, screen: "home" }); if (this.view) this.view.scene = "home";
  }
  pause(v: boolean) { if (!this.state.playing || this.state.results) return; sound.tap(); this.set({ paused: v }); if (v) { this.held.boost = this.held.slow = false; this.tellHold(); } }

  dress(name: string, look: Look) {
    const p = { ...this.state.profile }; p.name = cleanName(name) || p.name; p.look = allowedLook(look, levelOf(p.xp)); this.set({ profile: p }); this.view?.showOff(p.look);
    if (this.state.conn === "on") this.send({ t: "profile", name: p.name, look: p.look }); else write("profile", p);
  }

  /* ---------- controls ---------- */

  held = { boost: false, slow: false };
  private tellHold() { this.send({ t: "hold", b: this.held.boost, s: this.held.slow }); }
  act(a: Action, down: boolean) {
    const w = this.world; if (!w || this.state.paused || this.state.results) return;
    if (a === "back") { if (this.view) this.view.lookBack = down && !!w.me?.alive; return; }
    if (!w.me?.alive) { if (down && (a === "left" || a === "right")) this.view?.next(a === "left" ? -1 : 1); return; }
    if (a === "left" || a === "right") { if (down) w.turn(a === "left" ? -1 : 1); }
    else if (a === "break") { if (down) { if (w.me.heat >= 55) this.send({ t: "break" }); else sound.empty(); } }
    else { this.held[a] = down; this.tellHold(); }
  }

  /* ---------- every frame ---------- */

  private frame = (t: number) => {
    requestAnimationFrame(this.frame); const raw = (t - this.lastFrame) / 1000; this.lastFrame = t; if (!(raw > 0)) return;
    const dt = Math.min(0.1, raw), l = this.local, view = this.view!; this.times.push(raw); if (this.times.length > 40) this.times.shift(); this.fps = this.times.length / this.times.reduce((a, b) => a + b, 0);
    const stop = this.state.paused && !!l;
    if (l && !stop) { l.owed += dt; while (l.owed >= DT && this.local === l) { l.owed -= DT; l.room.step(); } }
    if (this.world && !stop) this.world.update(dt);
    view.frame(dt, stop); this.hud?.(dt);
    const watch = view.watching ? view.followId : null; if (watch !== this.state.watching) this.set({ watching: watch });
    if (this.world && this.world.started && !this.state.results) sound.setMood(this.world.living.length <= 2 || this.world.half < this.world.arena.half - 12 ? "tense" : "ride");
    if (this.state.settings.quality === "auto" && raw < 0.25 && !document.hidden) { // step the graphics down if this computer struggles
      this.slowFrames = this.fps < 42 ? this.slowFrames + raw : Math.max(0, this.slowFrames - raw);
      if (this.slowFrames > 3 && this.level !== "low") { this.level = this.level === "high" ? "medium" : "low"; this.slowFrames = 0; view.setLevel(this.level); }
    }
  };
  get graphics() { return this.level; }
}
export const game = new Game();
export const useGame = () => useSyncExternalStore(game.subscribe, () => game.state);
