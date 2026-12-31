"""All of the game's audio, synthesized offline. Nothing is sampled, so nothing needs a license."""
import numpy as np, subprocess, os, sys
from scipy.signal import butter, sosfilt, sosfiltfilt, fftconvolve, lfilter
from scipy.io import wavfile
SR = 44100; OUT = "/home/claude/glasswake/public/audio/"; TMP = "/home/claude/work/b/wav/"; os.makedirs(OUT, exist_ok=True); os.makedirs(TMP, exist_ok=True)
R = np.random.default_rng(11); T = lambda d: np.arange(int(d * SR)) / SR
def bp(x, lo, hi, o=2): return sosfilt(butter(o, [lo, hi], "bandpass", fs=SR, output="sos"), x, axis=0)
def lp(x, f, o=2): return sosfilt(butter(o, min(f, 20000), "lowpass", fs=SR, output="sos"), x, axis=0)
def hp(x, f, o=2): return sosfilt(butter(o, f, "highpass", fs=SR, output="sos"), x, axis=0)
def res(x, f, q, g):  # resonant peak
    w = 2 * np.pi * f / SR; a = np.sin(w) / (2 * q); A = 10 ** (g / 40); b = [1 + a * A, -2 * np.cos(w), 1 - a * A]; c = [1 + a / A, -2 * np.cos(w), 1 - a / A]; return lfilter(np.array(b) / c[0], np.array(c) / c[0], x, axis=0)
def sweep_lp(x, f, q=.8, block=128):  # low-pass whose cutoff moves
    y = np.empty_like(x); z = np.zeros((2,) + x.shape[1:]); f = np.broadcast_to(f, len(x))
    for i in range(0, len(x), block):
        w = 2 * np.pi * min(f[i], 18000) / SR; a = np.sin(w) / (2 * q); c = np.cos(w); b0 = (1 - c) / 2; a0 = 1 + a; y[i:i + block], z = lfilter(np.array([b0, 2 * b0, b0]) / a0, np.array([1, -2 * c / a0, (1 - a) / a0]), x[i:i + block], axis=0, zi=z)
    return y
def saw(f, n, ph=None):  # band-limited
    f = np.broadcast_to(f, n).astype(float); dt = f / SR; p = (np.cumsum(dt) + (R.random() if ph is None else ph)) % 1; s = 2 * p - 1; a = p < dt; t = p[a] / dt[a]; s[a] -= t + t - t * t - 1; b = p > 1 - dt; t = (p[b] - 1) / dt[b]; s[b] -= t * t + t + t + 1; return s
def sup(f, n, voices=7, spread=.012): return np.stack([sum(saw(f * (1 + spread * (v / (voices - 1) - .5) * 2 + R.normal(0, .0006)), n) * (.55 if v % 2 == c else 1) for v in range(voices)) for c in (0, 1)], 1) / voices ** .75
def noise(n, color=0): x = np.fft.rfft(R.standard_normal(n)); k = np.fft.rfftfreq(n, 1 / SR); k[0] = 1; x *= np.maximum(k, 18) ** (-color / 2); y = np.fft.irfft(x, n); return y / y.std()
def adsr(n, a, d, s, r): e = np.ones(n) * s; A, D, Q = int(a * SR), int(d * SR), int(r * SR); A = min(A, n); e[:A] = np.linspace(0, 1, A) ** 1.5; m = min(D, n - A); e[A:A + m] = s + (1 - s) * np.exp(-np.linspace(0, 5, m)) if m > 0 else 0; Q = min(Q, n); e[-Q:] *= np.linspace(1, 0, Q) ** 1.6; return e
def st(x, pan=0): return x if x.ndim == 2 else np.stack([x * np.cos((pan + 1) * np.pi / 4), x * np.sin((pan + 1) * np.pi / 4)], 1) * 1.2
def ir(sec, bright=5200, pre=.018, size=1.0):
    n = int(sec * SR * 1.15); t = np.arange(n) / SR; o = np.zeros((n, 2))
    for lo, hi, k in ((40, 220, 1.15), (220, 900, 1.0), (900, 2800, .72), (2800, 9000, .42)): o += np.stack([bp(R.standard_normal(n), lo, hi) for _ in (0, 1)], 1) * np.exp(-6.9 * t / (sec * k))[:, None] * (1 if hi < bright else .5)
    o *= np.minimum(1, t / (.03 * size))[:, None]
    for _ in range(14): i = int(R.uniform(.007, .085) * size * SR); o[i] += R.normal(0, 2.5, 2)
    return np.vstack([np.zeros((int(pre * SR), 2)), o]) / np.sqrt((o ** 2).sum(0).mean())
HALL, ROOM, HUGE = ir(3.6, size=1.3), ir(1.1, 9000, .006, .6), ir(6.5, 4000, .035, 2)
def wet(x, i, amt, tail=True): x = st(x); w = np.stack([fftconvolve(x[:, c], i[:, c]) for c in (0, 1)], 1); y = np.zeros_like(w); y[:len(x)] = x; y = y + w * amt; return y if tail else y[:len(x)]
def loopwet(x, i, amt):  # reverb whose tail folds back to the start, so loops stay seamless
    y = wet(x, i, amt); n = len(x); o = y[:n].copy(); k = n
    while k < len(y): s = y[k:k + n]; o[:len(s)] += s; k += n
    return o
def sat(x, g=1.5): return np.tanh(x * g) / np.tanh(g)
def norm(x, peak=.89): return x * (peak / np.abs(x).max())
def loud(x, rms=.12, peak=.9): x = x * (rms / np.sqrt((x ** 2).mean())); m = np.abs(x).max(); return x if m <= peak else sat(x / m * 1.4, 1.3) * peak
def save(name, x, br="128k"): x = st(x).astype(np.float32); wavfile.write(TMP + name + ".wav", SR, x); subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", TMP + name + ".wav", "-c:a", "libmp3lame", "-b:a", br, OUT + name + ".mp3"], check=True); print(name, round(len(x) / SR, 2), "s", flush=True)
def saveloop(name, x, br="128k"): p = int(.12 * SR); save(name, np.vstack([x[-p:], x, x[:p]]), br)  # the game loops a window inside this
def put(dst, x, at, g=1.0): i = int(at * SR); x = st(x) * g; n = min(len(x), len(dst) - i); dst[i:i + n] += x[:n] if n > 0 else 0
def putw(dst, x, at, g=1.0):
    x = st(x) * g; i = int(at * SR) % len(dst); k = 0
    while k < len(x): n = min(len(x) - k, len(dst) - i); dst[i:i + n] += x[k:k + n]; k += n; i = 0
# ---------- the machine ----------
def engine(name, f0, dur=3.0, uneven=(1, .74, .92, .66), bright=.5, growl=1.0):
    """A pulse train with uneven firing, pushed through the resonances of a metal body."""
    n = int(dur * SR); cyc = round(f0 * dur / 4) * 4; ph = np.arange(n) / n * cyc; jit = np.zeros(n)
    for k in (3, 5, 11, 17): jit += np.sin(2 * np.pi * k * np.arange(n) / n + R.uniform(0, 6)) * .035
    p = ph + jit; idx = np.floor(p).astype(int) % 4; fr = p % 1; g = np.array(uneven)[idx]; x = g * np.exp(-fr * 7) * np.sin(2 * np.pi * fr * 2.6) + g * .5 * np.exp(-fr * 22) * np.sin(2 * np.pi * fr * 9.0)
    L = np.tile(x, 3); o = []
    for c in (0, 1):
        y = res(res(res(L, 92 + c * 5, 1.6, 9), 235 - c * 9, 2.4, 8), 610 + c * 22, 3, 7); y = res(y, 1720 - c * 60, 4, 6 * bright * 2); y = sat(y / np.abs(y).max() * 2.4 * growl, 1.6); y = lp(y, 900 + 5200 * bright); o.append(y[n:2 * n])
    air = np.tile(noise(n, .6), 3); air = bp(air, 500, 3800) * (1 + np.tile(g * np.exp(-fr * 5), 3) * 1.4); a = air[n:2 * n]; x = np.stack(o, 1) + np.stack([a, np.roll(a, 911)], 1) * .07 * (1 + bright); saveloop(name, loud(x, .16), "112k")
def whine():  # the turbine: a stack of slightly sour partials with a slow beat
    d = 3.0; n = int(d * SR); t = np.arange(n) / SR; q = lambda f: round(f * d) / d; x = np.zeros((n, 2))
    for f, a in ((440, 1), (443, .8), (882, .5), (1321, .42), (1327, .35), (1985, .22), (2650, .16), (3970, .07)):
        for c in (0, 1): x[:, c] += a * np.sin(2 * np.pi * q(f * (1 + .001 * c)) * t + R.uniform(0, 6) + .5 * np.sin(2 * np.pi * q(5.3) * t + c)) * (1 + .18 * np.sin(2 * np.pi * q(2.7 + c) * t))
    b = np.tile(noise(n, .3), 3); b = bp(b, 900, 5200)[n:2 * n]; x += np.stack([b, np.roll(b, 4001)], 1) * .16; saveloop("turbine", loud(x, .13), "112k")
def roar():
    d = 3.2; n = int(d * SR); t = np.arange(n) / SR; q = lambda f: round(f * d) / d; a = np.tile(noise(n, 1.0), 3); b = np.tile(noise(n, .2), 3); fl = 1 + .35 * np.sin(2 * np.pi * q(27) * t) + .2 * np.sin(2 * np.pi * q(41) * t + 1)
    low = sat(res(lp(a, 700), 130, 1.5, 10)[n:2 * n] * fl * .5, 2.2); hi = res(bp(b, 900, 7000), 2100, 2, 6)[n:2 * n] * fl; sub = np.sin(2 * np.pi * q(58) * t) + .6 * np.sin(2 * np.pi * q(87) * t); x = np.stack([low + hi * .10 + sub * .25, np.roll(low, 1777) + np.roll(hi, 3331) * .10 + sub * .25], 1); saveloop("roar", loud(x, .18), "112k")
def wind(): d = 5.0; n = int(d * SR); x = np.stack([np.tile(noise(n, .8), 3) for _ in (0, 1)], 1); y = bp(x, 180, 5200)[n:2 * n]; t = np.arange(n) / n; y *= (1 + .25 * np.sin(2 * np.pi * 3 * t) + .15 * np.sin(2 * np.pi * 7 * t + 2))[:, None]; saveloop("wind", loud(y, .12), "96k")
def sing():  # a wet finger on a glass rim, many at once: the sound of riding close to a wall
    d = 4.0; n = int(d * SR); t = np.arange(n) / SR; q = lambda f: round(f * d) / d; x = np.zeros((n, 2))
    for f in (587.3, 590.1, 880.6, 1174.0, 1481, 1762, 2352, 3140):
        for c in (0, 1): am = .6 + .4 * np.sin(2 * np.pi * q(R.uniform(.5, 6)) * t + R.uniform(0, 6)); x[:, c] += np.sin(2 * np.pi * q(f + c * .6) * t + .3 * np.sin(2 * np.pi * q(6.2) * t)) * am * (587 / f) ** .9
    b = np.tile(noise(n, 0), 3); b = res(bp(b, 2000, 9000), 4200, 3, 8)[n:2 * n]; cr = (np.abs(np.tile(noise(n, 1), 1)) > 1.7) * 1.0; x += st(b * (.05 + .16 * lp(cr, 60))); x = loopwet(x, ROOM, .25); saveloop("sing", loud(x, .11), "112k")
# ---------- impacts ----------
def modal(freqs, decays, amps, d): t = T(d); return sum(a * np.sin(2 * np.pi * f * t + R.uniform(0, 6)) * np.exp(-t * 6.9 / k) for f, k, a in zip(freqs, decays, amps))
def shard(f, k): r = np.array([1, 2.32, 4.25, 6.63]) * f; r = r[r < 17000]; return modal(r, k * np.array([1, .6, .35, .2])[:len(r)], np.array([1, .6, .4, .3])[:len(r)], min(k * 1.2, 1.2)) * np.minimum(1, np.exp(-T(min(k * 1.2, 1.2)) * 2) + .0)
def glassfall(d, count, early=1.8, lo=1600, hi=9500, big=0.0):
    o = np.zeros((int(d * SR), 2))
    for _ in range(count): u = R.random() ** early; f = np.exp(R.uniform(np.log(lo), np.log(hi))); k = R.uniform(.04, .34) * (3000 / f) ** .35; put(o, st(shard(f, k), R.uniform(-.9, .9)), u * d * .78, R.uniform(.05, .5) * (1 - u * .7) * (1 if R.random() > .06 else 2))
    n = noise(len(o), 0); e = np.exp(-T(d) * 5.5) + .22 * np.exp(-T(d) * 1.7) * (.5 + .5 * np.abs(lp(noise(len(o), 0), 22)) / 1); o += np.stack([hp(n, 3000), hp(np.roll(n, 5000), 3400)], 1) * e[:, None] * .16; return o
def boom(d, f0, f1, k, drive=2.0): t = T(d); f = f1 + (f0 - f1) * np.exp(-t * 16); return sat(np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * k), drive)
def clang(d, base): t = T(d); r = np.array([1, 1.47, 1.98, 2.76, 3.41, 4.63, 5.88, 7.9]) * base; x = modal(r, np.array([1.4, 1.1, .9, .7, .6, .4, .3, .2]) * .8, np.array([1, .8, .9, .6, .5, .4, .3, .2]), d); return sat(x * .4 * (1 + 1.4 * np.exp(-t * 40)), 1.8)
def crash(i):
    d = 2.6; o = np.zeros((int(d * SR), 2)); put(o, hp(noise(int(.03 * SR), 0), 900) * np.exp(-T(.03) * 160), 0, .9); put(o, boom(1.6, 170 - i * 15, 31, 3.2, 3), .002, 1.15); n = noise(int(.8 * SR), .7); put(o, sat(lp(n, 1500) * np.exp(-T(.8) * 9), 1.6), .002, .55)
    put(o, st(clang(1.6, 132 * (1 + i * .13)), -.2), .004, .38); put(o, st(clang(1.2, 311 * (1 - i * .07)), .3), .035, .2); put(o, glassfall(2.4, 240, 1.7, 1300, 9500), .012, 1.0)
    for k in range(4): put(o, st(clang(.7, R.uniform(210, 620)), R.uniform(-.8, .8)), .35 + .28 * k + R.uniform(0, .15), .11 * (1 - k * .18))
    save(f"crash{i}", norm(sat(wet(o, HALL, .30)[:int(4.2 * SR)] * np.linspace(1, 0, int(4.2 * SR))[:, None] ** .6, 1.5), .95))
def pierce(i): d = 1.5; o = np.zeros((int(d * SR), 2)); put(o, hp(noise(int(.02 * SR), 0), 1500) * np.exp(-T(.02) * 220), 0, .8); put(o, boom(.6, 230, 52, 8, 2.4), 0, .7); put(o, glassfall(1.4, 110, 1.5, 2000, 10000), .004, .8); w = bp(noise(int(.5 * SR), .3), 600, 4500) * np.exp(-T(.5) * 8); put(o, w, 0, .3); save(f"pierce{i}", norm(sat(wet(o, ROOM, .22), 1.3)))
def turn(i):
    d = .5; t = T(d); o = np.zeros((int(d * SR), 2)); c = bp(noise(len(t), .1), 700 + i * 90, 2600) * np.exp(-((t - .045) / .04) ** 2); sq = sat(np.sin(2 * np.pi * np.cumsum(1050 + i * 120 - 1500 * t + 35 * noise(len(t), 1.2)) / SR), 3) * np.exp(-((t - .05) / .03) ** 2) * .12; sv = np.sin(2 * np.pi * np.cumsum(210 + 420 * np.exp(-t * 22)) / SR) * np.exp(-t * 17) * .35; put(o, c * .8 + lp(sq, 2600) + sv + boom(d, 120, 58, 22, 1.4) * .5, 0); save(f"turn{i}", norm(wet(o, ROOM, .16), .8), "96k")
def oneshots():
    d = 1.5; t = T(d); up = sweep_lp(sup(55 * 2 ** (np.minimum(t, .32) * 2.2), len(t)), 300 + 5200 * np.minimum(t / .28, 1) ** 2 * np.exp(-np.maximum(t - .3, 0) * 5), 1.6) * np.minimum(t / .25, 1)[:, None] ** 2 * np.exp(-np.maximum(t - .3, 0) * 4)[:, None]; o = np.zeros((len(t), 2)); put(o, up, 0, .7); put(o, boom(1.0, 150, 38, 5, 2.6), .2, .95); w = sat(lp(noise(int(1.1 * SR), .7), 2400) * np.exp(-T(1.1) * 4.2), 1.5); put(o, w, .2, .5); save("ignite", norm(wet(o, HALL, .18)[:int(2.4 * SR)]))
    d = .7; t = T(d); x = np.sin(2 * np.pi * np.cumsum(300 + 1500 * (t / d) ** 2) / SR) * .4 + bp(noise(len(t), 0), 2500, 8000) * .12; x *= np.minimum(t / .5, 1) ** 2 * np.minimum((d - t) / .04, 1); save("arm", norm(wet(x + modal([1760, 2640, 5280], [.4, .3, .2], [.3, .2, .1], d), ROOM, .3), .7), "96k")
    x = wet(modal([659.3, 1318.5, 1977.8, 3520], [.9, .6, .4, .2], [1, .5, .3, .12], 1.0) * .6, HALL, .35); save("ready", norm(x[:int(1.8 * SR)], .5), "96k")
    t = T(.22); save("empty", norm(sat(np.sin(2 * np.pi * 92 * t) * np.exp(-t * 22), 3) + bp(noise(len(t)), 300, 1800) * np.exp(-t * 60) * .12, .6), "96k")
    for nm, f, k in (("tick", 220, .55), ("go", 440, 1.0)):
        d = 1.6 if nm == "go" else .9; o = np.zeros((int(d * SR), 2)); put(o, boom(d, 130, 44 if nm == "go" else 60, 4 if nm == "go" else 9, 2.4), 0, .9); put(o, modal(np.array([1, 2, 3.01, 5.4]) * f, [.9 * k, .7 * k, .4, .2], [1, .55, .3, .12], d), 0, .35); put(o, hp(noise(int(.05 * SR)), 3500) * np.exp(-T(.05) * 90), 0, .3)
        if nm == "go": put(o, sweep_lp(sup(np.full(len(T(d)), 73.4), len(T(d))) + sup(np.full(len(T(d)), 110.), len(T(d))) * .8, 3800 * np.exp(-T(d) * 3) + 200, 1.2) * np.exp(-T(d) * 2.4)[:, None], 0, .6)
        save(nm, norm(wet(o, HALL, .32)[:int((d + 1.2) * SR)]))
    t = T(.12); save("tap", norm(wet(np.sin(2 * np.pi * np.cumsum(900 * np.exp(-t * 20) + 320) / SR) * np.exp(-t * 55) + hp(noise(len(t)), 5000) * np.exp(-t * 220) * .25, ROOM, .10), .42), "96k")
    t = T(.9); o = np.zeros((len(t), 2)); put(o, boom(.6, 120, 55, 9, 1.6), 0, .5); put(o, modal([293.7, 440, 587.3, 1174.7], [.8, .7, .6, .3], [.6, .6, .5, .2], .9), .01, .5); put(o, bp(noise(int(.3 * SR), .3), 800, 6000) * np.exp(-T(.3) * 14), 0, .15); save("pick", norm(wet(o, HALL, .28)[:int(1.8 * SR)], .7))
    def stab(notes, d, cut, g=1.0): t = T(d); x = sum(sup(np.full(len(t), 440 * 2 ** ((n - 69) / 12)), len(t)) for n in notes); return sweep_lp(x, cut * np.exp(-t * 1.1) + 240, .9) * adsr(len(t), .02, 1.2, .5, d * .5)[:, None] * g / len(notes) ** .5
    o = np.zeros((int(5.2 * SR), 2)); [put(o, stab(n, 3.6 if i == 2 else 1.1, 5200), a, .5) for i, (a, n) in enumerate(((0, (50, 57, 62, 65)), (.42, (53, 60, 65, 69)), (.84, (50, 57, 66, 69, 74))))]; [put(o, boom(1.4, 120, 40, 4, 2.2), a, .7) for a in (0, .42, .84)]; [put(o, st(shard(f, .8), p), .84 + i * .09, .12) for i, (f, p) in enumerate(((1174.7, -.5), (1480, .5), (1760, -.3), (2349, .4), (2960, 0)))]; save("win", norm(sat(wet(o, HALL, .35)[:int(6 * SR)], 1.4), .85))
    o = np.zeros((int(4 * SR), 2)); [put(o, stab(n, 1.8, 1500), a, .5) for a, n in ((0, (50, 57, 60)), (.7, (46, 53, 58)))]; put(o, boom(2.0, 90, 30, 2.4, 2), 0, .8); save("lose", norm(wet(o, HUGE, .35)[:int(5 * SR)] * np.minimum(1, np.linspace(6, 0, int(5 * SR)))[:, None], .75))
    o = np.zeros((int(2.4 * SR), 2)); [put(o, modal(np.array([1, 2, 3.0, 4.2]) * f, [1.1, .8, .5, .3], [1, .4, .25, .1], 1.4), i * .085, .4) for i, f in enumerate((440, 587.3, 740, 880, 1174.7))]; save("level", norm(wet(o, HALL, .4)[:int(3.2 * SR)], .7))
    t = T(1.6); x = np.stack([bp(noise(len(t), .6), 200, 2600) for _ in (0, 1)], 1) * (np.exp(-((t - .8) / .28) ** 2))[:, None]; save("pass", norm(x * .5 + st(np.sin(2 * np.pi * np.cumsum(150 - 60 * np.tanh((t - .8) * 6)) / SR) * np.exp(-((t - .8) / .3) ** 2)) * .4, .7), "96k")
# ---------- places ----------
def ambience(name, seed, root, bright):
    global R; R = np.random.default_rng(seed); d = 24.0; n = int(d * SR); t = np.arange(n) / SR; q = lambda f: round(f * d) / d; o = np.zeros((n, 2))
    for c in (0, 1): w = np.tile(noise(n, 1.3), 3); w = bp(w, 60, 900 * bright)[n:2 * n]; o[:, c] += w * (.55 + .3 * np.sin(2 * np.pi * t / d * 2 + c) + .15 * np.sin(2 * np.pi * t / d * 5 + 2 * c)) * .5
    for k, a in ((1, 1), (1.5, .5), (2, .35), (3.01, .15)): o += np.stack([np.sin(2 * np.pi * q(root * k) * t), np.sin(2 * np.pi * q(root * k + .08) * t + 1)], 1) * a * .14 * (.7 + .3 * np.sin(2 * np.pi * t / d * 3))[:, None]
    e = np.zeros((n, 2)); [putw(e, st(clang(2.6, R.uniform(60, 190)) * np.minimum(T(2.6) / .02, 1), R.uniform(-.9, .9)), R.uniform(0, d), R.uniform(.03, .11)) for _ in range(9)]; [putw(e, st(modal(np.array([1, 2.7, 5.1]) * R.uniform(500, 1500), [2.4, 1.2, .6], [1, .4, .2], 2.6) * np.minimum(T(2.6) / .3, 1), R.uniform(-.8, .8)), R.uniform(0, d), .018) for _ in range(7)]
    saveloop(name, loud(loopwet(o, HALL, .12) + loopwet(e, HUGE, 1.1), .075), "96k")
if __name__ == "__main__":
    engine("eng_low", 44, bright=.22, growl=1.2); engine("eng_mid", 72, bright=.5, uneven=(1, .82, .95, .78)); engine("eng_high", 118, bright=.85, uneven=(1, .9, .96, .88), growl=.9); whine(); roar(); wind(); sing()
    [crash(i) for i in range(3)]; [pierce(i) for i in range(2)]; [turn(i) for i in range(3)]; oneshots(); ambience("amb_saltmirror", 5, 55, 1.0); ambience("amb_colonnade", 6, 41.2, .7); ambience("amb_undertow", 7, 49, 1.5)
