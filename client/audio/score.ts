/**
 * The conductor. A match is scored live from sections that share one tempo: a lift that lands on "go", the
 * chase, the theme, and a last part in a higher key when only two riders are left. Sections change on bar
 * lines, a second layer swells with the danger, and winning cuts to the ending on the next beat.
 * public/audio/score.json says which file plays where, so any part can be swapped for a licensed track.
 */
export type Cue = { files: string[]; bpm?: number; bars?: number; loop?: boolean; go?: number; gain?: number };
type Playing = { name: string; cue: Cue; at: number; bar: number; len: number; bus: GainNode; layers: GainNode[]; src: AudioBufferSourceNode[] };
export const PAD = 0.12;

export class Score {
  cues: Record<string, Cue> = {}; private now: Playing | null = null; private next: Playing | null = null; private mode: "none" | "menu" | "lobby" | "race" | "over" = "none"; private last = false; private lifting = 0; private heat = 0; private after: "menu" | "lobby" = "menu"; private pending: (() => void) | null = null; private dull: BiquadFilterNode; private out: GainNode;
  constructor(private ac: AudioContext, bus: AudioNode, private buf: Map<string, AudioBuffer>) { this.dull = ac.createBiquadFilter(); this.dull.type = "lowpass"; this.dull.frequency.value = 20000; this.dull.Q.value = 0.4; this.out = ac.createGain(); this.dull.connect(this.out).connect(bus); }
  files() { return [...new Set(["menu", "lobby", "intro", "race", "a", "b", "lift", "final", "victory", "defeat"].flatMap((k) => this.cues[k]?.files ?? []))]; }
  private ready(name: string) { const c = this.cues[name]; return !!c && c.files.every((f) => this.buf.has(f)); }

  /** Starts a cue at an exact moment, optionally from somewhere inside it. */
  private start(name: string, at: number, from = 0, fade = 0.012): Playing | null {
    if (!this.ready(name)) return null; const { ac } = this, cue = this.cues[name], bar = cue.bpm ? 240 / cue.bpm : 0, whole = this.buf.get(cue.files[0])!.duration, len = bar && cue.bars ? bar * cue.bars : whole, bus = ac.createGain(), pad = cue.loop && bar ? PAD : 0;
    bus.gain.value = 0; bus.gain.setValueAtTime(0, at); bus.gain.linearRampToValueAtTime(cue.gain ?? 1, at + fade); bus.connect(this.dull);
    const layers: GainNode[] = [], src = cue.files.map((f, i) => { const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = this.buf.get(f)!; if (cue.loop) { s.loop = true; if (pad) { s.loopStart = pad; s.loopEnd = pad + len; } } g.gain.value = i ? this.top : 1; s.connect(g).connect(bus); s.start(at, pad + from); layers.push(g); return s; });
    return { name, cue, at: at - from, bar, len, bus, layers, src };
  }
  private stop(p: Playing | null, at: number, tail = 0.1) { if (!p) return; p.bus.gain.cancelScheduledValues(at); p.bus.gain.setTargetAtTime(0, Math.max(at, this.ac.currentTime), tail); for (const s of p.src) try { s.stop(at + tail * 7); } catch { /* already over */ } }
  private get top() { return Math.max(0.02, this.heat ** 0.8); }
  /** The first line (bar or beat) at least `wait` seconds from now. */
  private line(wait: number, beats = 4) { const p = this.now, t = this.ac.currentTime + wait; if (!p?.bar) return t; const u = (p.bar * beats) / 4; return p.at + Math.ceil((t - p.at) / u - 1e-6) * u; }
  private change(name: string, at: number, tail = 0.1, from = 0, fade = 0.012) { const p = this.start(name, at, from, fade); if (!p) return false; this.stop(this.next, 0, 0.02); this.next = null; this.stop(this.now, at, tail); this.now = p; return true; }
  private open(time = 0.3) { const f = this.dull.frequency, t = this.ac.currentTime; f.cancelScheduledValues(t); f.setTargetAtTime(20000, t, time); this.out.gain.setTargetAtTime(1, t, time); }
  /** Do it now, or as soon as its files have arrived. */
  private when(names: string[], f: () => void) { if (names.every((n) => this.ready(n))) { this.pending = null; f(); } else this.pending = () => this.when(names, f); }

  menu() { if (this.mode === "menu") return; const gentle = this.mode !== "none"; this.mode = "menu"; this.open(); this.when(["menu"], () => this.change("menu", this.ac.currentTime + 0.1, 0.7, 0, gentle ? 2.2 : 1.2)); }
  lobby() { if (this.mode === "lobby") return; if (this.mode === "over") { this.after = "lobby"; if (this.now?.name === "lobby") return; } this.mode = "lobby"; this.open(); this.when(["lobby"], () => this.change("lobby", this.ac.currentTime + 0.1, 0.6, 0, 1.4)); }
  /** count: seconds until everyone may move. The lift is started so that its big moment falls exactly there. */
  race(count: number) {
    this.mode = "race"; this.last = false; this.heat = 0.1; this.lifting = 0; this.open(); const go = this.ac.currentTime + count;
    if (this.cues.race) { this.when(["race"], () => this.change("race", this.ac.currentTime + 0.05, 0.5, 0, 0.5)); return; }
    this.when(["a"], () => { const c = this.cues.intro, lead = c?.bpm ? (c.go ?? 0) * (240 / c.bpm) : 0, left = go - this.ac.currentTime; if (left > 0.4 && this.ready("intro")) { const at = Math.max(this.ac.currentTime + 0.04, go - lead); this.change("intro", at, 0.25, Math.max(0, at - (go - lead)), 0.08); } else this.change("a", this.ac.currentTime + 0.05, 0.4, 0, 0.6); });
  }
  /** How dangerous it is right now, 0 to 1, and whether this is the last of it. */
  feel(level: number, last: boolean, dt: number) { this.heat += (level - this.heat) * Math.min(1, dt * (level > this.heat ? 1.6 : 0.6)); if (last) this.last = true; for (const p of [this.now, this.next]) p?.layers.forEach((g, i) => i && g.gain.setTargetAtTime(p.name === "final" ? Math.max(0.6, this.top) : this.top, this.ac.currentTime, 0.12)); }
  /** You are out: the music goes on without you, next door. */
  muffle() { if (this.mode !== "race") return; const t = this.ac.currentTime, f = this.dull.frequency; f.cancelScheduledValues(t); f.setTargetAtTime(340, t, 0.09); f.setTargetAtTime(2600, t + 2.4, 1.3); this.out.gain.setTargetAtTime(0.72, t, 0.2); }
  /** Back on the bike. */ clear() { if (this.mode === "race") this.open(0.35); }
  finish(won: boolean) { if (this.mode !== "race") return; this.mode = "over"; this.after = "lobby"; this.open(0.05); const n = won ? "victory" : "defeat"; this.when([n], () => this.change(n, this.line(0.03, won ? 1 : 2), won ? 0.05 : 0.5)); }

  /** Looks a little ahead and lines up whatever comes next. Call it often. */
  tick() {
    this.pending?.(); const p = this.now, t = this.ac.currentTime; if (!p) return;
    if (this.next && t >= this.next.at) { this.now = this.next; this.next = null; return; }
    if (this.mode === "over" && !p.cue.loop && t > p.at + p.len - 0.4 && this.ready(this.after)) { this.change(this.after, t + 0.1, 0.8, 0, 2.5); this.mode = this.after; return; }
    if (this.mode !== "race" || p.name === "final" || p.name === "race" || this.next || !p.bar) return;
    if (this.last && this.ready("final") && this.ready("lift")) { // one bar of lift, then the last part
      if (!this.lifting) { this.lifting = this.line(0.12) + p.bar; const l = this.start("lift", this.lifting - p.bar); if (l) p.bus.gain.setTargetAtTime(0.55, this.lifting - p.bar, 0.35); }
      if (this.lifting - t < 1.2) { this.next = this.start("final", this.lifting); this.stop(p, this.lifting, 0.06); } return;
    }
    const n = Math.floor((t - p.at) / p.len + 1e-6) + 1, end = p.at + n * p.len; if (end - t < 1.2) { const to = p.name === "a" ? "b" : "a"; if (this.ready(to)) { this.next = this.start(to, end); this.stop(p, end, 0.08); } }
  }
}
