/** Turns a World into pictures: bikes, trails, camera, effects, and what the screen shows. */
import * as THREE from "three";
import { BREAK_TIME, RESPAWN, SPEED, TICK } from "../../shared/config.ts";
import { arenas } from "../../shared/arenas.ts";
import { colors, plainLook, teamColors, type Look } from "../../shared/progress.ts";
import type { Seat } from "../../shared/protocol.ts";
import { sound } from "../audio/sound.ts";
import { Bike, plainDress, type Dress } from "./bike.ts";
import { Trails } from "./trail.ts";
import { Debris } from "./sparks.ts";
import { Stage, type Quality, type Tuning } from "./stage.ts";
import type { Gain } from "../../shared/score.ts";
import { World, type Glass, type Happening, type Racer } from "./world.ts";

type Actor = { steer: number; bike: Bike; look: Look; color: THREE.Color; name: string; hex: string };
export type Scene = "title" | "home" | "garage" | "hall" | "lobby" | "away";
/** How riders' colors are shown. own: as they chose. clear: eight colors that stay apart with any kind of color vision. rival: you in blue, everyone else in orange. */
export type Palette = "own" | "clear" | "rival";
const CLEAR = ["#ffffff", "#e69f00", "#56b4e9", "#009e73", "#f0e442", "#0072b2", "#d55e00", "#cc79a7"];
export const dressOf = (l: Look): Dress => ({ bike: l.bike, body: colors[l.color].hex, trail: colors[l.trail].hex, wheels: colors[l.wheels].hex, paint: l.paint, glow: l.glow, fx: l.fx });
/** Camera places around a standing bike: angle, distance, height, how far back along the bike it looks, and how high. */
type Shot = [angle: number, dist: number, height: number, z: number, y: number];
const SHOTS: Record<string, Shot> = { title: [0.36, 7.7, 0.7, -1.1, -0.52], home: [0.66, 5.3, 0.62, -1.5, 0.92], away: [2.62, 9.5, 1.5, -1.5, 0.92], hall: [0.78, 6.1, 1.25, -1.45, 0.78], garage: [0.95, 5.4, 1.35, -1.5, 0.72], wheels: [1.3, 4.6, 0.6, -1.3, 0.55], trail: [2.52, 6.6, 1.75, -3.6, 0.7], glass: [2.2, 5.2, 1.15, -4.2, 0.8], glow: [0.52, 4.2, 0.85, -1.3, 0.72], fx: [2.15, 5.6, 1.3, -2.6, 0.7], bike: [1.15, 5.9, 1.2, -1.5, 0.7] };
const near = (a: number, b: number) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
const smooth = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/** A camera on a damper: follows without overshooting, at any frame rate. */
class Follow { v = V(); constructor(public x = V()) {} to(t: THREE.Vector3, time: number, dt: number) { const w = 2 / Math.max(1e-4, time), k = 1 / (1 + w * dt + 0.48 * (w * dt) ** 2 + 0.235 * (w * dt) ** 3), c = this.x.clone().sub(t), q = this.v.clone().addScaledVector(c, w).multiplyScalar(dt); this.v.sub(q.clone().multiplyScalar(w)).multiplyScalar(k); this.x.copy(t).add(c.add(q).multiplyScalar(k)); return this.x; } snap(t: THREE.Vector3) { this.x.copy(t); this.v.set(0, 0, 0); } }

export class View {
  stage: Stage; world: World | null = null; actors = new Map<number, Actor>();
  private trails!: Trails; private debris!: Debris; private show: { bike: Bike; key: string } | null = null; private lamps = new THREE.Group(); private flash = new THREE.PointLight("#ffffff", 0, 60, 1.7); private flashes: { x: number; z: number; c: THREE.Color; t: number; k: number }[] = [];
  scene: Scene = "title"; /** which part the garage is working on */ part: keyof Look | null = null; spin = 0; spinV = 0; zoom = 1; palette: Palette = "own"; private row: { id: number; bike: Bike; key: string; x: number; z: number; yaw: number; t: number }[] = [];
  private camYaw = 0; private camV = 0; private sway = 0; private surge = 0; private pos = new Follow(V(0, 3, -9)); private at = new Follow(V()); private roll = 0; private shake = 0; private t = 0; private pull = 0;
  followId = -1; private slowUntil = 0; lookBack = false; private back = 0; private wasBoost = false; private heatReady = true; private bells = 9; ended = false; winner = -1; private endAt = 0;
  /** calm: 1 is the full camera, 0 keeps it level and still. flash: brightness of crashes. dist: how far back it rides. grip: how quickly it follows. */ opts = { shake: 1, fov: 62, calm: 1, flash: 1, dist: 1, grip: 1, fx: 1 }; onOut: (r: Racer, by: Racer | null, cause: string) => void = () => {}; onGain: (list: Gain[]) => void = () => {}; onChange: () => void = () => {}; private seats: Seat[] = []; private used = new Set<number>(); private lift = 0;

  constructor(canvas: HTMLCanvasElement, level: Quality, tuning: Tuning = {}) { this.stage = new Stage(canvas, level, tuning); this.furnish(); this.stage.setArena(arenas[0]); this.lamp(); this.stage.scene.add(this.flash); this.hideExtras(); this.warm(); }
  /** Prepares the crash shaders now, so the first crash doesn't stutter. */
  private warm() { for (const d of [0, 1, 2]) { const b = new Bike(plainDress(d, "#ffffff")); b.wreck(V(), V(0, 1, 0)); this.stage.scene.add(b.group); this.stage.gl.compile(this.stage.scene, this.stage.cam); this.stage.scene.remove(b.group); b.dispose(); } }
  private furnish() { this.trails = new Trails(); this.debris = new Debris(this.stage.q.debris); this.stage.scene.add(this.trails.group, this.debris.group); this.stage.lights = this.trails.lightScene; }
  private hideExtras() { this.stage.hideInMirror(...this.debris.group.children.filter((_, i) => i === 0)); }
  /** Studio lights for the bike behind the menus. */
  private lamp() { const s = (c: string, k: number, x: number, y: number, z: number, a = 0.6) => { const l = new THREE.SpotLight(c, k, 40, a, 0.9, 1.6); l.position.set(x, y, z); l.target.position.set(0, 0.5, -1.4); this.lamps.add(l, l.target); }; s("#ffe9d2", 90, -3.2, 5.2, 3.6); s("#9fc4ff", 110, 5.5, 2.4, -5.5); s("#ff9a62", 60, -5.5, 1.6, -4.5); s("#dfe8ff", 30, 3.5, 3.5, 4.5); this.stage.scene.add(this.lamps); }
  setLevel(level: Quality, tuning?: Tuning) {
    if (level === this.stage.level && !tuning) return; this.stage.scene.remove(this.trails.group, this.debris.group); this.trails.dispose(); this.debris.dispose(); this.stage.setLevel(level, tuning); this.furnish(); this.hideExtras(); for (const a of this.actors.values()) this.stage.hideInMirror(a.bike.group.children[1], a.bike.group.children[2]); if (this.show) { const k = this.show.key; this.showOff(JSON.parse(k), true); } for (const r of this.row) this.stage.hideInMirror(r.bike.group.children[1]);
  }
  showOff(look: Look, force = false) {
    const key = JSON.stringify(look); if (!force && this.show?.key === key) return;
    if (this.show) { this.stage.scene.remove(this.show.bike.group); this.stage.showInMirror(this.show.bike.group.children[1]); this.show.bike.dispose(); }
    const bike = new Bike(dressOf(look)); bike.group.visible = !this.world && !this.row.length; this.show = { bike, key }; this.stage.scene.add(bike.group); this.stage.hideInMirror(bike.group.children[1]);
  }

  /** Puts everyone in a lobby on their own bike, in two rows, you in front. Only what changed is rebuilt. */
  lineup(seats: { id: number; look: Look; team: number }[], me: number, sides: boolean) {
    const order = sides ? [...seats].sort((a, b) => a.team - b.team) : [...seats].sort((a, b) => Number(b.id === me) - Number(a.id === me)), old = this.row; this.row = [];
    order.slice(0, 8).forEach((s, i) => {
      const hex = sides ? teamColors[s.team] : null, dress = hex ? { ...dressOf(s.look), body: hex, trail: hex, wheels: hex } : dressOf(s.look), key = JSON.stringify(dress); let r = old.find((q) => q.id === s.id && q.key === key);
      const k = sides ? order.filter((q, j) => q.team === s.team && j < i).length : i, x = sides ? (s.team ? 1 : -1) * (1.25 + (k % 2) * 1.75) * -1 : [0, 1.85, -1.85, 3.6, -3.6, 0.95, -0.95, 2.8][i], z = sides ? -Math.floor(k / 2) * 3.2 - (k % 2) * 0.7 : i < 5 ? -Math.abs(x) * 0.42 : -4.4 - Math.abs(x) * 0.3;
      if (!r) { const was = old.find((q) => q.id === s.id); r = { id: s.id, bike: new Bike(dress), key, x, z, yaw: -x * 0.045, t: was ? 9 : 0 }; if (!was) r.bike.revive(this.stage.sun); this.stage.scene.add(r.bike.group); this.stage.hideInMirror(r.bike.group.children[1]); r.bike.detail(Math.max(this.stage.q.lod, i > 2 ? 1 : 0)); }
      Object.assign(r, { x, z, yaw: -x * 0.045 }); this.row.push(r);
    });
    for (const r of old) if (!this.row.includes(r)) { this.stage.scene.remove(r.bike.group); this.stage.showInMirror(r.bike.group.children[1]); r.bike.dispose(); } if (this.show) this.show.bike.group.visible = !this.world && !this.row.length;
  }
  /** Where the names in a lobby go on the screen. */
  spots() { return this.row.map((r) => { const v = V(r.x, 1.95, r.z - 1.2).project(this.stage.cam); return { id: r.id, x: (v.x + 1) / 2, y: (1 - v.y) / 2, on: v.z < 1 }; }); }

  /* ---------- matches ---------- */

  begin(w: World, seats: Seat[]) {
    this.end(); this.lineup([], -1, false); this.stage.indoors(false); this.stage.jolt = this.opts.flash; this.world = w; this.ended = false; this.winner = -1; this.stage.setArena(w.arena); this.hideExtras(); this.lamps.visible = false; if (this.show) this.show.bike.group.visible = false;
    this.used.clear(); const mine = seats.find((s) => s.id === w.me?.id); if (mine) this.used.add(mine.look.trail); this.seats = seats; for (const r of w.racers) this.cast(r);
    w.onEvent = (e) => this.happen(e); this.followId = w.me?.id ?? w.racers[0]?.id ?? -1; this.bells = 4; this.wasBoost = false; this.heatReady = false; this.pull = 0; this.camV = 0; this.sway = 0; this.trails.reset(); const f = w.get(this.followId); if (f) { this.camYaw = f.yaw; this.pos.snap(V(f.x, 14, f.z)); }
    sound.arena(w.arena.id);
  }
  /** The room changed: names, or someone new. */
  meet(seats: Seat[]) { this.seats = seats; for (const s of seats) { const a = this.actors.get(s.id); if (a) a.name = s.name; } }
  /** Gives a rider a bike, and a color nobody else has. */
  private cast(r: Racer) {
    const w = this.world!, seat = this.seats.find((s) => s.id === r.id), look = { ...(seat?.look ?? plainLook(r.slot % colors.length)) }, mine = r === w.me; if (this.used.size >= colors.length) this.used.clear();
    if (!mine) while (this.used.has(look.trail)) look.trail = (look.trail + 5) % colors.length; this.used.add(look.trail); // 5 and 12 share no factor, so this reaches every color
    const set = w.teams ? teamColors[r.team] : this.palette === "clear" ? CLEAR[mine ? 0 : 1 + ([...this.actors.keys()].filter((id) => id !== w.me?.id).length % 7)] : this.palette === "rival" ? (mine ? "#56b4e9" : "#ff8a2b") : null, dress = dressOf(look); if (set) dress.body = dress.trail = dress.wheels = set;
    const hex = dress.trail, bike = new Bike(dress); bike.group.visible = r.alive; this.stage.scene.add(bike.group); this.stage.hideInMirror(bike.group.children[1], bike.group.children[2]); this.actors.set(r.id, { steer: 0, bike, look, color: new THREE.Color(hex), hex, name: seat?.name ?? "Rider" });
  }
  end() { for (const a of this.actors.values()) { this.stage.scene.remove(a.bike.group); this.stage.showInMirror(a.bike.group.children[1], a.bike.group.children[2]); a.bike.dispose(); } this.actors.clear(); this.world = null; this.trails?.reset(); this.lamps.visible = true; if (this.show) this.show.bike.group.visible = true; this.stage.rush = 0; this.flashes = []; sound.ride(false); sound.others([]); }

  /** Loudness and direction of something in the arena. */
  private hear(x: number, z: number): [number, number] { const dx = x - this.pos.x.x, dz = z - this.pos.x.z, d = Math.hypot(dx, dz), a = Math.atan2(dx, dz) - this.camYaw; return [1 / (1 + (d / 26) ** 1.6), d < 3 ? 0 : -Math.sin(a) * 0.8]; }
  private happen(e: Happening) {
    const w = this.world!, t = this.stage.time, me = w.me, k = this.stage.q.debris / 2200;
    if (e.t === "gain") { this.onGain(e.list); return; } if (e.t === "clock") { this.onChange(); return; }
    if (e.t === "join") { if (!this.actors.has(e.r.id)) this.cast(e.r); if (e.r === me) this.followId = me.id; this.onChange(); return; }
    if (e.t === "born") {
      const a = this.actors.get(e.r.id); if (!a) return; a.bike.revive(this.stage.sun); a.steer = 0; const [g, p] = this.hear(e.r.x, e.r.z), mine = e.r === me; this.flashes.push({ x: e.r.x, z: e.r.z, c: a.color, t, k: 0.35 }); sound.reborn(mine ? 1 : g * 0.6, p);
      if (mine) { this.followId = me.id; this.camYaw = e.r.yaw; this.camV = 0; this.sway = 0; this.pull = 0; this.lift = 1; this.pos.snap(V(e.r.x - Math.sin(e.r.yaw) * 14, 6.5, e.r.z - Math.cos(e.r.yaw) * 14)); this.at.snap(V(e.r.x, 0.9, e.r.z)); this.wasBoost = false; this.heatReady = false; sound.ride(true); sound.score?.clear(); this.onChange(); } return;
    }
    if (e.t === "guard") { if (e.r === me) sound.unguard(); return; }
    if (e.t === "break") { const [g, p] = this.hear(e.r.x, e.r.z); sound.arm(e.r === me ? 1 : g * 0.5, p); return; }
    if (e.t === "cut") { const c = this.actors.get(e.owner.id)!.color, dx = Math.sin(e.r.yaw), dz = Math.cos(e.r.yaw); this.debris.hole(t, e.x, e.z, dx, dz, c, Math.min(1.3, k)); this.flashes.push({ x: e.x, z: e.z, c, t, k: 0.7 }); const [g, p] = this.hear(e.x, e.z); sound.shatter(0.45, e.r === me ? 1 : g, p); if (e.r === me) { this.shake = 0.55; this.stage.hit = 0.45; } return; }
    this.onOut(e.r, e.by, e.cause); if (e.quiet) return;
    const a = this.actors.get(e.r.id)!, dx = Math.sin(e.r.yaw), dz = Math.cos(e.r.yaw), [g, p] = this.hear(e.r.x, e.r.z), mine = e.r === me;
    this.debris.crash(t, e.r.x, e.r.z, dx, dz, a.color, Math.max(0.35, Math.min(1.6, k))); this.flashes.push({ x: e.r.x, z: e.r.z, c: a.color, t, k: 1.6 });
    // what the machine hit pushes back: fragments keep some speed and scatter off the wall
    a.bike.wreck(V((Math.random() - 0.5) * 5, 1.5, e.cause === "edge" || e.cause === "pillar" ? -4 : 6 + e.r.speed * 0.14), this.stage.sun);
    let budget = Math.round(900 * k); const total = e.fell.reduce((n, g) => n + g.len - g.trail.gone, 0), per = Math.min(5, budget / Math.max(1, total));
    for (const { trail, len: whole } of e.fell) for (let i = trail.pts.length - 1; i > 0 && budget > 0; i--) { const p = trail.pts[i - 1], q = trail.pts[i], len = q[3] - p[3], mid = (p[3] + q[3]) / 2; if (len < 0.05 || mid < trail.gone || trail.cuts.some(([lo, hi]) => mid > lo && mid < hi)) continue; const n = Math.min(budget, Math.floor(len * per + Math.random())); budget -= n; this.debris.fall(t, p[0], p[1], q[0], q[1], a.color, n, (whole - p[3]) / 210, (whole - q[3]) / 210); }
    sound.shatter(1, mine ? 1 : g, p); this.shake = Math.max(this.shake, mine ? 1.5 : g * 0.7); this.stage.hit = Math.max(this.stage.hit, mine ? 1 : g * 0.35);
    if (e.by === me && me && !mine) sound.kill(); if (mine) { this.slowUntil = w.now + (w.rules.respawn ? 9 : 2.1); sound.ride(false); sound.score?.muffle(); } else if (e.r.id === this.followId) this.slowUntil = w.now + 1.4;
  }
  next(step: number) { const l = this.world?.living ?? []; if (!l.length) return; const i = l.findIndex((r) => r.id === this.followId); this.followId = l[(i + step + l.length) % l.length].id; this.slowUntil = 0; }
  /** The rider on screen. */ get focus() { return this.world?.get(this.followId) ?? null; }
  get watching() { const w = this.world; return !!w && !w.me?.alive && w.now > this.slowUntil && w.me?.back == null; }

  frame(dt: number, paused = false) {
    this.t += dt; const w = this.world; if (!w) { this.rest(dt); return; }
    const me = w.me, st = this.stage, step = paused ? 0 : dt;
    if (!w.started) { const n = Math.ceil(w.count - 0.2); if (n < this.bells && n >= 1 && n <= 3) sound.bell(false); this.bells = Math.min(this.bells, n); } else if (this.bells > 0) { this.bells = 0; sound.bell(true); if (me) sound.ride(true); }
    const T = this.trails, life = T.u.life.value, tint = T.u.tint.value, shown = new Set<number>(); T.begin();
    for (const g of w.glass) { if (g.slot >= life.length) continue; const a = this.actors.get(g.r.id); if (!a) continue; const len = w.length(g), live = g.trail === g.r.trail && g.r.alive; shown.add(g.slot); tint[g.slot].set(a.color.r, a.color.g, a.color.b, a.look.glass); life[g.slot].set(live ? len : len + 7, g.fell === null ? -1 : w.now - g.fell + 0.001, g.gone, 0); T.add(g.slot, g.trail, live ? g.r.tail : [], len, g.version, g.gone); } // a finished trail counts as grown to its very end
    T.only(shown);
    const follow = w.get(this.followId), eye = this.pos.x, loud: { x: number; z: number; speed: number; boost: boolean; g: number; p: number }[] = [];
    for (const r of w.racers) {
      const a = this.actors.get(r.id); if (!a) continue; const b = a.bike; if (!r.alive) { if (b.wrecked) b.wreckAge(w.now - r.outAt); else b.group.visible = false; continue; }
      // the nose is where the rules say. The tail is still on the path behind it, so the body swings through a corner.
      const { x, z } = r, tail = w.behind(r, 3), yaw = w.started ? Math.atan2(x - tail[0], z - tail[1]) : r.yaw, hot = w.now - r.breaking < BREAK_TIME, dx = Math.sin(yaw), dz = Math.cos(yaw);
      b.group.position.set(x, 0, z); b.update(step, st.time, { yaw, w: r.w, bar: r.bar, speed: w.started ? r.speed : 0, accel: w.started ? r.accel : 0, heat: r.heat / 100, boost: r.boost && w.started, slow: r.slow, hot, idle: !w.started, ward: w.n < r.safe ? Math.max(0.001, Math.min(1, (r.safe - w.clock) / (RESPAWN.protect * TICK))) : 0 }); b.birthAge(w.now - r.bornAt);
      if (w.started && Math.sign(r.steer) !== a.steer) { a.steer = Math.sign(r.steer); if (a.steer) { const [g, p] = this.hear(x, z); if (r === me || g > 0.25) sound.turn(r === me, g, p); } }
      const d = Math.hypot(x - eye.x, z - eye.z); b.detail(Math.max(st.q.lod, d < 15 ? 0 : d < 48 ? 1 : 2));
      T.spot(x - Math.sin(b.yaw) * 1.4, z - Math.cos(b.yaw) * 1.4, 7, a.color, 0.75 + b.u.boost.value * 0.8 + (hot ? 1.5 : 0)); T.spot(x + Math.sin(b.yaw) * 5.5, z + Math.cos(b.yaw) * 5.5, 8, WARM, 1.3);
      if (w.started && step && d < 70) {
        if (r.drafting > 0.35 && Math.random() < 0.8) { const s = r.side; for (let i = 0; i < 2; i++) this.debris.scrape(st.time, x - dx * 1.6 + dz * s * 0.45, 0.15 + Math.random() * 0.5, z - dz * 1.6 - dx * s * 0.45, dx * r.speed * 0.55 + dz * s * 3, dz * r.speed * 0.55 - dx * s * 3, a.color); }
        if (hot || (r.boost && Math.random() < 0.4)) for (let i = 0; i < (hot ? 4 : 1); i++) this.debris.scrape(st.time, x - dx * (hot ? 0 : 2.8) + (Math.random() - 0.5) * 0.4, 0.3 + Math.random() * 0.7, z - dz * (hot ? 0 : 2.8) + (Math.random() - 0.5) * 0.4, dx * r.speed * 0.3, dz * r.speed * 0.3, hot ? WARM : a.color);
      }
      if (r.alive && w.started && step && d < 60 && a.look.fx) this.debris.adorn(a.look.fx, st.time, step, x, z, dx, dz, dx * r.speed * 0.28, dz * r.speed * 0.28, a.color, this.opts.fx * (r === me ? 1 : 0.6));
      if (r !== me && w.started) { const [g, p] = this.hear(x, z); loud.push({ x, z, speed: r.speed, boost: r.boost, g, p }); }
    }
    sound.others(paused || this.ended ? [] : loud.sort((a, b) => b.g - a.g).slice(0, 3));
    this.burn(T); T.end();
    if (me?.alive && w.started) { sound.drive(me.speed, me.boost, me.drafting, Math.abs(this.actors.get(me.id)!.bike.leaning), me.accel, me.drafting > 0 ? me.side : 0); if (me.boost && !this.wasBoost) sound.boost(); this.wasBoost = me.boost; const ok = me.heat >= 55; if (ok && !this.heatReady) sound.ready(); this.heatReady = ok; }
    this.camera(w, dt); this.debris.update(); if (follow) st.focus.set(follow.x + Math.sin(this.camYaw) * 10, 0, follow.z + Math.cos(this.camYaw) * 10);
    st.render(step, w.half, w.half < w.arena.half ? 1 : 0);
  }
  /** Crash light: a real lamp for the nearest one, and a pool on the floor for all of them. */
  private burn(T: Trails) { let best = 0; for (const f of this.flashes) { const age = this.stage.time - f.t, k = f.k * Math.exp(-age * 4.2); if (k < 0.02) continue; T.spot(f.x, f.z, 30, CC.copy(f.c).lerp(WARM, 0.4), k * 2.1 * (0.4 + 0.6 * this.opts.flash)); const d = Math.hypot(f.x - this.pos.x.x, f.z - this.pos.x.z), v = k / (1 + d * 0.02); if (v > best) { best = v; this.flash.position.set(f.x, 1.6, f.z); this.flash.color.copy(f.c).lerp(WARM, 0.5); this.flash.intensity = k * 170 * this.opts.flash; } } if (!best) this.flash.intensity = 0; this.flashes = this.flashes.filter((f) => this.stage.time - f.t < 1.4); }
  private camera(w: World, dt: number) {
    const cam = this.stage.cam, me = w.me, r = w.get(this.followId), pos = V(), at = V(); const calm = this.opts.calm; let fov = this.opts.fov, tp = 0.09, ta = 0.07, lean = 0;
    if (!me?.alive && w.now > this.slowUntil && me?.back == null && r && !r.alive && w.living.length) this.followId = [...w.living].sort((a, b) => Math.hypot(a.x - r.x, a.z - r.z) - Math.hypot(b.x - r.x, b.z - r.z))[0].id;
    if (this.ended || !r || (!r.alive && w.now > this.slowUntil && me?.back == null)) { // circle the winner, or drift above an empty basin
      if (!this.endAt) this.endAt = this.t; const c = w.get(this.winner) ?? w.living[0], a = this.camYaw + 2.5 + (this.t - this.endAt) * 0.16; if (c?.alive) { const y = this.actors.get(c.id)?.bike.yaw ?? 0, q = y + 0.75 + (this.t - this.endAt) * 0.12; pos.set(c.x + Math.sin(q) * 6.4, 3.3, c.z + Math.cos(q) * 6.4); at.set(c.x - Math.sin(y) * 1.4 - Math.cos(q) * 1.5, 0.95, c.z - Math.cos(y) * 1.4 + Math.sin(q) * 1.5); } else { pos.set(Math.sin(a) * 62, 26, Math.cos(a) * 62); at.set(0, 4, 0); } tp = 0.7; ta = 0.5; fov = 48;
    } else if (!r.alive) { // stay with the wreck: pull back and drop low while it burns
      const age = w.now - r.outAt, a = this.camYaw + Math.PI + age * 0.28, d = 7.5 + age * 3.2; pos.set(r.x + Math.sin(a) * d, 2.2 + age * 1.1, r.z + Math.cos(a) * d); at.set(r.x, 0.7, r.z); tp = 0.35; ta = 0.18; fov = this.opts.fov - 6; this.endAt = 0;
    } else {
      this.endAt = 0; const b = this.actors.get(r.id)!.bike, { x, z } = r, fast = Math.max(0, (r.speed - SPEED.cruise) / 26), live = w.started && !r.stuck; lean = b.leaning;
      // The head turns before the body follows: aim a little into the corner, on a spring that never overshoots.
      const F = (w.started ? 11.5 : 9) * this.opts.grip, d = near(this.camYaw, r.yaw + (live ? r.w * 0.075 : 0)); this.camV += (F * F * d - 2 * F * (this.camV - (live ? r.w : 0))) * Math.min(dt, 1 / 30); this.camYaw += this.camV * dt;
      this.sway += (clamp(r.w / 3, -1, 1) - this.sway) * ease(4.2, dt); this.surge += (clamp(r.accel / 40, -1, 1) - this.surge) * ease(5, dt);
      this.back += ((this.lookBack && r === me ? 1 : 0) - this.back) * ease(16, dt); const yaw = this.camYaw + this.back * Math.PI, k = w.started ? 0 : smooth((w.count - 0.35) / 2.7), s = Math.sin(yaw), c = Math.cos(yaw);
      this.pull += (fast * 1.5 + this.surge * 0.9 - this.pull) * ease(3.2, dt); const sway = this.sway * calm, dist = 7.1 * this.opts.dist + (this.pull + Math.abs(sway) * 0.5) * calm, h = (2.75 - fast * 0.35 * calm + Math.abs(sway) * 0.25) * (0.35 + 0.65 * this.opts.dist);
      // before the start the camera comes in low past the front wheel and settles behind the rider
      const q = yaw + Math.PI + k * 2.35, D = dist * (1 - k) + 5.2 * k, out = -sway * 0.55 * (1 - 2 * this.back), ahead = (6.5 + fast * 3) * (1 - k); pos.set(x + Math.sin(q) * D + c * out, h * (1 - k) + 0.75 * k, z + Math.cos(q) * D - s * out); pos.x -= Math.sin(b.yaw) * 1.4 * k; pos.z -= Math.cos(b.yaw) * 1.4 * k;
      const into = sway * 1.5 * (1 - 2 * this.back); { this.lift *= Math.exp(-dt * 2.6); pos.y += this.lift * 2.2; pos.x -= s * this.lift * 5; pos.z -= c * this.lift * 5; } at.set(x + s * ahead + c * into - s * 1.4 * k, 1.05 * (1 - k) + 0.72 * k, z + c * ahead - s * into - c * 1.4 * k); fov += (fast * 15 + this.surge * 2.2) * calm - k * 16; ta = 0.05;
      this.stage.rush += (Math.min(1.1, fast) * calm - this.stage.rush) * ease(5, dt); this.clearView(w, x, z, pos);
      if (w.started && this.pos.x.distanceTo(pos) > 24) { this.pos.snap(pos); this.at.snap(at); }
      // carry the camera along with the bike, so that speed alone never makes it lag
      if (live && dt > 0) { const v = r.speed, dx = Math.sin(r.yaw), dz = Math.cos(r.yaw); this.pos.x.x += dx * v * dt; this.pos.x.z += dz * v * dt; this.at.x.x += dx * v * dt; this.at.x.z += dz * v * dt; tp = 0.09; ta = 0.07; }
    }
    if (!r?.alive || this.ended) { this.stage.rush *= 1 - ease(6, dt); this.back = 0; }
    const p = this.pos.to(pos, tp, Math.max(dt, 1e-4)), l = this.at.to(at, ta, Math.max(dt, 1e-4)); this.shake *= Math.exp(-dt * 4.2); const j = this.opts.shake * (this.shake * 0.30 + this.stage.rush * 0.010);
    cam.position.copy(p).add(V(noise(this.t * 29) * j, noise(this.t * 25 + 9) * j * 0.8, noise(this.t * 27 + 5) * j)); cam.position.y = Math.max(0.35, cam.position.y); cam.lookAt(l); this.roll += (clamp(lean * 0.15, -0.125, 0.125) * calm - this.roll) * ease(4.6, dt); cam.rotateZ((this.back > 0.5 ? -this.roll : this.roll) + noise(this.t * 21 + 3) * j * 0.05);
    if (Math.abs(cam.fov - fov) > 0.02) { cam.fov += (fov - cam.fov) * ease(5, dt); cam.updateProjectionMatrix(); }
  }
  /** Keeps piers and breakwaters from coming between the camera and the bike. */
  private clearView(w: World, x: number, z: number, pos: THREE.Vector3) {
    let t = 1; const dx = pos.x - x, dz = pos.z - z; for (const b of w.arena.blocks) { const hw = b.w / 2 + 0.5, hd = b.d / 2 + 0.5; let t0 = 0, t1 = 1, ok = true; for (const [o, d, c, h] of [[x, dx, b.x, hw], [z, dz, b.z, hd]]) { if (Math.abs(d) < 1e-6) { if (Math.abs(o - c) > h) ok = false; continue; } const a = (c - h - o) / d, e = (c + h - o) / d; t0 = Math.max(t0, Math.min(a, e)); t1 = Math.min(t1, Math.max(a, e)); } if (ok && t0 < t1 && t0 > 0) t = Math.min(t, t0); }
    if (t < 1) { pos.x = x + dx * t; pos.z = z + dz * t; pos.y += (1 - t) * 1.6; } const H = w.arena.half - 0.6; pos.x = Math.max(-H, Math.min(H, pos.x)); pos.z = Math.max(-H, Math.min(H, pos.z));
  }

  /** The bike behind the menus: out in the empty basin, or in the hall. */
  private rest(dt: number) {
    const st = this.stage, cam = st.cam, wide = cam.aspect > 1.05, lobby = this.scene === "lobby" && this.row.length > 0, inside = this.scene === "garage" || this.scene === "hall" || this.scene === "lobby"; this.spin += this.spinV * dt; this.spinV *= Math.exp(-dt * 3);
    if (st.arena !== arenas[0]) { st.setArena(arenas[0]); this.hideExtras(); if (this.show) st.hideInMirror(this.show.bike.group.children[1]); for (const r of this.row) st.hideInMirror(r.bike.group.children[1]); }
    if (inside !== this.wasInside) { this.wasInside = inside; st.indoors(inside); this.pos.v.set(0, 0, 0); this.cut = 1; } this.cut *= Math.exp(-dt * 5);
    const T = this.trails, s = this.show, still = { yaw: 0, w: 0, bar: 0, speed: 0, accel: 0, heat: 0.7, boost: false, slow: false, hot: false, idle: true }; T.begin(); if (s) s.bike.group.visible = !lobby;
    if (lobby) for (const r of this.row) { r.t += dt; const g = r.bike.group; g.position.x += (r.x - g.position.x) * (r.t < 0.1 ? 1 : ease(5, dt)); g.position.z += (r.z - g.position.z) * (r.t < 0.1 ? 1 : ease(5, dt)); r.bike.update(dt, st.time, { ...still, yaw: r.yaw }); r.bike.birthAge(r.t); T.spot(g.position.x, g.position.z - 1.4, 6, r.bike.color, 0.7); }
    else if (s) {
      const look = JSON.parse(s.key) as Look, c = s.bike.color, len = ((st.time * 14) % 2000) + 90, start = inside ? len - 13 : 0; T.u.tint.value[0].set(c.r, c.g, c.b, look.glass); T.u.life.value[0].set(len, -1, start, 0);
      T.add(0, { pts: [[0, -60, 0, len - 60]], cuts: [] }, [[0, -30, 0, len - 30], [0, -12, 0, len - 12], [0, -6, 0, len - 6], [0, -3, 0, len - 3], [0, 0, 0, len]], len, 0, start); T.spot(0, -1.4, 7, c, 0.8); s.bike.update(dt, st.time, { ...still, speed: 14, idle: false }); s.bike.group.position.set(0, 0, 0); if (look.fx) this.debris.adorn(look.fx, st.time, dt, 0, 0, 0, 1, 0, -9, c, 1);
    }
    st.stand(lobby ? this.row[0].bike.color : s?.bike.color ?? WARM, !lobby); this.burn(T); T.end();
    let pos: THREE.Vector3, at: THREE.Vector3, fov = 40;
    if (lobby) { const n = this.row.length, d = (n > 5 ? 9.6 : n > 3 ? 8.4 : 6.8) * (wide ? 1 : 1.7), a = Math.sin(this.t * 0.17) * 0.09 + this.spin * 0.3, x = wide ? -2.5 : 0; pos = V(Math.sin(a) * d + x * 0.75, wide ? 1.55 : 2.3, Math.cos(a) * d - 0.8); at = V(x, wide ? 0.7 : -1.9, -1.8); fov = 48; }
    else {
      const [base, D, h, tz, ty] = SHOTS[this.scene === "garage" && this.part && SHOTS[this.part] ? this.part : this.scene] ?? SHOTS.home, close = this.scene === "garage", a = base + this.spin + Math.sin(this.t * 0.13) * (inside ? 0.05 : 0.1), d = D * (wide ? 1 : 1.6) * (close ? this.zoom : 1), side = V(Math.cos(a), 0, -Math.sin(a)), off = this.scene === "title" ? -0.2 : -1.45 * (D / 5.4) ** 0.6 * Math.min(1.25, cam.aspect / 1.5); at = V(0, ty, tz).addScaledVector(side, wide ? off : 0); if (!wide) at.y -= close || this.scene === "hall" ? 1.25 : this.scene === "title" ? 0.45 : 0.8; pos = V(Math.sin(a) * d, h, tz + Math.cos(a) * d);
    }
    if (inside) { const r = Math.hypot(pos.x, pos.z); if (r > 11.6) { pos.x *= 11.6 / r; pos.z *= 11.6 / r; } }
    if (this.pos.x.distanceTo(pos) > 30 || this.cut > 0.9) { this.pos.snap(pos.clone().add(V(0, 0.35, 0)).multiplyScalar(1.06)); this.at.snap(at); this.cut = 0.89; } cam.position.copy(this.pos.to(pos, this.scene === "home" ? 0.9 : 0.55, dt)); cam.lookAt(this.at.to(at, 0.5, dt)); if (Math.abs(cam.fov - fov) > 0.02) { cam.fov += (fov - cam.fov) * ease(4, dt); cam.updateProjectionMatrix(); }
    st.rush = 0; st.focus.set(0, 0, 0); this.debris.update(); st.render(dt);
  }
  private wasInside = false; private cut = 0;
  /** Where a rider's name goes on the screen, or null when it's behind the camera. */
  label(r: Racer) { const v = V(r.x, 2.15, r.z).project(this.stage.cam); return v.z > 1 || Math.abs(v.x) > 1.1 ? null : { x: (v.x + 1) / 2, y: (1 - v.y) / 2, d: Math.hypot(r.x - this.pos.x.x, r.z - this.pos.x.z) }; }
}
const WARM = new THREE.Color("#ffc890"), CC = new THREE.Color();
const noise = (t: number) => Math.sin(t) * 0.6 + Math.sin(t * 2.3 + 1) * 0.4;
