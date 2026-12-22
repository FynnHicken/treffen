"""Tischform und Sitzordnung: alle gerade an einer Seite, genug Abstand, im Uhrzeigersinn.

    python -I packages/tabletop-server/tests/test_seating.py
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from tabletop_server import GameDef, Room, Variant, seating  # noqa: E402
from tabletop_server.seating import MIN_GAP  # noqa: E402

fails = []


def ok(cond, msg):
    print(("  OK   " if cond else "  FAIL ") + msg)
    if not cond:
        fails.append(msg)


def raises(fn):
    try:
        fn()
    except ValueError:
        return True
    return False


def check(s, name, clockwise=True):
    w, d = s.width / 2, s.depth / 2
    good = True
    for p in s.spots:
        a = math.radians(p["angle"])
        ox, oz = -math.sin(a), math.cos(a)
        half, along = (d, abs(p["x"])) if p["angle"] % 180 == 0 else (w, abs(p["z"]))
        good &= p["angle"] in (0, 90, 180, 270) and abs(p["x"] * ox + p["z"] * oz - half) < 1e-3
        good &= along + 1.8 <= (w if p["angle"] % 180 == 0 else d)          # Namensschild ragt nicht über die Ecke
    for i, p in enumerate(s.spots):
        good &= all(math.dist((p["x"], p["z"]), (q["x"], q["z"])) >= MIN_GAP - 1e-6 for q in s.spots[i + 1:])
    if clockwise and len(s) > 2:
        turn = [math.atan2(-p["x"], p["z"]) % (2 * math.pi) for p in s.spots]
        turn = [(t - turn[0]) % (2 * math.pi) for t in turn]
        good &= turn == sorted(turn)
    ok(good, f"{name}: gerade an der Kante, Abstand, Reihenfolge ({s.width:g} × {s.depth:g})")


print("== Sitzordnung ==")
for n in range(1, 13):
    check(seating(n), f"{n} Plätze")
check(seating(4, sides=(2, 0, 2, 0)), "Codenames 2 + 2")
check(seating(8, sides=(2, 2, 2, 2)), "je zwei an jeder Seite")
check(seating(4, table=(26, 12)), "langer Tisch")
check(seating(4, angles=[20, -20, 160, 200]), "Partner nebeneinander", clockwise=False)
s6 = seating(6)
ok(s6.width > s6.depth and [p["angle"] for p in s6.spots] == [0, 0, 180, 180, 180, 0], "zu sechst 3 gegen 3 am breiten Tisch")
ok(seating(6).spots[0]["x"] == 0, "Platz 0 vorn in der Mitte")
ok(raises(lambda: seating(8, table=(14, 14), sides=(4, 0, 4, 0))), "zu enge Seite wird abgelehnt")
ok(raises(lambda: seating(4, sides=(1, 0, 1, 0))), "falsche Zahl an Plätzen wird abgelehnt")
s = seating(4)
ok(s.at(0, 2, 1) == (1.0, 5.0) and s.at(1, 2, 1) == (-6.5, 1.0) and s.at(2, 2, 1) == (-1.0, -5.0), "Punkte aus Sicht des Platzes")

print("== Am Tisch ==")
g = GameDef("s", "S", ["#111", "#222", "#333", "#444"], sides=(2, 0, 2, 0))
info = Room("S", g).state()["game"]
ok(info["table"] == {"w": 18.0, "d": 14.0} and len(info["spots"]) == 4, "Tisch und Plätze stehen im Zustand")
ok(raises(lambda: Variant("x", "X", ["#111"], seating=seating(2))), "seating mit falscher Platzzahl wird abgelehnt")

print()
if fails:
    print(f"❌ {len(fails)} Fehler")
    sys.exit(1)
print("✅ Alle Sitzordnungs-Tests bestanden")
