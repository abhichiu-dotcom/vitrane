/**
 * Plays the audio rendered by art/sound.py and art/music.py. Engines are several recordings crossfaded and
 * re-pitched by speed; opponents pass by in 3D; the race track is four layers that follow the match.
 */
type Vol = { master: number; music: number; effects: number };
type Loop = { src: AudioBufferSourceNode; g: GainNode };
const LAYERS = ["race_low", "race_drums", "race_motion", "race_weight"], PAD = 0.12;
const base = (import.meta as unknown as { env: { BASE_URL: string } }).env.BASE_URL + "audio/";
const first = ["tap", "pick", "menu", "tick", "go", "amb_saltmirror"], rest = ["eng_low", "eng_mid", "eng_high", "turbine", "roar", "wind", "sing", "crash0", "crash1", "crash2", "pierce0", "pierce1", "turn0", "turn1", "turn2", "ignite", "arm", "ready", "empty", "win", "lose", "level", "pass", ...LAYERS, "amb_colonnade", "amb_undertow"];

class Sound {
  private ac: AudioContext | null = null; private out!: GainNode; private fx!: GainNode; private mus!: GainNode; private duck!: GainNode; private dull!: BiquadFilterNode; private buf = new Map<string, AudioBuffer>(); private raw = new Map<string, Promise<ArrayBuffer>>(); private bike: Record<string, Loop> | null = null; private far: { pan: PannerNode; e: Loop; w: Loop; f: BiquadFilterNode }[] = []; private track: { mood: string; loops: Loop[] } | null = null; private amb: { id: string; l: Loop } | null = null; private mood: "menu" | "ride" | "tense" = "menu"; private place = "saltmirror"; private last = 0;
  vol: Vol = { master: 0.8, music: 0.5, effects: 0.8 };

  /** Downloads can start before the first click; playing can't. */
  preload() { for (const n of [...first, ...rest]) if (!this.raw.has(n)) this.raw.set(n, fetch(`${base}${n}.mp3`).then((r) => { if (!r.ok) throw new Error(n); return r.arrayBuffer(); })); }
  wake() {
    if (this.ac) { if (this.ac.state === "suspended") void this.ac.resume(); return; }
    const ac = (this.ac = new AudioContext({ latencyHint: "interactive" })), lim = ac.createDynamicsCompressor(); lim.threshold.value = -9; lim.knee.value = 6; lim.ratio.value = 10; lim.attack.value = 0.003; lim.release.value = 0.16;
    this.out = ac.createGain(); this.fx = ac.createGain(); this.mus = ac.createGain(); this.duck = ac.createGain(); this.dull = ac.createBiquadFilter(); this.dull.type = "lowpass"; this.dull.frequency.value = 20000; this.fx.connect(this.dull); this.mus.connect(this.duck).connect(this.dull); this.dull.connect(lim).connect(this.out).connect(ac.destination);
    this.setVolume(this.vol); this.preload(); void this.decode(); document.addEventListener("visibilitychange", () => void (document.hidden ? ac.suspend() : ac.resume()));
  }
  private async decode() { for (const n of [...first, ...rest]) { try { this.buf.set(n, await this.ac!.decodeAudioData((await this.raw.get(n)!).slice(0))); } catch { continue; } if (n === "menu" || n.startsWith("amb") || n === LAYERS[3]) this.score(); } }
  setVolume(v: Vol) { this.vol = v; if (!this.ac) return; const t = this.ac.currentTime; this.out.gain.setTargetAtTime(v.master, t, 0.05); this.fx.gain.setTargetAtTime(v.effects, t, 0.05); this.mus.gain.setTargetAtTime(v.music * 1.15, t, 0.05); }

  private one(n: string, gain = 1, o: { rate?: number; pan?: number; at?: number; bus?: AudioNode } = {}) { const ac = this.ac, b = this.buf.get(n); if (!ac || !b || gain < 0.015) return; const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = b; s.playbackRate.value = o.rate ?? 1; g.gain.value = gain; let e: AudioNode = s.connect(g); if (o.pan) { const p = ac.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, o.pan)); e = e.connect(p); } e.connect(o.bus ?? this.fx); s.start(ac.currentTime + (o.at ?? 0)); }
  private loop(n: string, bus: AudioNode, gain = 0, when = 0): Loop | null { const ac = this.ac, b = this.buf.get(n); if (!ac || !b) return null; const src = ac.createBufferSource(), g = ac.createGain(); src.buffer = b; src.loop = true; const L = LENGTH[n] ?? b.duration - PAD * 2; src.loopStart = PAD; src.loopEnd = PAD + L; g.gain.value = gain; src.connect(g).connect(bus); src.start(when || ac.currentTime, PAD + (when ? 0 : Math.random() * L * 0.9)); return { src, g }; }
  private fade(l: Loop, to: number, time = 0.4, stop = false) { const t = this.ac!.currentTime; l.g.gain.setTargetAtTime(to, t, time); if (stop) l.src.stop(t + time * 6); }

  /* ---------- moments ---------- */
  tap() { this.one("tap", 0.7, { rate: 0.96 + Math.random() * 0.08 }); }
  pick() { this.one("pick", 0.8); }
  bell(last: boolean) { this.one(last ? "go" : "tick", last ? 0.95 : 0.75); }
  turn(mine: boolean, near = 1, pan = 0) { this.one(`turn${Math.floor(Math.random() * 3)}`, mine ? 0.42 : 0.5 * near, { rate: 0.92 + Math.random() * 0.18, pan: mine ? 0 : pan }); }
  boost() { this.one("ignite", 0.62, { rate: 0.97 + Math.random() * 0.06 }); }
  arm(k: number, pan = 0) { this.one("arm", 0.5 * k, { pan }); }
  ready() { this.one("ready", 0.4); }
  empty() { this.one("empty", 0.6); }
  shatter(size: number, near: number, pan = 0) { if (size > 0.6) { this.one(`crash${Math.floor(Math.random() * 3)}`, 0.95 * near, { rate: 0.94 + Math.random() * 0.12, pan: near > 0.95 ? 0 : pan }); this.dip(near); } else this.one(`pierce${Math.floor(Math.random() * 2)}`, 0.85 * near, { rate: 0.94 + Math.random() * 0.12, pan }); }
  /** A close crash pushes the music back for a moment. */
  private dip(k: number) { if (!this.ac || k < 0.25) return; const t = this.ac.currentTime, g = this.duck.gain; g.cancelScheduledValues(t); g.setTargetAtTime(1 - 0.75 * k, t, 0.02); g.setTargetAtTime(1, t + 0.35, 0.7); if (k > 0.95) { const f = this.dull.frequency; f.cancelScheduledValues(t); f.setTargetAtTime(900, t + 0.05, 0.05); f.setTargetAtTime(20000, t + 1.1, 0.55); } }
  win() { this.one("win", 0.85); } lose() { this.one("lose", 0.7); } level() { this.one("level", 0.7); }

  /* ---------- your bike ---------- */
  ride(on: boolean) {
    if (!this.ac) return; if (!on) { if (this.bike) for (const l of Object.values(this.bike)) this.fade(l, 0, 0.09, true); this.bike = null; return; } if (this.bike) return;
    const b: Record<string, Loop> = {}; for (const n of ["eng_low", "eng_mid", "eng_high", "turbine", "roar", "wind", "sing"]) { const l = this.loop(n, this.fx); if (l) b[n] = l; } this.bike = b;
  }
  /** speed runs from about 27 to 67 meters a second. */
  drive(speed: number, boost: boolean, draft: number, lean = 0) {
    const b = this.bike; if (!b || !this.ac) return; const t = this.ac.currentTime, x = Math.max(0, Math.min(1, (speed - 24) / 42)), set = (n: string, g: number, r = 0, tc = 0.06) => { const l = b[n]; if (!l) return; l.g.gain.setTargetAtTime(g, t, tc); if (r) l.src.playbackRate.setTargetAtTime(r, t, 0.07); }, bell = (c: number, w: number) => Math.max(0, 1 - Math.abs(x - c) / w) ** 0.7;
    const load = 1 - lean * 0.12; set("eng_low", 0.50 * bell(0.05, 0.6), (0.82 + x * 0.75) * load); set("eng_mid", 0.46 * bell(0.42, 0.5), (0.74 + x * 0.62) * load); set("eng_high", 0.42 * Math.max(0, (x - 0.35) / 0.65), (0.66 + x * 0.5) * load);
    set("turbine", 0.045 + 0.15 * x, 0.6 + x * 0.85); set("roar", boost ? 0.55 : 0, 0.85 + x * 0.35, boost ? 0.05 : 0.14); set("wind", 0.03 + 0.36 * x * x, 0.8 + x * 0.6); set("sing", draft > 0.08 ? 0.38 * draft : 0, 0.82 + draft * 0.42 + x * 0.1, 0.05);
  }
  /** The nearest opponents, placed around the listener. g is loudness, p is left to right. */
  others(list: { x: number; z: number; speed: number; boost: boolean; g: number; p: number }[]) {
    const ac = this.ac; if (!ac || !this.buf.has("eng_mid")) return; const t = ac.currentTime;
    while (this.far.length < 3 && list.length) { const pan = ac.createPanner(), f = ac.createBiquadFilter(); pan.panningModel = "HRTF"; pan.distanceModel = "linear"; pan.rolloffFactor = 0; f.type = "lowpass"; f.connect(pan).connect(this.fx); const e = this.loop("eng_mid", f), w = this.loop("turbine", f); if (!e || !w) return; this.far.push({ pan, e, w, f }); }
    this.far.forEach((s, i) => { const o = list[i]; if (!o) { s.e.g.gain.setTargetAtTime(0, t, 0.1); s.w.g.gain.setTargetAtTime(0, t, 0.1); return; } const g = Math.min(1, o.g * 1.1), x = o.p * 1.25; s.pan.positionX.setTargetAtTime(x, t, 0.04); s.pan.positionZ.setTargetAtTime(-Math.sqrt(Math.max(0.05, 1.6 - x * x)), t, 0.04); s.f.frequency.setTargetAtTime(500 + 7500 * g, t, 0.08); s.e.g.gain.setTargetAtTime(0.55 * g, t, 0.07); s.w.g.gain.setTargetAtTime(0.14 * g, t, 0.07); const r = 0.7 + o.speed / 95 + (o.boost ? 0.15 : 0); s.e.src.playbackRate.setTargetAtTime(r * (0.94 + i * 0.05), t, 0.08); s.w.src.playbackRate.setTargetAtTime(r, t, 0.08); });
    const top = list[0]; if (top && top.g > 0.62 && t - this.last > 1.6) { this.last = t; this.one("pass", 0.7 * top.g, { pan: top.p, rate: 1.05 }); }
  }

  /* ---------- places and score ---------- */
  arena(id: string) { this.place = id; this.score(); }
  setMood(m: "menu" | "ride" | "tense") { if (m === this.mood) return; this.mood = m; this.score(); }
  private score() {
    const ac = this.ac; if (!ac) return; const want = this.mood === "menu" ? "menu" : "race", a = `amb_${this.mood === "menu" ? "saltmirror" : this.place}`;
    if (this.amb?.id !== a && this.buf.has(a)) { if (this.amb) this.fade(this.amb.l, 0, 0.8, true); const l = this.loop(a, this.fx); if (l) { this.amb = { id: a, l }; this.fade(l, 0.42, 1.2); } }
    if (this.track?.mood !== want) { const names = want === "menu" ? ["menu"] : LAYERS; if (names.some((n) => !this.buf.has(n))) return; if (this.track) for (const l of this.track.loops) this.fade(l, 0, want === "menu" ? 0.6 : 0.25, true); const at = ac.currentTime + 0.08; this.track = { mood: want, loops: names.map((n) => this.loop(n, this.mus, 0, at)!) }; }
    const mix = this.mood === "menu" ? [0.85] : this.mood === "ride" ? [0.62, 0.55, 0.5, 0.10] : [0.66, 0.72, 0.66, 0.62]; this.track!.loops.forEach((l, i) => this.fade(l, mix[i], this.mood === "tense" ? 1.1 : 0.7));
  }
}
/** Exact loop lengths, so the score never drifts from its beat. */
const LENGTH: Record<string, number> = { menu: (16 * 4 * 60) / 66, ...Object.fromEntries(LAYERS.map((n) => [n, (32 * 4 * 60) / 122])) };
export const sound = new Sound();
