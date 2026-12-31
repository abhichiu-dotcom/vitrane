/** Turns a World into pictures: bikes, glass, camera, sparks, and the numbers the screen shows. */
import * as THREE from "three";
import { BREAK_TIME, DIRS, SPEED } from "../../shared/config.ts";
import { arenas } from "../../shared/arenas.ts";
import { colors, teamColors, type Look } from "../../shared/progress.ts";
import type { Seat } from "../../shared/protocol.ts";
import { sound } from "../audio/sound.ts";
import { Bike } from "./bike.ts";
import { Glass } from "./glass.ts";
import { Shards } from "./sparks.ts";
import { Stage, type Quality } from "./stage.ts";
import { World, type Happening, type Racer } from "./world.ts";

type Actor = { bike: Bike; yaw: number; lean: number; pitch: number; look: Look; color: THREE.Color; name: string; hex: string };
const yawOf = (d: number) => (d * Math.PI) / 2;
const near = (a: number, b: number) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export class View {
  stage: Stage; world: World | null = null; actors = new Map<number, Actor>();
  private glass!: Glass; private shards!: Shards;
  private show: { bike: Bike; key: string } | null = null; private lamps = new THREE.Group();
  /** What the camera is doing when no match is on. */ scene: "home" | "garage" | "away" = "home"; spin = 0; spinV = 0;
  private camYaw = 0; private camPos = new THREE.Vector3(0, 4, -10); private camAt = new THREE.Vector3(); private roll = 0; private shake = 0; private t = 0;
  followId = -1; private slowUntil = 0; lookBack = false; private wasBoost = false; private heatReady = true; private bells = 9; ended = false; winner = -1;
  opts = { shake: 1, fov: 66 };
  onOut: (r: Racer, by: Racer | null, cause: string) => void = () => {};

  constructor(canvas: HTMLCanvasElement, level: Quality) { this.stage = new Stage(canvas, level); this.furnish(); this.stage.setArena(arenas[0]); this.lamp(); }
  private furnish() {
    this.glass = new Glass(); this.shards = new Shards(this.stage.q.shards); this.stage.scene.add(this.glass.group, this.shards.mesh);
  }
  private lamp() {
    const s = (c: string, k: number, x: number, y: number, z: number) => { const l = new THREE.SpotLight(c, k, 40, 0.7, 0.9); l.position.set(x, y, z); l.target.position.set(0, 0.6, -1.5); this.lamps.add(l, l.target); };
    s("#ffe2cc", 190, -4, 6, 5); s("#ff9d70", 160, 6, 3, -5); s("#b9a4ff", 90, -6, 4, -6); this.stage.scene.add(this.lamps);
  }
  setLevel(level: Quality) {
    if (level === this.stage.level) return;
    this.stage.scene.remove(this.glass.group, this.shards.mesh); this.glass.dispose(); this.shards.dispose();
    this.stage.setLevel(level); this.furnish(); if (this.world) this.paint(); if (this.show) { const k = this.show.key; this.showOff(JSON.parse(k), true); }
  }

  /* ---------- the bike on show ---------- */

  showOff(look: Look, force = false) {
    const key = JSON.stringify(look); if (!force && this.show?.key === key) return;
    if (this.show) { this.stage.scene.remove(this.show.bike.group); this.show.bike.dispose(); }
    const bike = new Bike(look.bike, colors[look.color].hex, look.glow, true); bike.group.visible = !this.world; this.show = { bike, key }; this.stage.scene.add(bike.group);
  }

  /* ---------- matches ---------- */

  begin(w: World, seats: Seat[]) {
    this.end(); this.world = w; this.ended = false; this.winner = -1; this.stage.setArena(w.arena); this.lamps.visible = false; if (this.show) this.show.bike.group.visible = false;
    const used = new Set<number>(), mine = seats.find((s) => s.id === w.me?.id); if (mine) used.add(mine.look.color);
    for (const r of w.racers) {
      const seat = seats.find((s) => s.id === r.id), look = { ...(seat?.look ?? { bike: 0, color: r.slot, glass: 0, glow: 0 }) };
      if (r !== w.me) { while (used.has(look.color)) look.color = (look.color + 3) % colors.length; used.add(look.color); } // you keep your color; nobody shares one
      const hex = w.teams ? teamColors[r.team] : colors[look.color].hex;
      const bike = new Bike(look.bike, hex, look.glow, this.stage.q.detail); this.stage.scene.add(bike.group);
      this.actors.set(r.id, { bike, yaw: yawOf(r.dir), lean: 0, pitch: 0, look, color: new THREE.Color(hex), hex, name: seat?.name ?? "Rider" });
    }
    this.paint(); w.onEvent = (e) => this.happen(e);
    this.followId = w.me?.id ?? w.racers[0]?.id ?? -1; this.bells = 4; this.wasBoost = false; this.heatReady = false;
    const f = w.get(this.followId); if (f) this.camYaw = yawOf(f.dir);
  }
  private paint() {
    for (const r of this.world!.racers) { const a = this.actors.get(r.id)!; this.glass.uniforms.tint.value[r.slot].set(a.color.r, a.color.g, a.color.b, a.look.glass); }
  }
  end() {
    for (const a of this.actors.values()) { this.stage.scene.remove(a.bike.group); a.bike.dispose(); }
    this.actors.clear(); this.world = null; this.lamps.visible = true; if (this.show) this.show.bike.group.visible = true; this.stage.rush = 0; sound.ride(false);
  }

  /** Loudness and direction of something in the arena. */
  private hear(x: number, z: number): [number, number] {
    const dx = x - this.camPos.x, dz = z - this.camPos.z, d = Math.hypot(dx, dz), a = Math.atan2(dx, dz) - this.camYaw;
    return [1 / (1 + (d / 26) ** 1.6), d < 3 ? 0 : -Math.sin(a) * 0.8];
  }
  private happen(e: Happening) {
    const w = this.world!, t = this.stage.time, me = w.me;
    if (e.t === "turn") { const [g] = this.hear(e.r.x, e.r.z); sound.turn(e.r === me, g); return; }
    if (e.t === "break") { const [g, p] = this.hear(e.r.x, e.r.z); sound.shatter(0.15, g * 0.6, p); return; }
    if (e.t === "cut") {
      const c = this.actors.get(e.owner.id)!.color, [dx, dz] = DIRS[e.r.dir]; for (let i = 0; i < 90; i++) this.shards.throw(t, e.x + dz * (Math.random() - 0.5) * 6, Math.random() * 2.2, e.z + dx * (Math.random() - 0.5) * 6, dx * (6 + Math.random() * 22) + (Math.random() - 0.5) * 9, 2 + Math.random() * 7, dz * (6 + Math.random() * 22) + (Math.random() - 0.5) * 9, 0.05 + Math.random() ** 2 * 0.25, c);
      const [g, p] = this.hear(e.x, e.z); sound.shatter(0.45, g, p); if (e.r === me) { this.shake = 0.6; this.stage.hit = 0.5; } return;
    }
    this.onOut(e.r, e.by, e.cause); if (e.quiet) return;
    const a = this.actors.get(e.r.id)!, [dx, dz] = DIRS[e.r.dir], k = this.stage.q.shards / 3000;
    this.shards.burst(t, e.r.x, e.r.z, dx, dz, a.color, Math.round(260 * k) + 60);
    let budget = Math.round(1500 * k); const total = e.pieces.reduce((s, p) => s + Math.abs(p.x2 - p.x1) + Math.abs(p.z2 - p.z1), 0), per = Math.min(4, budget / Math.max(1, total));
    for (const p of [...e.pieces].reverse()) { if (budget <= 0) break; budget -= this.shards.fall(t, p.x1, p.z1, p.x2, p.z2, a.color, per, budget); }
    const [g, p] = this.hear(e.r.x, e.r.z); sound.shatter(1, e.r === me ? 1 : g, p);
    this.shake = Math.max(this.shake, e.r === me ? 1.5 : g * 0.7); this.stage.hit = Math.max(this.stage.hit, e.r === me ? 1 : g * 0.4);
    if (e.r === me) { this.slowUntil = w.now + 1.7; sound.ride(false); }
    else if (e.r.id === this.followId) this.slowUntil = w.now + 1.1;
  }

  /** Watch someone else after you're out. */
  next(step: number) { const l = this.world?.living ?? []; if (!l.length) return; const i = l.findIndex((r) => r.id === this.followId); this.followId = l[(i + step + l.length) % l.length].id; this.slowUntil = 0; }
  get watching() { const w = this.world; return !!w && !w.me?.alive && w.now > this.slowUntil; }

  frame(dt: number, paused = false) {
    this.t += dt; const w = this.world;
    if (!w) { this.rest(dt); return; }
    const me = w.me;
    if (!w.started) { const n = Math.ceil(w.count - 0.2); if (n < this.bells && n >= 1 && n <= 3) sound.bell(false); this.bells = Math.min(this.bells, n); }
    else if (this.bells > 0) { this.bells = 0; sound.bell(true); if (me) sound.ride(true); }

    /* glass */
    const g = this.glass, life = g.uniforms.life.value; g.uniforms.t.value = this.stage.time; g.uniforms.fogc.value.set(w.arena.sky.fog); g.begin();
    for (const p of w.walls) { const r = w.get(p.owner)!; g.add(r.slot, p.x1, p.z1, p.x2, p.z2, p.along); }
    for (const r of w.racers) {
      if (!r.alive && w.now - r.outAt < 1.4) for (const p of [...r.done.flat(), ...r.live]) g.add(r.slot, p.x1, p.z1, p.x2, p.z2, p.along);
      life[r.slot].set(w.length(r), r.alive ? -1 : w.now - r.outAt + 0.001, 0, 0);
    }
    g.end();

    /* bikes */
    for (const r of w.racers) {
      const a = this.actors.get(r.id)!, b = a.bike; b.group.visible = r.alive; if (!r.alive) continue;
      const want = yawOf(r.dir), d = near(a.yaw, want); a.yaw += d * ease(15, dt); a.lean += (d * 0.62 - a.lean) * ease(12, dt);
      const fast = Math.max(0, (r.speed - SPEED.cruise) / (SPEED.boost - SPEED.cruise)); a.pitch += ((r.boost ? -0.055 : 0) - a.pitch) * ease(7, dt);
      const idle = w.started ? 0 : 0.02 * Math.sin(this.t * 38);
      b.group.position.set(r.x + r.ox, 0, r.z + r.oz); b.group.rotation.y = a.yaw; b.lean.rotation.z = a.lean; b.lean.rotation.x = a.pitch; b.lean.position.y = Math.abs(a.lean) * 0.12 + idle * 0.3;
      const hot = w.now - r.breaking < BREAK_TIME; b.update(paused ? 0 : dt, this.stage.time, w.started ? r.speed : 6, r.heat / 100, Math.min(1.2, fast) * (r.boost ? 1 : 0.4), hot, a.lean * -2);
      const [dx, dz] = DIRS[r.dir];
      if (w.started && (r.drafting > 0.25 || hot || r.boost) && Math.random() < (hot ? 1 : 0.55) * this.stage.q.shards / 3000) for (let i = 0; i < (hot ? 5 : 2); i++) this.shards.throw(this.stage.time, r.x + r.ox - dx * (hot ? 0.2 : 2.6) + (Math.random() - 0.5) * 0.7, 0.2 + Math.random() * 0.7, r.z + r.oz - dz * (hot ? 0.2 : 2.6) + (Math.random() - 0.5) * 0.7, -dx * 9 + (Math.random() - 0.5) * 9, 1 + Math.random() * 5, -dz * 9 + (Math.random() - 0.5) * 9, 0.025 + Math.random() * 0.05, a.color);
    }
    if (me?.alive && w.started) {
      sound.drive(me.speed, me.boost, me.drafting);
      if (me.boost && !this.wasBoost) sound.boost(); this.wasBoost = me.boost;
      const ok = me.heat >= 55; if (ok && !this.heatReady) sound.ready(); this.heatReady = ok;
    }
    this.camera(w, dt);
    this.shards.update(this.stage.time);
    this.stage.render(paused ? 0 : dt, w.half, w.half < w.arena.half ? 0.5 + 0.5 * Math.sin(this.t * 4) : 0);
  }

  private camera(w: World, dt: number) {
    const cam = this.stage.cam, me = w.me, r = w.get(this.followId), pos = new THREE.Vector3(), at = new THREE.Vector3(); let fov = this.opts.fov, rate = 14;
    if (!me?.alive && w.now > this.slowUntil && r && !r.alive && w.living.length) { const by = w.living.sort((a, b) => Math.hypot(a.x - r.x, a.z - r.z) - Math.hypot(b.x - r.x, b.z - r.z))[0]; this.followId = by.id; }
    if (this.ended || !r || (!r.alive && w.now > this.slowUntil)) { // celebrate the winner, or drift above an empty lake
      const c = w.get(this.winner) ?? w.living[0], a = this.t * 0.35; if (c?.alive) { pos.set(c.x + Math.sin(a) * 8, 4.6, c.z + Math.cos(a) * 8); at.set(c.x - Math.cos(a) * 2.4, 1, c.z + Math.sin(a) * 2.4); } else { pos.set(Math.sin(a) * 58, 34, Math.cos(a) * 58); at.set(0, 0, 0); } rate = 2.2; fov = 56;
    } else if (!r.alive) { // stay with the wreck for a moment
      const a = this.camYaw + Math.PI + (w.now - r.outAt) * 0.35, d = 8 + (w.now - r.outAt) * 4; pos.set(r.x + Math.sin(a) * d, 4 + (w.now - r.outAt) * 1.5, r.z + Math.cos(a) * d); at.set(r.x, 0.8, r.z); rate = 5; fov += 4;
    } else {
      const x = r.x + r.ox, z = r.z + r.oz, fast = Math.max(0, (r.speed - SPEED.cruise) / 26); this.camYaw += near(this.camYaw, yawOf(r.dir)) * ease(8.5, dt);
      const back = this.lookBack && r === me, yaw = this.camYaw + (back ? Math.PI : 0), s = Math.sin(yaw), c = Math.cos(yaw), k = w.started ? 0 : Math.min(1, Math.max(0, (w.count - 0.6) / 2.6)) ** 2;
      const dist = 7.6 + fast * 1.1 + k * 7, h = 3.05 - fast * 0.2 + k * 3, swing = k * 2.2;
      pos.set(x - Math.sin(yaw + swing) * dist - s * 0, h, z - Math.cos(yaw + swing) * dist); at.set(x + s * 7 * (1 - k), 1.25, z + c * 7 * (1 - k)); fov += fast * 17; rate = 40;
      this.stage.rush += (Math.min(1, fast) - this.stage.rush) * ease(6, dt);
    }
    if (!r?.alive || this.ended) this.stage.rush *= 1 - ease(6, dt);
    if (rate >= 40) { this.camPos.copy(pos); this.camAt.copy(at); } else { this.camPos.lerp(pos, ease(rate, dt)); this.camAt.lerp(at, ease(rate * 1.4, dt)); }
    this.shake *= Math.exp(-dt * 3.6); const j = this.shake * this.opts.shake * 0.42 + this.stage.rush * this.opts.shake * 0.018;
    cam.position.copy(this.camPos).add(pos.set(noise(this.t * 31) * j, noise(this.t * 27 + 9) * j, noise(this.t * 29 + 5) * j)); cam.position.y = Math.max(0.4, cam.position.y);
    cam.lookAt(this.camAt); const lean = r?.alive ? (this.actors.get(r.id)?.lean ?? 0) : 0; this.roll += (lean * 0.2 - this.roll) * ease(9, dt); cam.rotateZ(this.lookBack ? -this.roll : this.roll);
    if (Math.abs(cam.fov - fov) > 0.02) { cam.fov += (fov - cam.fov) * ease(6, dt); cam.updateProjectionMatrix(); }
  }

  /** The bike on the empty lake, behind the menus. */
  private rest(dt: number) {
    const s = this.show, cam = this.stage.cam, wide = cam.aspect > 1.05, close = this.scene === "garage"; this.spin += this.spinV * dt; this.spinV *= Math.exp(-dt * 3);
    if (this.stage.arena !== arenas[0]) this.stage.setArena(arenas[0]);
    const g = this.glass; g.uniforms.t.value = this.stage.time; g.uniforms.fogc.value.set(arenas[0].sky.fog); g.begin();
    if (s) {
      const look = JSON.parse(s.key) as Look, c = s.bike.color; g.uniforms.tint.value[0].set(c.r, c.g, c.b, look.glass); g.uniforms.life.value[0].set(this.stage.time * 9 % 1000 + 60, -1, 0, 0);
      const len = g.uniforms.life.value[0].x; g.add(0, 0, -2.6 - 46, 0, 0, len - 48.6); // a wall that keeps pouring while the bike rides in place
      s.bike.update(dt, this.stage.time, 9, 0.7, 0.15); s.bike.group.position.set(0, Math.sin(this.t * 1.7) * 0.006, 0);
    }
    g.end();
    const base = close ? 0.92 : this.scene === "away" ? 2.5 : 0.62, a = base + this.spin + Math.sin(this.t * 0.16) * (close ? 0.05 : 0.12), d = (close ? 6.1 : this.scene === "away" ? 11 : 6.6) * (wide ? 1 : 1.55), h = close ? 1.7 : 1.25;
    const mid = new THREE.Vector3(0, 0.75, -1.5), pos = new THREE.Vector3(Math.sin(a) * d, h, -1.5 + Math.cos(a) * d);
    this.camPos.lerp(pos, ease(this.camPos.distanceTo(pos) > 40 ? 99 : 3.4, dt)); cam.position.copy(this.camPos);
    // leave room for the menu by pointing the camera to one side
    const side = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)); this.camAt.lerp(mid.addScaledVector(side, wide ? -1.75 : 0).setY(wide ? 0.95 : -0.35), ease(4, dt)); cam.lookAt(this.camAt);
    if (Math.abs(cam.fov - 44) > 0.02) { cam.fov += (44 - cam.fov) * ease(5, dt); cam.updateProjectionMatrix(); }
    this.stage.rush = 0; this.shards.update(this.stage.time); this.stage.render(dt);
  }

  /** Where a rider's name goes on the screen, or null when it's behind the camera. */
  label(r: Racer) { const v = new THREE.Vector3(r.x + r.ox, 2.45, r.z + r.oz).project(this.stage.cam); return v.z > 1 || Math.abs(v.x) > 1.1 ? null : { x: (v.x + 1) / 2, y: (1 - v.y) / 2, d: Math.hypot(r.x - this.camPos.x, r.z - this.camPos.z) }; }
}
const noise = (t: number) => Math.sin(t) * 0.6 + Math.sin(t * 2.3 + 1) * 0.4;
