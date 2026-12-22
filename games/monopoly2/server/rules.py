"""Monopoly zum Anfassen – alles passiert mit Gegenständen auf dem Tisch, ohne Dialoge.

- Kaufen: Wer auf einem freien Grundstück landet, bekommt die Urkunde hingelegt; Geld davor legen = kaufen,
  Becher weitergeben = nicht kaufen → Versteigerung: Schein antippen erhöht das Gebot, nach 5 Sekunden fällt der Hammer.
- Miete gibt es nur, wenn der Besitzer sie einfordert: Er hält dem Schuldner die Urkunde hin (zu dessen Platz ziehen).
  Der Spielstand verrät es ihm nicht. Würfelt ein anderer als der Schuldner, ist die Miete verschlafen.
- Karten: Stapel antippen, die Karte liegt offen da und gilt sofort. Freikarten hebt man auf.
- Gefängnis: 50 M zahlen, Freikarte auf die Zelle legen oder einen Pasch würfeln (nach drei Versuchen wird gezahlt).
- Bauen: Haus aus dem Kasten auf den Farbstreifen ziehen, zurück in den Kasten = verkaufen (halber Preis).
- Hypothek: Urkunde zur Kasse ziehen (umgedreht = belastet), noch einmal = auslösen (plus 10 %).
- Handeln (nur im eigenen Zug, oder wenn man Schulden hat): eigene Urkunde oder Schein zum Platz eines anderen ziehen,
  oder dessen Urkunde auf die Tischmitte. Dann legen und nehmen beide, bis beide den Handschlag antippen.
- Wer nicht zahlen kann und nichts mehr verkauft bekommt, legt seine Figur in die Schachtel.

game: nur einfache Werte mit Text-Schlüsseln (wird als JSON gespeichert). Computer: bots.py.
"""
import time
from typing import List, Optional

from tabletop_server.cards import shuffle, top
from tabletop_server.money import NOTES, greedy, money_moved, split
from tabletop_server.rules import GameRules

from board import (BAIL, DEEDS, HOTEL, KIND, NAME, PRICE, STREETS, group_of, house_cost, interest, mortgage, redeem, rent)
from bots import Bots
from karten import CARDS, CHANCE, CHEST, DECK_NAME

START, SALARY = 1500, 200
BANK_NOTES = {str(n): 8 for n in NOTES}
FIRST_BID_SEC, HAMMER_SEC, OFFER_SEC, LAST_CALL_SEC = 8.0, 5.0, 30.0, 7.0
MAX_RAISE = 100                                  # höchstens so viel mehr je Gebot
JAIL = 10


def m(amount: int) -> str:
    return f"{amount:,}".replace(",", ".") + " M"


def is_deed(pid: str) -> bool:
    return pid.startswith("deed")


class MonopolyRules(Bots, GameRules):
    min_players = 2
    settings_schema = {
        "rounds": {"default": 0, "label": "Spieldauer", "choices": [0, 10, 20, 30],
                   "labels": {"0": "ohne Ende", "10": "10 Runden", "20": "20 Runden", "30": "30 Runden"},
                   "hint": "Nach der letzten Runde gewinnt, wer am meisten besitzt."},
        "auction": {"default": True, "label": "Versteigern, wenn niemand kauft",
                    "hint": "Aus: Die Urkunde geht zurück an die Bank."},
        "build_rule": {"default": "anytime", "label": "Häuser bauen", "choices": ["anytime", "on_group"],
                       "labels": {"anytime": "jederzeit im eigenen Zug", "on_group": "nur auf der Farbe, auf der man steht"}},
    }
    conformance_settings = {"rounds": 30}
    conformance_max_steps = 12000

    # ---------- Aufbau ----------
    def setup(self, room) -> List[dict]:
        seats = sorted(x.seat for x in room.members.values() if x.seat is not None)
        ev = []
        for pid, spec in room.layout["pieces"].items():
            if is_deed(pid):
                room.pieces[pid]["face"] = "d" + pid[4:]
            if spec["kind"] in ("house", "hotel") and room.pieces[pid]["field"] == spec["field"]:
                continue                                    # steht schon im Kasten
            ev += room.move_piece(pid, spec["field"], up=spec.get("up"), reason="reset")
            if pid.startswith("token") and spec["seat"] not in seats:
                ev += room.move_piece(pid, "box", reason="reset")
            if "order" in spec:
                room.pieces[pid]["order"] = spec["order"]
        for deck, faces in (("chance", CHANCE), ("chest", CHEST)):
            for n, face in enumerate(faces):
                room.pieces[f"{deck}{n:02d}"]["face"] = face
            ev += shuffle(room, deck)
        room.game = {"seats": seats, "turn": seats[0], "phase": "roll", "round": 1, "dice": None, "doubles": 0, "target": None,
                     "pos": {str(s): 0 for s in seats}, "cash": {str(s): START for s in seats}, "owner": {}, "sale": None,
                     "claims": [], "debt": None, "trade": None, "out": [], "result": None,
                     "houses": {}, "mort": [], "jail": {}, "free": {}, "deck": None, "card": None, "text": None,
                     "near": None, "back": False, "auction": None, "offered": {}, "closing": None}
        # Stapel wieder in Brett-Reihenfolge (Reihenfolge an alle)
        return ev + [{"type": "STACK_SHUFFLED", "field": "deck",
                      "order": {f"deed{i}": room.pieces[f"deed{i}"]["order"] for i in DEEDS}}]

    # ---------- Hilfen ----------
    @staticmethod
    def alive(g) -> List[int]:
        return [s for s in g["seats"] if s not in g["out"]]

    @staticmethod
    def auto(room, seat) -> bool:
        x = room.member_at(seat)
        return x is None or x.is_bot or not x.connected

    @staticmethod
    def deeds_of(g, seat) -> List[int]:
        return [i for i in DEEDS if g["owner"].get(str(i)) == seat]

    @staticmethod
    def built(g, i) -> int:
        """Häuser auf der ganzen Farbgruppe dieses Felds."""
        return sum(g["houses"].get(str(j), 0) for j in group_of(i))

    def wealth(self, g, seat) -> int:
        houses = sum(g["houses"].get(str(i), 0) * house_cost(i) for i in self.deeds_of(g, seat) if i in STREETS)
        return g["cash"][str(seat)] + houses + sum(PRICE[i] - (mortgage(i) if i in g["mort"] else 0) for i in self.deeds_of(g, seat))

    @staticmethod
    def owner_of(g, pid) -> Optional[int]:
        return g["owner"].get(pid[4:]) if is_deed(pid) else g["free"].get(pid)

    @staticmethod
    def home(pid, seat) -> str:
        return f"hand-{seat}" if is_deed(pid) else f"keep-{seat}"

    @staticmethod
    def in_hand(room, i, seat) -> bool:
        return room.pieces[f"deed{i}"]["field"] == f"hand-{seat}"

    def goods(self, room, seat) -> List[str]:
        """Was dieser Platz gerade tauschen kann: Urkunden ohne Häuser in der Gruppe und Freikarten, die vor ihm liegen."""
        g = room.game
        out = [f"deed{i}" for i in self.deeds_of(g, seat) if not self.built(g, i)] + [p for p, s in g["free"].items() if s == seat]
        return [p for p in out if room.pieces[p]["field"] == self.home(p, seat)]

    def may_start_trade(self, g, seat) -> bool:
        if g["trade"] or g["phase"] == "auction" or (g["phase"] == "last" and not g["debt"]) or (g["debt"] and g["debt"]["from"] != seat):
            return False
        return g["turn"] == seat or bool(g["debt"])

    @staticmethod
    def side(t, seat) -> Optional[str]:
        return "me" if seat == t["a"] else "you" if seat == t["b"] else None

    def on_mat(self, room, t, side) -> List[str]:
        field = f"mat-{t['a']}-{side}"
        return [p for p in [f"deed{i}" for i in DEEDS] + list(room.game["free"]) if room.pieces[p]["field"] == field]

    def mat_empty(self, room, t) -> bool:
        return not (t["bid"]["me"] or t["bid"]["you"] or self.on_mat(room, t, "me") or self.on_mat(room, t, "you"))

    # ---------- Häuser ----------
    @staticmethod
    def stock(room, kind) -> List[str]:
        """Freie Häuser bzw. Hotels im Kasten."""
        field = "hotels" if kind == "hotel" else "houses"
        return sorted(p for p, x in room.pieces.items() if x["field"] == field)

    @staticmethod
    def on_street(room, i) -> List[str]:
        return sorted(p for p, x in room.pieces.items() if x["field"] == f"b{i}")

    def my_turn(self, g, seat) -> bool:
        return g["turn"] == seat and g["phase"] in ("roll", "move", "act") and not g["debt"] and not g["trade"]

    def buildable(self, room, seat) -> List[int]:
        """Straßen, auf denen dieser Platz jetzt bauen darf: ganze Farbe, keine Hypothek, gleichmäßig, Geld und Haus da."""
        g = room.game
        if not self.my_turn(g, seat):
            return []
        out = []
        for i in self.deeds_of(g, seat):
            grp, n = group_of(i), g["houses"].get(str(i), 0)
            if i not in STREETS or n >= HOTEL or g["cash"][str(seat)] < house_cost(i):
                continue
            if any(g["owner"].get(str(j)) != seat or j in g["mort"] or g["houses"].get(str(j), 0) < n for j in grp):
                continue
            if not self.stock(room, "hotel" if n == HOTEL - 1 else "house"):
                continue
            if room.settings().get("build_rule") == "on_group" and (g["pos"][str(seat)] not in grp or str(seat) in g["jail"]):
                continue
            out.append(i)
        return out

    def sellable(self, room, seat) -> List[int]:
        """Straßen, von denen dieser Platz jetzt ein Haus zurückgeben darf (gleichmäßig; Hotel nur, wenn 4 Häuser da sind)."""
        g = room.game
        if not (self.my_turn(g, seat) or (g["debt"] and g["debt"]["from"] == seat and not g["trade"])):
            return []
        out = []
        for i in self.deeds_of(g, seat):
            n = g["houses"].get(str(i), 0)
            if n and n == max(g["houses"].get(str(j), 0) for j in group_of(i)) and (
                    n < HOTEL or len(self.stock(room, "house")) >= 4 or g["debt"]):     # in Not geht die ganze Farbe auf einmal
                out.append(i)
        return out

    def _build(self, room, seat, i) -> List[dict]:
        g, n, cost = room.game, room.game["houses"].get(str(i), 0), house_cost(i)
        ev = []
        if n == HOTEL - 1:                                                  # vier Häuser zurück, ein Hotel hin
            for p in self.on_street(room, i):
                ev += room.move_piece(p, "houses")
        piece = self.stock(room, "hotel" if n == HOTEL - 1 else "house")[-1]
        g["houses"][str(i)] = n + 1
        g["cash"][str(seat)] -= cost
        what = "ein Hotel" if n == HOTEL - 1 else "ein Haus"
        return ev + room.move_piece(piece, f"b{i}") + money_moved(f"cash-{seat}", "bank", cost) + [
            {"type": "NOTE", "text": "🏠 {p%d} baut %s: %s." % (seat, what, NAME[i]),
             "you": {str(seat): f"🏠 {NAME[i]}: {what} für {m(cost)}"}}]

    def _unbuild(self, room, seat, i) -> List[dict]:
        g, n, back = room.game, room.game["houses"][str(i)], house_cost(i) // 2
        ev = []
        if n == HOTEL and len(self.stock(room, "house")) < 4:              # keine vier Häuser für den Rückbau: alles weg
            return self._raze(room, seat, group_of(i)) + [
                {"type": "NOTE", "text": "🏚️ {p%d} gibt alle Gebäude einer Farbe zurück." % seat,
                 "you": {str(seat): "🏚️ Im Kasten fehlen Häuser für den Rückbau: Du gibst alle Gebäude dieser Farbe zurück."}}]
        if n == HOTEL:
            for p in self.on_street(room, i):
                ev += room.move_piece(p, "hotels")
            for p in self.stock(room, "house")[-4:]:
                ev += room.move_piece(p, f"b{i}")
        else:
            ev += room.move_piece(self.on_street(room, i)[-1], "houses")
        g["houses"][str(i)] = n - 1
        if not g["houses"][str(i)]:
            del g["houses"][str(i)]
        g["cash"][str(seat)] += back
        return ev + money_moved("bank", f"cash-{seat}", back) + [
            {"type": "NOTE", "text": "🏚️ {p%d} verkauft ein Gebäude: %s." % (seat, NAME[i]), "you": {str(seat): f"🏚️ {NAME[i]}: Gebäude verkauft für {m(back)}."}}]

    def _raze(self, room, seat, squares) -> List[dict]:
        """Alle Gebäude dieser Felder zurück an die Bank, halber Preis aufs Konto."""
        g, ev, back = room.game, [], 0
        for i in squares:
            n = g["houses"].pop(str(i), 0)
            back += n * (house_cost(i) // 2) if n else 0
            for p in self.on_street(room, i) if n else []:
                ev += room.move_piece(p, "hotels" if p.startswith("hotel") else "houses")
        g["cash"][str(seat)] += back
        return ev + money_moved("bank", f"cash-{seat}", back)

    # ---------- Hypothek ----------
    def mortgageable(self, room, seat) -> List[int]:
        """Urkunden, die zur Kasse dürfen: belasten (keine Häuser in der Gruppe) oder auslösen (Geld da, keine Schulden)."""
        g = room.game
        indebted = bool(g["debt"]) and g["debt"]["from"] == seat and not g["trade"]
        if not (self.my_turn(g, seat) or indebted):
            return []
        out = []
        for i in self.deeds_of(g, seat):
            if i in g["mort"]:
                if not indebted and g["cash"][str(seat)] >= redeem(i):
                    out.append(i)
            elif not self.built(g, i):
                out.append(i)
        return out

    def _mortgage(self, room, seat, i) -> List[dict]:
        g, me, pid = room.game, str(seat), f"deed{i}"
        off = i in g["mort"]
        if off:
            g["mort"].remove(i)
            g["cash"][me] -= redeem(i)
            money, txt = money_moved(f"cash-{seat}", "bank", redeem(i)), f"löst {NAME[i]} aus ({m(redeem(i))})."
        else:
            g["mort"].append(i)
            g["claims"] = [c for c in g["claims"] if c["sq"] != i]          # belastet: auch die offene Miete ist weg
            g["cash"][me] += mortgage(i)
            money, txt = money_moved("bank", f"cash-{seat}", mortgage(i)), f"nimmt eine Hypothek auf {NAME[i]} auf ({m(mortgage(i))})."
        room.pieces[pid]["face"] = f"{'d' if off else 'm'}{i}"
        return room.move_piece(pid, f"hand-{seat}", up=True) + money + [
            {"type": "NOTE", "text": "🏦 {p%d} %s" % (seat, txt), "you": {me: f"🏦 {NAME[i]}: " + (
                f"ausgelöst für {m(redeem(i))}." if off else f"Hypothek, du bekommst {m(mortgage(i))}. Miete gibt es dafür nicht mehr.")}}]

    # ---------- Was darf ein Platz gerade? ----------
    def actions(self, room, seat) -> List[dict]:
        g = room.game or {}
        if not g or g["phase"] == "over" or seat not in self.alive(g):
            return []
        out, d, t, mine = [], g["debt"], g["trade"], g["turn"] == seat
        cash, home = g["cash"][str(seat)], f"cash-{seat}"
        if g["phase"] == "auction":
            return [{"type": "pay", "from": home, "to": "gebot", "glow": True}] if self.can_bid(g, seat) else []

        if d and d["from"] == seat:                                         # Schulden
            left = d["amount"] - d["paid"]
            to = "bank" if d["to"] is None else f"pay-{d['to']}"
            out.append({"type": "pay", "from": home, "to": to, **({"exact": left} if cash >= left else {})})
            if cash < left:
                out.append({"type": "move", "piece": f"token{seat}", "to": "box", "select": True})
        if mine and not d:
            if g["phase"] == "roll":
                out.append({"type": "roll"})
                if str(seat) in g["jail"]:
                    if cash >= BAIL:
                        out.append({"type": "pay", "from": home, "to": "bank", "exact": BAIL})
                    out += [{"type": "move", "piece": p, "to": "jail", "select": True} for p, s in g["free"].items()
                            if s == seat and room.pieces[p]["field"] == f"keep-{seat}"]
            elif g["phase"] == "move":
                jail = g["target"] == "jail"
                out.append({"type": "move", "piece": f"token{seat}", "to": "jail" if jail else f"s{g['target']}", **({} if jail else {"walk": True})})
            elif g["phase"] == "draw":
                out.append({"type": "draw", "field": g["deck"]})
            elif g["phase"] == "act":
                out.append({"type": "pass"})
            if g["sale"]:
                left = PRICE[g["sale"]["sq"]] - g["sale"]["paid"]
                out.append({"type": "pay", "from": home, "to": f"pay-{seat}", **({"exact": left} if cash >= left else {"tap": False})})
        for i in self.buildable(room, seat):
            kind = "hotel" if g["houses"].get(str(i), 0) == HOTEL - 1 else "house"
            out.append({"type": "move", "piece": self.stock(room, kind)[-1], "to": f"b{i}", "select": True})
        for i in self.sellable(room, seat):
            p = self.on_street(room, i)[-1]
            out.append({"type": "move", "piece": p, "to": "hotels" if p.startswith("hotel") else "houses", "select": True, "quiet": True})
        out += [{"type": "move", "piece": f"deed{i}", "to": "bank", "select": True}
                for i in self.mortgageable(room, seat) if self.in_hand(room, i, seat)]
        if not d:                                                           # Miete einfordern
            for c in g["claims"]:
                if c["owner"] == seat and self.in_hand(room, c["sq"], seat):
                    out.append({"type": "move", "piece": f"deed{c['sq']}", "to": f"place-{c['from']}", "select": True})
        if self.may_start_trade(g, seat):
            mygoods = self.goods(room, seat)
            for o in self.alive(g):
                if o == seat:
                    continue
                out += [{"type": "move", "piece": p, "to": f"place-{o}", "select": True} for p in mygoods]
                out += [{"type": "move", "piece": p, "to": f"mat-{seat}-you", "select": True} for p in self.goods(room, o)]
                if cash:
                    out.append({"type": "pay", "from": home, "to": f"place-{o}", "tap": False})
        if t and self.side(t, seat):
            me, a = self.side(t, seat), t["a"]
            for s, sd in ((a, "me"), (t["b"], "you")):                     # eigene legen, fremde wünschen, alles zurücknehmen
                out += [{"type": "move", "piece": p, "to": f"mat-{a}-{sd}", "select": True} for p in self.goods(room, s)]
                out += [{"type": "move", "piece": p, "to": self.home(p, s), "select": True} for p in self.on_mat(room, t, sd)]
            if cash and not (d and d["from"] == seat and cash >= d["amount"] - d["paid"]):
                out.append({"type": "pay", "from": home, "to": f"bid-{a}-{me}"})
            if t["bid"][me]:
                out.append({"type": "pay", "from": f"bid-{a}-{me}", "to": home})
            if not self.mat_empty(room, t):
                out.append({"type": "shake", "field": "shake"})
            out.append({"type": "stop", "field": f"stop-{a}"})
        return out

    def to_move(self, room) -> List[int]:
        """Wer *muss* gerade etwas tun. Menschen mit offener Mietforderung stehen nicht dabei – das verriete es ihnen."""
        g = room.game
        if not g or g["phase"] == "over":
            return []
        if g["phase"] == "auction":                                         # alle, die noch bieten können (Computer: wollen)
            return [s for s in self.alive(g) if self.can_bid(g, s)
                    and (self.bot_bid(room, s) is not None if self.auto(room, s) else True)]
        d, t = g["debt"], g["trade"]
        out = [d["from"]] if d else [] if g["phase"] == "last" else [g["turn"]]
        if t:
            other = t["b"]
            if "ends" in t and g["turn"] == t["a"] and self.auto(room, t["a"]) and not self.auto(room, other) and t["a"] in out:
                out.remove(t["a"])                                          # Angebot eines Computers: der Mensch ist am Zug
            for s in (t["a"], t["b"]):
                if self.auto(room, s):
                    if self.waiting_for(room, s):
                        out.insert(0, s)
                elif s not in out:
                    out.append(s)
        if not d:
            due = [c["owner"] for c in g["claims"] if self.auto(room, c["owner"]) and self.in_hand(room, c["sq"], c["owner"])]
            if due and not t and g["turn"] in out and g["turn"] not in due and self.auto(room, g["turn"]):
                out.remove(g["turn"])                                       # erst verlangt der eine Computer Miete, dann würfelt der andere
            out = due + out
        return list(dict.fromkeys(out))

    def waiting_for(self, room, seat) -> bool:
        """Hat der andere eingeschlagen, und der Computer hat noch nicht reagiert?"""
        t = room.game["trade"]
        other = t["b"] if seat == t["a"] else t["a"]
        return other in t["ok"] and seat not in t["ok"] and seat not in t["no"]

    # ---------- Ausführen ----------
    def apply(self, room, seat, action) -> Optional[List[dict]]:
        g, t = room.game, action.get("type")
        legal = [a for a in self.actions(room, seat) if a["type"] == t]
        if t == "roll":
            return self._roll(room, seat, action["values"]) if legal else None
        if t == "move":
            hit = any(a["piece"] == action.get("piece") and a["to"] == action.get("to") for a in legal)
            return self._move(room, seat, action["piece"], action["to"]) if hit else None
        if t == "pay":
            hit = next((a for a in legal if a["from"] == action.get("from") and a["to"] == action.get("to")), None)
            return self._pay(room, seat, hit, action) if hit else None
        if t == "nope":                                                     # nur Computer: Angebot zu schlecht
            if not g["trade"] or not self.auto(room, seat) or not self.waiting_for(room, seat):
                return None
            g["trade"]["no"].append(seat)
            short = g["trade"]["short"] = max(0, self.missing(room, seat))
            return [{"type": "NOTE", "text": "{p%d} schüttelt den Kopf" % seat + (f" – da fehlen etwa {m(short)}." if short > 0 else ".")}]
        if t == "offer":                                                    # nur Computer: alles auf einmal hinlegen
            return self._offer(room, seat, action) if self.auto(room, seat) and self.may_start_trade(g, seat) else None
        if not legal:
            return None
        if t == "draw":
            return self._draw(room, seat)
        if t == "pass":
            return self._decline(room, seat) if g["sale"] else self._next(room, self._clear_table(room))
        if t == "shake":
            tr = g["trade"]
            if seat in tr["ok"]:
                tr["ok"].remove(seat)
                return []
            tr["ok"].append(seat)
            return self._deal(room) if len(tr["ok"]) == 2 else []
        if t == "stop":
            return self._end_trade(room)
        return None

    def _roll(self, room, seat, values) -> List[dict]:
        g, me, total = room.game, str(seat), sum(values)
        ev = self._clear_table(room)
        for c in [c for c in g["claims"] if c["from"] != seat]:             # ein anderer würfelt: zu spät
            g["claims"].remove(c)
            ev.append({"type": "NOTE", "text": "😴 {p%d} hat die Miete für %s verschlafen." % (c["owner"], NAME[c["sq"]]),
                       "you": {str(c["owner"]): f"😴 Du hast die Miete für {NAME[c['sq']]} verschlafen ({m(c['amount'])})."}})
        g["dice"] = list(values)
        double = values[0] == values[1]
        if me in g["jail"]:
            g["doubles"] = 0                                                # der Pasch öffnet nur die Tür
            if not double and g["jail"][me] < 2:
                g["jail"][me] += 1
                g["phase"] = "act"
                return ev
            del g["jail"][me]
            if not double:                                                  # dritter Versuch: zahlen und gehen
                g["debt"] = {"from": seat, "to": None, "amount": BAIL, "paid": 0, "why": "Dritter Versuch ohne Pasch"}
            g["phase"], g["target"] = "move", (JAIL + total) % 40
            return ev
        g["doubles"] = g["doubles"] + 1 if double else 0
        g["phase"], g["target"] = "move", "jail" if g["doubles"] == 3 else (g["pos"][me] + total) % 40
        if g["doubles"] == 3:
            g["text"] = "Dritter Pasch hintereinander: zu schnell!"
        return ev

    def _move(self, room, seat, piece, to) -> List[dict]:
        g = room.game
        if piece.startswith("token"):
            return self._give_up(room, seat) if to == "box" else self._to_jail(room, seat) if to == "jail" else self._walk(room, seat)
        if piece.startswith(("haus", "hotel")):
            if to.startswith("b"):
                return self._build(room, seat, int(to[1:]))
            return self._unbuild(room, seat, int(room.pieces[piece]["field"][1:]))
        if to == "bank":
            return self._mortgage(room, seat, int(piece[4:]))
        if to == "jail":                                                    # Freikarte ausspielen
            del g["free"][piece]
            return self._leave_jail(room, seat) + self._under(room, piece)
        ev = []
        if to.startswith("place-"):
            other = int(to[6:])
            claim = next((c for c in g["claims"] if f"deed{c['sq']}" == piece and c["owner"] == seat and c["from"] == other), None)
            if claim and not g["debt"]:
                return self._demand(room, claim)
            ev = self._open_trade(room, seat, other)
            to = f"mat-{seat}-me"
        elif to.startswith("mat-") and not g["trade"]:
            ev = self._open_trade(room, seat, self.owner_of(g, piece))
        self._changed(g)
        return ev + room.move_piece(piece, to, up=True) + self._tidy_trade(room)

    # ---------- Laufen und Landen ----------
    def _walk(self, room, seat) -> List[dict]:
        g, me = room.game, str(seat)
        old, new = g["pos"][me], g["target"]
        step = -1 if g["back"] else 1
        steps = (new - old) * step % 40
        ev = room.move_piece(f"token{seat}", f"s{new}", path=[f"s{(old + k * step) % 40}" for k in range(1, steps + 1)], walk=True)
        g["pos"][me], g["target"] = new, None
        if new < old and not g["back"]:
            g["cash"][me] += SALARY
            ev += money_moved("bank", f"cash-{seat}", SALARY)
        near, g["near"], g["back"], g["text"] = g["near"], None, False, None
        return ev + self._put_card(room) + self._land(room, seat, new, near)

    def _land(self, room, seat, sq, near) -> List[dict]:
        g = room.game
        self._carry_on(g)
        own, kind = g["owner"].get(str(sq)), KIND[sq]
        if kind == "gotojail":
            g["phase"], g["target"], g["text"] = "move", "jail", "Erwischt! Du musst ins Gefängnis."
        elif kind in ("chance", "chest"):
            g["phase"], g["deck"] = "draw", kind
        elif kind == "tax":
            g["debt"] = {"from": seat, "to": None, "amount": PRICE[sq], "paid": 0, "why": NAME[sq]}
        elif sq in DEEDS and own is None:
            g["sale"], g["phase"] = {"sq": sq, "paid": 0}, "act"
            return room.move_piece(f"deed{sq}", f"sale-{seat}", up=True)
        elif own is not None and own != seat and sq not in g["mort"]:
            g["claims"] = [c for c in g["claims"] if c["sq"] != sq]
            g["claims"].append({"from": seat, "owner": own, "sq": sq,
                                "amount": rent(sq, g["owner"], sum(g["dice"] or [0]), g["houses"], bool(near))})
        return []

    @staticmethod
    def _carry_on(g) -> None:
        """Auf diesem Feld ist alles erledigt: nach einem Pasch noch einmal würfeln, sonst Becher weitergeben."""
        g["phase"] = "roll" if 0 < g["doubles"] < 3 else "act"

    def _to_jail(self, room, seat) -> List[dict]:
        g = room.game
        g["jail"][str(seat)], g["pos"][str(seat)] = 0, JAIL
        g.update(phase="act", target=None, doubles=0, text=None, near=None, back=False)
        return room.move_piece(f"token{seat}", "jail") + self._put_card(room) + [
            {"type": "NOTE", "text": "🚔 {p%d} sitzt im Gefängnis." % seat, "you": {str(seat): "🚔 Du sitzt im Gefängnis."}}]

    def _leave_jail(self, room, seat) -> List[dict]:
        """Vor dem Wurf freigekommen: raus aus der Zelle, an den Rand zu den Besuchern."""
        del room.game["jail"][str(seat)]
        return room.move_piece(f"token{seat}", f"s{JAIL}") + [
            {"type": "NOTE", "text": "🔓 {p%d} ist frei." % seat, "you": {str(seat): "🔓 Du bist frei – nimm den Becher."}}]

    # ---------- Karten ----------
    def _draw(self, room, seat) -> List[dict]:
        g, me, deck = room.game, str(seat), room.game["deck"]
        pid = top(room, deck)
        _, text, do = CARDS[room.pieces[pid]["face"]]
        g["deck"], g["text"], what = None, text, do[0]
        self._carry_on(g)
        note = [{"type": "NOTE", "text": "🃏 {p%d}: %s" % (seat, text), "you": {me: f"🃏 {text}"}}]
        if what == "free":
            g["free"][pid], g["text"] = seat, None
            return room.move_piece(pid, f"keep-{seat}", up=True) + note
        g["card"] = pid
        ev = room.move_piece(pid, f"card-{seat}", up=True) + note
        others = [s for s in self.alive(g) if s != seat]
        if what == "get":
            g["cash"][me] += do[1]
            ev += money_moved("bank", f"cash-{seat}", do[1])
        elif what == "gift":
            for s in others:
                n = min(do[1], g["cash"][str(s)])
                g["cash"][str(s)] -= n
                g["cash"][me] += n
                ev += money_moved(f"cash-{s}", f"cash-{seat}", n)
        elif what == "jail":
            g["phase"], g["target"] = "move", "jail"
        elif what in ("go", "near", "back"):
            pos = g["pos"][me]
            if what == "near":
                to = next((pos + k) % 40 for k in range(1, 41) if KIND[(pos + k) % 40] == do[1])
                g["near"] = do[1]
            else:
                to = do[1] if what == "go" else (pos - do[1]) % 40
                g["back"] = what == "back"
            g["phase"], g["target"] = "move", to
        else:                                                               # zahlen
            n = [g["houses"].get(str(i), 0) for i in self.deeds_of(g, seat)]
            amount = {"pay": do[1], "treat": do[1] * len(others),
                      "repair": sum(do[-1] if k == HOTEL else k * do[1] for k in n)}[what]
            if amount:
                g["debt"] = {"from": seat, "to": None, "amount": amount, "paid": 0, "why": text}
                if what == "treat":
                    g["debt"]["each"] = {str(s): do[1] for s in others}
        return ev

    @staticmethod
    def _under(room, pid) -> List[dict]:
        """Karte verdeckt unter ihren Stapel schieben."""
        deck = pid[:-2]
        lowest = min((p.get("order", 0) for q, p in room.pieces.items() if p["field"] == deck), default=0)
        ev = room.move_piece(pid, deck, up=False)
        ev[0]["order"] = room.pieces[pid]["order"] = lowest - 1
        return ev

    def _put_card(self, room) -> List[dict]:
        g = room.game
        pid, g["card"] = g["card"], None
        if g["target"] is None:
            g["text"] = None
        return self._under(room, pid) if pid else []

    # ---------- Versteigerung ----------
    @staticmethod
    def can_bid(g, seat) -> bool:
        a = g["auction"]
        return bool(a) and seat not in g["out"] and a["by"] != seat and g["cash"][str(seat)] > a["bid"]

    def deadline(self, room) -> Optional[float]:
        g = room.game
        if g["phase"] == "last":
            return None if g["debt"] else g["closing"]
        return g["auction"]["ends"] if g["auction"] else (g["trade"] or {}).get("ends")

    def shift_deadline(self, room, sec: float) -> None:
        g = room.game
        for holder, key in ((g["auction"], "ends"), (g["trade"], "ends"), (g, "closing")):
            if holder and holder.get(key):
                holder[key] += sec

    def on_deadline(self, room) -> List[dict]:
        g = room.game
        if g["phase"] == "last":
            return self._end_trade(room) + self._finish(room, f"{room.settings()['rounds']} Runden gespielt – das größte Vermögen gewinnt")
        if not g["auction"]:                                                # Angebot eines Computers ist abgelaufen
            return self._end_trade(room)
        a, g["auction"] = g["auction"], None
        pid = f"deed{a['sq']}"
        if a["by"] is None:
            ev = room.move_piece(pid, "deck", up=True) + [{"type": "NOTE", "text": f"🔨 Niemand bietet auf {NAME[a['sq']]} – zurück an die Bank."}]
        else:
            g["owner"][str(a["sq"])] = a["by"]
            ev = money_moved("gebot", "bank", a["bid"]) + room.move_piece(pid, f"hand-{a['by']}", up=True) + [
                {"type": "NOTE", "text": "🔨 Verkauft! %s geht für %s an {p%d}." % (NAME[a["sq"]], m(a["bid"]), a["by"]),
                 "you": {str(a["by"]): f"🔨 Verkauft! {NAME[a['sq']]} gehört dir – für {m(a['bid'])}."}}]
        self._carry_on(g)
        return ev if g["phase"] == "roll" else self._next(room, ev)

    def _decline(self, room, seat) -> List[dict]:
        """Becher weitergegeben, ohne zu kaufen: Die Urkunde kommt unter den Hammer."""
        g, s = room.game, room.game["sale"]
        if not room.settings().get("auction", True):
            ev = self._clear_table(room)
            self._carry_on(g)
            return ev if g["phase"] == "roll" else self._next(room, ev)
        ev = self._end_trade(room) + self._put_card(room)
        g["cash"][str(seat)] += s["paid"]
        ev += money_moved(f"pay-{seat}", f"cash-{seat}", s["paid"]) + room.move_piece(f"deed{s['sq']}", "auction", up=True)
        g["sale"] = None
        g["phase"], g["auction"] = "auction", {"sq": s["sq"], "bid": 0, "by": None, "ends": time.time() + FIRST_BID_SEC}
        return ev + [{"type": "NOTE", "text": f"🔨 {NAME[s['sq']]} wird versteigert! Tippt einen Schein an, um zu bieten."}]

    def _bid(self, room, seat, amount) -> Optional[List[dict]]:
        g, a = room.game, room.game["auction"]
        bid, me = a["bid"] + amount, str(seat)
        if bid > g["cash"][me] or amount > MAX_RAISE:                       # ein Tipp daneben soll nicht 500 kosten
            return None
        ev = []
        if a["by"] is not None:                                             # überboten: Geld zurück
            g["cash"][str(a["by"])] += a["bid"]
            ev = money_moved("gebot", f"cash-{a['by']}", a["bid"])
        g["cash"][me] -= bid
        a.update(bid=bid, by=seat, ends=time.time() + HAMMER_SEC)
        return ev + money_moved(f"cash-{seat}", "gebot", bid)

    # ---------- Geld ----------
    def _demand(self, room, c) -> List[dict]:
        g = room.game
        ev = self._end_trade(room)
        g["claims"].remove(c)
        if g["sale"] and g["turn"] == c["from"] and g["sale"]["paid"]:      # erst die Miete: Anzahlung zurück
            g["cash"][str(c["from"])] += g["sale"]["paid"]
            ev += money_moved(f"pay-{c['from']}", f"cash-{c['from']}", g["sale"]["paid"])
            g["sale"]["paid"] = 0
        g["debt"] = {"from": c["from"], "to": c["owner"], "amount": c["amount"], "paid": 0, "why": NAME[c["sq"]]}
        # Urkunde kurz hinhalten, dann zurück in die Hand (die Regeln lassen sie liegen, wo sie war)
        return ev + room.move_piece(f"deed{c['sq']}", f"hand-{c['owner']}", up=True) + [
            {"type": "NOTE", "text": "☝️ {p%d}: „%s – %s Miete, bitte!“" % (c["owner"], NAME[c["sq"]], m(c["amount"]))}]

    def _pay(self, room, seat, hit, action) -> Optional[List[dict]]:
        g = room.game
        frm, to, cash = hit["from"], hit["to"], g["cash"]
        me = str(seat)
        if action.get("exact") is not None:
            if "exact" not in hit:
                return None
            amount = hit["exact"]
        else:
            amount = action.get("note")
            if type(amount) is not int or amount not in NOTES:
                return None
        t = g["trade"]
        if frm.startswith("bid-"):                                          # von der Matte zurücknehmen
            sd = self.side(t, seat)
            if amount > t["bid"][sd]:
                return None
            t["bid"][sd] -= amount
            cash[me] += amount
            self._changed(g)
            return money_moved(frm, to, amount) + self._tidy_trade(room)
        if amount > cash[me]:
            return None
        if to == "gebot":
            return self._bid(room, seat, amount)
        ev = []
        if to.startswith("place-"):
            ev = self._open_trade(room, seat, int(to[6:]))
            to = f"bid-{seat}-me"
            t = g["trade"]
        if to == "bank" and not g["debt"]:                                  # Kaution: gewechselt wird sofort
            if amount < BAIL:
                return None
            cash[me] -= BAIL
            return money_moved(frm, to, BAIL) + self._leave_jail(room, seat)
        cash[me] -= amount
        ev += money_moved(frm, to, amount)
        if to.startswith("bid-"):
            t["bid"][self.side(t, seat)] += amount
            self._changed(g)
            return ev
        if g["debt"] and g["debt"]["from"] == seat:
            d = g["debt"]
            d["paid"] += amount
            if d["paid"] < d["amount"]:
                return ev
            ev += self._settle(g, d)
            # außer der Reihe zum Bezahlen gehandelt: fertig, der Spieler am Zug soll nicht warten müssen
            return ev + (self._end_trade(room) if g["trade"] and g["trade"]["a"] != g["turn"] else [])
        s = g["sale"]
        s["paid"] += amount
        if s["paid"] < PRICE[s["sq"]]:
            return ev
        change = s["paid"] - PRICE[s["sq"]]
        cash[me] += change
        g["owner"][str(s["sq"])], g["sale"] = seat, None
        self._carry_on(g)
        return ev + money_moved(to, "bank", PRICE[s["sq"]]) + money_moved(to, frm, change) \
            + room.move_piece(f"deed{s['sq']}", f"hand-{seat}", up=True) \
            + [{"type": "NOTE", "text": "{p%d} kauft %s." % (seat, NAME[s["sq"]]), "you": {me: f"{NAME[s['sq']]} gehört dir!"}}]

    def _settle(self, g, d) -> List[dict]:
        change = d["paid"] - d["amount"]
        g["cash"][str(d["from"])] += change
        g["debt"] = None
        if g["target"] is None:
            g["text"] = None
        ev = []
        if d["to"] is not None:
            g["cash"][str(d["to"])] += d["amount"]
            ev = money_moved(f"pay-{d['to']}", f"cash-{d['to']}", d["amount"])
        for s, n in (d.get("each") or {}).items():
            g["cash"][s] += n
            ev += money_moved("bank", f"cash-{s}", n)
        return ev + money_moved("bank" if d["to"] is None else f"pay-{d['to']}", f"cash-{d['from']}", change)

    def _clear_table(self, room) -> List[dict]:
        """Nicht gekaufte Urkunde und Karte zurück zur Bank, angezahltes Geld zurück, Handel abbrechen."""
        g = room.game
        ev, s = self._end_trade(room) + self._put_card(room), g["sale"]
        if s:
            g["cash"][str(g["turn"])] += s["paid"]
            ev += money_moved(f"pay-{g['turn']}", f"cash-{g['turn']}", s["paid"])
            ev += room.move_piece(f"deed{s['sq']}", "deck", up=True)
            g["sale"] = None
        return ev

    # ---------- Zugwechsel, Ende ----------
    def _next(self, room, ev) -> List[dict]:
        g = room.game
        order = g["seats"]
        k = order.index(g["turn"])
        for n in range(1, len(order) + 1):
            s = order[(k + n) % len(order)]
            if s not in g["out"]:
                break
        if order.index(s) <= k:
            g["round"] += 1
            limit = room.settings().get("rounds", 0)
            if limit and g["round"] > limit:                                # kurz warten: Die letzte Miete darf noch verlangt werden
                g.update(phase="last", target=None, doubles=0, text=None, closing=time.time() + LAST_CALL_SEC)
                return ev
        g.update(turn=s, phase="roll", doubles=0, target=None, dice=None, text=None, near=None, back=False, deck=None)
        return ev

    def _finish(self, room, text) -> List[dict]:
        g = room.game
        ranking = sorted(self.alive(g), key=lambda s: -self.wealth(g, s))
        best = self.wealth(g, ranking[0])
        winners = [s for s in ranking if self.wealth(g, s) == best]
        g.update(phase="over", turn=None, debt=None, claims=[], finished=ranking + g["out"][::-1],
                 result={"winners": winners, "text": f"{text} ({m(best)})"})
        room.status = "finished"
        return []

    def _give_up(self, room, seat) -> List[dict]:
        g = room.game
        d, me, name = g["debt"], str(seat), f"cash-{seat}"
        ev = (self._clear_table(room) if g["turn"] == seat else self._end_trade(room)) + self._raze(room, seat, self.deeds_of(g, seat))
        rest, paid = g["cash"][me], d["paid"]                               # was er hat und was er schon hingelegt hat
        g["cash"][me] = 0
        if d["to"] is not None:
            g["cash"][str(d["to"])] += rest + paid
            ev += money_moved(f"pay-{d['to']}", f"cash-{d['to']}", paid) + money_moved(name, f"cash-{d['to']}", rest)
        else:
            ev += money_moved(name, "bank", rest)
            pot = rest + paid
            for s, n in (d.get("each") or {}).items():                      # Karte „für jeden“: so weit es reicht
                n = min(n, pot)
                pot -= n
                g["cash"][s] += n
                ev += money_moved("bank", f"cash-{s}", n)
        for i in self.deeds_of(g, seat):                                    # an den Gläubiger, sonst unbelastet zurück an die Bank
            if d["to"] is None:
                del g["owner"][str(i)]
                if i in g["mort"]:
                    g["mort"].remove(i)
                room.pieces[f"deed{i}"]["face"] = f"d{i}"
                ev += room.move_piece(f"deed{i}", "deck", up=True)
            else:
                g["owner"][str(i)] = d["to"]
                ev += room.move_piece(f"deed{i}", f"hand-{d['to']}", up=True)
        for p in [p for p, s in g["free"].items() if s == seat]:
            if d["to"] is None:
                del g["free"][p]
                ev += self._under(room, p)
            else:
                g["free"][p] = d["to"]
                ev += room.move_piece(p, f"keep-{d['to']}", up=True)
        g["debt"] = None
        g["jail"].pop(me, None)
        g["claims"] = [c for c in g["claims"] if seat not in (c["from"], c["owner"])]
        g["out"].append(seat)
        ev += room.move_piece(f"token{seat}", "box") + [{"type": "NOTE", "text": "{p%d} ist pleite und räumt die Figur ab." % seat,
                                                               "you": {me: "Du bist pleite. Deine Figur liegt in der Schachtel."}}]
        if len(self.alive(g)) == 1:
            return ev + self._finish(room, "Alle anderen sind pleite")
        return self._next(room, ev) if g["turn"] == seat and g["phase"] != "last" else ev

    # ---------- Handel ----------
    def _open_trade(self, room, a, b) -> List[dict]:
        ev = self._put_card(room) if room.game["target"] is None else []        # Matte liegt auf der Brettmitte
        room.game["trade"] = {"a": a, "b": b, "bid": {"me": 0, "you": 0}, "ok": [], "no": []}
        return ev

    @staticmethod
    def _changed(g) -> None:
        """Etwas auf der Matte ist anders: Kein Handschlag gilt mehr, ein Angebot des Computers bekommt neue Zeit."""
        g["trade"].update(ok=[], no=[])
        if "ends" in g["trade"]:
            g["trade"]["ends"] = time.time() + OFFER_SEC

    def _offer(self, room, seat, a) -> Optional[List[dict]]:
        g, other = room.game, a["with"]
        if not set(a["give"]) <= set(self.goods(room, seat)) or not set(a["want"]) <= set(self.goods(room, other)) \
                or not 0 <= a["money"] <= g["cash"][str(seat)]:
            return None
        ev = self._open_trade(room, seat, other)
        for p in a["give"]:
            ev += room.move_piece(p, f"mat-{seat}-me", up=True)
        for p in a["want"]:
            ev += room.move_piece(p, f"mat-{seat}-you", up=True)
        g["cash"][str(seat)] -= a["money"]
        g["trade"]["bid"]["me"] = a["money"]
        g["trade"].update(ok=[seat], ends=time.time() + OFFER_SEC)
        g["offered"][f"{seat}-{a['group']}"] = g["round"]
        return ev + money_moved(f"cash-{seat}", f"bid-{seat}-me", a["money"]) + [
            {"type": "NOTE", "text": "🤝 {p%d} möchte mit {p%d} handeln." % (seat, other),
             "you": {str(other): "🤝 {p%d} macht dir ein Angebot. 🤝 = einverstanden, ✋ = nein danke." % seat}}]

    def _tidy_trade(self, room) -> List[dict]:
        """Alles zurückgenommen → der Handel ist vorbei."""
        if room.game["trade"] and self.mat_empty(room, room.game["trade"]):
            room.game["trade"] = None
        return []

    def _end_trade(self, room) -> List[dict]:
        g, ev = room.game, []
        t = g["trade"]
        if not t:
            return ev
        for s, sd in ((t["a"], "me"), (t["b"], "you")):
            for p in self.on_mat(room, t, sd):
                ev += room.move_piece(p, self.home(p, s), up=True)
            g["cash"][str(s)] += t["bid"][sd]
            ev += money_moved(f"bid-{t['a']}-{sd}", f"cash-{s}", t["bid"][sd])
        g["trade"] = None
        return ev

    def fees(self, room, t, side) -> int:
        """Zinsen, die diese Seite für belastete Urkunden zahlt, die sie bekommt (10 % der Hypothek)."""
        got = self.on_mat(room, t, "you" if side == "me" else "me")
        return sum(interest(int(p[4:])) for p in got if is_deed(p) and int(p[4:]) in room.game["mort"])

    def _deal(self, room) -> List[dict]:
        g, ev = room.game, []
        t = g["trade"]
        for s, sd, od in ((t["a"], "me", "you"), (t["b"], "you", "me")):
            if g["cash"][str(s)] + t["bid"][od] < self.fees(room, t, sd):
                t.update(ok=[], no=[])
                return [{"type": "NOTE", "text": "🏦 {p%d} kann die Zinsen für die Hypothek nicht zahlen." % s,
                         "you": {str(s): "🏦 Dein Geld reicht nicht für die Zinsen auf die Hypothek."}}]
        fees = {t["a"]: self.fees(room, t, "me"), t["b"]: self.fees(room, t, "you")}
        goods = {sd: self.on_mat(room, t, sd) for sd in ("me", "you")}
        for sd, to in (("me", t["b"]), ("you", t["a"])):
            for p in goods[sd]:
                if is_deed(p):
                    g["owner"][p[4:]] = to
                else:
                    g["free"][p] = to
                ev += room.move_piece(p, self.home(p, to), up=True)
            g["cash"][str(to)] += t["bid"][sd] - fees[to]
            ev += money_moved(f"bid-{t['a']}-{sd}", f"cash-{to}", t["bid"][sd]) + money_moved(f"cash-{to}", "bank", fees[to])
        moved = goods["me"] + goods["you"]
        g["claims"] = [c for c in g["claims"] if f"deed{c['sq']}" not in moved]
        g["trade"] = None
        return ev + [{"type": "NOTE", "text": "🤝 {p%d} und {p%d} sind sich einig." % (t["a"], t["b"]),
                      "you": {str(s): "🤝 Abgemacht!" for s in (t["a"], t["b"])}}]

    # ---------- Ansicht ----------
    def view(self, room, seat) -> dict:
        g = room.game
        if not g:
            return {}
        v = {k: g[k] for k in ("seats", "turn", "phase", "round", "result")}
        if g["phase"] == "over":
            v["finished"] = g["finished"]
        t, d, sale, a = g["trade"], g["debt"], g["sale"], g["auction"]
        money = {f"cash-{s}": split(g["cash"][str(s)]) for s in g["seats"]}
        money["bank"] = BANK_NOTES
        if t:
            v["trade"] = {"a": t["a"], "b": t["b"], "ok": t["ok"], "no": t["no"]}
            for sd in ("me", "you"):
                money[f"bid-{t['a']}-{sd}"] = greedy(t["bid"][sd])
        if a:
            money["gebot"] = greedy(a["bid"])
            v["auction"] = {"sq": a["sq"], "bid": a["bid"], "by": a["by"], "name": NAME[a["sq"]], "price": PRICE[a["sq"]]}
        if sale:
            money[f"pay-{g['turn']}"] = greedy(sale["paid"])
            v["sale"] = {"seat": g["turn"], "price": PRICE[sale["sq"]] - sale["paid"]}
        if d:
            if d["to"] is not None:
                money[f"pay-{d['to']}"] = greedy(d["paid"])
            v["debt"] = {"from": d["from"], "to": d["to"], "left": d["amount"] - d["paid"]}
        v["money"] = money
        acts = self.actions(room, seat) if seat is not None else []
        v["moves"] = [{k: x[k] for k in ("piece", "to", "select", "walk", "quiet") if k in x} for x in acts if x["type"] == "move"]
        v["pays"] = [{k: x[k] for k in ("from", "to", "exact", "tap", "glow") if k in x} for x in acts if x["type"] == "pay"]
        v["taps"] = [x for x in acts if x.get("field")]
        v["can_pass"] = any(x["type"] == "pass" for x in acts)
        v["rolls_left"] = int(g["phase"] == "roll" and not d)
        v["anytime"] = True
        v["say"] = self._say(room, seat, acts)
        return v

    def _say(self, room, seat, acts) -> dict:
        g = room.game
        d, t, s, a = g["debt"], g["trade"], g["sale"], g["auction"]
        if g["phase"] == "over":
            return {}
        if a:
            now = "noch kein Gebot" if a["by"] is None else f"{m(a['bid'])} von dir" if a["by"] == seat else "%s von {p%d}" % (m(a["bid"]), a["by"])
            txt = f"🔨 {NAME[a['sq']]} (Wert {m(PRICE[a['sq']])}): {now}."
            return {"me": txt + f" Schein antippen = um so viel erhöhen (bis {m(MAX_RAISE)}).", "all": txt}
        if d:
            left = m(d["amount"] - d["paid"])
            if seat == d["from"]:
                who = "" if d["to"] is None else " an {p%d}" % d["to"]
                poor = g["cash"][str(seat)] < d["amount"] - d["paid"]
                txt = f"{d['why'].rstrip('.')}: {left}{who}. " + (
                    "Das reicht nicht: Häuser zurück in den Kasten, Urkunde zur Kasse (Hypothek), handeln – oder Figur in die rote Schachtel."
                    if poor else "Tipp dein Geld an.")
            else:
                who = "der Bank" if d["to"] is None else "dir" if d["to"] == seat else "{p%d}" % d["to"]
                txt = "{p%d} schuldet %s %s." % (d["from"], who, left)
            return {"me": txt, "all": txt}
        if t and seat in (t["a"], t["b"]):
            other = t["b"] if seat == t["a"] else t["a"]
            txt = "Handel mit {p%d}: " % other + (
                ("Das reicht nicht" + (f", es fehlen etwa {m(t['short'])}" if t.get("short") else "") + ". Leg etwas dazu, oder ✋ = abbrechen.")
                if other in t["no"] and seat in t["ok"] else
                "Dein Gegenüber hat eingeschlagen. 🤝 = einverstanden, ✋ = nein danke." if other in t["ok"] and seat not in t["ok"]
                else "Du hast eingeschlagen …" if seat in t["ok"] else "legt hin, was ihr tauschen wollt, dann schlagt ein.")
            return {"me": txt, "all": txt}
        if g["phase"] == "last":
            return {"me": "🏁 Letzte Runde vorbei – gleich wird gezählt.", "all": "🏁 Letzte Runde vorbei – gleich wird gezählt."}
        if seat == g["turn"]:
            txt = (g["text"] + " ") if g["text"] else ""
            if s:
                txt = f"{NAME[s['sq']]} ist frei: {m(PRICE[s['sq']] - s['paid'])}. Tipp dein Geld an – oder gib den Becher weiter" + (
                    ", dann wird versteigert." if room.settings().get("auction", True) else ".")
            elif g["phase"] == "draw":
                txt = f"{DECK_NAME[g['deck']]}: Tipp auf den Stapel."
            elif g["phase"] == "move":
                txt += "Setz deine Figur in die Zelle." if g["target"] == "jail" else \
                    "Zieh deine Figur." if txt else f"{sum(g['dice'] or [0])} Felder: Zieh deine Figur."
            elif g["phase"] == "roll" and str(seat) in g["jail"]:
                card = any(x.get("to") == "jail" for x in acts)
                txt = f"Du sitzt (Versuch {g['jail'][str(seat)] + 1} von 3): Würfle einen Pasch" + (
                    f" oder tipp dein Geld an ({m(BAIL)})" if g["cash"][str(seat)] >= BAIL else "") + (
                    ", oder leg die Freikarte auf die Zelle." if card else ".")
            elif g["phase"] == "roll":
                txt += "Pasch! Würfle noch einmal." if g["doubles"] else "Du bist dran – nimm den Becher."
            else:
                txt += ("Kein Pasch. " if str(seat) in g["jail"] and g["dice"] and not g["text"] and g["jail"][str(seat)] else "") + "Gib den Becher weiter."
            if g["phase"] in ("roll", "act") and not s and any(str(x.get("to", "")).startswith("b") and x["to"] != "bank" for x in acts):
                txt += " 🏠 Du kannst bauen."
            return {"me": txt, "all": txt}
        txt = "{p%d} ist dran." % g["turn"]
        if g["text"]:
            txt = "{p%d}: %s" % (g["turn"], g["text"])
        return {"me": txt, "all": txt}
