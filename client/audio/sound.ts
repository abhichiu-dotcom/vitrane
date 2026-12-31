/**
 * Plays the audio rendered by art/sound.py; the music is conducted by score.ts. Your engine is seven recordings
 * crossfaded and re-pitched by speed, load and lean; opponents and their walls sit around you in 3D. Everything
 * runs into one limiter, and big moments push the rest of the mix down instead of piling on top of it.
 */
import { bytes } from "../game/files.ts";
import { PAD, Score } from "./score.ts";
type Vol = { master: number; music: number; effects: number; ambience: number };
type Loop = { src: AudioBufferSourceNode; g: GainNode };
const fetched = (file: string) => bytes("audio/" + file, undefined, VER);
/** Browsers keep these files for a day. Raise this when any of them changes. */ const VER = "?v=4";
const first = ["tap", "over", "open", "close", "pick", "tick", "go", "enter", "amb_saltmirror"], rest = ["eng_low", "eng_mid", "eng_high", "core", "surge", "lean", "hum", "turbine", "roar", "wind", "sing", "crash0", "crash1", "crash2", "pierce0", "pierce1", "turn0", "turn1", "turn2", "ignite", "arm", "ready", "empty", "kill", "point", "award1", "award2", "award3", "reborn", "unguard", "round", "join", "found", "invite", "feat1", "feat2", "feat3", "level", "pass", "amb_colonnade", "amb_undertow"];
/** One sound a browser can't make sense of mustn't hold up the others. */ const soon = <T,>(p: Promise<T>) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error("slow")), 12000))]);
const RIDE = ["eng_low", "eng_mid", "eng_high", "core", "surge", "lean", "turbine", "roar", "wind", "sing"];

class Sound {
  private ac: AudioContext | null = null; private out!: GainNode; private fx!: GainNode; private mus!: GainNode; private env!: GainNode; score: Score | null = null; private wants: ((s: Score) => void) | null = null; private side: StereoPannerNode | null = null; private duck!: GainNode; private dull!: BiquadFilterNode; private buf = new Map<string, AudioBuffer>(); private raw = new Map<string, Promise<ArrayBuffer>>(); private bike: Record<string, Loop> | null = null; private far: { pan: PannerNode; e: Loop; w: Loop; f: BiquadFilterNode }[] = []; private amb: { id: string; l: Loop } | null = null; private calm = true; private place = "saltmirror"; private last = 0;
  vol: Vol = { master: 0.8, music: 0.7, effects: 0.8, ambience: 0.7 };

  /** Downloads can start before the first click; playing can't. */
  private list: Promise<Record<string, never>> | null = null;
  preload() { this.list ??= fetched("score.json").then((b) => JSON.parse(new TextDecoder().decode(b))).then((c) => { for (const k of ["menu", "lobby", "intro", "a"]) for (const f of c[k]?.files ?? []) this.get(f); return c; }); for (const n of [...first, ...rest]) this.get(n); }
  private get(n: string) { let p = this.raw.get(n); if (!p) { p = fetched(n.includes(".") ? n : n + ".mp3").then((b) => b.buffer); p.catch(() => {}); this.raw.set(n, p); } return p; }
  wake() {
    if (this.ac) { if (this.ac.state === "suspended") void this.ac.resume(); return; }
    const ac = (this.ac = new AudioContext({ latencyHint: "interactive" })), lim = ac.createDynamicsCompressor(); lim.threshold.value = -9; lim.knee.value = 6; lim.ratio.value = 10; lim.attack.value = 0.003; lim.release.value = 0.16;
    this.out = ac.createGain(); this.fx = ac.createGain(); this.mus = ac.createGain(); this.duck = ac.createGain(); this.dull = ac.createBiquadFilter(); this.dull.type = "lowpass"; this.dull.frequency.value = 20000; this.env = ac.createGain(); this.fx.connect(this.dull); this.env.connect(this.dull); this.mus.connect(this.duck).connect(lim); this.score = new Score(ac, this.mus, this.buf); setInterval(() => this.score!.tick(), 120); this.dull.connect(lim).connect(this.out).connect(ac.destination);
    this.setVolume(this.vol); this.preload(); void this.decode(); document.addEventListener("visibilitychange", () => void (document.hidden ? ac.suspend() : ac.resume()));
  }
  /** Menu sounds first, then the music in the order it will be needed, then the rest. */
  private async decode() {
    const one = async (n: string) => { if (this.buf.has(n)) return; try { this.buf.set(n, await soon(this.ac!.decodeAudioData((await this.get(n)).slice(0)))); this.raw.set(n, Promise.reject(new Error("decoded")) as never); this.raw.get(n)!.catch(() => {}); } catch { return; } if (n.startsWith("amb")) this.air(); };
    for (const n of first) await one(n); try { this.score!.cues = await this.list!; } catch { /* no music, but the game goes on */ } if (this.wants) this.wants(this.score!); const m = this.score!.files(); for (const n of m.slice(0, 1)) await one(n); await Promise.all([(async () => { for (const n of m.slice(1)) await one(n); })(), (async () => { for (const n of rest) await one(n); })()]);
  }
  /** Asks the conductor for something, now or once there is one. */
  music(f: (s: Score) => void) { this.wants = f; if (this.score && Object.keys(this.score.cues).length) f(this.score); }
  setVolume(v: Vol) { this.vol = v; if (!this.ac) return; const t = this.ac.currentTime; this.out.gain.setTargetAtTime(v.master, t, 0.05); this.fx.gain.setTargetAtTime(v.effects, t, 0.05); this.mus.gain.setTargetAtTime(v.music ** 1.3 * 1.25, t, 0.05); this.env.gain.setTargetAtTime(v.ambience * 1.2, t, 0.05); }

  private one(n: string, gain = 1, o: { rate?: number; pan?: number; at?: number; bus?: AudioNode } = {}) { const ac = this.ac, b = this.buf.get(n); if (!ac || !b || gain < 0.015) return; const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = b; s.playbackRate.value = o.rate ?? 1; g.gain.value = gain; let e: AudioNode = s.connect(g); if (o.pan) { const p = ac.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, o.pan)); e = e.connect(p); } e.connect(o.bus ?? this.fx); s.start(ac.currentTime + (o.at ?? 0)); }
  private loop(n: string, bus: AudioNode, gain = 0, when = 0): Loop | null { const ac = this.ac, b = this.buf.get(n); if (!ac || !b) return null; const src = ac.createBufferSource(), g = ac.createGain(); src.buffer = b; src.loop = true; const L = b.duration - PAD * 2; src.loopStart = PAD; src.loopEnd = PAD + L; g.gain.value = gain; src.connect(g).connect(bus); src.start(when || ac.currentTime, PAD + (when ? 0 : Math.random() * L * 0.9)); return { src, g }; }
  private fade(l: Loop, to: number, time = 0.4, stop = false) { const t = this.ac!.currentTime; l.g.gain.setTargetAtTime(to, t, time); if (stop) l.src.stop(t + time * 6); }

  /* ---------- moments ---------- */
  tap() { this.one("tap", 0.7, { rate: 0.96 + Math.random() * 0.08 }); }
  over() { this.one("over", 0.5, { rate: 0.98 + Math.random() * 0.04 }); } open() { this.one("open", 0.55); } close() { this.one("close", 0.5); }
  pick() { this.one("pick", 0.8); }
  bell(last: boolean) { this.one(last ? "go" : "tick", last ? 0.7 : 0.6); }
  /** Someone met your glass. */ kill() { this.one("kill", 0.85, { at: 0.06 }); }
  turn(mine: boolean, near = 1, pan = 0) { this.one(`turn${Math.floor(Math.random() * 3)}`, mine ? 0.24 : 0.34 * near, { rate: 0.92 + Math.random() * 0.18, pan: mine ? 0 : pan }); }
  boost() { this.one("ignite", 0.62, { rate: 0.97 + Math.random() * 0.06 }); }
  arm(k: number, pan = 0) { this.one("arm", 0.5 * k, { pan }); }
  ready() { this.one("ready", 0.4); }
  empty() { this.one("empty", 0.6); }
  shatter(size: number, near: number, pan = 0) { if (size > 0.6) { this.one(`crash${Math.floor(Math.random() * 3)}`, 0.95 * near, { rate: 0.94 + Math.random() * 0.12, pan: near > 0.95 ? 0 : pan }); this.dip(near); } else this.one(`pierce${Math.floor(Math.random() * 2)}`, 0.85 * near, { rate: 0.94 + Math.random() * 0.12, pan }); }
  /** Points for you. Each one in a streak sounds a little higher. */ point(streak = 0) { this.one("point", 0.5, { rate: 2 ** (Math.min(streak, 8) / 12) }); }
  award(big: number, at = 0.12) { this.one(`award${big}`, 0.5 + big * 0.12, { at }); } reborn(k: number, pan = 0) { this.one("reborn", 0.75 * k, { pan }); } unguard() { this.one("unguard", 0.55); } round() { this.one("round", 0.8); }
  /** A close crash pushes the music back for a moment. */
  private dip(k: number) { if (!this.ac || k < 0.25) return; const t = this.ac.currentTime, g = this.duck.gain; g.cancelScheduledValues(t); g.setTargetAtTime(1 - 0.75 * k, t, 0.02); g.setTargetAtTime(1, t + 0.35, 0.7); if (k > 0.95) { const f = this.dull.frequency; f.cancelScheduledValues(t); f.setTargetAtTime(900, t + 0.05, 0.05); f.setTargetAtTime(20000, t + 1.1, 0.55); } }
  /** From the title into the menus. */ enter() { this.one("enter", 0.9); if (!this.buf.has("enter")) setTimeout(() => this.one("enter", 0.9), 350); } join() { this.one("join", 0.6); } found() { this.one("found", 0.7); } invite() { this.one("invite", 0.75); } feat(big: number) { this.one(`feat${big}`, 0.65 + big * 0.08); }
  level() { this.one("level", 0.7); }

  /* ---------- your bike ---------- */
  ride(on: boolean) {
    if (!this.ac) return; if (!on) { if (this.bike) for (const l of Object.values(this.bike)) this.fade(l, 0, 0.09, true); this.bike = null; return; } if (this.bike) return;
    const b: Record<string, Loop> = {}; for (const n of RIDE) { const l = this.loop(n, this.fx); if (l) b[n] = l; } this.side = this.ac.createStereoPanner(); this.side.connect(this.fx); const h = this.loop("hum", this.side); if (h) b.hum = h; this.bike = b;
  }
  /** speed runs from about 24 to 67 meters a second. accel is in meters per second squared, side is where the nearest wall is. */
  drive(speed: number, boost: boolean, draft: number, lean = 0, accel = 0, side = 0) {
    const b = this.bike; if (!b || !this.ac) return; const t = this.ac.currentTime, x = Math.max(0, Math.min(1, (speed - 22) / 44)), pull = Math.max(0, Math.min(1, accel / 34)), drag = Math.max(0, Math.min(1, -accel / 26)), L = Math.min(1, lean / 0.75), set = (n: string, g: number, r = 0, tc = 0.06) => { const l = b[n]; if (!l) return; l.g.gain.setTargetAtTime(g, t, tc); if (r) l.src.playbackRate.setTargetAtTime(r, t, 0.09); }, bell = (c: number, w: number) => Math.max(0, 1 - Math.abs(x - c) / w) ** 0.7;
    // pitch follows speed, strength follows load: pulling is loud and open, coasting is soft and low
    const rev = (1 - L * 0.07) * (1 + pull * 0.05 - drag * 0.06), load = 0.72 + pull * 0.42 - drag * 0.30 + (boost ? 0.12 : 0);
    set("eng_low", 0.40 * bell(0.05, 0.6) * (load + drag * 0.5), (0.80 + x * 0.78) * rev); set("eng_mid", 0.34 * bell(0.42, 0.5) * load, (0.72 + x * 0.66) * rev); set("eng_high", 0.30 * Math.max(0, (x - 0.35) / 0.65) * load, (0.64 + x * 0.54) * rev);
    set("core", (0.30 + 0.16 * x) * (0.8 + pull * 0.4), (0.74 + x * 0.92) * rev); set("surge", 0.42 * pull ** 1.3, 0.7 + x * 0.75 + pull * 0.08, pull > 0.1 ? 0.07 : 0.16); set("lean", 0.36 * L ** 1.5 * (0.6 + 0.4 * x), 0.82 + x * 0.35 + L * 0.12, 0.08);
    set("turbine", 0.03 + 0.11 * x + 0.05 * pull, (0.6 + x * 0.85) * rev); set("roar", boost ? 0.50 : 0, 0.85 + x * 0.35, boost ? 0.05 : 0.14); set("wind", 0.02 + 0.34 * x * x, 0.8 + x * 0.6); set("sing", draft > 0.08 ? 0.26 * draft : 0, 0.82 + draft * 0.42 + x * 0.1, 0.05);
    set("hum", draft > 0 ? 0.55 * draft ** 0.6 : 0, 0.94 + draft * 0.12, 0.07); this.side?.pan.setTargetAtTime(-side * 0.75, t, 0.08);
  }
  /** The nearest opponents, placed around the listener. g is loudness, p is left to right. */
  others(list: { x: number; z: number; speed: number; boost: boolean; g: number; p: number }[]) {
    const ac = this.ac; if (!ac || !this.buf.has("eng_mid")) return; const t = ac.currentTime;
    while (this.far.length < 3 && list.length) { const pan = ac.createPanner(), f = ac.createBiquadFilter(); pan.panningModel = "HRTF"; pan.distanceModel = "linear"; pan.rolloffFactor = 0; f.type = "lowpass"; f.connect(pan).connect(this.fx); const e = this.loop("eng_mid", f), w = this.loop("turbine", f); if (!e || !w) return; this.far.push({ pan, e, w, f }); }
    this.far.forEach((s, i) => { const o = list[i]; if (!o) { s.e.g.gain.setTargetAtTime(0, t, 0.1); s.w.g.gain.setTargetAtTime(0, t, 0.1); return; } const g = Math.min(1, o.g * 1.1), x = o.p * 1.25; s.pan.positionX.setTargetAtTime(x, t, 0.04); s.pan.positionZ.setTargetAtTime(-Math.sqrt(Math.max(0.05, 1.6 - x * x)), t, 0.04); s.f.frequency.setTargetAtTime(500 + 7500 * g, t, 0.08); s.e.g.gain.setTargetAtTime(0.55 * g, t, 0.07); s.w.g.gain.setTargetAtTime(0.14 * g, t, 0.07); const r = 0.7 + o.speed / 95 + (o.boost ? 0.15 : 0); s.e.src.playbackRate.setTargetAtTime(r * (0.94 + i * 0.05), t, 0.08); s.w.src.playbackRate.setTargetAtTime(r, t, 0.08); });
    const top = list[0]; if (top && top.g > 0.62 && t - this.last > 1.6) { this.last = t; this.one("pass", 0.7 * top.g, { pan: top.p, rate: 1.05 }); }
  }

  /* ---------- places ---------- */
  arena(id: string) { this.place = id; this.air(); }
  /** Racing pulls the ambience back so the engine has room. */
  still(v: boolean) { if (this.calm === v) return; this.calm = v; this.air(); }
  private air() { const ac = this.ac, a = `amb_${this.calm ? "saltmirror" : this.place}`; if (!ac || !this.buf.has(a)) return; if (this.amb?.id !== a) { if (this.amb) this.fade(this.amb.l, 0, 0.8, true); const l = this.loop(a, this.env); if (!l) return; this.amb = { id: a, l }; } this.fade(this.amb.l, this.calm ? 0.5 : 0.36, 1.2); }
}
export const sound = new Sound();
