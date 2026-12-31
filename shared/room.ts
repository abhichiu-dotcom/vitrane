/**
 * One room: who is in it, the lobby, and matches from the countdown to the results.
 * The server runs many of these. Practice mode runs one inside the browser.
 *
 *   lobby -> countdown -> live -> over -> lobby, or straight into the next match
 *               ^           |
 *               +-- break <-+   (modes played in rounds)
 *
 * The rules (sim.ts) decide who crashed into what. The tally (score.ts) decides what that is worth.
 */
import { BREAK, COUNTDOWN, DT, MAX_RIDERS, OVERTIME, RESULTS, SNAP_EVERY, TICK } from "./config.ts";
import { arenaById, arenas } from "./arenas.ts";
import { Bot, Map2D, type Skill } from "./ai.ts";
import { Sim, round, type Ev } from "./sim.ts";
import { Tally, type Card } from "./score.ts";
import { isMode, lengths, roundCounts, rulesOf } from "./modes.ts";
import { fresh, levelOf, plainLook, type Look, type Outcome, type Profile } from "./progress.ts";
import type { Kind, Options, Phase, Placing, Row, ToClient, ToServer } from "./protocol.ts";

export type Member = { id: number; profile: Profile; team: number; bot: boolean; ready: boolean; away: number | null; joined: number; wins: number; guest: boolean; /** touched anything since the last match began */ awake: boolean; send: (m: ToClient) => void };
type Go = Extract<ToClient, { t: "go" }>;

const botNames = ["Sable", "Cullet", "Marver", "Punty", "Gaffer", "Lehr", "Frit", "Tessera", "Quill", "Ingot", "Prunt", "Batch"];
const lookFor = (i: number): Look => ({ ...plainLook((i * 3 + 1) % 10), bike: i % 3, wheels: (i * 5 + 2) % 10, paint: i % 3, glass: i % 4, glow: i % 3 });
/** How many riders a match between strangers has. Computer riders make up the difference. */
const FULL = 6;

export class Room {
  /** Real riders only: the match waits for a second person instead of filling up. */ people = false;
  members: Member[] = [];
  phase: Phase = "lobby";
  opts: Options = { mode: "classic", arena: arenas[0].id, bots: 5, skill: "normal", minutes: 5, rounds: 3, friendly: false };
  sim: Sim | null = null; tally: Tally | null = null;
  empty = 0;
  /** Called once per person and match: when it ends, or when they leave a match that is still running. */
  onResult: (m: Member, o: Outcome, match: number) => void = () => {};

  onKick: (m: Member) => void = () => {};
  /** Someone rode a whole public match without touching anything. */ onIdle: (m: Member) => void = () => {};

  private clock = 0; private left = 0; private startAt: number | null = null; private until = 0; private endAt: number | null = null; private end: number | null = null; private overtime = false; private played = 0;
  private round = 0; private sideRounds: number[] = []; private started = 0; private match = 0; private paid = new Set<number>(); private entrants = 0; /** the real riders of a ranked match, with their rating when it began */ private ranked = new Map<number, { rating: number; team: number }>(); private gone = new Map<number, { name: string; look: Look; bot: boolean }>();
  private bots = new Map<number, Bot>(); private map = new Map2D(); private ids = 1; private arenaTurn = Math.floor(Math.random() * arenas.length);

  constructor(public code: string, public kind: Kind, opts: Partial<Options> = {}) { this.setOpts(opts); }

  get rules() { return rulesOf(this.opts.mode); }
  get humans() { return this.members.filter((m) => !m.bot); }
  get here() { return this.humans.filter((m) => m.away === null); }
  /** Between strangers, enough people are here to begin. */ get enough() { return this.here.length > (this.people ? 1 : 0); }
  get host() { return this.here[0] ?? this.humans[0]; }
  get open() { return this.humans.length < MAX_RIDERS; }
  /** Seconds until the clock runs out. Null when there is no clock. */
  get remaining() { return this.end === null || !this.sim ? null : Math.max(0, (this.end - this.sim.tick) * DT); }
  /** A match someone could still enjoy joining. */
  get joinable() { return this.phase !== "live" || !this.rules.respawn || (this.remaining ?? 0) > 45; }

  /* ---------- people ---------- */

  add(profile: Profile, send: Member["send"], guest = false): Member {
    const m: Member = { id: this.ids++, profile, team: this.smallTeam(), bot: false, ready: false, away: null, joined: this.clock, wins: 0, guest, awake: true, send };
    this.members.push(m); this.empty = 0;
    if (this.kind === "public" && this.phase === "lobby" && this.enough) this.startAt = Math.min(this.startAt ?? Infinity, this.clock + (this.here.length > 1 ? 6 : 9));
    if (this.rules.respawn && this.sim && this.phase === "live" && this.endAt === null) this.dropIn(m);
    this.tell(); if (this.sim && this.phase !== "lobby") this.catchUp(m);
    return m;
  }
  /** Joins a running match with respawns, in a computer rider's place if the arena is full enough. */
  private dropIn(m: Member) {
    const s = this.sim!, riding = s.riders.filter((r) => !r.left), bot = this.members.filter((x) => x.bot && (!this.rules.sides || x.team === this.fewerPeople())).at(-1) ?? this.members.filter((x) => x.bot).at(-1);
    if (bot && riding.length >= FULL) { m.team = bot.team; this.forget(bot); } else if (riding.length >= MAX_RIDERS) return;
    s.join({ id: m.id, team: m.team, bot: false }); this.tally!.enter(m.id, m.team, s.time); this.entrants++; if (this.kind === "public" && s.time < 45) this.ranked.set(m.id, { rating: m.profile.rating, team: m.team }); // someone who drops in later plays for points, not for their rating
  }
  private fewerPeople() { const n = [0, 0]; for (const m of this.humans) n[m.team]++; return n[0] <= n[1] ? 0 : 1; }
  /** Takes someone out of the match and the room, but keeps their name for the scoreboard. */
  private forget(m: Member) { if (this.sim?.rider(m.id)) { this.gone.set(m.id, { name: m.profile.name, look: m.profile.look, bot: m.bot }); this.sim.remove(m.id); this.tally?.leave(m.id); } this.bots.delete(m.id); this.members = this.members.filter((x) => x !== m); }
  leave(m: Member) {
    if (!this.members.includes(m)) return; const running = this.phase === "live" || this.phase === "countdown" || this.phase === "break";
    if (running && this.tally?.cards.has(m.id)) { this.settle(); this.pay(m, null); }
    this.forget(m); if (!this.here.length && running && !this.humans.length) this.stop(); this.tell();
  }
  /** Lost connection: a computer rider holds the seat until they return. */
  drop(m: Member) { m.away = this.clock; m.ready = false; if (this.sim?.rider(m.id)) this.bots.set(m.id, new Bot(m.id, "normal")); this.tell(); }
  back(m: Member, send: Member["send"]) { m.away = null; m.send = send; if (this.bots.delete(m.id)) this.sim?.input(m.id, 0, false, false); this.tell(); if (this.sim && this.phase !== "lobby") this.catchUp(m); }

  private smallTeam() { const n = [0, 0]; for (const m of this.members) n[m.team]++; return n[0] <= n[1] ? 0 : 1; }

  /* ---------- requests ---------- */

  handle(m: Member, msg: ToServer) {
    const sim = this.phase === "live" ? this.sim : null, host = m === this.host && this.kind !== "public";
    if (msg.t !== "in" || msg.s || msg.b || msg.d) m.awake = true;
    switch (msg.t) {
      case "in": (this.phase === "countdown" ? this.sim : sim)?.input(m.id, Number(msg.s), !!msg.b, !!msg.d, Number(msg.k) || 0); break;
      case "break": sim?.breaker(m.id); break;
      case "ready": m.ready = !!msg.v; this.tell(); break;
      case "team": if (this.phase === "lobby" && this.kind !== "public" && (msg.team === 0 || msg.team === 1)) { m.team = msg.team; this.tell(); } break;
      case "opts": if (host && (this.phase === "lobby" || this.phase === "over")) { this.setOpts(msg.opts ?? {}); this.tell(); } break;
      case "start": if (host && (this.phase === "lobby" || this.phase === "over")) this.begin(); break;
      case "kick": { const x = host && this.phase === "lobby" ? this.humans.find((q) => q.id === msg.seat && q !== m) : null; if (x) { this.onKick(x); this.leave(x); } break; }
      case "lobby": if (host && this.phase === "over") this.toLobby(); break;
    }
  }
  private setOpts(o: Partial<Options>) {
    if (isMode(o.mode)) this.opts.mode = o.mode;
    if (typeof o.arena === "string" && arenas.some((a) => a.id === o.arena)) this.opts.arena = o.arena;
    if (Number.isInteger(o.bots)) this.opts.bots = Math.max(0, Math.min(MAX_RIDERS - 1, o.bots!));
    if (o.skill === "easy" || o.skill === "normal" || o.skill === "hard") this.opts.skill = o.skill;
    if (lengths.includes(o.minutes!)) this.opts.minutes = o.minutes!;
    if (roundCounts.includes(o.rounds!)) this.opts.rounds = o.rounds!;
    if (typeof o.friendly === "boolean") this.opts.friendly = o.friendly;
  }

  /* ---------- time ---------- */

  step() {
    this.clock += DT;
    if (!this.here.length) this.empty += DT; else this.empty = 0;
    for (const m of [...this.humans]) if (m.away !== null && this.clock - m.away > 25) this.leave(m);
    switch (this.phase) {
      case "lobby":
        if (this.startAt !== null && !this.enough) { this.startAt = null; this.tell(); }
        if (this.startAt !== null && (this.clock >= this.startAt || (this.here.length > 1 && this.here.every((m) => m.ready)))) this.begin(); break;
      case "countdown": if ((this.left -= DT) <= 0) { this.phase = "live"; this.tell(); } break;
      case "live": this.play(); break;
      case "break": if (this.clock >= this.until) this.startRound(); break;
      case "over": {
        if (this.kind === "public" && this.clock >= this.until) for (const m of this.here) if (!m.awake) { this.onIdle(m); this.leave(m); } // an empty chair would only make the next match worse
        const all = this.here.length > 0 && this.here.every((m) => m.ready);
        if (all || this.clock >= this.until) { if (this.kind === "public" && !this.enough) this.toLobby(); else if (this.kind === "public" || all) this.begin(); else this.toLobby(); }
      }
    }
  }
  private toLobby() { this.phase = "lobby"; this.stop(); this.startAt = null; this.here.forEach((m) => (m.ready = false)); this.tell(); }
  private stop() { this.members = this.members.filter((m) => !m.bot); this.bots.clear(); this.sim = null; this.tally = null; this.gone.clear(); if (this.phase !== "over") this.phase = "lobby"; }

  /** Starts a match: seats, sides, computer riders and a clean scoreboard. */
  begin() {
    this.phase = "lobby"; this.stop(); if (!this.here.length) { this.startAt = null; return; }
    if (this.kind === "public") { this.opts.arena = arenas[this.arenaTurn++ % arenas.length].id; this.opts.bots = this.people ? 0 : Math.max(0, FULL - this.here.length); this.opts.skill = "normal"; this.opts.minutes = 5; this.opts.rounds = 3; this.opts.friendly = false; }
    const people = this.here.slice(0, MAX_RIDERS), sides = this.rules.sides; if (sides && this.kind === "public") people.forEach((m, i) => (m.team = i % 2));
    let bots = Math.min(this.opts.bots, MAX_RIDERS - people.length); if (people.length + bots < 2) bots = 1; if (sides && (people.length + bots) % 2 && people.length + bots < MAX_RIDERS) bots++;
    const from = Math.floor(Math.random() * botNames.length);
    for (let i = 0; i < bots; i++) { const id = this.ids++, k = from + i; this.members.push({ id, bot: true, team: this.smallTeam(), ready: true, away: null, joined: this.clock, wins: 0, guest: false, awake: true, send: () => {}, profile: { ...fresh(botNames[k % botNames.length]), look: lookFor(k) } }); }
    this.match++; this.round = 0; for (const m of people) m.awake = false; this.sideRounds = Array(Math.max(1, sides)).fill(0); this.paid.clear(); this.ranked.clear(); if (this.kind === "public") for (const m of people) this.ranked.set(m.id, { rating: m.profile.rating, team: m.team }); this.started = this.clock; this.tally = new Tally(this.rules); this.startRound();
  }

  /** Everyone gets a fresh bike and an empty arena. Scores carry over from round to round. */
  private startRound() {
    if (!this.here.length) { this.toLobby(); return; }
    this.round++; this.startAt = null; this.endAt = null; this.overtime = false; const riding = this.humans.slice(0, MAX_RIDERS), list = [...riding, ...this.members.filter((m) => m.bot)];
    while (list.length > MAX_RIDERS) { const b = list.pop()!; this.forget(b); } // people who arrived during the match take over from computer riders
    list.sort(() => Math.random() - 0.5); // nobody always starts in the same place. With sides, they alternate.
    if (this.rules.sides) { const a = list.filter((m) => m.team === 0), b = list.filter((m) => m.team === 1); list.length = 0; while (a.length || b.length) { if (a.length) list.push(a.shift()!); if (b.length) list.push(b.shift()!); } }
    this.sim = new Sim(arenaById(this.opts.arena), list.map((m) => ({ id: m.id, team: m.team, bot: m.bot })), { ...this.rules, friendly: this.opts.friendly }); this.bots.clear();
    for (const m of list) { this.tally!.enter(m.id, m.team, 0); if (m.bot || m.away !== null) this.bots.set(m.id, new Bot(m.id, m.bot ? this.opts.skill : "normal")); }
    this.entrants = Math.max(this.round === 1 ? 0 : this.entrants, list.length); this.end = this.rules.timed ? this.opts.minutes * 60 * TICK : null; this.tally!.drain();
    this.members.forEach((m) => (m.ready = m.bot)); this.phase = "countdown"; this.left = COUNTDOWN; this.tell(); for (const m of this.here) m.send(this.go());
  }

  private go(): Go {
    const s = this.sim!; return { t: "go", arena: s.arena.id, mode: this.opts.mode, friendly: this.opts.friendly, count: Math.max(0, this.phase === "countdown" ? this.left : 0), tick: s.tick, half: s.half, round: this.round, rounds: this.rules.timed ? 1 : this.opts.rounds, sides: this.sideRounds, end: this.end, cards: this.tally!.rows(), riders: s.riders.filter((r) => !r.left).map((r) => ({ id: r.id, team: r.team, x: r.x, z: r.z, yaw: r.yaw, alive: r.alive, trail: r.trail.id, back: !r.alive && s.respawn ? Math.round(r.backAt * TICK) : null })) };
  }
  /** Sends a match that's already running to someone who just arrived. */
  private catchUp(m: Member) {
    const s = this.sim!; m.send({ ...this.go(), trails: [...s.field.trails.values()].map((q) => [q.id, q.owner, q.pts, q.cuts, Number.isFinite(q.gone) ? round(q.gone) : 0]) }); m.send(this.snapshot([]));
    if (this.phase === "break" || this.phase === "over") m.send({ t: "round", winner: -2, round: this.round, rounds: this.opts.rounds, sides: this.sideRounds, next: Math.max(0, this.until - this.clock) });
  }

  private play() {
    const s = this.sim!, t = this.tally!;
    if (this.bots.size) { if (s.tick % 15 === 0) this.map.build(s); for (const b of this.bots.values()) b.think(s, this.map); }
    s.step(); let moved: number | undefined;
    if (this.endAt === null) {
      if (s.outs.length) { t.outs(s.outs, s.time, this.remaining); }
      for (const e of s.events) if (e[0] === "s") t.born(e[1], s.time);
      if (s.tick % 30 === 0) t.survive(s.riders.filter((r) => r.alive).map((r) => r.id), s.time);
      if (this.end !== null && s.tick >= this.end) {
        if (!this.overtime && t.tied() && s.riders.filter((r) => !r.left).length > 1) { this.overtime = true; moved = this.end = s.tick + OVERTIME * TICK; } else this.decide(); // a tie plays on until someone scores
      } else if (this.overtime && !t.tied()) this.decide();
      else if (!this.rules.respawn && s.winner() !== null) this.decide();
      else if (this.rules.respawn && new Set(s.riders.filter((r) => !r.left).map((r) => (this.rules.sides ? r.team : r.id))).size < 2) this.decide();
    }
    s.outs = []; if (s.tick % SNAP_EVERY === 0 || moved || s.events.some((e) => e[0] === "o" || e[0] === "s")) {
      const snap = this.snapshot(s.events) as Extract<ToClient, { t: "s" }>, d = t.drain(); if (d.cards.length) snap.c = d.cards; if (d.gains.length) snap.g = d.gains; if (moved) snap.x = moved; s.events = []; for (const m of this.here) m.send(snap);
    }
    if (this.endAt !== null && this.clock >= this.endAt) this.finish();
  }
  /** It's over. A breath to enjoy the last shatter, in which nobody can lose any more. */
  private decide() { const s = this.sim!; this.endAt = this.clock + (this.rules.timed ? 1.2 : 1.6); s.over = true; this.played = s.time;
    if (this.rules.timed) { const t = this.tally!, w = t.winner(); for (const r of s.riders) if ((this.rules.sides ? r.team : r.id) === w && !r.left) { s.heroes.add(r.id); if (!r.alive) r.backAt = s.time; } }
  }
  private snapshot(e: Ev[]): ToClient {
    const s = this.sim!, r = s.riders.filter((q) => q.alive).map((q): Row => [q.id, round(q.x), round(q.z), round(q.yaw, 1e4), round(q.w, 1e4), round(q.bar, 1e4), round(q.speed), round(q.heat, 100), round(q.along), q.steer, (q.boost ? 1 : 0) | (s.time < q.breakUntil ? 2 : 0) | (q.slow ? 4 : 0) | (s.tick < q.safeUntil ? 8 : 0)]);
    return e.length ? { t: "s", k: s.tick, h: round(s.half), r, e } : { t: "s", k: s.tick, h: round(s.half), r };
  }
  private settle() { const s = this.sim; if (s && this.phase === "live") this.tally!.rest(s.riders.filter((r) => r.alive).map((r) => r.id), s.time); }

  /** The end of a round, and of the match if that was the last one it takes. */
  private finish() {
    const s = this.sim!, t = this.tally!, R = this.rules; this.settle();
    if (!R.timed) {
      const w = s.winner() ?? -1; if (w >= 0) { t.roundWon(R.sides ? s.riders.filter((r) => r.team === w && !r.left).map((r) => r.id) : [w]); if (R.sides) this.sideRounds[w]++; }
      const need = Math.floor(this.opts.rounds / 2) + 1, best = R.sides ? Math.max(...this.sideRounds) : Math.max(...[...t.cards.values()].map((c) => c.rounds));
      const alone = new Set(this.members.map((m) => (R.sides ? m.team : m.id))).size < 2;
      if (best < need && this.round < this.opts.rounds && !alone) {
        this.phase = "break"; this.until = this.clock + BREAK; this.flush(); for (const m of this.here) m.send({ t: "round", winner: w, round: this.round, rounds: this.opts.rounds, sides: this.sideRounds, next: BREAK }); this.tell(); return;
      }
    }
    const win = t.winner(R.sides && !R.timed ? this.sideRounds : undefined), sides = R.sides ? (R.timed ? t.sideScores() : [...this.sideRounds]) : [], won = (c: Card) => win >= 0 && !c.left && (R.sides ? c.team === win : c.id === win); t.matchWon([...t.cards.values()].filter(won).map((c) => c.id)); this.flush();
    const order = t.ranking().sort((a, b) => Number(won(b)) - Number(won(a))), placings: Placing[] = order.map((c, i) => { const who = this.members.find((x) => x.id === c.id), g = this.gone.get(c.id); return { id: c.id, name: who?.profile.name ?? g?.name ?? "Rider", look: who?.profile.look ?? g?.look ?? lookFor(0), bot: who?.bot ?? g?.bot ?? false, team: c.team, place: i + 1, won: won(c), score: c.score, kills: c.kills, deaths: c.deaths, assists: c.assists, bestStreak: c.bestStreak, rounds: c.rounds, time: c.time, awards: c.awards, left: c.left }; });
    this.phase = "over"; this.until = this.clock + RESULTS; for (const m of this.members) { if (placings.find((x) => x.id === m.id)?.won) m.wins++; m.ready = m.bot; }
    for (const m of this.here) m.send({ t: "end", winner: win, placings, sides, next: RESULTS, time: this.rules.timed ? this.played : this.clock - this.started, mode: this.opts.mode });
    for (const m of this.humans) this.pay(m, placings); this.tell();
  }
  private flush() { const d = this.tally!.drain(); if (d.cards.length || d.gains.length) for (const m of this.here) m.send({ ...(this.snapshot([]) as Extract<ToClient, { t: "s" }>), c: d.cards, g: d.gains }); }
  /** Reports one person's match, once. No placings means they left before the end. */
  private pay(m: Member, placings: Placing[] | null) {
    const c = this.tally?.cards.get(m.id); if (!c || this.paid.has(m.id)) return; this.paid.add(m.id); const p = placings?.find((x) => x.id === m.id), others = this.humans.filter((x) => x !== m && this.tally!.cards.has(x.id)).length;
    this.onResult(m, { mode: this.opts.mode, won: !!p?.won, place: p?.place ?? this.entrants, of: Math.max(2, this.entrants), score: c.score, kills: c.kills, humanKills: c.people, deaths: c.deaths, assists: c.assists, bestStreak: c.bestStreak, time: c.time, life: c.life, people: others + 1, left: !p, field: this.field(m, placings) }, this.match);
  }

  /** How someone did against each real opponent of a ranked match. Those who walked out lose to everyone who stayed. */
  private field(m: Member, placings: Placing[] | null) {
    if (!this.ranked.has(m.id)) return undefined; const me = placings?.find((x) => x.id === m.id), sides = this.rules.sides > 0, mine = this.ranked.get(m.id)!;
    return [...this.ranked].filter(([id, r]) => id !== m.id && !(sides && r.team === mine.team)).map(([id, r]) => { const q = placings?.find((x) => x.id === id); return { rating: r.rating, beat: !me ? 0 : !q || q.left ? 1 : sides ? (me.won ? 1 : q.won ? 0 : 0.5) : me.place < q.place ? 1 : 0 }; });
  }

  /** Everyone gets the room as it stands now. */
  tell() {
    const seats = this.members.map((m) => ({ id: m.id, name: m.profile.name, look: m.profile.look, level: levelOf(m.profile.xp), team: m.team, bot: m.bot, ready: m.ready, away: m.away !== null, host: m === this.host, wins: m.wins, person: !m.bot, guest: m.guest }));
    for (const m of this.here) m.send({ t: "room", code: this.code, kind: this.kind, phase: this.phase, you: m.id, seats, opts: { ...this.opts }, startsIn: this.startAt === null ? null : Math.max(0, this.startAt - this.clock), people: this.people });
  }
}
export type { Skill };
