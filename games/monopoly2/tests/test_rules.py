"""Regeln des neuen Monopoly direkt am Raum (ohne Netzwerk).   python -I games/monopoly2/tests/test_rules.py"""
import os
import runpy
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
os.environ["TABLETOP_DB"] = ""
sys.path.insert(0, str(ROOT / "packages" / "tabletop-server"))
GAME = runpy.run_path(str(ROOT / "games/monopoly2/server/main.py"), run_name="test")["GAME"]
from tabletop_server.conformance import check_game  # noqa: E402
from tabletop_server.money import NOTES, greedy, split, total  # noqa: E402
from tabletop_server.rooms import Room  # noqa: E402

FAILS = []


def ok(c, msg):
    print(("  OK   " if c else "  FAIL ") + msg)
    if not c:
        FAILS.append(msg)


def table(n=2):
    r = Room("T", GAME)
    r.ROLL_LOCK_SEC = 0
    for i in range(n):
        r.join(f"p{i}", f"P{i}", False)
    r.start("p0")
    return r


def roll(r, seat, a, b):
    seq = iter((a, b))
    r._rng = type("R", (), {"randint": lambda s, x, y: next(seq), "getrandbits": lambda s, n: 1})()
    return r.roll(f"p{seat}")


def drop(r, seat, piece, to):
    r.grab(f"p{seat}", piece)
    ev = r.drop(f"p{seat}", piece, to)
    return bool(ev) and ev[-1]["event"]["type"] != "PIECE_RELEASED"


def act(r, seat, **a):
    return bool(r.act(f"p{seat}", a))


def go(r, seat, a, b):
    return bool(roll(r, seat, a, b)) and drop(r, seat, f"token{seat}", f"s{r.game['target']}")


def cash(r):
    return [r.game["cash"][str(s)] for s in r.game["seats"]]


def buy(r, seat, a, b):
    sq = (r.game["pos"][str(seat)] + a + b) % 40
    return go(r, seat, a, b) and act(r, seat, type="pay", **{"from": f"cash-{seat}", "to": f"pay-{seat}"}, exact=1) \
        and r.game["owner"][str(sq)] == seat


print("== Geldscheine ==")
ok(split(1500) == {"500": 2, "100": 4, "50": 1, "20": 1, "10": 2, "5": 1, "1": 5}, "1500 = Startgeld wie im Original")
ok(all(total(split(n)) == n == total(greedy(n)) for n in range(0, 6000)), "jeder Betrag geht genau auf")

print("== Kaufen ==")
r = table()
ok(go(r, 0, 1, 2), "Würfeln, Figur auf die Turmstraße ziehen")
ok(r.pieces["deed3"]["field"] == "sale-0", "Urkunde liegt bereit")
ok(act(r, 0, type="pay", **{"from": "cash-0", "to": "pay-0"}, note=50) and r.game["sale"]["paid"] == 50, "50er hinlegen: reicht noch nicht")
ok(act(r, 0, type="pay", **{"from": "cash-0", "to": "pay-0"}, note=20) and cash(r)[0] == 1440, "20er dazu: gekauft, 10 zurück")
ok(r.pieces["deed3"]["field"] == "hand-0", "Urkunde in der Hand")
ok(not act(r, 1, type="pass") and act(r, 0, type="pass") and r.game["turn"] == 1, "Becher gibt nur weiter, wer ihn hat")
ok(go(r, 1, 1, 4) and act(r, 1, type="pay", **{"from": "cash-1", "to": "pay-1"}, note=100), "P1 zahlt den Südbahnhof an …")
ok(act(r, 1, type="pass") and cash(r)[1] == 1500 and r.pieces["deed5"]["field"] == "deck", "… überlegt es sich anders: alles zurück")

print("== Miete nur auf Verlangen ==")
r = table(3)
buy(r, 0, 1, 2)
act(r, 0, type="pass")
go(r, 1, 1, 2)
ok(cash(r)[1] == 1500 and not r.game["debt"], "Landen allein kostet nichts")
v = r.play_state(0)
ok(0 not in v["to_move"] and "claims" not in v and "deed3" not in str(v["say"]), "Besitzer bekommt keinen Hinweis")
ok("claims" not in r.play_state(1), "Schuldner auch nicht")
act(r, 1, type="pass")
ok(not drop(r, 0, "deed3", "place-2"), "dem Falschen die Urkunde hinhalten geht nicht")
ok(drop(r, 0, "deed3", "place-1") and r.game["debt"]["amount"] == 4, "Urkunde hinhalten → Schulden")
ok(r.pieces["deed3"]["field"] == "hand-0", "Urkunde bleibt beim Besitzer")
ok(not roll(r, 2, 1, 2), "erst zahlen, dann würfelt der Nächste")
ok(act(r, 1, type="pay", **{"from": "cash-1", "to": "pay-0"}, note=10) and cash(r)[:2] == [1444, 1496], "10er gegeben, 6 zurück")
go(r, 2, 1, 2)
act(r, 2, type="pass")
ev = roll(r, 0, 1, 1)
ok(any("verschlafen" in e["event"].get("text", "") for e in ev) and not r.game["claims"], "anderer würfelt → verschlafen")
r = table()
buy(r, 0, 1, 2)
act(r, 0, type="pass")
go(r, 1, 2, 1)
r.game["doubles"], r.game["phase"] = 1, "roll"
roll(r, 1, 1, 2)
ok(len(r.game["claims"]) == 1, "eigener Pasch rettet den Schuldner nicht")

print("== Handel ==")
r = table(3)
buy(r, 0, 1, 2)
act(r, 0, type="pass")
buy(r, 1, 2, 3)
ok(not drop(r, 0, "deed3", "place-1"), "nicht im Zug: kein Handel")
ok(drop(r, 1, "deed5", "place-0") and r.game["trade"]["b"] == 0 and r.pieces["deed5"]["field"] == "mat-1-me", "Urkunde zum Platz → Handel")
ok(drop(r, 1, "deed3", "mat-1-you"), "fremde Urkunde wünschen")
ok(not act(r, 2, type="shake") and not act(r, 2, type="stop"), "Dritte reden nicht mit")
ok(act(r, 0, type="shake") and r.game["trade"]["ok"] == [0], "P0 schlägt ein")
ok(act(r, 0, type="pay", **{"from": "cash-0", "to": "bid-1-you"}, note=100) and r.game["trade"]["ok"] == [], "etwas geändert → Handschlag gilt nicht mehr")
ok(act(r, 0, type="pay", **{"from": "bid-1-you", "to": "cash-0"}, note=50) and r.game["trade"]["bid"]["you"] == 50, "Geld zurücknehmen")
ok(not act(r, 1, type="pay", **{"from": "bid-1-you", "to": "cash-1"}, note=50), "fremdes Geld nehmen geht nicht")
before = sum(cash(r)) + 50
act(r, 0, type="shake")
act(r, 1, type="shake")
ok(r.game["owner"] == {"3": 1, "5": 0} and not r.game["trade"] and sum(cash(r)) == before, "beide schlagen ein → getauscht, Geld stimmt")
ok(r.pieces["deed5"]["field"] == "hand-0" and r.pieces["deed3"]["field"] == "hand-1", "Urkunden liegen beim neuen Besitzer")
ok(act(r, 1, type="pay", **{"from": "cash-1", "to": "place-2"}, note=20) and r.game["trade"]["b"] == 2, "Handel mit einem Schein beginnen")
ok(act(r, 1, type="pass") and not r.game["trade"] and sum(cash(r)) == before, "Becher weitergeben bricht ab, Geld zurück")

print("== Computer ==")
r = Room("B", GAME)
r.ROLL_LOCK_SEC = 0
r.join("p0", "P0", False)
r.add_bot("p0", 1)
r.start("p0")
buy(r, 0, 1, 2)
r.game["owner"]["1"] = 1
r.move_piece("deed1", "hand-1", up=True)
drop(r, 0, "deed1", "mat-0-you")
ok(1 not in r.rules.to_move(r), "Computer wartet, bis das Angebot fertig ist")
act(r, 0, type="pay", **{"from": "cash-0", "to": "bid-0-me"}, note=50)
act(r, 0, type="shake")
ok(r.auto_member(20).id == "bot_1" and r.bot_plan(1)["type"] == "nope", "zu wenig geboten: Kopfschütteln")
ev = r.bot_move(1)
ok(any("fehlen etwa" in e["event"].get("text", "") for e in ev) and r.game["trade"] and 1 not in r.rules.to_move(r), "… mit Hinweis, wie viel fehlt; Angebot bleibt liegen")
act(r, 0, type="pay", **{"from": "cash-0", "to": "bid-0-me"}, note=100)
act(r, 0, type="shake")
r.bot_move(1)
ok(r.game["owner"]["1"] == 0 and r.game["cash"]["1"] == 1650, "gutes Angebot: schlägt ein")
act(r, 0, type="pass")
seq = iter((1, 2))
r._rng = type("R", (), {"randint": lambda s, x, y: next(seq), "getrandbits": lambda s, n: 1})()
r.bot_move(1)
r.bot_move(1)
ok(r.game["claims"][0]["amount"] == 8, "ganze Farbgruppe: doppelte Miete")
r.bot_move(1)
ok(r.game["turn"] == 0 and r.bot_pause(1, {"type": "roll"}) == 0, "kein Warten, wenn der Besitzer selbst als Nächster würfelt")
r.game["turn"] = 0
r.game.update(phase="act", claims=[{"from": 0, "owner": 1, "sq": 5, "amount": 25}])
r.game["owner"]["5"] = 1
r.move_piece("deed5", "hand-1", up=True)
r.bot_move(1)
ok(r.game["debt"] == {"from": 0, "to": 1, "amount": 25, "paid": 0, "why": "Südbahnhof"}, "Computer fordert seine Miete ein")

print("== Pleite ==")
r = table(3)
buy(r, 0, 1, 2)
act(r, 0, type="pass")
buy(r, 1, 2, 3)
r.game["cash"]["1"] = 3
act(r, 1, type="pass")
r.game["debt"] = {"from": 1, "to": 0, "amount": 50, "paid": 0, "why": "Test"}
ok(not act(r, 1, type="pay", **{"from": "cash-1", "to": "pay-0"}, exact=50), "kann nicht zahlen")
ok(drop(r, 1, "deed5", "place-2"), "darf außer der Reihe etwas verkaufen")
act(r, 1, type="stop")
ok(drop(r, 1, "token1", "box") and r.game["out"] == [1] and r.game["owner"]["5"] == 0, "Figur in die Schachtel: alles geht an den Gläubiger")
ok(r.game["turn"] == 2, "der Zug bleibt beim Nächsten")

print("== Ganze Partien ==")
_orig = Room.apply_action


def watched(self, by, seat, action):
    out = _orig(self, by, seat, action)
    g = self.game
    if g and out:
        held = sum(g["cash"].values()) + sum((g["trade"] or {"bid": {}})["bid"].values()) + (g["sale"] or {"paid": 0})["paid"]
        assert min(g["cash"].values()) >= 0 and held >= 0
        for i, s in g["owner"].items():
            f = self.pieces[f"deed{i}"]["field"]
            assert f == f"hand-{s}" or f.startswith("mat-"), (i, s, f)
        for s in g["seats"]:
            if s not in g["out"]:
                assert self.pieces[f"token{s}"]["field"] == f"s{g['pos'][str(s)]}"
    return out


Room.apply_action = watched
try:
    check_game(GAME, games=15)
    ok(True, "Computer-Partien: Figuren, Urkunden und Geld passen nach jedem Schritt zum Spielstand")
except AssertionError as e:
    ok(False, f"Computer-Partien: {e}")

print()
if FAILS:
    print("❌", len(FAILS), "Fehler:", *FAILS, sep="\n   ")
    sys.exit(1)
print("✅ alles gut")
