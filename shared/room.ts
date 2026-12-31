/**
 * One room: who is in it, the lobby, the countdown, the match and the results.
 * The server runs many of these. Practice mode runs one inside the browser.
 */
import { COUNTDOWN, DT, MAX_RIDERS, RESULTS, SNAP_EVERY } from "./config.ts";
import { arenaById, arenas } from "./arenas.ts";
import { Bot, Map2D, type Skill } from "./ai.ts";
import { Sim, round, type Ev } from "./sim.ts";
import { levelOf, type Look, type Outcome, type Profile } from "./progress.ts";
import type { Kind, Options, Phase, Placing, Row, ToClient, ToServer } from "./protocol.ts";

export type Member = { id: number; profile: Profile; team: number; bot: boolean; ready: boolean; away: number | null; joined: number; wins: number; send: (m: ToClient) => void };

const botNames = ["Sable", "Cullet", "Marver", "Punty", "Gaffer", "Lehr", "Frit", "Tessera", "Quill", "Ingot", "Prunt", "Batch"];
const lookFor = (i: number): Look => ({ bike: i % 3, color: (i * 3 + 1) % 10, glass: i % 4, glow: i % 3 });

export class Room {
  members: Member[] = [];
  phase: Phase = "lobby";
  opts: Options = { mode: "ffa", arena: arenas[0].id, bots: 5, skill: "normal" };
  sim: Sim | null = null;
  empty = 0;
  /** Called once per human when a match ends. */
  onResult: (m: Member, o: Outcome) => void = () => {};

  private clock = 0; private left = 0; private startAt: number | null = null; private overUntil = 0; private endAt: number | null = null;
  private bots = new Map<number, Bot>(); private map = new Map2D();
  private ids = 1; private corners = new Map<number, [number, number][]>();
  private entrants = 0; private arenaTurn = Math.floor(Math.random() * arenas.length);

  constructor(public code: string, public kind: Kind, opts: Partial<Options> = {}) { this.setOpts(opts); }

  get humans() { return this.members.filter((m) => !m.bot); }
  get here() { return this.humans.filter((m) => m.away === null); }
  get host() { return this.here[0] ?? this.humans[0]; }
  get open() { return this.humans.length < MAX_RIDERS; }

  /* ---------- people ---------- */

  add(profile: Profile, send: Member["send"]): Member {
    const m: Member = { id: this.ids++, profile, team: this.smallTeam(), bot: false, ready: false, away: null, joined: this.clock, wins: 0, send };
    this.members.push(m); this.empty = 0;
    if (this.sim && this.phase !== "lobby") this.catchUp(m);
    if (this.kind === "public" && this.phase === "lobby") this.startAt = Math.min(this.startAt ?? Infinity, this.clock + (this.here.length > 1 ? 6 : 9));
    this.tell();
    return m;
  }
  leave(m: Member) {
    this.sim?.remove(m.id); this.bots.delete(m.id);
    this.members = this.members.filter((x) => x !== m);
    this.tell();
  }
  /** Lost connection: a computer rider holds the seat until they return. */
  drop(m: Member) { m.away = this.clock; m.ready = false; if (this.sim?.rider(m.id)?.alive) this.bots.set(m.id, new Bot(m.id, "normal")); this.tell(); }
  back(m: Member, send: Member["send"]) { m.away = null; m.send = send; this.bots.delete(m.id); if (this.sim && this.phase !== "lobby") this.catchUp(m); this.tell(); }

  private smallTeam() { const n = [0, 0]; for (const m of this.members) n[m.team]++; return n[0] <= n[1] ? 0 : 1; }

  /* ---------- requests ---------- */

  handle(m: Member, msg: ToServer) {
    const sim = this.phase === "live" ? this.sim : null, host = m === this.host;
    switch (msg.t) {
      case "turn": if (msg.s === -1 || msg.s === 1) sim?.turn(m.id, msg.s, this.kind === "practice" ? null : Number(msg.at)); break;
      case "hold": sim?.hold(m.id, !!msg.b, !!msg.s); break;
      case "break": sim?.breaker(m.id); break;
      case "ready": m.ready = !!msg.v; this.tell(); break;
      case "team": if (this.phase === "lobby" && this.kind !== "public" && (msg.team === 0 || msg.team === 1)) { m.team = msg.team; this.tell(); } break;
      case "opts": if (host && this.phase === "lobby" && this.kind !== "public") { this.setOpts(msg.opts ?? {}); this.tell(); } break;
      case "start": if (host && this.phase === "lobby" && this.kind !== "public") this.begin(); break;
    }
  }
  private setOpts(o: Partial<Options>) {
    if (o.mode === "ffa" || o.mode === "teams") this.opts.mode = o.mode;
    if (typeof o.arena === "string" && arenas.some((a) => a.id === o.arena)) this.opts.arena = o.arena;
    if (Number.isInteger(o.bots)) this.opts.bots = Math.max(0, Math.min(MAX_RIDERS - 1, o.bots!));
    if (o.skill === "easy" || o.skill === "normal" || o.skill === "hard") this.opts.skill = o.skill;
  }

  /* ---------- time ---------- */

  step() {
    this.clock += DT;
    if (!this.here.length) this.empty += DT; else this.empty = 0;
    for (const m of [...this.humans]) if (m.away !== null && this.clock - m.away > 25) this.leave(m);

    if (this.phase === "lobby") {
      if (this.startAt !== null && !this.here.length) this.startAt = null;
      if (this.startAt !== null && (this.clock >= this.startAt || (this.here.length > 1 && this.here.every((m) => m.ready)))) this.begin();
    } else if (this.phase === "countdown") {
      if ((this.left -= DT) <= 0) { this.phase = "live"; this.tell(); }
    } else if (this.phase === "live") this.play();
    else if (this.phase === "over") {
      const all = this.here.length > 0 && this.here.every((m) => m.ready);
      if (all || this.clock >= this.overUntil) {
        if (this.kind === "public" || all) this.begin(); else { this.phase = "lobby"; this.clearBots(); this.here.forEach((m) => (m.ready = false)); this.tell(); }
      }
    }
  }

  private clearBots() { this.members = this.members.filter((m) => !m.bot); this.bots.clear(); this.sim = null; }

  begin() {
    if (!this.here.length) { this.phase = "lobby"; this.startAt = null; return; }
    this.clearBots();
    if (this.kind === "public") { this.opts.arena = arenas[this.arenaTurn++ % arenas.length].id; this.opts.bots = Math.max(0, 6 - this.here.length); this.opts.skill = "normal"; }
    const people = this.here.slice(0, MAX_RIDERS);
    if (this.opts.mode === "teams" && this.kind === "public") people.forEach((m, i) => (m.team = i % 2));
    let bots = Math.min(this.opts.bots, MAX_RIDERS - people.length);
    if (people.length + bots < 2) bots = 1;
    if (this.opts.mode === "teams" && (people.length + bots) % 2 && people.length + bots < MAX_RIDERS) bots++;
    const from = Math.floor(Math.random() * botNames.length);
    for (let i = 0; i < bots; i++) {
      const id = this.ids++, k = from + i;
      this.members.push({ id, bot: true, team: this.smallTeam(), ready: true, away: null, joined: this.clock, wins: 0, send: () => {}, profile: { name: botNames[k % botNames.length], look: lookFor(k), xp: 0, matches: 0, wins: 0, losses: 0, shatters: 0, time: 0, bestTime: 0, bestShatters: 0, streak: 0, bestStreak: 0 } });
      this.bots.set(id, new Bot(id, this.opts.skill));
    }
    const list = [...people, ...this.members.filter((m) => m.bot)];
    // Shuffle seats so nobody always starts in the same place. In teams, alternate the sides.
    list.sort(() => Math.random() - 0.5);
    if (this.opts.mode === "teams") { const a = list.filter((m) => m.team === 0), b = list.filter((m) => m.team === 1); list.length = 0; while (a.length || b.length) { if (a.length) list.push(a.shift()!); if (b.length) list.push(b.shift()!); } }
    this.sim = new Sim(arenaById(this.opts.arena), list.map((m) => ({ id: m.id, team: m.team, bot: m.bot })), this.opts.mode === "teams");
    this.entrants = list.length;
    this.corners = new Map(this.sim.riders.map((r) => [r.id, [[r.x, r.z]]]));
    this.members.forEach((m) => (m.ready = m.bot));
    this.phase = "countdown"; this.left = COUNTDOWN; this.startAt = null; this.endAt = null;
    this.tell();
    for (const m of this.here) m.send(this.go());
  }

  private go(): ToClient {
    const s = this.sim!;
    return { t: "go", arena: s.arena.id, mode: this.opts.mode, count: Math.max(0, this.left), tick: s.tick, half: s.half, riders: s.riders.map((r) => ({ id: r.id, team: r.team, x: r.x, z: r.z, dir: r.dir })) };
  }
  /** Sends a match that's already running to someone who just arrived. */
  private catchUp(m: Member) {
    const s = this.sim!;
    m.send({ ...(this.go() as Extract<ToClient, { t: "go" }>), count: this.phase === "countdown" ? this.left : 0,
      corners: [...this.corners], walls: s.segs.filter((q) => !s.riders.some((r) => r.live === q)).map((q) => [q.owner, q.part, q.x1, q.z1, q.x2, q.z2]) });
    m.send(this.snapshot([...s.riders.filter((r) => !r.alive).map((r): Ev => ["o", r.id, -1, "left", r.x, r.z])]));
  }

  private play() {
    const s = this.sim!;
    if (this.bots.size) { if (s.tick % 7 === 0) this.map.build(s); for (const b of this.bots.values()) b.think(s, this.map); }
    s.step();
    for (const e of s.events) if (e[0] === "t") this.corners.get(e[1])?.push([e[2], e[3]]);
    if (s.tick % SNAP_EVERY === 0 || s.events.some((e) => e[0] === "o" || e[0] === "t")) {
      const snap = this.snapshot(s.events.length ? s.events : undefined);
      s.events = [];
      for (const m of this.here) m.send(snap);
    }
    if (this.endAt === null && s.winner() !== null) this.endAt = this.clock + 1.6; // a breath to enjoy the last shatter
    if (this.endAt !== null && this.clock >= this.endAt) this.finish();
  }
  private snapshot(e?: Ev[]): ToClient {
    const s = this.sim!;
    const r = s.riders.filter((q) => q.alive).map((q): Row => [q.id, round(q.x), round(q.z), q.dir, Math.round(q.speed * 100) / 100, Math.round(q.heat), (q.boost && q.heat > 0 ? 1 : 0) | (s.time < q.breakUntil ? 2 : 0) | (q.crash ? 4 : 0), q.turns]);
    return e ? { t: "s", k: s.tick, h: round(s.half), r, e } : { t: "s", k: s.tick, h: round(s.half), r };
  }

  private finish() {
    const s = this.sim!, w = s.winner() ?? -1, end = s.time;
    const placings: Placing[] = s.riders.map((r) => {
      const m = this.members.find((x) => x.id === r.id);
      const won = w >= 0 && (this.opts.mode === "teams" ? r.team === w : r.id === w);
      return { id: r.id, name: m?.profile.name ?? "Left early", look: m?.profile.look ?? lookFor(0), team: r.team, bot: r.bot, place: r.alive ? 1 : r.place, kills: r.kills, time: r.alive ? end : r.outAt, won };
    }).sort((a, b) => Number(b.won) - Number(a.won) || a.place - b.place || b.kills - a.kills);
    this.phase = "over"; this.overUntil = this.clock + RESULTS;
    for (const m of this.members) { const p = placings.find((x) => x.id === m.id); if (p?.won) m.wins++; m.ready = m.bot; }
    for (const m of this.here) m.send({ t: "end", winner: w, placings, next: RESULTS });
    for (const m of this.humans) {
      const p = placings.find((x) => x.id === m.id);
      if (p) this.onResult(m, { won: p.won, place: p.place, of: this.entrants, kills: p.kills, humanKills: s.rider(m.id)?.people ?? 0, time: p.time });
    }
    this.tell();
  }

  /** Everyone gets the room as it stands now. */
  tell() {
    const seats = this.members.map((m) => ({ id: m.id, name: m.profile.name, look: m.profile.look, level: levelOf(m.profile.xp), team: m.team, bot: m.bot, ready: m.ready, away: m.away !== null, host: m === this.host, wins: m.wins }));
    for (const m of this.here) m.send({ t: "room", code: this.code, kind: this.kind, phase: this.phase, you: m.id, seats, opts: { ...this.opts }, startsIn: this.startAt === null ? null : Math.max(0, this.startAt - this.clock) });
  }
}
export type { Skill };
