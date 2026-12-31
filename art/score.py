"""The score: one theme in E minor, carried from the menu to the last corner.

Orchestra: the MuseScore General sound library (MIT license, by S. Christian Collins, Frank Wen and others), played by
FluidSynth. Synthesizers and drums: written here. `python3 art/score.py [cue ...]` renders everything into public/audio.

A race is built from sections that all share one tempo, so the game can move between them on a bar line:
  lobby -> intro (its third bar lands on "go") -> a <-> b -> final (up a minor third) -> victory or defeat
a, b and final are each two recordings: the bones, and a top layer that comes and goes with how dangerous things are.
"""
import sys, os, mido, warnings
import sound as S
from sound import *
FONT = "/usr/share/sounds/sf3/MuseScore_General_Full.sf3"
warnings.filterwarnings("ignore"); P = TMP + str(os.getpid()); LV = lambda x: 20 * np.log10(np.sqrt((x[np.abs(x).max(1) > 1e-3] ** 2).mean()) + 1e-9) if (np.abs(x) > 1e-3).any() else -99
hz = lambda n: 440 * 2 ** ((n - 69) / 12)
# bank, program, pan, gain, reverb
INS = dict(v1=(20, 48, -.45, .62, .30), v1s=(20, 49, -.45, .75, .42), v2=(25, 48, -.2, .55, .30), va=(30, 48, .15, .62, .28), vas=(30, 49, .1, .7, .38), vc=(40, 48, .35, .85, .24), vcs=(40, 49, .3, .9, .34), cb=(0, 43, .4, .8, .2), trem=(0, 44, 0, .7, .45),
           hn=(0, 60, -.25, 1.0, .42), tb=(0, 57, .3, .72, .32), tu=(0, 58, .15, .85, .25), br=(0, 61, 0, .62, .3), tp=(0, 56, .2, .42, .36), ch=(0, 52, 0, .85, .55), oo=(0, 53, 0, .8, .6), ti=(0, 47, 0, 1.0, .34), tk=(0, 116, 0, 1.1, .36), bd=(8, 116, 0, 1.0, .3),
           pn=(0, 0, -.1, .7, .4), cel=(0, 8, .3, .6, .5), gl=(0, 9, .3, .4, .45), bell=(0, 14, 0, .6, .5), harp=(0, 46, -.3, .6, .45), cym=(128, 48, 0, .8, .35), rev=(0, 119, 0, .7, .3), solo=(8, 40, -.1, .7, .5))

# How loud each player sits in the mix when it plays with full force, in dB. Melody first, then drums, then what runs underneath.
SEAT = dict(hn=-17, tb=-18.5, br=-20, tp=-20.5, v1s=-18, v1=-21, ch=-19.5, vcs=-19.5, vas=-23, v2=-22.5, va=-23.5, vc=-20.5, cb=-23, tk=-18, bd=-21, ti=-19.5, tu=-22, cym=-24, bell=-25, pn=-21, cel=-25, gl=-26, harp=-24, trem=-24, oo=-22, solo=-20, drums=-15.5, bass=-20.5, sub=-21.5, arp=-25, pad=-25, lead=-21.5, fx=-18)
def level(x): e = np.abs(x).max(1); on = e > e.max() * .03; return 20 * np.log10(np.sqrt((x[on] ** 2).mean()) + 1e-9) if e.max() > 1e-6 else None
def seat(x, name, force=1.0): v = level(x); return x if v is None else x * 10 ** ((SEAT[name] - v) / 20) * force

class Cue:
    def __init__(s, name, bpm, bars, loop=True, tail=0.0): s.name, s.bpm, s.bars, s.loop = name, bpm, bars, loop; s.b = 60 / bpm; s.L = bars * 4 * s.b; s.n = int(round((s.L + tail) * SR)); s.notes = {}; s.swells = {}; s.bus = {}
    def play(s, ins, beat, note, length, vel=90, layer="base"): s.notes.setdefault((layer, ins), []).append((beat, note, length, int(max(1, min(127, vel)))))
    def swell(s, ins, b0, b1, v0, v1, layer="base"): s.swells.setdefault((layer, ins), []).append((b0, b1, v0, v1))
    def buf(s, layer="base", name="synth"): return s.bus.setdefault((layer, name), np.zeros((s.n, 2)))
    def at(s, beat): return beat * s.b
    def put(s, dst, x, beat, g=1.0): (putw if s.loop else put)(dst, x, s.at(beat), g)
    def orchestra(s):
        """Each instrument is played on its own, a second time round for loops, so what rings over the bar line is kept."""
        out = {}
        for (layer, ins), notes in s.notes.items():
            bank, prog, pan, gain, send = INS[ins]; m = mido.MidiFile(ticks_per_beat=960); t = mido.MidiTrack(); m.tracks.append(t); drum = bank == 128; c = 9 if drum else 0
            ev = [(0, mido.MetaMessage("set_tempo", tempo=round(6e7 / s.bpm)))] + ([(0, mido.Message("program_change", channel=c, program=prog))] if drum else [(0, mido.Message("control_change", channel=c, control=0, value=bank)), (0, mido.Message("program_change", channel=c, program=prog))])
            for rep in range(2 if s.loop else 1):
                o = rep * s.bars * 4
                for b, n, l, v in notes: j = R.normal(0, .006); a = max(0, b + o + j); ev += [(a, mido.Message("note_on", channel=c, note=int(n), velocity=max(1, min(127, v + int(R.normal(0, 3)))))), (a + l, mido.Message("note_off", channel=c, note=int(n)))]
                if s.swells.get((layer, ins)): ev.append((o, mido.Message("control_change", channel=c, control=11, value=110)))
                for b0, b1, v0, v1 in s.swells.get((layer, ins), []):
                    k = max(2, int((b1 - b0) * 8)); ev += [(o + b0 + (b1 - b0) * i / k, mido.Message("control_change", channel=c, control=11, value=int(v0 + (v1 - v0) * i / k))) for i in range(k + 1)]
            ev.sort(key=lambda e: e[0]); last = 0
            for a, msg in ev: tk_ = int(round(a * 960)); msg.time = tk_ - last; last = tk_; t.append(msg)
            t.append(mido.MetaMessage("end_of_track", time=960 * 8)); f = P + "o.mid"; m.save(f); subprocess.run(["fluidsynth", "-ni", "-q", "-g", "0.5", "-R", "0", "-C", "0", "-r", str(SR), "-O", "float", "-T", "wav", "-F", P + "o.wav", FONT, f], check=True, capture_output=True)
            x = wavfile.read(P + "o.wav")[1].astype(float); a = int(round(s.L * SR)) if s.loop else 0; x = x[a:a + s.n]; x = np.vstack([x, np.zeros((max(0, s.n - len(x)), 2))]); mono = x.mean(1); w = .55; x = np.stack([x[:, 0] * w + mono * (1 - w), x[:, 1] * w + mono * (1 - w)], 1); x *= np.array([np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)]) * 1.41 * gain
            x = seat(hp(x, 24 if ins in ("ti", "tk", "bd", "cb", "tu") else 1600 if ins == "cym" else 70), ins, 10 ** ((np.mean([v for *_, v in notes]) - 100) / 20 * .28)); os.environ.get("SHOW") and print(f"      {layer:5} {ins:5} {LV(x) + 3.2:6.1f}"); y = out.setdefault(layer, np.zeros((s.n, 2))); y += x; rv = out.setdefault(layer + "~", np.zeros((s.n, 2))); rv += x * send
        for k in [k for k in out if k.endswith("~")]: r = out.pop(k); out[k[:-1]] += (loopwet(r, STAGE, 1.0) if s.loop else wet(r, STAGE, 1.0, False)) - r
        return out
STAGE = ir(3.0, 6500, .022, 1.5)

# ---------- the theme ----------
THEME = [(0, 64, 3), (3, 66, 1), (4, 67, 2), (6, 71, 2), (8, 69, 3), (11, 67, 1), (12, 66, 4), (16, 64, 2), (18, 67, 2), (20, 72, 3), (23, 71, 1), (24, 69, 2), (26, 74, 2), (28, 71, 4)]
SKY = [(0, 76, 4), (4, 79, 4), (8, 76, 3), (11, 79, 1), (12, 78, 4), (16, 79, 4), (20, 84, 3), (23, 83, 1), (24, 81, 2), (26, 78, 2), (28, 75, 2), (30, 78, 2)]
HARM = [(40, (52, 59, 64, 67)), (36, (52, 55, 60, 67)), (33, (52, 57, 60, 64)), (35, (54, 59, 62, 66)), (36, (52, 55, 60, 64)), (33, (52, 57, 60, 64)), (38, (54, 57, 62, 66)), (35, (51, 54, 59, 63))]
Em, C, Am, Bm, D, B = HARM[0], HARM[1], HARM[2], HARM[3], HARM[6], HARM[7]; G = (43, (50, 55, 59, 62))
up = lambda c, k: (c[0] + k, tuple(n + k for n in c[1]))

# ---------- synthesizers and drums ----------
def bass(note, d, cut, acc=1.0, drive=2.0):
    m = int((d + .03) * SR); t = np.arange(m) / SR; f = hz(note); x = saw(f, m) + .8 * saw(f * 1.006, m) + .6 * saw(f * .5, m); x = sweep_lp(x, 90 + cut * acc * np.exp(-t * 13) + cut * .12, 1.9, 64) * adsr(m, .002, .10, .55, .025); return sat(x * .55, drive)
def sub(note, d): m = int(d * SR); t = np.arange(m) / SR; return np.sin(2 * np.pi * hz(note) * t) * np.minimum(1, np.minimum(t / .012, (d - t) / .03))
def pluck(note, d, cut, q=2.2): m = int(d * SR); t = np.arange(m) / SR; f = hz(note); x = saw(f, m) + saw(f * 1.004, m) * .8 + np.sign(np.sin(2 * np.pi * f * .5 * t)) * .35; return sweep_lp(x, 160 + cut * np.exp(-t * 11), q, 64) * np.exp(-t * 6.5) * np.minimum(1, (d - t) / .02) * .5
def pad(notes, d, lo, hi, a=1.2, r=1.2, shape=1.5):
    m = int(d * SR); t = np.arange(m) / SR; x = sum(sup(np.full(m, hz(q)), m, 7, .010) for q in notes); return sweep_lp(x, lo + (hi - lo) * np.sin(np.pi * np.minimum(t / d, 1)) ** shape, .8) * adsr(m, a, 1, .92, r)[:, None] / len(notes) ** .6
def lead(note, d, bright=2600, glide=0):
    m = int(d * SR); t = np.arange(m) / SR; vib = 1 + .0045 * np.sin(2 * np.pi * 5.2 * t) * np.minimum(np.maximum(t - .25, 0) / .6, 1); f = hz(note) * vib * (1 + glide * np.exp(-t * 22)); x = sup(f, m, 7, .010) + .5 * sup(f * .5, m, 5, .008); return sweep_lp(x, 500 + bright * np.minimum(t / .18, 1) * (1 - .35 * np.minimum(t / d, 1)), 1.1) * adsr(m, .03, .7, .78, min(.3, d * .3))[:, None]
def braam(root, d, k=1.0): m = int(d * SR); t = np.arange(m) / SR; x = sum(sup(np.full(m, hz(n)), m, 7, .012) for n in (root, root + 7, root + 12)) + np.stack([np.sign(np.sin(2 * np.pi * hz(root) * t))] * 2, 1) * .4; x = sweep_lp(x, 110 + 2600 * k * np.exp(-t * 2.6) * np.minimum(t / .06, 1), 1.4); return sat(x * .5, 2.4) * (np.exp(-t * 1.5) * np.minimum(t / .01, 1) * np.minimum(1, (d - t) / .2))[:, None]
def kick(k=1.0): t = T(.5); return sat(np.sin(2 * np.pi * np.cumsum(45 + 150 * np.exp(-t * 34) + 700 * np.exp(-t * 260)) / SR) * np.exp(-t * 6.6), 2.4) * k + hp(noise(len(t)), 3200) * np.exp(-t * 420) * .16
def snare():
    d = .7; t = T(d); o = np.zeros((len(t), 2)); put(o, sat(np.sin(2 * np.pi * np.cumsum(178 + 150 * np.exp(-t * 70)) / SR) * np.exp(-t * 19), 2), 0, .7); n = np.stack([bp(noise(len(t), .1), 700, 9500) for _ in (0, 1)], 1); o += n * (np.exp(-t * 15) + .55 * np.exp(-((t - .012) / .006) ** 2) + .4 * np.exp(-((t - .026) / .007) ** 2))[:, None] * .34; y = wet(o, ROOM, .55, False); g = np.where(t < .34, 1, np.exp(-(t - .34) * 40)); return y * g[:, None]  # gated room
def hat(dcy): t = T(.35); return hp(sum(np.sign(np.sin(2 * np.pi * f * t + i)) for i, f in enumerate((3170, 4210, 5330, 6470, 7920, 9130))) * .12 + noise(len(t)) * .55, 7600) * np.exp(-t * dcy)
KICK, SNARE, HC, HO, HR = kick(), snare(), hat(70), hat(14), hat(30)
def tick(f=2100): t = T(.06); return (np.sin(2 * np.pi * f * t) * .5 + bp(noise(len(t)), 2500, 9000) * .3) * np.exp(-t * 130)
def impact(d=3.2, lo=34): t = T(d); o = np.zeros((len(t), 2)); put(o, boom(d, 150, lo, 1.7, 2.6), 0, 1); put(o, lp(noise(len(t), .8), 1700) * np.exp(-t * 6), 0, .4); put(o, np.stack([bp(noise(len(t), .4), 300, 7000) for _ in (0, 1)], 1) * np.exp(-t * 3.2)[:, None], 0, .22); return wet(o, HUGE, .35, False)
def riser(d, top=9000): m = int(d * SR); t = np.arange(m) / SR; u = t / d; n = np.stack([noise(m, .2) for _ in (0, 1)], 1); x = sweep_lp(n, 200 + top * u ** 2.4, 3.2) * .5; s = sup(hz(40) * 2 ** (u ** 1.6 * 2), m, 7, .02); s = sweep_lp(s, 200 + 5200 * u ** 2, 1.4); return (x + s * .5) * (u ** 2.2 * np.minimum(1, (d - t) / .01))[:, None]
def echo(x, cue, beats, g, loop=True):  # ping-pong
    e = np.zeros_like(x)
    for i, k in enumerate(g): d = int(cue.at(beats * (i + 1)) * SR); z = np.roll(x, d, 0) if loop else np.vstack([np.zeros((d, 2)), x])[:len(x)]; e += lp(z[:, ::-1] if i % 2 == 0 else z, 4200) * k
    return e
def ducked(cue, hits, depth=.7, rate=8.5):
    d = np.ones(cue.n); e = 1 - depth * np.exp(-T(cue.b * 1.2) * rate) * np.minimum(1, 1)
    for h in hits: i = int(cue.at(h) * SR); m = min(len(e), cue.n - i); d[i:i + m] = np.minimum(d[i:i + m], e[:m])
    return d[:, None]

# ---------- writing for groups of instruments ----------
def theme(q, start, players, vel=96, layer="base", shift=0, notes=THEME, upto=99, legato=1.02):
    for ins, oct in players:
        for b, n, l in notes:
            if b < upto: q.play(ins, start + b, n + 12 * oct + shift, l * legato, vel + (6 if b % 8 == 0 else 0), layer)
def sustain(q, start, chords, players, vel=70, layer="base", each=4):
    for k, (r, c) in enumerate(chords):
        for ins, pick, oct in players:
            for p in pick: q.play(ins, start + k * each, (r if p == "r" else c[p]) + 12 * oct, each * 1.04, vel, layer)
def ostinato(q, start, chords, players, pat, step=.25, vel=78, layer="base", each=4, accent=(0,)):
    n = int(each / step)
    for k, (r, c) in enumerate(chords):
        for i in range(n):
            p = pat[i % len(pat)]
            if p is None: continue
            for ins, oct in players: nn = (r if p == "r" else c[p % 4] + 12 * (p // 4)) + 12 * oct; q.play(ins, start + k * each + i * step, nn, step * .78, vel + (22 if (i % len(pat)) in accent else 0) + 5 * np.sin(k * 1.7), layer)
def bassline(q, start, chords, seq, cut, g=.34, each=4, layer="base", open_=None):
    b = q.buf(layer, "bass"); s = q.buf(layer, "sub"); n = len(seq); st_ = each / n
    for k, (r, _) in enumerate(chords):
        r = r - 12 if r > 44 else r; q.put(s, sub(r, q.at(each) * .995), start + k * each, .30)
        for i, x in enumerate(seq):
            if x is None: continue
            u = (k * n + i) / (len(chords) * n); c = cut * (1 if open_ is None else open_[0] + (open_[1] - open_[0]) * u); q.put(b, bass(r + x, q.at(st_) * (.92 if x == 0 else .8), c, 1.45 if i % 4 == 0 else 1.0), start + k * each + i * st_, g * (1.15 if i % 4 == 0 else .9))
def arp(q, start, chords, pat, cut0, cut1, g=.14, layer="base", step=.25, each=4, octave=1):
    a = q.buf(layer, "arp"); n = int(each / step); tot = n * len(chords)
    for k, (r, c) in enumerate(chords):
        for i in range(n): p = pat[i % len(pat)]; u = (k * n + i) / tot; f = c[p % 4] + 12 * (p // 4) + 12 * octave; q.put(a, st(pluck(f, .42, cut0 + (cut1 - cut0) * u), .5 * np.sin(i * 1.9 + k)), start + k * each + i * step, g * (1.25 if i % 4 == 0 else .85))
GALLOP = [0, None, 0, 0, None, 0, 0, None, 0, None, 0, 0, 12, 0, 7, 10]
DRIVE = [0, 0, 12, 0, 0, 12, 0, 0, 0, 0, 12, 0, 7, 0, 10, 12]
UPS = [0, 1, 2, 3, 4, 3, 2, 1, 5, 3, 2, 1, 4, 3, 2, 3]
def beat(q, bars, layer, kicks=(0, 1, 2, 3), snares=(1, 3), hats=.17, opens=.17, ghost=False, fill=4, k_g=.95, s_g=.62):
    d = q.buf(layer, "drums"); hits = []
    for k in bars:
        last = fill and k % fill == fill - 1
        for x in kicks: q.put(d, KICK, k * 4 + x, k_g); hits.append(k * 4 + x)
        if last: q.put(d, KICK, k * 4 + 3.5, k_g * .8); hits.append(k * 4 + 3.5)
        for x in snares: q.put(d, SNARE, k * 4 + x, s_g)
        if last:
            for x, g in ((3.25, .3), (3.5, .42), (3.75, .55)): q.put(d, SNARE, k * 4 + x, g * s_g)
        if hats:
            for i in range(16): q.put(d, st(HC, .3 * (-1) ** i), k * 4 + i * .25 + (.012 if i % 2 else 0), hats * (1 if i % 4 == 2 else .62 if i % 2 == 0 else .42) * R.uniform(.88, 1.1))
        if opens:
            for i in range(4): q.put(d, st(HO, .1), k * 4 + i + .5, opens)
        if ghost:
            for x in (.75, 2.25, 2.75): q.put(d, SNARE, k * 4 + x, .13)
    return hits
def taikos(q, bars, layer, pat=((0, 118, 48), (.75, 84, 52), (1.5, 98, 48), (2.5, 88, 52), (3, 112, 48), (3.5, 92, 55)), roll=4):
    for k in bars:
        for x, v, n in pat: q.play("tk", k * 4 + x, n, .5, v, layer); q.play("bd", k * 4 + x, 36, .5, v - 8, layer) if x in (0, 3) else None
        if roll and k % roll == roll - 1:
            for i in range(8): q.play("tk", k * 4 + 3 + i * .125, 52 + i % 2 * 3, .2, 62 + i * 7, layer)
def crashes(q, beats, layer, vel=104):
    for b in beats: q.play("cym", b, 49, 4, vel, layer); q.play("cym", b, 57, 4, vel - 14, layer)
def timp(q, items, layer="base"): [q.play("ti", b, n, l, v, layer) for b, n, l, v in items]
def timproll(q, b0, b1, note, v0, v1, layer="base"): m = int((b1 - b0) * 8); [q.play("ti", b0 + i / 8, note, .2, v0 + (v1 - v0) * (i / m) ** 1.5, layer) for i in range(m)]

# ---------- finishing ----------
BANDS, WISH = np.array([20, 60, 120, 300, 800, 2500, 6000, 15000]), np.array([-2.5, -1, -3, -3.5, -6.5, -12, -18])
def tone(x):
    """Moves a mix most of the way toward the tonal balance of a modern film score. Done on the whole spectrum, so loops stay loops."""
    X = np.abs(np.fft.rfft(x.mean(1))) ** 2; f = np.fft.rfftfreq(len(x), 1 / SR); e = np.array([10 * np.log10(X[(f >= a) & (f < b)].sum() + 1e-9) for a, b in zip(BANDS, BANDS[1:])]); d = (WISH - WISH.mean()) - (e - e.mean()); d = np.clip((d - np.median(d)) * .7, -4, 9)
    g = 10 ** (np.interp(np.log2(np.maximum(f, 20)), np.log2(np.sqrt(BANDS[1:] * BANDS[:-1])), d) / 20); return lambda y: np.stack([np.fft.irfft(np.fft.rfft(y[:, c]) * g, len(y)) for c in (0, 1)], 1)
def master(layers, target, name, loop, br, tail_fade=0):
    """Glue, tone and level for all layers together, so their balance stays as written. LUFS by ffmpeg."""
    eq = tone(sum(layers.values())); layers = {k: eq(x) for k, x in layers.items()}; full = sum(layers.values()); wavfile.write(P + "m.wav", SR, (full / max(1, np.abs(full).max())).astype(np.float32)); r = subprocess.run(["ffmpeg", "-hide_banner", "-i", P + "m.wav", "-af", "ebur128=framelog=quiet", "-f", "null", "-"], capture_output=True, text=True).stderr; I = float(r.split("I:")[1].split("LUFS")[0]); g = 10 ** ((target - I) / 20) / max(1, np.abs(full).max())
    env = np.abs(full * g).max(1); w = int(.004 * SR); pk = np.maximum.reduceat(env, np.arange(0, len(env), w)); need = np.minimum(1, .92 / np.maximum(pk, 1e-6))
    for _ in range(2): need = np.minimum(need, np.minimum(np.roll(need, 1), np.roll(need, -1)))
    rel = np.empty_like(need); z = 1.0
    for rep in range(2):
        for i, v in enumerate(need): z = min(v, z + (1 - z) * .028); rel[i] = z
    gain = np.interp(np.arange(len(env)), np.arange(len(need)) * w + w / 2, np.convolve(np.pad(rel, 2, mode="wrap" if loop else "edge"), np.ones(5) / 5, "valid"))
    for k, x in layers.items():
        y = x * (g * gain)[:, None]
        if tail_fade: m = int(tail_fade * SR); y[-m:] *= (np.linspace(1, 0, m) ** 1.5)[:, None]
        (saveloop if loop else save)(name + ("" if k == "base" else "_" + k), y, br)
    print(f"   {name}: {I:.1f} -> {target} LUFS, limiter down to {20 * np.log10(gain.min()):.1f} dB", flush=True)
def finish(q, target=-15, br="128k", hits=(), depth=.6, mix={}, tail_fade=0):
    orch = q.orchestra(); du = ducked(q, hits, depth) if len(hits) else np.ones((q.n, 1)); out = {}; space = (lambda x, i, a: loopwet(x, i, a)) if q.loop else (lambda x, i, a: wet(x, i, a, False))
    soft = 1 - (1 - du) * .35
    for (layer, nm), x in q.bus.items():
        g = mix.get(nm, 1); x = seat(x, nm)
        if nm == "bass": x = (hp(x, 60) + space(x, ROOM, .10) * .3) * du
        elif nm == "sub": x = x * du
        elif nm == "arp": x = x + echo(x, q, .75, (.42, .24, .13), q.loop); x = space(x, HALL, .20) * (1 - (1 - du) * .7)
        elif nm == "pad": x = space(x, HUGE, .30) * (1 - (1 - du) * .8)
        elif nm == "lead": x = x + echo(x, q, .75, (.26, .14), q.loop); x = space(x, HALL, .32) * (1 - (1 - du) * .45)
        elif nm == "drums": x = space(x, ROOM, .05)
        os.environ.get("SHOW") and print(f"      {layer:5} {nm:5} {LV(x * g):6.1f}"); out[layer] = out.get(layer, np.zeros((q.n, 2))) + x * g
    for layer, x in orch.items(): out[layer] = out.get(layer, np.zeros((q.n, 2))) + x * mix.get("orch", 1) * soft
    for k in out: m = lp(out[k], 110); out[k] = out[k] - m + m.mean(1, keepdims=True)  # lows in the middle
    master(out, target, q.name, q.loop, br, tail_fade)

RACE = 128
def lobby():
    q = Cue("lobby", RACE, 16); H = [Em, Em, C, C, Am, Am, Bm, B]; a = q.buf("base", "drums")
    for k in range(16):
        for i in range(16): q.put(a, st(tick(1700 if i % 4 else 2500), .5 * (-1) ** i), k * 4 + i * .25, (.12 if i % 4 else .22) * (.7 + .3 * (k % 4) / 3))
        q.put(a, KICK, k * 4, .62); q.put(a, KICK, k * 4 + 2.5, .34)
        if k >= 8: q.put(a, st(HO, .1), k * 4 + 1.5, .10); q.put(a, st(HO, -.1), k * 4 + 3.5, .10)
    bassline(q, 0, [h for h in H for _ in (0, 1)], [0, None, None, 0, None, None, 0, None, 0, None, None, 0, None, None, 12, None], 420, .30, open_=(.6, 2.2)); arp(q, 0, [h for h in H for _ in (0, 1)], [0, 1, 2, 1, 3, 1, 2, 1], 260, 1700, .13)
    ostinato(q, 32, [h for h in H[4:] for _ in (0, 1)], [("vc", 0), ("va", 0)], [0, 0, 1, 0, 2, 0, 1, 0], .5, 64, accent=(0, 3))
    p = q.buf("base", "pad"); [q.put(p, pad(h[1], q.at(8) * 1.12, 220, 1100), k * 8, .11) for k, h in enumerate(H)]
    for k in range(4): q.play("trem", k * 16, 76, 15.5, 46); q.play("trem", k * 16 + 8, 77, 7.5, 44); q.swell("trem", k * 16, k * 16 + 15, 25, 105)
    theme(q, 16, [("hn", 0)], 62, upto=16); theme(q, 48, [("hn", 0), ("vcs", 0)], 70, upto=16); timp(q, [(k * 16 + 15 + i * .25, 40, .3, 50 + i * 12) for k in range(4) for i in range(4)])
    finish(q, -18.5, hits=[k * 4 for k in range(16)], depth=.4, mix=dict(drums=.6, sub=.8))

def intro():  # two bars of lift, then eight of launch
    q = Cue("intro", RACE, 10, False, 2.0); f = q.buf("base", "fx"); q.put(f, riser(q.at(8), 7000), 0, .55); q.put(f, impact(), 8, .85); q.put(f, braam(28, 5.0), 8, .55); q.put(f, braam(36, 4.4, .7), 24, .42); q.put(f, riser(q.at(8), 10000), 32, .50)
    q.play("trem", 0, 64, 8, 80); q.play("trem", 0, 71, 8, 76); q.play("trem", 4, 76, 4, 84); q.swell("trem", 0, 8, 25, 127); timproll(q, 4, 8, 40, 38, 120); timp(q, [(8, 40, 2, 124), (24, 36, 2, 116)]); crashes(q, [8], "base", 112)
    for i in range(4): t = q.buf("base", "drums"); q.put(t, KICK, i * 2, .5 + .1 * i); q.put(t, KICK, i * 2 + .5, .26)
    H = [Em, Em, Em, Em, C, C, D, B]; bassline(q, 8, H, GALLOP, 900, .34, open_=(.35, 2.0)); arp(q, 16, H[2:], UPS, 420, 2600, .13)
    for ins, n in (("tb", 40), ("tu", 28), ("hn", 52), ("hn", 59)): q.play(ins, 8, n, 6, 112); q.play(ins, 24, n - 4 if ins != "hn" else n - 4 + (0 if n == 52 else 0), 6, 106)
    ostinato(q, 8, H, [("vc", 0), ("va", 1)], ["r", None, 0, "r", None, 0, "r", None], .5, 84, accent=(0, 3, 6)); ostinato(q, 24, H[4:], [("v2", 1), ("va", 0)], [0, 1, 2, 1, 3, 1, 2, 1], .25, 70, accent=(0, 4)); theme(q, 24, [("hn", 0)], 84, notes=[(0, 64, 3), (3, 66, 1), (4, 67, 4), (8, 69, 4), (12, 71, 4)])
    hits = beat(q, range(4, 9), "base", snares=(), hats=.13, opens=.12, fill=0) + beat(q, [2, 3], "base", kicks=(0, 2), snares=(), hats=.07, opens=0, fill=0) + [32 + 4 + i for i in range(4)]
    d = q.buf("base", "drums"); [q.put(d, SNARE, 36 + i * .25, .12 + .035 * i) for i in range(16)]; timproll(q, 36, 40, 35, 50, 124); taikos(q, range(6, 9), "base"); q.swell("v2", 24, 40, 60, 122)
    finish(q, -15, hits=hits, depth=.6, mix={}, tail_fade=2.0)

def a():  # the chase
    q = Cue("a", RACE, 16); H = [Em, Em, Em, Em, C, C, D, D, Em, Em, Em, Em, Am, Am, B, B]; bassline(q, 0, H, DRIVE, 1500, .36, open_=(.7, 1.5)); arp(q, 0, H, UPS, 1300, 4200, .13); hits = beat(q, range(16), "base")
    ostinato(q, 0, H, [("vc", 0), ("cb", -1)], ["r", None, None, "r", None, None, "r", None, "r", None, None, "r", None, "r", None, "r"], .25, 86, accent=(0, 3, 6, 11)); ostinato(q, 0, H, [("va", 1)], [0, 1, 2, 1, 0, 1, 3, 1], .25, 66, accent=(0, 3, 6))
    [timp(q, [(k * 16, 40, 1, 104), (k * 16 + 14, 35, .4, 80), (k * 16 + 15, 35, .4, 96)]) for k in range(4)]
    for k, h in ((0, Em), (16, C), (24, D), (32, Em), (48, Am), (56, B)): [q.play(i, k, h[0] + o, 1.6, 108) for i, o in (("tb", 0), ("tu", -12), ("tb", 7))]; [q.play("hn", k, h[1][j] , 2.4, 98) for j in (0, 2)]
    theme(q, 32, [("hn", 0)], 90, upto=16)
    # top: high strings running, drums of war, the call answered in the brass
    ostinato(q, 0, H, [("v1", 1), ("v2", 1)], [2, 1, 3, 2, 4, 3, 2, 1], .25, 80, "top", accent=(0, 3, 6)); taikos(q, range(16), "top"); theme(q, 32, [("tb", -1), ("br", 0)], 100, "top", upto=16); [q.play("tp", 48 + b, n, l, 96, "top") for b, n, l in ((0, 72, 3), (3, 71, 1), (4, 69, 4), (8, 71, 4), (12, 75, 4))]; crashes(q, [0, 32], "top"); p = q.buf("top", "pad"); [q.put(p, pad(h[1], q.at(8) * 1.08, 500, 3200, .5, .8), k * 8, .13) for k, h in enumerate(H[::2])]
    finish(q, -14, hits=hits, mix={})

def b():  # the theme, twice: low brass and synth, then everyone
    q = Cue("b", RACE, 16); H = HARM * 2; bassline(q, 0, H, GALLOP, 1700, .36, open_=(.8, 1.5)); arp(q, 0, H, [0, 2, 1, 3, 2, 4, 3, 2], 1500, 4400, .115); hits = beat(q, range(16), "base", ghost=True)
    theme(q, 0, [("hn", 0), ("tb", -1)], 98); theme(q, 32, [("hn", 0), ("tb", -1)], 104); l = q.buf("base", "lead"); [q.put(l, lead(n, q.at(ln) * .98, 1900 if s == 0 else 2900, -.02), s + b0, .14) for s in (0, 32) for b0, n, ln in THEME]
    ostinato(q, 0, H, [("vc", 0), ("cb", -1)], ["r", None, 0, None, "r", None, 0, "r"], .5, 88, accent=(0, 4)); ostinato(q, 0, H, [("va", 1)], [0, 1, 2, 1, 3, 1, 2, 1], .25, 62, accent=(0, 4)); [timp(q, [(k * 16, 40, 1, 108), (k * 16 + 12, 35, 1, 96)]) for k in range(4)]; timproll(q, 60, 64, 35, 50, 118)
    theme(q, 32, [("v1s", 1), ("v2", 1)], 104, "top"); theme(q, 32, [("ch", 0)], 92, "top"); theme(q, 0, [("v1s", 0)], 84, "top", notes=SKY); taikos(q, range(16), "top"); sustain(q, 0, H, [("br", (0, 1, 2), 0), ("tu", ("r",), -1)], 78, "top"); sustain(q, 0, HARM, [("ch", (1, 2, 3), 0)], 70, "top"); crashes(q, [0, 16, 32, 48], "top"); ostinato(q, 32, HARM, [("v2", 1)], [3, 2, 1, 2, 4, 2, 1, 2], .25, 70, "top", accent=(0, 4))
    finish(q, -14, hits=hits, mix={})

def final():  # last riders: everything a minor third higher, half as much air
    u = 3; q = Cue("final", RACE, 16); H = [up(h, u) for h in HARM] * 2; bassline(q, 0, H, [0, 0, 0, 12] * 3 + [0, 12, 7, 10], 2300, .36, open_=(.9, 1.4)); arp(q, 0, H, [0, 2, 4, 3, 5, 4, 2, 3], 2200, 5600, .115); hits = beat(q, range(16), "base", kicks=(0, 1, 2, 3), hats=.2, opens=.2, ghost=True, fill=2); d = q.buf("base", "drums"); [q.put(d, KICK, k * 4 + x, .5) for k in range(16) for x in (1.75, 2.5)]
    theme(q, 0, [("hn", 0), ("tb", -1), ("br", 0)], 108, shift=u); theme(q, 32, [("hn", 0), ("tb", -1), ("br", 0), ("tp", 0)], 112, shift=u); ostinato(q, 0, H, [("vc", 0), ("cb", -1)], ["r", "r", 0, "r", "r", 0, "r", 0], .25, 90, accent=(0, 2, 5)); ostinato(q, 0, H, [("va", 1), ("v2", 1)], [0, 1, 2, 3, 2, 1, 2, 3], .25, 76, accent=(0, 3, 6)); l = q.buf("base", "lead"); [q.put(l, lead(n + u + (12 if s else 0), q.at(ln) * .98, 3600, -.02), s + b0, .13) for s in (0, 32) for b0, n, ln in THEME]
    [timp(q, [(k * 8, 43, 1, 114), (k * 8 + 6, 38, .5, 96), (k * 8 + 7, 38, .5, 108)]) for k in range(8)]; crashes(q, [0, 32], "base", 108)
    theme(q, 0, [("v1s", 0), ("ch", 0)], 104, "top", u, SKY); theme(q, 32, [("v1s", 0), ("v1", 0), ("ch", 0)], 114, "top", u, SKY); sustain(q, 0, H, [("ch", (0, 2), 0), ("tu", ("r",), -1), ("br", (1, 3), 0)], 92, "top"); taikos(q, range(16), "top", ((0, 124, 48), (.5, 84, 52), (.75, 92, 52), (1.5, 108, 48), (2, 116, 48), (2.75, 90, 55), (3, 118, 48), (3.5, 104, 52)), 2); crashes(q, range(0, 64, 8), "top"); [q.play("bell", k * 8, 67, 6, 84, "top") for k in range(8)]
    p = q.buf("top", "pad"); [q.put(p, pad(h[1], q.at(4) * 1.1, 700, 4600, .25, .4), k * 4, .12) for k, h in enumerate(H)]
    finish(q, -13, hits=hits, mix={})

def lift():  # one bar that throws the race into its last part
    q = Cue("lift", RACE, 1, False, 1.2); f = q.buf("base", "fx"); q.put(f, riser(q.at(4), 12000), 0, .8); d = q.buf("base", "drums"); [q.put(d, SNARE, i * .25, .16 + .03 * i) for i in range(16)]; timproll(q, 0, 4, 38, 60, 126); [q.play(i, 0, n, 4, 112) for i, n in (("br", 62), ("br", 66), ("hn", 57), ("tb", 50))]; q.swell("br", 0, 4, 40, 127); q.swell("hn", 0, 4, 40, 127); q.put(f, impact(1.2), 4, .7); finish(q, -14, mix={}, tail_fade=1.0)

def victory():  # the same theme, turned to G major
    q = Cue("victory", RACE, 8, False, 3.5); H = [G, up(D, 0), Em, C, G, D, (43, (50, 55, 59, 67)), (43, (55, 59, 62, 67))]; M = [(0, 67, 3), (3, 69, 1), (4, 71, 2), (6, 74, 2), (8, 72, 3), (11, 71, 1), (12, 69, 2), (14, 72, 2), (16, 71, 2), (18, 74, 2), (20, 78, 3), (23, 76, 1), (24, 79, 8)]
    f = q.buf("base", "fx"); q.put(f, impact(3.4, 36), 0, .9); q.put(f, impact(3.6, 33), 24, .95); q.put(f, riser(q.at(4), 9000), 20, .4)
    theme(q, 0, [("hn", 0), ("tb", -1), ("tp", 0), ("v1s", 0)], 112, notes=M); theme(q, 0, [("ch", 0), ("v1s", 1)], 100, notes=M); sustain(q, 0, H, [("br", (0, 1, 2), 0), ("tu", ("r",), -1), ("ch", (0, 1, 2), 0), ("vcs", ("r",), 0)], 92); ostinato(q, 0, H[:6], [("v2", 1), ("va", 0)], [0, 1, 2, 3, 2, 1, 2, 3], .25, 78, accent=(0, 4)); l = q.buf("base", "lead"); [q.put(l, lead(n, q.at(ln), 3200, -.02), b0, .11) for b0, n, ln in M]
    timp(q, [(0, 43, 2, 124), (4, 38, 1, 104), (8, 40, 1, 104), (12, 36, 1, 104), (16, 43, 1, 108), (24, 43, 3, 127)]); timproll(q, 20, 24, 38, 60, 122); timproll(q, 25, 30, 43, 100, 40); taikos(q, range(6), "base"); crashes(q, [0, 8, 16, 24], "base", 112); hits = beat(q, range(6), "base", kicks=(0, 2), snares=(1, 3), hats=.12, opens=.12, fill=0) + [24]; q.put(q.buf("base", "drums"), KICK, 24, 1); bassline(q, 0, H[:6], [0, None, 0, 0] * 4, 1400, .30); s = q.buf("base", "sub"); q.put(s, sub(31, q.at(7.5)), 24, .4); [q.play("gl", 24 + i * .25, n, 1.5, 80 - i * 3) for i, n in enumerate((79, 83, 86, 91, 95, 98))]
    p = q.buf("base", "pad"); [q.put(p, pad(h[1], q.at(4) * 1.15, 700, 3600, .1, .5), k * 4, .12) for k, h in enumerate(H[:6])]; q.put(p, pad((55, 59, 62, 67, 74), q.at(10), 900, 3400, .1, 2.5), 24, .14); finish(q, -13.5, hits=hits, depth=.4, mix={}, tail_fade=3.2)

def defeat():
    q = Cue("defeat", 96, 4, False, 3.0); f = q.buf("base", "fx"); q.put(f, impact(4.0, 30), 0, .8); p = q.buf("base", "pad"); q.put(p, pad(Em[1], q.at(8) * 1.2, 260, 900, .3, 2), 0, .16); q.put(p, pad(Am[1], q.at(4) * 1.3, 240, 700, .4, 1), 8, .15); q.put(p, pad((52, 59, 64), q.at(7), 200, 700, .5, 3), 12, .16)
    [q.play(i, b0, n - 12, l * 1.03, v) for i, v in (("vcs", 78), ("hn", 60)) for b0, n, l in ((0, 64, 3), (3, 66, 1), (4, 67, 4), (8, 64, 2), (10, 60, 2), (12, 59, 6))]; [q.play("pn", b0, n, 4, 50) for b0, n in ((0, 40), (4, 83), (5, 79), (6, 76), (8, 33), (12, 40), (13, 71), (14, 76))]; timp(q, [(0, 40, 2, 96), (12, 40, 2, 60)]); s = q.buf("base", "sub"); q.put(s, sub(28, q.at(8)), 0, .3); finish(q, -17, mix=dict(fx=.6, sub=.8), tail_fade=2.8)

def menu():  # 96 beats a minute, felt in half time. Night, a horn far away, then the whole city
    q = Cue("menu", 96, 40); p = q.buf("base", "pad"); W = [Em, C, Am, Bm, C, Am, D, B]
    for sec, (lo, hi, g) in enumerate(((200, 700, .14), (240, 1100, .13), (300, 1700, .13), (420, 2700, .12), (220, 900, .13))): [q.put(p, pad(h[1], q.at(4) * 1.5, lo, hi, 1.4, 1.6), sec * 32 + k * 4, g) for k, h in enumerate(W)]
    s = q.buf("base", "sub"); [q.put(s, sub(h[0] - 12 if h[0] > 44 else h[0], q.at(4)), sec * 32 + k * 4, (.13, .24, .3, .34, .16)[sec]) for sec in range(5) for k, h in enumerate(W)]
    theme(q, 16, [("hn", 0)], 60, upto=16); theme(q, 64, [("hn", 0), ("vcs", 0)], 84); theme(q, 96, [("hn", 0), ("tb", -1), ("br", 0)], 100); theme(q, 96, [("v1s", 1), ("v2", 1), ("ch", 0)], 100); theme(q, 128, [("pn", 1)], 54, legato=1.6); theme(q, 32, [("vcs", -1)], 66, notes=SKY); theme(q, 64, [("v1s", 0)], 60, notes=SKY)
    [q.play("cel", b0, n, 3, 46) for b0, n in ((0, 88), (3, 83), (5.5, 79), (8, 86), (11, 83), (13.5, 78), (16, 91), (19.5, 84), (24, 81), (28, 87), (132, 91), (136, 88), (141, 83), (146, 79), (150, 86), (156, 83))]; [q.play("harp", 32 + k * 4 + i * .5, n, 2, 58) for k, h in enumerate(W * 2) for i, n in enumerate((h[1][0], h[1][1], h[1][2], h[1][3], h[1][2] + 12, h[1][3], h[1][2], h[1][1]))]
    arp(q, 32, W, [0, 1, 2, 3, 2, 1, 4, 3], 220, 900, .10); arp(q, 64, W, [0, 1, 2, 3, 4, 3, 2, 1], 800, 1900, .11); arp(q, 96, W, UPS, 1700, 3200, .11); arp(q, 128, W, [0, 1, 2, 3, 4, 3, 2, 1], 1600, 220, .10)
    sustain(q, 64, W, [("vas", (1, 2), 0)], 62); sustain(q, 96, W, [("ch", (0, 1, 2), 0), ("tu", ("r",), -1), ("vcs", ("r",), 0), ("br", (0, 2), 0)], 84); q.play("oo", 48, 64, 15, 60); q.play("oo", 48, 71, 15, 56); q.swell("oo", 48, 63, 30, 110)
    bassline(q, 64, W, [0, None, None, None, 0, None, 0, None], 500, .28); bassline(q, 96, W, [0, None, 0, 0, None, 0, 12, None, 0, None, 0, 0, None, 7, 10, 12], 1100, .32); d = q.buf("base", "drums"); hits = []
    for k in range(16, 32): full = k >= 24; q.put(d, KICK, k * 4, .8 if full else .5); hits.append(k * 4); q.put(d, SNARE, k * 4 + 2, .6 if full else .22); full and (q.put(d, KICK, k * 4 + 1.5, .5), q.put(d, KICK, k * 4 + 2.75, .45)); [q.put(d, st(HC, .3 * (-1) ** i), k * 4 + i * .5, (.12 if full else .07)) for i in range(8)]
    for k in range(8, 16): q.put(d, KICK, k * 4, .34); hits.append(k * 4)
    taikos(q, range(24, 32), "base", ((0, 118, 48), (1.5, 92, 52), (2, 106, 48), (3, 96, 52), (3.5, 88, 55)), 8); taikos(q, range(20, 24), "base", ((0, 88, 48), (3, 70, 52)), 0); timproll(q, 92, 96, 35, 36, 116); crashes(q, [96, 112], "base", 104); f = q.buf("base", "fx"); q.put(f, riser(q.at(8), 6000), 88, .38); q.put(f, impact(3.6), 96, .6); q.put(f, impact(4.5, 28), 128, .4); q.play("trem", 56, 76, 8, 50); q.swell("trem", 56, 64, 20, 100)
    finish(q, -16.5, hits=hits, depth=.35, mix=dict(drums=.8, sub=.7, arp=1.2, pad=1.4))

if __name__ == "__main__": [globals()[n]() for n in (sys.argv[1:] or ["menu", "lobby", "intro", "a", "b", "lift", "final", "victory", "defeat"])]
