"""Monopoly zum Anfassen – alles passiert mit Gegenständen auf dem Tisch, ohne Dialoge.

Stand (0.1, Prototyp für Geld, Miete und Handel): würfeln, ziehen, kaufen, Miete einfordern, Steuern, handeln, aufgeben.
Es fehlen noch: Versteigerung, Häuser, Hypothek, Ereigniskarten, Gefängnis.

- Kaufen: Wer auf einem freien Grundstück landet, bekommt die Urkunde hingelegt; Geld davor legen = kaufen,
  Becher weitergeben (oder bei Pasch weiterwürfeln) = nicht kaufen.
- Miete gibt es nur, wenn der Besitzer sie einfordert: Er hält dem Schuldner die Urkunde hin (zu dessen Platz ziehen).
  Der Spielstand verrät es ihm nicht. Würfelt ein anderer als der Schuldner, ist die Miete verschlafen.
- Handeln (nur im eigenen Zug, oder wenn man Schulden hat): eigene Urkunde oder Schein zum Platz eines anderen ziehen,
  oder dessen Urkunde auf die Tischmitte. Dann legen und nehmen beide, bis beide den Handschlag antippen.
- Wer nicht zahlen kann und nichts mehr verkauft bekommt, legt seine Figur in die Schachtel.

game: cash/owner/… nur einfache Werte mit Text-Schlüsseln (wird als JSON gespeichert).
"""
from typing import List, Optional

from tabletop_server.money import NOTES, greedy, money_moved, split
from tabletop_server.rules import GameRules

from board import DEEDS, KIND, NAME, PRICE, group_of, rent

START, SALARY = 1500, 200
BANK_NOTES = {str(n): 8 for n in NOTES}


def m(amount: int) -> str:
    return f"{amount:,}".replace(",", ".") + " M"


class MonopolyRules(GameRules):
    min_players = 2
    settings_schema = {
        "rounds": {"default": 0, "label": "Spieldauer", "choices": [0, 10, 20, 30],
                   "labels": {"0": "ohne Ende", "10": "10 Runden", "20": "20 Runden", "30": "30 Runden"},
                   "hint": "Nach der letzten Runde gewinnt, wer am meisten besitzt."},
    }
    conformance_settings = {"rounds": 20}

    # ---------- Aufbau ----------
    def setup(self, room) -> List[dict]:
        seats = sorted(x.seat for x in room.members.values() if x.seat is not None)
        ev = []
        for pid, spec in room.layout["pieces"].items():
            if pid.startswith("deed"):
                room.pieces[pid]["face"] = "d" + pid[4:]
            ev += room.move_piece(pid, spec["field"], reason="reset")
            if pid.startswith("token") and spec["seat"] not in seats:
                ev += room.move_piece(pid, "box", reason="reset")
            if "order" in spec:
                room.pieces[pid]["order"] = spec["order"]
        room.game = {"seats": seats, "turn": seats[0], "phase": "roll", "round": 1, "dice": None, "doubles": 0, "target": None,
                     "pos": {str(s): 0 for s in seats}, "cash": {str(s): START for s in seats}, "owner": {}, "sale": None,
                     "claims": [], "debt": None, "trade": None, "out": [], "result": None}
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

    def wealth(self, g, seat) -> int:
        return g["cash"][str(seat)] + sum(PRICE[i] for i in self.deeds_of(g, seat))

    @staticmethod
    def in_hand(room, i, seat) -> bool:
        return room.pieces[f"deed{i}"]["field"] == f"hand-{seat}"

    def may_start_trade(self, g, seat) -> bool:
        if g["trade"] or (g["debt"] and g["debt"]["from"] != seat):
            return False
        return g["turn"] == seat or bool(g["debt"])

    @staticmethod
    def side(t, seat) -> Optional[str]:
        return "me" if seat == t["a"] else "you" if seat == t["b"] else None

    def on_mat(self, room, t, side) -> List[int]:
        return [i for i in DEEDS if room.pieces[f"deed{i}"]["field"] == f"mat-{t['a']}-{side}"]

    def mat_empty(self, room, t) -> bool:
        return not (t["bid"]["me"] or t["bid"]["you"] or self.on_mat(room, t, "me") or self.on_mat(room, t, "you"))

    # ---------- Was darf ein Platz gerade? ----------
    def actions(self, room, seat) -> List[dict]:
        g = room.game or {}
        if not g or g["phase"] == "over" or seat not in self.alive(g):
            return []
        out, d, t, mine = [], g["debt"], g["trade"], g["turn"] == seat
        cash, home = g["cash"][str(seat)], f"cash-{seat}"

        if d and d["from"] == seat:                                         # Schulden
            left = d["amount"] - d["paid"]
            to = "bank" if d["to"] is None else f"pay-{d['to']}"
            out.append({"type": "pay", "from": home, "to": to, **({"exact": left} if cash >= left else {})})
            if cash < left:
                out.append({"type": "move", "piece": f"token{seat}", "to": "box", "select": True})
        if mine and not d:
            if g["phase"] == "roll":
                out.append({"type": "roll"})
            elif g["phase"] == "move":
                out.append({"type": "move", "piece": f"token{seat}", "to": f"s{g['target']}", "walk": True})
            elif g["phase"] == "act":
                out.append({"type": "pass"})
            if g["sale"]:
                left = PRICE[g["sale"]["sq"]] - g["sale"]["paid"]
                out.append({"type": "pay", "from": home, "to": f"pay-{seat}", **({"exact": left} if cash >= left else {"tap": False})})
        if not d:                                                           # Miete einfordern
            for c in g["claims"]:
                if c["owner"] == seat and self.in_hand(room, c["sq"], seat):
                    out.append({"type": "move", "piece": f"deed{c['sq']}", "to": f"place-{c['from']}", "select": True})
        if self.may_start_trade(g, seat):
            for o in self.alive(g):
                if o == seat:
                    continue
                out += [{"type": "move", "piece": f"deed{i}", "to": f"place-{o}", "select": True}
                        for i in self.deeds_of(g, seat) if self.in_hand(room, i, seat)]
                out += [{"type": "move", "piece": f"deed{i}", "to": f"mat-{seat}-you", "select": True}
                        for i in self.deeds_of(g, o) if self.in_hand(room, i, o)]
                if cash:
                    out.append({"type": "pay", "from": home, "to": f"place-{o}", "tap": False})
        if t and self.side(t, seat):
            me, a = self.side(t, seat), t["a"]
            for s, sd in ((a, "me"), (t["b"], "you")):                     # eigene legen, fremde wünschen, alles zurücknehmen
                out += [{"type": "move", "piece": f"deed{i}", "to": f"mat-{a}-{sd}", "select": True}
                        for i in self.deeds_of(g, s) if self.in_hand(room, i, s)]
                out += [{"type": "move", "piece": f"deed{i}", "to": f"hand-{s}", "select": True} for i in self.on_mat(room, t, sd)]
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
        d, t = g["debt"], g["trade"]
        out = [d["from"]] if d else [g["turn"]]
        if t:
            for s in (t["a"], t["b"]):
                if self.auto(room, s):
                    if self.waiting_for(room, s):
                        out.insert(0, s)
                elif s not in out:
                    out.append(s)
        if not d:
            out += [c["owner"] for c in g["claims"] if c["owner"] not in out and self.auto(room, c["owner"])
                    and self.in_hand(room, c["sq"], c["owner"])]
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
            return [{"type": "NOTE", "text": "{p%d} schüttelt den Kopf – da fehlen etwa %s." % (seat, m(self.missing(room, seat)))}]
        if not legal:
            return None
        if t == "pass":
            return self._next(room, self._clear_table(room))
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
        g = room.game
        ev = self._clear_table(room)
        for c in [c for c in g["claims"] if c["from"] != seat]:             # ein anderer würfelt: zu spät
            g["claims"].remove(c)
            ev.append({"type": "NOTE", "text": "😴 {p%d} hat die Miete für %s verschlafen." % (c["owner"], NAME[c["sq"]]),
                       "you": {str(c["owner"]): f"😴 Du hast die Miete für {NAME[c['sq']]} verschlafen ({m(c['amount'])})."}})
        g["dice"] = list(values)
        g["doubles"] = g["doubles"] + 1 if values[0] == values[1] else 0
        g["phase"], g["target"] = "move", (g["pos"][str(seat)] + sum(values)) % 40
        return ev

    def _move(self, room, seat, piece, to) -> List[dict]:
        g = room.game
        if piece.startswith("token"):
            return self._give_up(room, seat) if to == "box" else self._walk(room, seat)
        i = int(piece[4:])
        if to.startswith("place-"):
            other = int(to[6:])
            claim = next((c for c in g["claims"] if c["sq"] == i and c["owner"] == seat and c["from"] == other), None)
            if claim and not g["debt"]:
                return self._demand(room, claim)
            self._open_trade(g, seat, other)
            to = f"mat-{seat}-me"
        elif to.startswith("mat-") and not g["trade"]:
            self._open_trade(g, seat, g["owner"][str(i)])
        g["trade"].update(ok=[], no=[])
        return room.move_piece(piece, to, up=True) + self._tidy_trade(room)

    def _walk(self, room, seat) -> List[dict]:
        g = room.game
        old, new = g["pos"][str(seat)], g["target"]
        steps = (new - old) % 40
        ev = room.move_piece(f"token{seat}", f"s{new}", path=[f"s{(old + k) % 40}" for k in range(1, steps + 1)], walk=True)
        g["pos"][str(seat)], g["target"] = new, None
        if new < old:
            g["cash"][str(seat)] += SALARY
            ev += money_moved("bank", f"cash-{seat}", SALARY)
        g["phase"] = "roll" if 0 < g["doubles"] < 3 else "act"
        own = g["owner"].get(str(new))
        if KIND[new] == "tax":
            g["debt"] = {"from": seat, "to": None, "amount": PRICE[new], "paid": 0, "why": NAME[new]}
        elif new in DEEDS and own is None:
            g["sale"] = {"sq": new, "paid": 0}
            ev += room.move_piece(f"deed{new}", f"sale-{seat}", up=True)
        elif own is not None and own != seat:
            g["claims"] = [c for c in g["claims"] if c["sq"] != new]
            g["claims"].append({"from": seat, "owner": own, "sq": new, "amount": rent(new, g["owner"], sum(g["dice"]))})
        return ev

    def _demand(self, room, c) -> List[dict]:
        g = room.game
        ev = self._end_trade(room)
        g["claims"].remove(c)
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
            if isinstance(amount, bool) or amount not in NOTES:
                return None
        t = g["trade"]
        if frm.startswith("bid-"):                                          # von der Matte zurücknehmen
            sd = self.side(t, seat)
            if amount > t["bid"][sd]:
                return None
            t["bid"][sd] -= amount
            cash[me] += amount
            t.update(ok=[], no=[])
            return money_moved(frm, to, amount) + self._tidy_trade(room)
        if amount > cash[me]:
            return None
        if to.startswith("place-"):
            self._open_trade(g, seat, int(to[6:]))
            to = f"bid-{seat}-me"
            t = g["trade"]
        cash[me] -= amount
        ev = money_moved(frm, to, amount)
        if to.startswith("bid-"):
            t["bid"][self.side(t, seat)] += amount
            t.update(ok=[], no=[])
            return ev
        if g["debt"] and g["debt"]["from"] == seat:
            d = g["debt"]
            d["paid"] += amount
            return ev + self._settle(g, d) if d["paid"] >= d["amount"] else ev
        s = g["sale"]
        s["paid"] += amount
        if s["paid"] < PRICE[s["sq"]]:
            return ev
        change = s["paid"] - PRICE[s["sq"]]
        cash[me] += change
        g["owner"][str(s["sq"])], g["sale"] = seat, None
        return ev + money_moved(to, "bank", PRICE[s["sq"]]) + money_moved("bank", frm, change) \
            + room.move_piece(f"deed{s['sq']}", f"hand-{seat}", up=True) \
            + [{"type": "NOTE", "text": "{p%d} kauft %s." % (seat, NAME[s["sq"]]), "you": {me: f"{NAME[s['sq']]} gehört dir!"}}]

    def _settle(self, g, d) -> List[dict]:
        change = d["paid"] - d["amount"]
        g["cash"][str(d["from"])] += change
        g["debt"] = None
        ev = []
        if d["to"] is not None:
            g["cash"][str(d["to"])] += d["amount"]
            ev = money_moved(f"pay-{d['to']}", f"cash-{d['to']}", d["amount"])
        return ev + money_moved("bank", f"cash-{d['from']}", change)

    def _clear_table(self, room) -> List[dict]:
        """Nicht gekaufte Urkunde zurück zur Bank, angezahltes Geld zurück, Handel abbrechen."""
        g = room.game
        ev, s = self._end_trade(room), g["sale"]
        if s:
            g["cash"][str(g["turn"])] += s["paid"]
            ev += money_moved(f"pay-{g['turn']}", f"cash-{g['turn']}", s["paid"])
            ev += room.move_piece(f"deed{s['sq']}", "deck", up=True)
            g["sale"] = None
        return ev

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
            if limit and g["round"] > limit:
                return ev + self._finish(room, f"{limit} Runden gespielt – das größte Vermögen gewinnt")
        g.update(turn=s, phase="roll", doubles=0, target=None, dice=None)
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
        ev = self._end_trade(room)
        d, me, name = g["debt"], str(seat), f"cash-{seat}"
        rest = g["cash"][me] + d["paid"]
        g["cash"][me] = 0
        if d["to"] is not None:
            g["cash"][str(d["to"])] += rest
            ev += money_moved(name, f"cash-{d['to']}", rest)
        else:
            ev += money_moved(name, "bank", rest)
        if g["sale"] and g["turn"] == seat:
            ev += self._clear_table(room)
        for i in self.deeds_of(g, seat):
            if d["to"] is None:
                del g["owner"][str(i)]
                ev += room.move_piece(f"deed{i}", "deck", up=True)
            else:
                g["owner"][str(i)] = d["to"]
                ev += room.move_piece(f"deed{i}", f"hand-{d['to']}", up=True)
        g["debt"] = None
        g["claims"] = [c for c in g["claims"] if seat not in (c["from"], c["owner"])]
        g["out"].append(seat)
        ev += room.move_piece(f"token{seat}", "box") + [{"type": "NOTE", "text": "{p%d} ist pleite und räumt die Figur ab." % seat}]
        if len(self.alive(g)) == 1:
            return ev + self._finish(room, "Alle anderen sind pleite")
        return self._next(room, ev) if g["turn"] == seat else ev

    # ---------- Handel ----------
    @staticmethod
    def _open_trade(g, a, b) -> None:
        g["trade"] = {"a": a, "b": b, "bid": {"me": 0, "you": 0}, "ok": [], "no": []}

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
            for i in self.on_mat(room, t, sd):
                ev += room.move_piece(f"deed{i}", f"hand-{s}", up=True)
            g["cash"][str(s)] += t["bid"][sd]
            ev += money_moved(f"bid-{t['a']}-{sd}", f"cash-{s}", t["bid"][sd])
        g["trade"] = None
        return ev

    def _deal(self, room) -> List[dict]:
        g, ev = room.game, []
        t = g["trade"]
        goods = {sd: self.on_mat(room, t, sd) for sd in ("me", "you")}
        for sd, to in (("me", t["b"]), ("you", t["a"])):
            for i in goods[sd]:
                g["owner"][str(i)] = to
                ev += room.move_piece(f"deed{i}", f"hand-{to}", up=True)
            g["cash"][str(to)] += t["bid"][sd]
            ev += money_moved(f"bid-{t['a']}-{sd}", f"cash-{to}", t["bid"][sd])
        moved = goods["me"] + goods["you"]
        g["claims"] = [c for c in g["claims"] if c["sq"] not in moved]
        g["trade"] = None
        return ev + [{"type": "NOTE", "text": "🤝 {p%d} und {p%d} sind sich einig." % (t["a"], t["b"])}]

    def worth(self, g, i, seat) -> int:
        """Was ein Grundstück einem Platz wert ist: mehr, wenn es die Gruppe voranbringt."""
        have = sum(1 for j in group_of(i) if j != i and g["owner"].get(str(j)) == seat)
        full = have == len(group_of(i)) - 1
        return round(PRICE[i] * (2.0 if full and KIND[i] == "street" else 1 + 0.15 * have))

    def missing(self, room, seat) -> int:
        """Wie viel dem Computer am Angebot fehlt (≤ 0: er schlägt ein)."""
        g = room.game
        t = g["trade"]
        me = self.side(t, seat)
        you = "you" if me == "me" else "me"
        other = t["b"] if me == "me" else t["a"]
        gives = t["bid"][me] + sum(max(self.worth(g, i, seat), self.worth(g, i, other)) for i in self.on_mat(room, t, me))
        gets = t["bid"][you] + sum(self.worth(g, i, seat) for i in self.on_mat(room, t, you))
        return -((gets - round(gives * 1.1)) // 10) * 10

    # ---------- Computer ----------
    def bot_action(self, room, seat) -> Optional[dict]:
        g, acts = room.game, self.actions(room, seat)
        if g["trade"] and self.side(g["trade"], seat) and self.waiting_for(room, seat):
            real_bot = room.member_at(seat) is not None and room.member_at(seat).is_bot      # für Abwesende nichts verkaufen
            return {"type": "shake"} if real_bot and self.missing(room, seat) <= 0 else {"type": "nope"}
        if g["debt"] and g["debt"]["from"] == seat:
            return next((a for a in acts if a.get("exact")), None) or \
                next((a for a in acts if a["type"] == "move" and a["to"] == "box"), None)
        for c in g["claims"]:
            if c["owner"] == seat and not g["debt"] and self.in_hand(room, c["sq"], seat):
                return {"type": "move", "piece": f"deed{c['sq']}", "to": f"place-{c['from']}"}
        if g["turn"] != seat:
            return None
        if g["sale"]:
            i = g["sale"]["sq"]
            reserve = 50 if any(g["owner"].get(str(j)) == seat for j in group_of(i)) else 150
            buy = next((a for a in acts if a["type"] == "pay" and a.get("exact")), None)
            if buy and g["cash"][str(seat)] - buy["exact"] >= reserve:
                return buy
        return next((a for a in acts if a["type"] in ("roll", "pass") or a.get("walk")), None)

    def bot_pause(self, room, seat, action) -> float:
        """Bevor ein Computer würfelt, haben Menschen Zeit, ihre Miete zu verlangen."""
        g = room.game
        waits = any(c["from"] != seat and not self.auto(room, c["owner"]) for c in g["claims"])
        return 7.0 if action["type"] == "roll" and waits else 0.0

    # ---------- Ansicht ----------
    def view(self, room, seat) -> dict:
        g = room.game
        if not g:
            return {}
        v = {k: g[k] for k in ("seats", "turn", "phase", "round", "result")}
        if g["phase"] == "over":
            v["finished"] = g["finished"]
        t, d, sale = g["trade"], g["debt"], g["sale"]
        money = {f"cash-{s}": split(g["cash"][str(s)]) for s in g["seats"]}
        money["bank"] = BANK_NOTES
        if t:
            v["trade"] = {"a": t["a"], "b": t["b"], "ok": t["ok"], "no": t["no"]}
            for sd in ("me", "you"):
                money[f"bid-{t['a']}-{sd}"] = greedy(t["bid"][sd])
        if sale:
            money[f"pay-{g['turn']}"] = greedy(sale["paid"])
            v["sale"] = {"seat": g["turn"], "price": PRICE[sale["sq"]] - sale["paid"]}
        if d:
            if d["to"] is not None:
                money[f"pay-{d['to']}"] = greedy(d["paid"])
            v["debt"] = {"from": d["from"], "to": d["to"], "left": d["amount"] - d["paid"]}
        v["money"] = money
        acts = self.actions(room, seat) if seat is not None else []
        v["moves"] = [{k: a[k] for k in ("piece", "to", "select", "walk") if k in a} for a in acts if a["type"] == "move"]
        v["pays"] = [{k: a[k] for k in ("from", "to", "exact", "tap") if k in a} for a in acts if a["type"] == "pay"]
        v["taps"] = [a for a in acts if a.get("field")]
        v["can_pass"] = any(a["type"] == "pass" for a in acts)
        v["rolls_left"] = int(g["phase"] == "roll" and not d)
        v["anytime"] = True
        v["say"] = self._say(g, seat)
        return v

    def _say(self, g, seat) -> dict:
        d, t, s = g["debt"], g["trade"], g["sale"]
        if g["phase"] == "over":
            return {}
        if d:
            left = m(d["amount"] - d["paid"])
            who = "die Bank" if d["to"] is None else "{p%d}" % d["to"]
            if seat == d["from"]:
                poor = g["cash"][str(seat)] < d["amount"] - d["paid"]
                txt = f"{d['why']}: {left} an {who}. " + (
                    "Das reicht nicht – verkauf etwas, oder leg deine Figur in die Schachtel." if poor else "Tipp dein Geld an.")
            else:
                txt = "{p%d} schuldet %s %s." % (d["from"], who.replace("die", "der"), left)
            return {"me": txt, "all": txt}
        if t and seat in (t["a"], t["b"]):
            other = t["b"] if seat == t["a"] else t["a"]
            txt = "Handel mit {p%d}: " % other + (
                "Dein Gegenüber hat eingeschlagen. Einverstanden? Tipp auf die Hände." if other in t["ok"] and seat not in t["ok"]
                else "Du hast eingeschlagen …" if seat in t["ok"] else "legt hin, was ihr tauschen wollt, dann schlagt ein.")
            return {"me": txt, "all": txt}
        if seat == g["turn"]:
            if s:
                txt = f"{NAME[s['sq']]} ist frei: {m(PRICE[s['sq']] - s['paid'])}. Tipp dein Geld an – oder " + (
                    "würfle weiter." if g["phase"] == "roll" else "gib den Becher weiter.")
            else:
                txt = {"roll": "Pasch! Würfle noch einmal." if g["doubles"] else "Du bist dran – nimm den Becher.",
                       "move": f"{sum(g['dice'] or [0])} Felder: Zieh deine Figur.", "act": "Gib den Becher weiter."}[g["phase"]]
            return {"me": txt, "all": txt}
        txt = "{p%d} ist dran." % g["turn"]
        return {"me": txt, "all": txt}
