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
ok(act(r, 1, type="pass") and cash(r)[1] == 1500 and r.pieces["deed5"]["field"] == "auction", "… überlegt es sich anders: Geld zurück, Urkunde wird versteigert")
r = table()
r.set_settings("p0", {"auction": False})
r.new_round("p0"), r.set_settings("p0", {"auction": False}), r.start("p0")
go(r, 0, 1, 2)
ok(act(r, 0, type="pass") and r.pieces["deed3"]["field"] == "deck" and r.game["turn"] == 1, "Hausregel ohne Versteigerung: zurück an die Bank")

print("== Versteigerung ==")
r = table(3)
go(r, 0, 2, 2)                                            # Steuer
act(r, 0, type="pay", **{"from": "cash-0", "to": "bank"}, exact=1)
ok(r.game["phase"] == "roll" and r.game["cash"]["0"] == 1300, "Einkommensteuer 200, Pasch: weiter würfeln")
go(r, 0, 1, 1)                                            # Chausseestraße, zweiter Pasch
ok(r.game["phase"] == "act" and act(r, 0, type="pass") and r.game["phase"] == "auction", "nicht gekauft → Hammer")
ok(r.rules.to_move(r) == [0, 1, 2], "alle dürfen bieten, auch wer nicht kaufen wollte")
ok(not roll(r, 0, 1, 2) and not act(r, 0, type="pass"), "solange versteigert wird, ruht der Zug")
left = r.play_state(1)["timer"]["left"]
ok(7 < left <= 8, "8 Sekunden bis zum ersten Gebot")
bid = lambda s, n: act(r, s, type="pay", **{"from": f"cash-{s}", "to": "gebot"}, note=n)
ok(bid(1, 20) and r.game["cash"]["1"] == 1480 and r.play_state(1)["timer"]["left"] <= 5, "20 geboten, Geld liegt in der Mitte, 5 Sekunden")
ok(not bid(1, 10), "sich selbst überbieten geht nicht")
ok(bid(2, 50) and r.game["auction"]["bid"] == 70 and r.game["cash"]["1"] == 1500 and r.game["cash"]["2"] == 1430, "50 drauf: 70, der Überbotene hat sein Geld zurück")
ok(not r.check_deadline(), "vor Ablauf passiert nichts")
r.check_deadline(float("inf"))
ok(r.game["owner"]["6"] == 2 and r.pieces["deed6"]["field"] == "hand-2" and r.game["cash"]["2"] == 1430, "Hammer: Zuschlag für 70")
ok(r.game["turn"] == 0 and r.game["phase"] == "roll", "danach geht der Pasch weiter")
go(r, 0, 1, 2)
act(r, 0, type="pass")
r.check_deadline(float("inf"))
ok("9" not in r.game["owner"] and r.pieces["deed9"]["field"] == "deck" and r.game["turn"] == 1, "kein Gebot: Bank behält sie, der Nächste ist dran")

print("== Gefängnis ==")


def free_roll(r, seat, a, b):
    return bool(roll(r, seat, a, b)) and drop(r, seat, f"token{seat}", f"s{r.game['target']}")


r = table()
r.game["pos"]["0"] = 26
r.move_piece("token0", "s26")
go(r, 0, 1, 3)
ok(r.game["target"] == "jail" and drop(r, 0, "token0", "jail") and r.game["phase"] == "act", "Geh ins Gefängnis: Figur in die Zelle setzen")
ok(r.pieces["token0"]["field"] == "jail" and r.game["pos"]["0"] == 10 and cash(r)[0] == 1500, "sitzt, ohne Gehalt")
act(r, 0, type="pass")
go(r, 1, 4, 6)
ok(r.pieces["token1"]["field"] == "s10" and r.game["phase"] == "act" and "1" not in r.game["jail"], "nur zu Besuch: eigenes Feld, kein Gefängnis")
act(r, 1, type="pass")
ok(roll(r, 0, 1, 2) and r.game["phase"] == "act" and r.game["jail"]["0"] == 1, "kein Pasch: bleibt sitzen")
act(r, 0, type="pass")
roll(r, 1, 1, 2)
drop(r, 1, "token1", "s13"), act(r, 1, type="pass"), r.check_deadline(float("inf"))
roll(r, 0, 5, 5)
ok(r.game["target"] == 20 and drop(r, 0, "token0", "s20") and r.game["phase"] == "act", "Pasch: frei, aber kein zweiter Wurf")
r = table()
r.game["jail"]["0"], r.game["pos"]["0"] = 0, 10
r.move_piece("token0", "jail")
ok(act(r, 0, type="pay", **{"from": "cash-0", "to": "bank"}, exact=1) and cash(r)[0] == 1450 and r.pieces["token0"]["field"] == "s10", "50 M: raus, steht bei den Besuchern")
ok(r.game["phase"] == "roll" and go(r, 0, 2, 2) and r.game["doubles"] == 1, "danach ganz normal würfeln")
r = table()
r.game["jail"]["0"], r.game["pos"]["0"] = 2, 10
r.move_piece("token0", "jail")
roll(r, 0, 1, 2)
ok(r.game["debt"]["amount"] == 50 and not drop(r, 0, "token0", "s13"), "dritter Versuch ohne Pasch: erst zahlen …")
ok(act(r, 0, type="pay", **{"from": "cash-0", "to": "bank"}, exact=1) and drop(r, 0, "token0", "s13"), "… dann ziehen")
r = table()
for k in range(2):
    go(r, 0, 5, 5) if k else go(r, 0, 2, 2)
    if r.game["debt"]:
        act(r, 0, type="pay", **{"from": "cash-0", "to": "bank"}, exact=1)
    if r.game["sale"]:
        act(r, 0, type="pass"), r.check_deadline(float("inf"))
roll(r, 0, 3, 3)
ok(r.game["target"] == "jail" and not drop(r, 0, "token0", "s20"), "dritter Pasch: ins Gefängnis statt ziehen")

print("== Karten ==")


def draw(r, seat, face, deck="chance"):
    """Platz landet auf einem Kartenfeld und zieht genau diese Karte."""
    from tabletop_server.cards import pieces_on
    want = next(p for p in pieces_on(r, deck) if r.pieces[p]["face"] == face)
    t = pieces_on(r, deck)[-1]
    r.pieces[want]["face"], r.pieces[t]["face"] = r.pieces[t]["face"], face
    r.game.update(phase="draw", deck=deck, turn=seat, doubles=0)
    return act(r, seat, type="draw") and t


r = table(3)
ok(go(r, 0, 3, 4) and r.game["phase"] == "draw" and r.play_state(0)["taps"][0]["field"] == "chance", "Ereignisfeld: Stapel antippen")
ok(all(p.get("show") is None for k, p in r.public_pieces(0).items() if k.startswith("chance")), "vorher weiß niemand, was kommt")
c = draw(r, 0, "e2")
ok(cash(r)[0] == 1650 and r.pieces[c]["field"] == "card-0" and r.public_pieces(1)[c]["show"] == "e2", "150 M, die Karte liegt offen für alle")
act(r, 0, type="pass")
from tabletop_server.cards import pieces_on  # noqa: E402
ok(pieces_on(r, "chance")[0] == c and r.public_pieces(0)[c].get("show") is None and len(pieces_on(r, "chance")) == 16, "danach verdeckt unter den Stapel")
draw(r, 0, "e5")
ok(r.game["debt"]["amount"] == 100 and act(r, 0, type="pay", **{"from": "cash-0", "to": "bank"}, exact=1) and cash(r) == [1550, 1550, 1550], "Runde ausgeben: jeder bekommt 50")
draw(r, 0, "g9", "chest")
ok(cash(r) == [1570, 1540, 1540], "Geburtstag: 10 von jedem")
r.game["pos"]["0"] = 36
r.move_piece("token0", "s36")
draw(r, 0, "e7")
ok(r.game["target"] == 5 and drop(r, 0, "token0", "s5") and cash(r)[0] == 1770 and r.game["sale"]["sq"] == 5, "Südbahnhof über Los: Gehalt, Urkunde liegt bereit")
act(r, 0, type="pay", **{"from": "cash-0", "to": "pay-0"}, exact=1)
r.game["pos"]["1"] = 36
r.move_piece("token1", "s36")
r.game["dice"] = [2, 3]
draw(r, 1, "e11")
drop(r, 1, "token1", "s5")
ok(r.game["claims"][0]["amount"] == 50, "nächster Bahnhof: doppelte Miete")
r.game["pos"]["2"] = 7
r.move_piece("token2", "s7")
draw(r, 2, "e14")
before = cash(r)[2]
ok(drop(r, 2, "token2", "s4") and r.game["debt"]["amount"] == 200 and cash(r)[2] == before, "drei zurück auf die Steuer, kein Gehalt")
r.game["debt"] = None
r.game["pos"]["2"] = 2
r.move_piece("token2", "s2")
draw(r, 2, "g14", "chest")
ok(r.game["target"] == 0 and drop(r, 2, "token2", "s0") and cash(r)[2] == before + 200, "vor bis Los: Gehalt")
r.game["houses"] = {"1": 5, "3": 4}
r.game["owner"].update({"1": 2, "3": 2})
r.move_piece("hotel00", "b1")
for k in range(4):
    r.move_piece(f"haus{k:02d}", "b3")
draw(r, 2, "e4")
ok(r.game["debt"]["amount"] == 100 + 4 * 25, "Reparatur: 1 Hotel, 4 Häuser")
r.game.update(debt=None, houses={})
for p in r.rules.on_street(r, 1) + r.rules.on_street(r, 3):
    r.move_piece(p, "hotels" if p.startswith("hotel") else "houses")
c = draw(r, 0, "e16")
ok(r.pieces[c]["field"] == "keep-0" and r.game["free"] == {c: 0}, "Freikarte aufheben")
r.game["jail"]["0"] = 0
r.game.update(phase="roll")
r.move_piece("token0", "jail")
ok(drop(r, 0, c, "jail") and not r.game["jail"] and not r.game["free"] and pieces_on(r, "chance")[0] == c, "Freikarte auf die Zelle: frei, Karte zurück")

print("== Häuser ==")
r = table()
for i in (1, 3):
    r.game["owner"][str(i)] = 0
    r.move_piece(f"deed{i}", "hand-0", up=True)
top_house = lambda: r.rules.stock(r, "house")[-1]
ok(drop(r, 0, top_house(), "b1") and cash(r)[0] == 1450 and r.game["houses"] == {"1": 1}, "Haus auf die Badstraße: 50 M")
ok(not drop(r, 0, top_house(), "b1") and drop(r, 0, top_house(), "b3"), "gleichmäßig bauen")
for i in (1, 3, 1, 3, 1, 3):
    drop(r, 0, top_house(), f"b{i}")
ok(r.game["houses"] == {"1": 4, "3": 4} and len(r.rules.stock(r, "house")) == 24, "vier Häuser je Straße")
ok(drop(r, 0, r.rules.stock(r, "hotel")[-1], "b1") and len(r.rules.stock(r, "house")) == 28 and r.rules.on_street(r, 1) == ["hotel11"], "Hotel: vier Häuser zurück in den Kasten")
ok(not drop(r, 0, "deed3", "bank") and not drop(r, 0, "deed3", "place-1"), "mit Häusern: keine Hypothek, kein Handel")
go(r, 0, 5, 6), act(r, 0, type="pass"), r.check_deadline(float("inf"))
go(r, 1, 1, 2)
ok(r.game["claims"][0]["amount"] == 320, "Miete mit vier Häusern: 320 M")
r.game["claims"] = []
act(r, 1, type="pass")
ok(not drop(r, 0, r.rules.on_street(r, 3)[-1], "houses"), "erst das Hotel abbauen")
ok(drop(r, 0, "hotel11", "hotels") and r.game["houses"]["1"] == 4 and len(r.rules.on_street(r, 1)) == 4, "Hotel zurück: vier Häuser stehen wieder")
before = cash(r)[0]
ok(drop(r, 0, r.rules.on_street(r, 1)[-1], "houses") and cash(r)[0] == before + 25, "Haus zurück: halber Preis")
r.game["pos"]["0"] = 11
r.game_settings["build_rule"] = "on_group"
ok(r.rules.buildable(r, 0) == [], "Hausregel: nur bauen, wo man steht")

print("== Hypothek ==")
r = table()
buy(r, 0, 1, 2)
ok(drop(r, 0, "deed3", "bank") and cash(r)[0] == 1470 and r.game["mort"] == [3] and r.public_pieces(1)["deed3"]["show"] == "m3", "Urkunde zur Kasse: 30 M, liegt umgedreht")
act(r, 0, type="pass")
go(r, 1, 1, 2)
ok(not r.game["claims"], "belastet: keine Miete")
act(r, 1, type="pass")
ok(drop(r, 0, "deed3", "bank") and cash(r)[0] == 1437 and r.public_pieces(1)["deed3"]["show"] == "d3", "auslösen: 33 M")
drop(r, 0, "deed3", "bank")
r.game["owner"]["5"] = 1
r.move_piece("deed5", "hand-1", up=True)
drop(r, 0, "deed3", "place-1"), drop(r, 0, "deed5", "mat-0-you")
act(r, 0, type="shake"), act(r, 1, type="shake")
ok(r.game["owner"] == {"3": 1, "5": 0} and cash(r)[1] == 1500 - 3, "Handel mit belasteter Urkunde: neuer Besitzer zahlt 3 M Zinsen")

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

print("== Randfälle ==")
import json  # noqa: E402
import time  # noqa: E402

pay = lambda r, s, to, **k: act(r, s, type="pay", **{"from": f"cash-{s}", "to": to}, **k)
r = table(3)
buy(r, 0, 1, 2), act(r, 0, type="pass"), go(r, 1, 1, 2), act(r, 1, type="pass")
drop(r, 0, "deed3", "place-1")
r.game["cash"]["1"] = 100
r.game["owner"]["5"] = 1
r.move_piece("deed5", "hand-1", up=True)
drop(r, 1, "deed5", "place-2")
r.members["p1"].connected, r.members["p1"].disconnected_at = False, 0
ok(r.bot_plan(1) == {"type": "stop"} and r.bot_move(1) and r.bot_move(1) and r.game["out"] == [] and not r.game["debt"], "Abwesender mit offenem Handel: abbrechen und zahlen, nicht aufgeben")
r = table(3)
r.game["owner"]["1"] = 1
r.move_piece("deed1", "hand-1", up=True)
drop(r, 0, "deed1", "mat-0-you")
r.members["p0"].connected, r.members["p0"].disconnected_at = False, 0
ok(0 in r.rules.to_move(r) and r.bot_plan(0) == {"type": "stop"}, "wer im eigenen Handel verschwindet, hält die anderen nicht auf")
r = table()
r.game["owner"]["6"] = 1
r.move_piece("deed6", "hand-1", up=True)
go(r, 0, 3, 3), go(r, 0, 4, 5)
ok(pay(r, 0, "pay-0", note=100) and r.game["sale"]["paid"] == 100 and drop(r, 1, "deed6", "place-0"), "Miete verlangen, während der andere gerade anzahlt")
ok(r.game["cash"]["0"] == 1500 and r.game["sale"]["paid"] == 0 and pay(r, 0, "pay-1", exact=1) and pay(r, 0, "pay-0", exact=1) and r.game["owner"]["15"] == 0, "Anzahlung zurück, erst Miete, dann kaufen")
r = table()
for i in (37, 39):
    r.game["owner"][str(i)] = 0
    r.move_piece(f"deed{i}", "hand-0", up=True)
    r.game["houses"][str(i)] = 5
    r.move_piece(r.rules.stock(r, "hotel")[-1], f"b{i}")
for p in r.rules.stock(r, "house")[2:]:
    r.move_piece(p, "b6")                                    # Kasten fast leer
ok(r.rules.sellable(r, 0) == [], "Hotel ohne vier freie Häuser: bleibt stehen …")
r.game["cash"]["0"] = 10
r.game["debt"] = {"from": 0, "to": None, "amount": 400, "paid": 0, "why": "Test"}
ok(drop(r, 0, r.rules.on_street(r, 37)[-1], "hotels") and r.game["cash"]["0"] == 1010 and not r.game["houses"], "… in Not geht die ganze Farbe zurück")
r = table()
r.set_settings("p0", {"rounds": 10}), r.new_round("p0"), r.set_settings("p0", {"rounds": 10}), r.start("p0")
r.game["round"] = 10
buy(r, 0, 1, 2), act(r, 0, type="pass"), go(r, 1, 1, 2), act(r, 1, type="pass")
ok(r.game["phase"] == "last" and r.status == "playing" and not r.check_deadline() and drop(r, 0, "deed3", "place-1"), "letzte Runde: Miete darf noch verlangt werden")
ok(not r.check_deadline(float("inf")) and pay(r, 1, "pay-0", exact=1) and r.check_deadline(float("inf")) and r.status == "finished", "erst zahlen, dann wird gezählt")
r = table()
r.game["owner"]["1"] = 1
r.move_piece("deed1", "hand-1", up=True)
r.grab("p0", "deed1")
ok(r.pieces["deed1"]["held_by"] == "p0" and act(r, 0, type="pass") is False and go(r, 0, 4, 6), "fremde Urkunde im eigenen Zug nehmen ist erlaubt")
r.grab("p0", "deed1"), act(r, 0, type="pass")
ok(r.pieces["deed1"]["held_by"] is None, "… aber nicht über den Zug hinaus festhalten")
r = table()
buy(r, 0, 1, 2), act(r, 0, type="pass"), go(r, 1, 1, 2)
ok(not pay(r, 1, "bank", note=50.0) and drop(r, 0, "deed3", "place-1") and not pay(r, 1, "pay-0", note=50.0), "nur echte Scheine")
r = table()
r.game["debt"] = {"from": 0, "to": None, "amount": 1600, "paid": 0, "why": "Karte", "each": {"1": 1600}}
drop(r, 0, "token0", "box")
ok(cash(r)[1] == 3000, "Runde ausgeben und dabei pleite: der andere bekommt, was da ist")
r = table()
go(r, 0, 1, 2), act(r, 0, type="pass"), pay(r, 1, "gebot", note=20)
ok(not pay(r, 0, "gebot", note=500), "500 auf einen Tipp gibt es nicht")
saved = json.loads(json.dumps(r.to_saved()))
saved["saved_at"] -= 3600
saved["state"]["auction"]["ends"] -= 3600
r2 = Room.from_saved(saved, GAME)
r2.join("p0", "P0", False)
ok(3 < r2.deadline() - time.time() <= 5.1 and not r2.check_deadline(), "Neustart mitten in der Versteigerung: die Restzeit läuft weiter")
old = {**saved, "state": {k: v for k, v in saved["state"].items() if k not in ("auction", "houses", "jail")}}
try:
    Room.from_saved(old, GAME)
    ok(False, "alter Spielstand")
except Exception:
    ok(True, "Spielstand einer älteren Version wird verworfen, statt den Server zu stören")

print("== Ganze Partien ==")
_orig = Room.apply_action


def watched(self, by, seat, action):
    out = _orig(self, by, seat, action)
    g = self.game
    if g and out:
        held = sum(g["cash"].values()) + sum((g["trade"] or {"bid": {}})["bid"].values()) + (g["sale"] or {"paid": 0})["paid"]
        for i in g["owner"]:
            n, there = g["houses"].get(i, 0), self.rules.on_street(self, int(i))
            assert len(there) == (1 if n == 5 else n) and all(p.startswith("hotel") == (n == 5) for p in there), (i, n, there)
            assert self.pieces[f"deed{i}"]["face"] == ("m" if int(i) in g["mort"] else "d") + i
            assert not (n and int(i) in g["mort"])
        assert set(g["houses"]) <= set(g["owner"]) and all(str(i) in g["owner"] for i in g["mort"])
        cards = [p for p in self.pieces if p.startswith("ch")]
        assert len(cards) == 32 and all(self.pieces[p]["field"] == f"keep-{s}" or self.pieces[p]["field"].startswith("mat-") for p, s in g["free"].items())
        assert sum(self.pieces[p]["field"] not in ("chance", "chest") for p in cards) == len(g["free"]) + bool(g["card"])
        assert min(g["cash"].values()) >= 0 and held >= 0
        for i, s in g["owner"].items():
            f = self.pieces[f"deed{i}"]["field"]
            assert f == f"hand-{s}" or f.startswith("mat-"), (i, s, f)
        for s in g["seats"]:
            if s not in g["out"]:
                leaving = g["turn"] == s and g["phase"] == "move" and g["pos"][str(s)] == 10     # Tür offen, Figur steht noch drin
                field = self.pieces[f"token{s}"]["field"]
                assert field == ("jail" if str(s) in g["jail"] else f"s{g['pos'][str(s)]}") or (leaving and field == "jail"), (s, field, g)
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
