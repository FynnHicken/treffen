"""Regeln „Aale und Rolltreppen“ + Pflicht-Prüfung der Engine.

    python -I games/aale/tests/test_rules.py
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "packages" / "tabletop-server"))
sys.path.insert(0, str(ROOT / "games" / "aale" / "server"))
from tabletop_server.conformance import check_game  # noqa: E402
from tabletop_server.rooms import Room  # noqa: E402
from layout import EELS, ESCALATORS, LAYOUT, square_xz  # noqa: E402
from main import GAME  # noqa: E402

fails = []


def ok(cond, msg):
    print(("  OK   " if cond else "  FAIL ") + msg)
    if not cond:
        fails.append(msg)


def fresh(settings=None):
    r = Room("A", GAME)
    r.join("a", "A", False)
    r.join("b", "B", False)
    r.start("a")
    for k, v in (settings or {}).items():
        r.game["settings"][k] = v
    return r


def turn(r, member, seat, value):
    """Würfelt `value` für diesen Platz und zieht, wenn ein Zug möglich ist."""
    evs = r.rules.apply(r, seat, {"type": "roll", "values": [value]})
    if r.game["phase"] == "move":
        a = r.rules.actions(r, seat)[0]
        ok(r.grab(member, a["piece"]) != [], "Figur greifbar")
        evs += r.drop(member, a["piece"], a["to"])
    return evs


print("== Brett ==")
ok(sum(1 for f in LAYOUT["fields"] if f.startswith("f")) == 100, "100 Felder")
ok(square_xz(1)[1] > 0 and square_xz(100)[1] < 0, "Feld 1 vorn, Feld 100 hinten")
ok(square_xz(10)[0] == square_xz(11)[0], "Schlangenlinie: 10 und 11 übereinander")
ok(all(a < b for a, b in ESCALATORS.items()) and all(a > b for a, b in EELS.items()), "Rolltreppen hoch, Aale runter")
ok(not (set(ESCALATORS) | set(EELS)) & (set(ESCALATORS.values()) | set(EELS.values())), "kein Ende ist wieder ein Anfang")

print("== Ziehen ==")
r = fresh()
ok(r.status == "playing" and r.game["turn"] == 0, "Partie läuft, Rot beginnt")
ok(r.pieces["p0"]["field"] == "start", "Figuren am Startplatz")
turn(r, "a", 0, 4)
ok(r.pieces["p0"]["field"] == "f4" and r.game["turn"] == 1, "4 Felder, dann Blau")
evs = turn(r, "b", 1, 3)
ok(r.pieces["p1"]["field"] == f"f{ESCALATORS[3]}", f"Rolltreppe 3 → {ESCALATORS[3]}")
ok(any(e.get("event", e).get("type") == "NOTE" for e in evs), "… mit Hinweis")
r.game["pos"]["0"] = 14
r.pieces["p0"]["field"] = "f14"
turn(r, "a", 0, 3)
ok(r.pieces["p0"]["field"] == f"f{EELS[17]}" and r.game["pos"]["0"] == EELS[17], f"Aal 17 → {EELS[17]}")
ok(any(m["kind"] == "hint" for m in r.play_state()["marks"]), "Markierung zeigt, wo der Aal schnappte")

print("== Ziel ==")
r = fresh()
r.game["pos"]["0"] = 97
r.pieces["p0"]["field"] = "f97"
turn(r, "a", 0, 5)
ok(r.pieces["p0"]["field"] == "f97" and r.game["turn"] == 1, "zu viel gewürfelt: bleibt stehen")
r.game["turn"] = 0
r.game["phase"] = "roll"
turn(r, "a", 0, 3)
ok(r.status == "finished" and r.game["result"]["winners"] == [0], "genau 100 → gewonnen")

print("== Hausregeln ==")
r = fresh({"bounce": True, "six_again": True})
r.game["pos"]["0"] = 97
r.pieces["p0"]["field"] = "f97"
turn(r, "a", 0, 6)
ok(r.game["pos"]["0"] == 97 and r.game["turn"] == 0, "Zurückprallen: 97 + 6 → 100 → 97, bei 6 nochmal")

print("== Pflicht-Prüfung ==")
try:
    check_game(GAME, games=int(sys.argv[1]) if len(sys.argv) > 1 else 10)
except AssertionError as e:
    ok(False, f"Pflicht-Prüfung: {e}")

print()
if fails:
    print(f"❌ {len(fails)} Fehler")
    sys.exit(1)
print("✅ Alle Tests für Aale und Rolltreppen bestanden")
