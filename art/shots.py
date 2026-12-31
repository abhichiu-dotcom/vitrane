import sys, importlib; from kit import *; import rider
for n in sys.argv[1:]:
    m = importlib.import_module(n); reset(); b, w = m.build(); r = rider.rider(getattr(m, "POSE", rider.HERON)); print(n, len(b.data.polygons), len(r.data.polygons))
    studio(f"/home/claude/work/b/{n}_a.png", (3.0, 1.25, 1.0), (0, .7, -1.4), 48, (960, 540), 20); studio(f"/home/claude/work/b/{n}_b.png", (-2.0, 1.75, -4.6), (0, .72, -1.7), 45, (960, 540), 20)
