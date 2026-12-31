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
def core():  # the heart of the machine: a deep electric drive under the combustion, all rotor beat and low harmonics
    d = 4.0; n = int(d * SR); t = np.arange(n) / SR; q = lambda f: round(f * d) / d; o = []
    for c in (0, 1):
        ph = 2 * np.pi * q(55 + .25 * c) * t; rot = np.sin(2 * np.pi * q(27.5) * t + c * .7); x = sum(np.sin(k * ph + 1.7 * rot * (.3 + .15 * k)) * a for k, a in ((1, 1), (2, .8), (3, .62), (4, .3), (5, .34), (7, .22), (9, .13), (12, .08))); x *= 1 + .32 * rot + .16 * np.sin(2 * np.pi * q(6.5) * t + c); o.append(res(res(np.tile(sat(x * .5, 2.2), 3), 190, 1.6, 7), 780 + 40 * c, 3.5, 7)[n:2 * n])
    saveloop("core", loud(lp(np.stack(o, 1), 3400), .17), "112k")
def surge():  # torque: only there while the bike is gathering speed
    d = 3.0; n = int(d * SR); t = np.arange(n) / SR; q = lambda f: round(f * d) / d; o = []
    for c in (0, 1): x = sum(np.sin(2 * np.pi * q(f + .33 * c) * t + 2.2 * np.sin(2 * np.pi * q(f * 1.5) * t)) * a for f, a in ((110, 1), (165, .7), (220.7, .6), (331, .3))); b = np.tile(noise(n, .4), 3); b = bp(b, 700, 4200)[n:2 * n]; o.append(np.roll(sat(x * .5 + b * .14, 1.8), c * 700) * (1 + .3 * np.sin(2 * np.pi * q(18) * t)))
    saveloop("surge", loud(np.stack(o, 1), .13), "112k")
def lean():  # leaning into a corner: tire on stone and the field around the wheels bending
    d = 3.0; n = int(d * SR); t = np.arange(n) / SR; q = lambda f: round(f * d) / d; b = np.tile(noise(n, .5), 3); g = 1 + .5 * np.sin(2 * np.pi * q(23) * t) + .3 * np.sin(2 * np.pi * q(37) * t); r = res(bp(b, 300, 3600), 940, 2.4, 9)[n:2 * n] * g; x = np.stack([r, np.roll(r, 1500)], 1)
    for c in (0, 1): x[:, c] += .55 * np.sin(2 * np.pi * q(164.8 + .5 * c) * t + 1.4 * np.sin(2 * np.pi * q(82.4) * t)) + .3 * np.sin(2 * np.pi * q(247.2) * t + 2 * np.sin(2 * np.pi * q(5) * t))
    saveloop("lean", loud(x, .12), "112k")
def hum():  # a standing wall of light, heard from close by
    d = 5.0; n = int(d * SR); t = np.arange(n) / SR; q = lambda f: round(f * d) / d; x = np.zeros((n, 2))
    for f, a in ((82.4, 1), (123.6, .7), (164.8, .6), (247.2, .35), (329.6, .28), (494, .2), (988, .08), (1483, .05)):
        for c in (0, 1): x[:, c] += a * np.sin(2 * np.pi * q(f * (1 + .0018 * c)) * t + R.uniform(0, 6)) * (1 + .4 * np.sin(2 * np.pi * q(R.uniform(.4, 3)) * t + c))
    cr = lp((np.abs(noise(n, 0)) > 3.1) * 1.0, 5200) * 9; x += np.stack([hp(cr, 1200), np.roll(hp(cr, 1200), 777)], 1) * .5; saveloop("hum", loud(sat(x * .4, 1.8), .11), "112k")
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
    for nm, f, k in (("tick", 329.63, .55), ("go", 659.26, 1.0)):
        d = 1.6 if nm == "go" else .9; o = np.zeros((int(d * SR), 2)); put(o, boom(d, 130, 44 if nm == "go" else 60, 4 if nm == "go" else 9, 2.4), 0, .9); put(o, modal(np.array([1, 2, 3.01, 5.4]) * f, [.9 * k, .7 * k, .4, .2], [1, .55, .3, .12], d), 0, .35); put(o, hp(noise(int(.05 * SR)), 3500) * np.exp(-T(.05) * 90), 0, .3)
        if nm == "go": put(o, sweep_lp(sup(np.full(len(T(d)), 82.4), len(T(d))) + sup(np.full(len(T(d)), 123.6), len(T(d))) * .8, 3800 * np.exp(-T(d) * 3) + 200, 1.2) * np.exp(-T(d) * 2.4)[:, None], 0, .6)
        save(nm, norm(wet(o, HALL, .32)[:int((d + 1.2) * SR)]))
    t = T(.12); save("tap", norm(wet(np.sin(2 * np.pi * np.cumsum(900 * np.exp(-t * 20) + 320) / SR) * np.exp(-t * 55) + hp(noise(len(t)), 5000) * np.exp(-t * 220) * .25, ROOM, .10), .42), "96k")
    t = T(.05); save("over", norm(wet((np.sin(2 * np.pi * 1318 * t) + .4 * np.sin(2 * np.pi * 2637 * t)) * np.exp(-t * 130), ROOM, .08), .16), "96k")
    for nm, a, z in (("open", 220, 900), ("close", 800, 200)): d = .42; t = T(d); u = t / d; w = np.stack([sweep_lp(noise(len(t), .4), a * (z / a) ** u * 2.2, 2.6) for _ in (0, 1)], 1) * (np.sin(np.pi * np.minimum(u * 1.15, 1)) ** 1.6)[:, None] * .35; tn = np.sin(2 * np.pi * np.cumsum(np.where(u < .5, 329.6, 493.9) if nm == "open" else np.where(u < .5, 493.9, 329.6)) / SR) * np.exp(-((t % .21) * 16)) * .12 * (1 - u); save(nm, norm(wet(w + st(tn), ROOM, .22), .34), "96k")
    t = T(1.4); o = np.zeros((len(t), 2)); put(o, boom(1.3, 210, 41, 3.6, 2.4), 0, .8); put(o, modal([659.3, 987.8, 1318.5, 1975.5], [.9, .7, .5, .3], [.7, .5, .4, .2], 1.2), .01, .32); put(o, hp(noise(int(.09 * SR)), 2500) * np.exp(-T(.09) * 60), 0, .3); save("kill", norm(wet(o, HALL, .3)[:int(2.4 * SR)], .8), "112k")  # someone met your glass
    t = T(.9); o = np.zeros((len(t), 2)); put(o, boom(.6, 120, 55, 9, 1.6), 0, .5); put(o, modal([329.6, 493.9, 659.3, 1318.5], [.8, .7, .6, .3], [.6, .6, .5, .2], .9), .01, .5); put(o, bp(noise(int(.3 * SR), .3), 800, 6000) * np.exp(-T(.3) * 14), 0, .15); save("pick", norm(wet(o, HALL, .28)[:int(1.8 * SR)], .7))
    o = np.zeros((int(2.4 * SR), 2)); [put(o, modal(np.array([1, 2, 3.0, 4.2]) * f, [1.1, .8, .5, .3], [1, .4, .25, .1], 1.4), i * .085, .4) for i, f in enumerate((493.9, 659.3, 830.6, 987.8, 1318.5))]; save("level", norm(wet(o, HALL, .4)[:int(3.2 * SR)], .7))
    t = T(1.6); x = np.stack([bp(noise(len(t), .6), 200, 2600) for _ in (0, 1)], 1) * (np.exp(-((t - .8) / .28) ** 2))[:, None]; save("pass", norm(x * .5 + st(np.sin(2 * np.pi * np.cumsum(150 - 60 * np.tanh((t - .8) * 6)) / SR) * np.exp(-((t - .8) / .3) ** 2)) * .4, .7), "96k")
def rewards():
    def stab(notes, d, cut, g=1.0): t = T(d); x = sum(sup(np.full(len(t), 440 * 2 ** ((n - 69) / 12)), len(t)) for n in notes); return sweep_lp(x, cut * np.exp(-t * 2.2) + 260, .9) * adsr(len(t), .006, .7, .35, d * .4)[:, None] * g / len(notes) ** .5
    ping = lambda n, k=.7: modal(np.array([1, 2, 3.01, 4.2]) * 440 * 2 ** ((n - 69) / 12), [k, k * .7, k * .4, k * .2], [1, .45, .25, .1], k * 1.4)
    t = T(.16); save("point", norm(wet(ping(88, .16)[:len(t)] * .7 + hp(noise(len(t)), 4000) * np.exp(-t * 160) * .1, ROOM, .12), .4), "96k")
    for i, (runs, chord, d) in enumerate((((76, 83), (52, 59, 64, 67), 1.0), ((76, 79, 83, 88), (52, 59, 64, 67, 71), 1.4), ((76, 79, 83, 88, 91, 95), (40, 52, 59, 64, 66, 71), 2.0))):
        o = np.zeros((int((d + .6) * SR), 2)); [put(o, st(ping(n, .5 + .1 * i), .5 * (-1) ** k), k * .065, .30) for k, n in enumerate(runs)]; at = len(runs) * .065; put(o, stab(chord, d, 3800 + 1600 * i), at, .55); put(o, boom(.6 + .5 * i, 150, 41, 7 - 2 * i, 2.2), at, .5 + .15 * i)
        if i: put(o, bp(noise(int(d * SR), .2), 2500, 11000) * np.exp(-T(d) * 5), at, .06 * i)
        save(f"award{i + 1}", norm(wet(o, HALL, .28)[:int((d + 1.3) * SR)] * np.minimum(1, np.linspace(8, 0, int((d + 1.3) * SR)))[:, None], .72 + .08 * i), "112k")
    d = 1.5; t = T(d); u = np.minimum(t / .75, 1); w = np.stack([sweep_lp(noise(len(t), .3), 300 + 6500 * u ** 2, 2.4) for _ in (0, 1)], 1) * (u ** 1.6 * np.where(t < .75, 1, np.exp(-(t - .75) * 14)))[:, None] * .4; o = np.zeros((len(t), 2)); put(o, w, 0); g = sum((R.random(len(t)) < .0016 * np.minimum(u * 3, 1) * (t < .75)) * 1.0 for _ in (0, 1)); put(o, fftconvolve(g, shard(3400, .09))[:len(t)], 0, .22); put(o, boom(.7, 170, 52, 7, 2), .74, .7); put(o, stab((52, 59, 64, 71), .7, 4200), .74, .42); save("reborn", norm(wet(o, HALL, .22)[:int(2.2 * SR)], .8), "112k")
    t = T(.35); save("unguard", norm(wet(np.sin(2 * np.pi * np.cumsum(988 - 900 * t) / SR) * np.exp(-t * 16) * .5 + hp(noise(len(t)), 3500) * np.exp(-t * 60) * .15, ROOM, .2), .4), "96k")
    o = np.zeros((int(2.4 * SR), 2)); put(o, boom(1.8, 110, 41, 2.6, 2.2), 0, .8); put(o, st(clang(2.0, 164.8), 0), 0, .22); put(o, stab((52, 59, 64, 66), 1.8, 3000), .02, .5); save("round", norm(wet(o, HUGE, .3)[:int(3.4 * SR)] * np.minimum(1, np.linspace(6, 0, int(3.4 * SR)))[:, None], .8), "112k")
def menus():
    """Between matches: the way in, riders arriving, a match coming together, invitations, achievements."""
    ping = lambda n, k=.8: modal(np.array([1, 2, 3.01, 4.2, 5.43]) * 440 * 2 ** ((n - 69) / 12), [k, k * .7, k * .4, k * .25, k * .15], [1, .4, .22, .1, .05], k * 1.5)
    def pad(notes, d, cut, a=.25): t = T(d); x = sum(sup(np.full(len(t), 440 * 2 ** ((n - 69) / 12)), len(t)) for n in notes); return sweep_lp(x, cut * np.minimum(1, t / a) * np.exp(-t * .9) + 220, .8) * adsr(len(t), a, .8, .5, d * .5)[:, None] / len(notes) ** .5
    d = 3.2; t = T(d); u = np.minimum(t / .55, 1); air = np.stack([sweep_lp(noise(len(t), .2), 200 + 8200 * u ** 2.2 * np.exp(-np.maximum(t - .55, 0) * 5), 1.6) for _ in (0, 1)], 1) * (np.where(t < .55, u ** 2, np.exp(-(t - .55) * 4.5)))[:, None]
    o = np.zeros((len(t), 2)); put(o, air, 0, .30); put(o, boom(2.0, 120, 36, 2.8, 2.4), .53, .95); put(o, pad((40, 47, 52, 59, 64, 66), 2.6, 3600, .05), .55, .55); [put(o, st(ping(n, .9), .5 * (-1) ** k), .62 + k * .07, .17) for k, n in enumerate((76, 83, 88, 90))]; save("enter", norm(wet(o, HUGE, .30)[:int(4.4 * SR)] * np.minimum(1, np.linspace(7, 0, int(4.4 * SR)))[:, None], .85), "128k")
    o = np.zeros((int(1.2 * SR), 2)); [put(o, st(ping(n, .35), p), at, .5) for n, at, p in ((76, 0, -.3), (83, .09, .3))]; put(o, hp(noise(int(.05 * SR)), 3000) * np.exp(-T(.05) * 90), 0, .08); save("join", norm(wet(o, HALL, .22), .5)[:int(1.5 * SR)], "96k")
    o = np.zeros((int(1.8 * SR), 2)); [put(o, st(ping(n, .45), .4 * (-1) ** k), k * .085, .34) for k, n in enumerate((64, 71, 76, 83))]; put(o, boom(1.0, 100, 41, 4, 1.6), .25, .6); put(o, pad((52, 59, 64), 1.4, 2600, .12), .2, .4); save("found", norm(wet(o, HALL, .3)[:int(2.6 * SR)] * np.minimum(1, np.linspace(6, 0, int(2.6 * SR)))[:, None], .7), "112k")
    o = np.zeros((int(1.6 * SR), 2)); [put(o, st(ping(n, .5), p), at, .5) for n, at, p in ((83, 0, -.4), (80, .13, .4), (88, .26, 0))]; save("invite", norm(wet(o, HALL, .3), .62)[:int(2.2 * SR)], "96k")
    for i, (run, chord, d) in enumerate((((71, 76, 80, 83), (52, 59, 64, 68), 1.6), ((64, 71, 76, 80, 83, 88), (40, 52, 59, 64, 68, 71), 2.2), ((64, 68, 71, 76, 80, 83, 88, 92, 95), (40, 47, 52, 59, 64, 68, 71, 76), 3.0))):  # the same light falling through colored glass: E major, where everything else is minor
        o = np.zeros((int((d + 1) * SR), 2)); [put(o, st(ping(n, .7 + .15 * i), .55 * np.sin(k * 1.9)), k * .075, .26) for k, n in enumerate(run)]; at = len(run) * .075; put(o, pad(chord, d, 4200 + 1500 * i, .09), at - .05, .6); put(o, boom(.8 + .5 * i, 130, 41, 4, 2), at, .3 + .2 * i); put(o, bp(noise(int(d * SR), .1), 5000, 14000) * np.exp(-T(d) * 3.2), at, .05 + .02 * i); n = int((d + 1.6) * SR); save(f"feat{i + 1}", norm(wet(o, HUGE if i > 1 else HALL, .32)[:n] * np.minimum(1, np.linspace(6, 0, n))[:, None], .74 + .06 * i), "112k")
# ---------- places ----------
def ambience(name, seed, root, bright):
    global R; R = np.random.default_rng(seed); d = 24.0; n = int(d * SR); t = np.arange(n) / SR; q = lambda f: round(f * d) / d; o = np.zeros((n, 2))
    for c in (0, 1): w = np.tile(noise(n, 1.3), 3); w = bp(w, 60, 900 * bright)[n:2 * n]; o[:, c] += w * (.55 + .3 * np.sin(2 * np.pi * t / d * 2 + c) + .15 * np.sin(2 * np.pi * t / d * 5 + 2 * c)) * .5
    for k, a in ((1, 1), (1.5, .5), (2, .35), (3.01, .15)): o += np.stack([np.sin(2 * np.pi * q(root * k) * t), np.sin(2 * np.pi * q(root * k + .08) * t + 1)], 1) * a * .14 * (.7 + .3 * np.sin(2 * np.pi * t / d * 3))[:, None]
    e = np.zeros((n, 2)); [putw(e, st(clang(2.6, R.uniform(60, 190)) * np.minimum(T(2.6) / .02, 1), R.uniform(-.9, .9)), R.uniform(0, d), R.uniform(.03, .11)) for _ in range(9)]; [putw(e, st(modal(np.array([1, 2.7, 5.1]) * R.uniform(500, 1500), [2.4, 1.2, .6], [1, .4, .2], 2.6) * np.minimum(T(2.6) / .3, 1), R.uniform(-.8, .8)), R.uniform(0, d), .018) for _ in range(7)]
    saveloop(name, loud(loopwet(o, HALL, .12) + loopwet(e, HUGE, 1.1), .075), "96k")
if __name__ == "__main__":
    engine("eng_low", 44, bright=.22, growl=1.2); engine("eng_mid", 72, bright=.5, uneven=(1, .82, .95, .78)); engine("eng_high", 118, bright=.85, uneven=(1, .9, .96, .88), growl=.9); whine(); roar(); wind(); sing(); core(); surge(); lean(); hum()
    [crash(i) for i in range(3)]; [pierce(i) for i in range(2)]; [turn(i) for i in range(3)]; oneshots(); rewards(); menus(); ambience("amb_saltmirror", 5, 55, 1.0); ambience("amb_colonnade", 6, 41.2, .7); ambience("amb_undertow", 7, 49, 1.5)
