"""The score. The race track is four layers of the same length, so the game can fade them in and out in time."""
import sound as S; from sound import *
hz = lambda n: 440 * 2 ** ((n - 69) / 12)
def race():
    bpm = 122; b = 60 / bpm; bars = 32; L = bars * 4 * b; n = int(round(L * SR)); step = b / 4
    chords = [(38, (50, 57, 60, 65)), (38, (50, 57, 60, 64)), (34, (46, 53, 57, 62)), (34, (46, 53, 58, 65)), (31, (43, 50, 58, 62)), (31, (43, 50, 57, 62)), (33, (45, 52, 57, 62)), (33, (45, 52, 55, 61))]
    bar = lambda k: chords[k // 2 % 8] if k < 16 else chords[k // 2 % 8]
    kicks = [k * 4 * b + x * b for k in range(bars) for x in ((0, 1, 2, 3) if k % 8 != 7 else (0, 1, 2, 2.75, 3.5))]; duck = np.ones(n); d = 1 - .72 * np.exp(-T(b) * 9)
    for a in kicks: i = int(a * SR); m = min(len(d), n - i); duck[i:i + m] = np.minimum(duck[i:i + m], d[:m])
    # 1: low end. Kick, a sub that breathes with it, and a sequenced bass whose filter opens over eight bars
    base = np.zeros((n, 2)); kd = np.zeros(int(.42 * SR)); t = T(.42); kd = sat(np.sin(2 * np.pi * np.cumsum(47 + 190 * np.exp(-t * 38)) / SR) * np.exp(-t * 7.5), 2.2) + hp(noise(len(t)), 2500) * np.exp(-t * 320) * .25
    for a in kicks: putw(base, kd, a, .92)
    seq = [0, None, 0, 12, None, 0, 0, None, 0, None, 0, 10, None, 0, 7, 12]; bs = np.zeros((n, 2)); sb = np.zeros((n, 2))
    for k in range(bars):
        r = bar(k)[0]
        for i, s in enumerate(seq):
            if s is None: continue
            a = (k * 16 + i) * step; m = int(step * 1.25 * SR); t = np.arange(m) / SR; op = .5 - .5 * np.cos(2 * np.pi * (k % 16) / 16); x = saw(hz(r + s), m) + .7 * saw(hz(r + s) * 1.004, m) + .5 * np.sign(np.sin(2 * np.pi * hz(r + s) / 2 * t)); acc = 1.35 if i % 4 == 2 or s in (12, 10) else 1; x = sweep_lp(x, (180 + (700 + 2300 * op) * acc * np.exp(-t * 15)), 2.6, 64) * adsr(m, .002, .09, .45, .03); putw(bs, x, a, .30 * acc)
        m = int(4 * b * SR); t = np.arange(m) / SR; putw(sb, np.sin(2 * np.pi * hz(r) * t) * np.minimum(1, np.minimum(t / .02, (4 * b - t) / .02)), k * 4 * b, .42)
    base += sat(bs * 1.3, 1.5) * duck[:, None] * .8 + sb * duck[:, None]
    # 2: drums. Hats, a cracking snare, low toms, struck metal
    dr = np.zeros((n, 2)); hh = lambda dcy: hp(sum(np.sign(np.sin(2 * np.pi * f * T(.3) + i)) for i, f in enumerate((3170, 4210, 5330, 6470, 7920, 9130))) * .16 + noise(int(.3 * SR)) * .5, 7000) * np.exp(-T(.3) * dcy); hc, ho = hh(62), hh(15)
    t = T(.5); sn = np.zeros((int(.5 * SR), 2)); put(sn, bp(noise(len(t), .1), 900, 8500) * np.exp(-t * 17), 0, .5); put(sn, sat(np.sin(2 * np.pi * np.cumsum(172 + 120 * np.exp(-t * 60)) / SR) * np.exp(-t * 21), 2), 0, .7); put(sn, clang(.4, 410) * np.exp(-T(.4) * 9), 0, .16); sn = wet(sn, ROOM, .5)
    tom = lambda f: sat(np.sin(2 * np.pi * np.cumsum(f * (1 + .9 * np.exp(-T(.6) * 24))) / SR) * np.exp(-T(.6) * 7), 2) + lp(noise(int(.6 * SR), .8), 900) * np.exp(-T(.6) * 24) * .3
    for k in range(bars):
        for i in range(16):
            a = (k * 16 + i) * step
            if i % 4 == 2: putw(dr, st(ho, .15), a, .22)
            putw(dr, st(hc, -.25 if i % 2 else .3), a + R.uniform(0, .003), (.20 if i % 2 == 0 else .11) * R.uniform(.8, 1.1))
            if i in (4, 12): putw(dr, sn, a, .62)
        for i, f, g in ((3, 92, .5), (6, 74, .55), (11, 92, .4), (14, 62, .6)):
            if k % 2 == 1: putw(dr, st(tom(f), (f - 78) / 40), (k * 16 + i) * step, g)
        if k % 4 == 3: [putw(dr, st(tom(f), p), (k * 16 + i) * step, .6) for i, f, p in ((12, 110, -.5), (13, 98, -.2), (14, 84, .2), (15, 70, .5))]
        if k % 4 == 0: putw(dr, wet(st(clang(1.8, 156), .4), HALL, .5), k * 4 * b, .16)
        if k % 8 == 0: c = hp(noise(int(2.4 * SR), 0), 3800) * np.exp(-T(2.4) * 2.0); putw(dr, wet(np.stack([c, np.roll(c, 700)], 1), HALL, .25), k * 4 * b, .13)
    dr = sat(dr * 1.15, 1.25)
    # 3: motion. A glassy arpeggio with a dotted echo and a slow counter-line
    ar = np.zeros((n, 2)); pat = [0, 2, 1, 3, 2, 0, 3, 1, 2, 3, 0, 2, 1, 3, 2, 3]
    for k in range(bars):
        c = bar(k)[1]
        for i in range(16):
            f = hz(c[pat[i]] + 12 + (12 if (i + k) % 7 == 3 else 0)); m = int(.34 * SR); t = np.arange(m) / SR; op = .35 + .65 * (.5 - .5 * np.cos(2 * np.pi * (k + 4) / 16)); x = np.sin(2 * np.pi * f * t + 2.2 * op * np.exp(-t * 13) * np.sin(2 * np.pi * f * 2.0 * t)) + .35 * np.sin(2 * np.pi * f * 3.0 * t) * np.exp(-t * 26); x *= np.exp(-t * 10) * np.minimum(t / .002, 1); putw(ar, st(x, .45 * np.sin(i * 2.4)), (k * 16 + i) * step, .20 * (1.2 if i % 4 == 0 else .85))
    e = np.zeros_like(ar)
    for q, g, sw in ((3, .42, 1), (6, .24, 0), (9, .13, 1)): z = np.roll(ar, int(q * step * SR), 0); e += lp(z[:, ::-1] if sw else z, 3600) * g
    ld = np.zeros((n, 2)); line = [(16, 74, 6), (18, 72, 2), (20, 69, 4), (21, 70, 4), (22, 65, 8), (24, 67, 6), (25.5, 69, 2), (26, 70, 8), (28, 69, 4), (29, 72, 4), (30, 73, 8)]
    for bb, nn, ln in line: m = int(ln * b * SR); t = np.arange(m) / SR; vib = 1 + .004 * np.sin(2 * np.pi * 5.1 * t) * np.minimum(t / .8, 1); x = sweep_lp(sup(hz(nn) * vib, m, 5, .007) + .5 * sup(hz(nn - 12) * vib, m, 5, .007), 700 + 2400 * np.minimum(t / .5, 1), 1.1) * adsr(m, .07, .6, .75, .35)[:, None]; putw(ld, x, bb * 4 * b, .16)
    ar = loopwet(ar + e, HALL, .22) + loopwet(ld, HALL, .4); ar *= (.45 + .55 * duck)[:, None]
    # 4: weight. Wide strings and a low brass swell for the end of a match
    pd = np.zeros((n, 2))
    for k in range(0, bars, 2):
        r, c = bar(k); m = int(8 * b * SR * 1.06); t = np.arange(m) / SR; x = sum(sup(np.full(m, hz(q)), m, 7, .009) for q in c) + sup(np.full(m, hz(c[1] + 12)), m, 7, .012) * .6; x = sweep_lp(x, 420 + 1500 * np.sin(np.pi * np.minimum(t / (8 * b), 1)) ** 1.5, .8) * adsr(m, .7, .5, .9, .8)[:, None]; putw(pd, x, k * 4 * b, .13)
        br = sat(sweep_lp(sup(np.full(m, hz(r)), m, 7, .008) + sup(np.full(m, hz(r + 12)), m, 5, .006) * .8, 160 + 1500 * np.minimum(t / (6 * b), 1) ** 2.4 * (t < 8 * b), 1.2) * adsr(m, 1.4, .5, 1, .35)[:, None] * .5, 1.8); putw(pd, br, k * 4 * b, .20)
    pd = loopwet(pd, HUGE, .35) * (.35 + .65 * duck)[:, None]
    for nm, x, r in (("race_low", base, .15), ("race_drums", dr, .085), ("race_motion", ar, .075), ("race_weight", pd, .085)): saveloop(nm, loud(x, r, .92), "128k")
    m = norm(sat(sum(loud(x, r, .92) for x, r in ((base, .15), (dr, .085), (ar, .075), (pd, .085))), 1.2)); wavfile.write(TMP + "race_mix.wav", SR, m.astype(np.float32)); print("beats", bpm, "loop", L)
def menu():
    bpm = 66; b = 60 / bpm; bars = 16; L = bars * 4 * b; n = int(round(L * SR)); o = np.zeros((n, 2)); ch = [(38, (50, 57, 62, 64, 69)), (34, (50, 53, 58, 62, 69)), (43, (50, 55, 58, 62, 65)), (33, (52, 57, 61, 64, 67))]
    for k in range(0, bars, 2):
        r, c = ch[k // 2 % 4]; m = int(8 * b * SR * 1.15); t = np.arange(m) / SR; x = sum(sup(np.full(m, hz(q)), m, 7, .006) for q in c[:4]) ; x = sweep_lp(x, 260 + 900 * np.sin(np.pi * np.minimum(t / (8 * b), 1)) ** 2 * (1 + .3 * (k % 4 == 2)), .8) * adsr(m, 2.2, 1, .9, 2.4)[:, None]; putw(o, x, k * 4 * b, .16); s = (np.sin(2 * np.pi * hz(r) * t) + .3 * np.sin(2 * np.pi * hz(r + 12) * t)) * adsr(m, 1.2, 1, .9, 1.6); putw(o, s, k * 4 * b, .26)
    p = np.zeros((n, 2)); mel = [(0, 81), (1.5, 76), (3, 74), (5, 69), (8, 77), (9.5, 74), (11, 81), (13, 72), (16, 74), (17.5, 70), (19, 79), (21, 77), (24, 76), (25.5, 73), (27, 69), (29.5, 76)]
    for rep in (0, 1):
        for a, q in mel:
            if rep and R.random() < .25: continue
            f = hz(q - (12 if rep and R.random() < .3 else 0)); x = modal(np.array([1, 2.0, 3.0, 4.1, 5.4]) * f, [2.6, 1.7, 1.0, .5, .25], [1, .42, .2, .1, .06], 3.2) * np.minimum(T(3.2) / .004, 1); putw(p, st(x, R.uniform(-.5, .5)), (a + rep * 32) * b, .16)
    e = np.roll(p, int(1.5 * b * SR), 0)[:, ::-1] * .45 + np.roll(p, int(3 * b * SR), 0) * .25; o += loopwet(p + lp(e, 3000), HUGE, .8)
    u = np.zeros((n, 2))
    for k in range(bars * 2): putw(u, boom(1.6, 70, 36, 3.4, 1.4), k * 2 * b, .34 if k % 2 == 0 else .13)
    for k in range(bars * 8): f = hz(ch[k // 16 % 4][0] + 24); m = int(.3 * SR); t = T(.3); putw(u, st(sweep_lp(saw(f, m) * np.exp(-t * 13), 260 + 520 * (.5 - .5 * np.cos(2 * np.pi * k / 64)), 2), .5 * (-1) ** k), k * b / 2, .07)
    o += loopwet(u, HALL, .3); saveloop("menu", loud(sat(o, 1.1), .12, .9), "144k" if False else "128k"); print("menu loop", L)
if __name__ == "__main__": race(); menu()
