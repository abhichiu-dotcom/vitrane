"""Assemblies shared by the bikes."""
from kit import *
def wing(a, b, c0, c1, th=.012, m="carbon"):  # root point, tip point, chords
    A, B = Vector(a), Vector(b); rw = []
    for t in (0, .5, 1):
        p = A.lerp(B, t); c = c0 + (c1 - c0) * t; k = th * (1 - .6 * t); rw.append([(p.x, p.y, p.z + c / 2), (p.x, p.y + k, p.z + c * .2), (p.x, p.y + k * .7, p.z - c * .2), (p.x, p.y, p.z - c / 2), (p.x, p.y - k * .6, p.z)])
    o = cage("wing", rw, {0: .8, 3: 1}, {2: .8}, None, (m,), 2, False, True); capends(o); return shade(o, 40)

def st(z, top, sx, sy, bx, by, lx, ly, crown=.45):
    return [(0, top, z), (sx * .5, top - (top - sy) * crown * .35, z), (sx, sy, z), ((sx + bx) / 2 * 1.02, (sy + by) / 2, z), (bx, by, z), (lx, ly, z)]
CR = {0: .7, 2: .7, 4: .7, 6: .7}
def beam(path, a, b, sizes, m="metal"): return sweep(path, [(x * a, y * b) for x, y in RECT], m, sizes, crease=CR)
def furnace(c, r, l, fins=7):
    x, y, z = c; o = [lathe([(0, l), (r * .6, l), (r * .91, l * .87), (r, l * .67), (r, -l * .67), (r * .91, -l * .87), (r * .6, -l), (0, -l)], c, "z", "glass", 40), lathe([(0, l * .8), (r * .43, l * .8), (r * .6, l * .6), (r * .6, -l * .6), (r * .43, -l * .8), (0, -l * .8)], c, "z", "core", 32)]
    for k in range(fins): o.append(lathe([(r * .99, .010), (r * 1.15, .008), (r * 1.15, -.008), (r * .99, -.010)], (x, y, z + l * .8 - k * l * 1.6 / (fins - 1)), "z", "bright" if k % 3 == 0 else "metal", 40))
    return o
def fins(c, r, n, axis="z", gap=.022, m="metal"):
    x, y, z = c; return [lathe([(.02, .004), (r - .003 * abs(k - n / 2), .003), (r - .003 * abs(k - n / 2), -.003), (.02, -.004)], (x + (k - n / 2) * gap if axis == "x" else x, y, z - k * gap if axis == "z" else z), axis, m, 24) for k in range(n)]
def cover(c, r, s, m="bright"):
    x, y, z = c; return [lathe([(0, s * .03), (r * .5, s * .03), (r * .92, s * .02), (r, 0), (r, -s * .05), (0, -s * .05)], c, "x", m, 28, .003)] + [bolt((x + s * .024, y + r * .75 * math.cos(a / 6 * TAU), z + r * .75 * math.sin(a / 6 * TAU)), "x", .006) for a in range(6)]
def guard(ax, rr, w, a0, a1, n=6, skirt=.09, m=("paint", "carbon"), x=0):
    """Mudguard wrapped around a wheel."""
    rows = []
    for k in range(n):
        u = k / (n - 1); a = math.radians(a0 + (a1 - a0) * u); q = w * (.86 + .22 * math.sin(u * math.pi)); c, s = math.cos(a), math.sin(a); e = lambda px, d: (px, ax[1] + (rr + d) * s, ax[2] + (rr + d) * c)
        rows.append([e(0, .022), e(q * .7, .010), e(q, -.03), e(q * 1.03, -.03 - skirt)])
    o = panels(cage("guard", rows, {2: .8, 3: 1}, {0: .5, n - 1: .5}, lambda i, j: 1 if j == 2 else 0, m), .003, .008)
    for q in o: move(q, x, 0, 0)
    return o
def bars(hand, root):
    out = []
    for s in (-1, 1):
        h = Vector((s * hand[0], hand[1], hand[2])); g = Vector((s * 1, -.06, -.35)).normalized(); a, b = h - g * .06, h + g * .065; out += [tube([(s * root[0], root[1], root[2]), tuple(a - g * .08 + Vector((0, .01, .02))), tuple(a)], .013, "metal"), tube([tuple(a), tuple(b)], .018, "rubber", 12), lathe([(0, .008), (.021, .008), (.021, -.008), (0, -.008)], tuple(b), "x", "bright", 16), tube([tuple(a + Vector((0, .01, .03))), tuple(h + Vector((0, .0, .062))), tuple(b + Vector((0, 0, .035)))], [.006, .006, .004], "bright")]
    return out
def pegs(an): return flat([[plate([(an[2] + .10, an[1] - .06), (an[2] - .01, an[1] - .10), (an[2] - .05, an[1] - .05), (an[2] + .04, an[1] - .02)], .012, s * (an[0] - .065), "metal", [(an[2] + .02, an[1] - .06, .01)], .003, .02), tube([(s * (an[0] - .07), an[1] - .076, an[2] + .03), (s * (an[0] + .05), an[1] - .078, an[2] + .03)], .013, "bright", 10)] for s in (-1, 1)])
