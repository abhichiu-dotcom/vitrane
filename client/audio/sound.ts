/** Every sound is synthesized here. There are no recordings to download or license. */
type Vol = { master: number; music: number; effects: number };

class Sound {
  private ac: AudioContext | null = null; private out!: GainNode; private fx!: GainNode; private mus!: GainNode; private echo!: ConvolverNode; private noise!: AudioBuffer;
  private engine: { o1: OscillatorNode; o2: OscillatorNode; air: BiquadFilterNode; airG: GainNode; g: GainNode; lp: BiquadFilterNode; hum: GainNode; humO: OscillatorNode } | null = null;
  private timer = 0; private nextNote = 0; private step = 0; private mood: "menu" | "ride" | "tense" = "menu";
  vol: Vol = { master: 0.8, music: 0.5, effects: 0.8 };

  /** Browsers only allow sound after a click or key press. */
  wake() {
    if (this.ac) { if (this.ac.state === "suspended") void this.ac.resume(); return; }
    const ac = this.ac = new AudioContext(), lim = ac.createDynamicsCompressor(); lim.threshold.value = -14; lim.ratio.value = 6;
    this.out = ac.createGain(); this.fx = ac.createGain(); this.mus = ac.createGain(); this.echo = ac.createConvolver();
    const len = ac.sampleRate * 2.6, ir = ac.createBuffer(2, len, ac.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3.2; }
    this.echo.buffer = ir; const wet = ac.createGain(); wet.gain.value = 0.35;
    this.fx.connect(lim); this.mus.connect(lim); this.echo.connect(wet).connect(lim); lim.connect(this.out).connect(ac.destination);
    const n = this.noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.setVolume(this.vol); this.nextNote = ac.currentTime + 0.2; this.timer = window.setInterval(() => this.compose(), 120);
    document.addEventListener("visibilitychange", () => void (document.hidden ? ac.suspend() : ac.resume()));
  }
  setVolume(v: Vol) { this.vol = v; if (!this.ac) return; const t = this.ac.currentTime; this.out.gain.setTargetAtTime(v.master, t, 0.05); this.fx.gain.setTargetAtTime(v.effects, t, 0.05); this.mus.gain.setTargetAtTime(v.music * 0.55, t, 0.05); }

  /* ---------- building blocks ---------- */

  private tone(f: number, dur: number, gain: number, o: { type?: OscillatorType; to?: number; at?: number; echo?: number; attack?: number; bus?: GainNode; pan?: number } = {}) {
    const ac = this.ac; if (!ac) return; const t = ac.currentTime + (o.at ?? 0), s = ac.createOscillator(), g = ac.createGain();
    s.type = o.type ?? "sine"; s.frequency.setValueAtTime(f, t); if (o.to) s.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + (o.attack ?? 0.004)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let end: AudioNode = s.connect(g); if (o.pan) { const p = ac.createStereoPanner(); p.pan.value = o.pan; end = g.connect(p); }
    end.connect(o.bus ?? this.fx); if (o.echo) { const e = ac.createGain(); e.gain.value = o.echo; end.connect(e).connect(this.echo); }
    s.start(t); s.stop(t + dur + 0.05);
  }
  private hiss(dur: number, gain: number, f: number, o: { q?: number; to?: number; at?: number; echo?: number; type?: BiquadFilterType; pan?: number } = {}) {
    const ac = this.ac; if (!ac) return; const t = ac.currentTime + (o.at ?? 0), s = ac.createBufferSource(), b = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = this.noise; s.loop = true; b.type = o.type ?? "bandpass"; b.frequency.setValueAtTime(f, t); if (o.to) b.frequency.exponentialRampToValueAtTime(o.to, t + dur); b.Q.value = o.q ?? 1;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let end: AudioNode = s.connect(b).connect(g); if (o.pan) { const p = ac.createStereoPanner(); p.pan.value = o.pan; end = end.connect(p); }
    end.connect(this.fx); if (o.echo) { const e = ac.createGain(); e.gain.value = o.echo; end.connect(e).connect(this.echo); }
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }

  /* ---------- moments ---------- */

  tap() { this.tone(1480, 0.09, 0.07, { echo: 0.4 }); this.tone(2960, 0.05, 0.025); }
  pick() { this.tone(880, 0.22, 0.09, { echo: 0.7 }); this.tone(1318, 0.3, 0.06, { at: 0.05, echo: 0.7 }); }
  bell(last: boolean) { const f = last ? 988 : 494; for (const [k, g] of [[1, 0.2], [2.76, 0.08], [5.4, 0.04]]) this.tone(f * k, last ? 1.6 : 0.7, g, { echo: 0.8 }); if (last) this.tone(110, 0.7, 0.35, { to: 55 }); }
  turn(mine: boolean, near = 1) { const g = (mine ? 0.16 : 0.05) * near; this.hiss(0.13, g, 2600, { to: 900, q: 1.6 }); this.tone(mine ? 210 : 260, 0.1, g * 0.8, { type: "triangle", to: 120 }); }
  boost() { this.hiss(0.5, 0.2, 400, { to: 3200, q: 0.8, echo: 0.3 }); this.tone(90, 0.45, 0.2, { type: "sawtooth", to: 190 }); }
  ready() { this.tone(660, 0.25, 0.07, { to: 990, echo: 0.5 }); }
  empty() { this.tone(170, 0.14, 0.1, { type: "square", to: 120 }); }
  /** A wall or a rider breaking. size: 0.3 for a hole, 1 for someone going out. */
  shatter(size: number, near: number, pan = 0) {
    if (near < 0.03) return; const g = near;
    this.hiss(0.09, 0.7 * g * size, 5200, { type: "highpass", pan }); this.hiss(0.9 * size + 0.2, 0.32 * g, 6800, { to: 2600, q: 0.7, echo: 0.9, pan });
    if (size > 0.6) { this.tone(120, 0.6, 0.6 * g, { to: 34, pan }); this.hiss(0.4, 0.4 * g, 240, { to: 80, type: "lowpass", pan }); }
    for (let i = 0; i < 6 + 16 * size; i++) this.tone(1700 + Math.random() * 5200, 0.08 + Math.random() * 0.45, (0.015 + Math.random() * 0.04) * g, { at: Math.random() ** 1.7 * 0.9 * size, echo: 0.6, pan: Math.max(-1, Math.min(1, pan + Math.random() * 0.8 - 0.4)) });
  }
  win() { [523, 659, 784, 1047, 1319].forEach((f, i) => { this.tone(f, 1.7, 0.13, { at: i * 0.11, echo: 1 }); this.tone(f * 2.01, 1.1, 0.04, { at: i * 0.11, echo: 1 }); }); }
  lose() { [440, 392, 330].forEach((f, i) => this.tone(f, 1.2, 0.09, { at: i * 0.17, echo: 1, attack: 0.03 })); }
  level() { [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.9, 0.1, { at: i * 0.08, echo: 1, type: "triangle" })); }

  /* ---------- the bike ---------- */

  ride(on: boolean) {
    const ac = this.ac; if (!ac) return;
    if (!on) { if (this.engine) { const e = this.engine, t = ac.currentTime; this.engine = null; e.g.gain.setTargetAtTime(0, t, 0.08); e.airG.gain.setTargetAtTime(0, t, 0.08); e.hum.gain.setTargetAtTime(0, t, 0.08); setTimeout(() => { e.o1.stop(); e.o2.stop(); e.humO.stop(); }, 700); } return; }
    if (this.engine) return;
    const o1 = ac.createOscillator(), o2 = ac.createOscillator(), lp = ac.createBiquadFilter(), g = ac.createGain(), src = ac.createBufferSource(), air = ac.createBiquadFilter(), airG = ac.createGain(), humO = ac.createOscillator(), hum = ac.createGain();
    o1.type = "sawtooth"; o2.type = "triangle"; lp.type = "lowpass"; lp.frequency.value = 300; lp.Q.value = 3; g.gain.value = 0; airG.gain.value = 0; hum.gain.value = 0; humO.type = "sine"; humO.frequency.value = 1240;
    o1.connect(lp); o2.connect(lp); lp.connect(g).connect(this.fx); src.buffer = this.noise; src.loop = true; air.type = "bandpass"; air.Q.value = 0.6; src.connect(air).connect(airG).connect(this.fx); humO.connect(hum).connect(this.fx); hum.connect(this.echo);
    o1.start(); o2.start(); src.start(); humO.start(); this.engine = { o1, o2, lp, g, air, airG, hum, humO };
  }
  drive(speed: number, boost: boolean, draft: number) {
    const e = this.engine; if (!e || !this.ac) return; const t = this.ac.currentTime, f = 42 + speed * 1.15;
    e.o1.frequency.setTargetAtTime(f, t, 0.05); e.o2.frequency.setTargetAtTime(f * 1.503, t, 0.05); e.lp.frequency.setTargetAtTime(180 + speed * 9 + (boost ? 700 : 0), t, 0.07); e.g.gain.setTargetAtTime(boost ? 0.15 : 0.1, t, 0.07);
    e.air.frequency.setTargetAtTime(500 + speed * 28, t, 0.08); e.airG.gain.setTargetAtTime(0.01 + (speed / 60) ** 2 * 0.07, t, 0.08);
    e.hum.gain.setTargetAtTime(draft * 0.045, t, 0.05); e.humO.frequency.setTargetAtTime(1100 + draft * 420, t, 0.06);
  }

  /* ---------- music: a glass harmonica that never plays the same thing twice ---------- */

  setMood(m: "menu" | "ride" | "tense") { this.mood = m; }
  private compose() {
    const ac = this.ac; if (!ac || ac.state !== "running" || this.vol.music === 0) { if (ac) this.nextNote = ac.currentTime + 0.1; return; }
    while (this.nextNote < ac.currentTime + 0.35) {
      const at = Math.max(0, this.nextNote - ac.currentTime), beat = this.mood === "menu" ? 0.62 : this.mood === "ride" ? 0.214 : 0.182, s = this.step++;
      const roots = [0, -4, 3, -2], root = roots[Math.floor(s / 32) % 4], scale = [0, 2, 3, 7, 9, 12, 14, 15, 19], hz = (n: number) => 146.83 * 2 ** ((n + root) / 12);
      if (this.mood === "menu") {
        if (s % 8 === 0) for (const n of [-12, 0, 7]) this.tone(hz(n), beat * 9, 0.09, { bus: this.mus, attack: 1.6, echo: 0.8, at });
        if (Math.random() < 0.62) { const n = scale[Math.floor(Math.random() * scale.length)] + 12; this.tone(hz(n), 2.6, 0.075, { bus: this.mus, attack: 0.05, echo: 1, at, pan: Math.random() - 0.5 }); this.tone(hz(n) * 2.005, 1.6, 0.018, { bus: this.mus, attack: 0.03, echo: 1, at }); }
      } else {
        const b = s % 16;
        if (b % 4 === 0) { this.tone(105, 0.2, 0.42, { bus: this.mus, to: 40, at }); }
        if (b % 2 === 0 || (this.mood === "tense" && b % 4 !== 1)) this.tone(hz(b === 10 || b === 14 ? -9 : -12) / 1, beat * 1.5, 0.13, { bus: this.mus, type: "triangle", at });
        const pat = [0, 3, 5, 7, 5, 3, 6, 4], n = scale[pat[(s + Math.floor(s / 16)) % 8]] + 12; if ((b * 5) % 8 < 5) this.tone(hz(n), 0.5, 0.055, { bus: this.mus, echo: 0.7, at, pan: b % 2 ? 0.35 : -0.35 });
        if (b === 0) this.tone(hz(0), beat * 17, 0.05, { bus: this.mus, attack: 0.6, echo: 0.6, at });
        if (this.mood === "tense" && b % 8 === 0) this.tone(hz(24), 0.9, 0.045, { bus: this.mus, echo: 1, at });
      }
      this.nextNote += beat;
    }
  }
}
export const sound = new Sound();
