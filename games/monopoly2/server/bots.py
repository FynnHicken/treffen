"""Computer am Monopoly-Tisch (Mixin für MonopolyRules). Bewertungen nach dem Vorbild von games/monopoly/server/bot_ai.py.

Echte Computer spielen das ganze Spiel. Für Abwesende macht der Computer nur das Nötigste (würfeln, ziehen, kaufen, zahlen):
Er bietet, baut und handelt nicht in ihrem Namen.
"""
import random
from typing import List, Optional

from board import BAIL, DEEDS, GROUP, KIND, PRICE, RENTS, STREETS, group_of, house_cost, interest, mortgage, redeem, rent

# Lohnt sich am meisten: oft betreten, großer Mietsprung je investierter Mark
PRIORITY = {"orange": 8, "rot": 7, "gelb": 6, "hellblau": 6, "pink": 5, "gruen": 4, "blau": 4, "braun": 2}
FREE_CARD_WORTH = 50
OFFER_PAUSE_ROUNDS = 6                # so viele Runden fragt ein Computer nicht wieder nach derselben Farbe


def real_bot(room, seat) -> bool:
    x = room.member_at(seat)
    return x is not None and x.is_bot


class Bots:
    # ---------- Einschätzen ----------
    @staticmethod
    def completes(g, i, seat, extra=()) -> bool:
        """Hätte `seat` mit diesem Feld (+ extra) die ganze Farbe?"""
        return KIND[i] == "street" and all(j == i or j in extra or g["owner"].get(str(j)) == seat for j in group_of(i))

    def full_group(self, g, i) -> bool:
        s = g["owner"].get(str(i))
        return KIND[i] == "street" and s is not None and all(g["owner"].get(str(j)) == s for j in group_of(i))

    def worst_rent(self, g, seat) -> int:
        """Höchste Miete, die `seat` gerade irgendwo zahlen müsste."""
        rents = [rent(i, g["owner"], 7, g["houses"]) for i in DEEDS
                 if g["owner"].get(str(i)) not in (None, seat) and i not in g["mort"]]
        return max(rents, default=0)

    def reserve(self, g, seat) -> int:
        """So viel Bargeld behält der Computer: früh wenig, sobald andere gebaut haben mehr."""
        return max(100, min(700, int(self.worst_rent(g, seat) * 0.6) + 50))

    def bonus(self, g, i, seat) -> float:
        """Zusatzwert: eigene Farbe voll machen (1), andere daran hindern (0,6), sonst ein bisschen."""
        if KIND[i] == "street":
            if self.completes(g, i, seat):
                return 1.0
            if any(self.completes(g, i, o) for o in self.alive(g) if o != seat):
                return 0.6
            return 0.25 if any(g["owner"].get(str(j)) == seat for j in group_of(i)) else 0.0
        if KIND[i] == "rail":
            return 0.15 * sum(1 for j in group_of(i) if g["owner"].get(str(j)) == seat)
        return 0.0

    def wants_to_buy(self, g, i, seat) -> bool:
        left, bonus = g["cash"][str(seat)] - PRICE[i], self.bonus(g, i, seat)
        if bonus >= 0.6:
            return left >= 50
        keep = self.reserve(g, seat)
        return left >= (min(keep, 150) if sum(1 for j in DEEDS if str(j) not in g["owner"]) > 18 else keep)

    # ---------- Versteigerung ----------
    def bid_limit(self, g, i, seat) -> int:
        bonus = self.bonus(g, i, seat)
        keep = 50 if bonus >= 0.6 else self.reserve(g, seat)
        return min(g["cash"][str(seat)] - keep, int(PRICE[i] * (0.85 + bonus * 0.5)))

    def bot_bid(self, room, seat) -> Optional[int]:
        """Welchen Schein legt der Computer drauf? None = er ist raus. (Für Abwesende wird nicht geboten.)"""
        g = room.game
        a = g["auction"]
        if not real_bot(room, seat) or not self.can_bid(g, seat):
            return None
        room_up = self.bid_limit(g, a["sq"], seat) - a["bid"]
        return next((n for n, need in ((50, 110), (20, 45), (10, 10)) if room_up >= need), None)

    # ---------- Handel ----------
    def worth(self, g, pid, seat, extra=()) -> int:
        """Was eine Urkunde oder Freikarte einem Platz wert ist: doppelt, wenn sie ihm eine Farbe voll macht."""
        if not pid.startswith("deed"):
            return FREE_CARD_WORTH
        i = int(pid[4:])
        have = sum(1 for j in group_of(i) if j != i and g["owner"].get(str(j)) == seat)
        base = PRICE[i] * (2.0 if self.completes(g, i, seat, extra) else 1 + 0.15 * have)
        return round(base - (redeem(i) + interest(i) if i in g["mort"] else 0))

    def missing(self, room, seat) -> int:
        """Wie viel dem Computer am Angebot fehlt (≤ 0: er schlägt ein)."""
        g = room.game
        t = g["trade"]
        me = self.side(t, seat)
        you = "you" if me == "me" else "me"
        other = t["b"] if me == "me" else t["a"]
        return self._missing(g, seat, other, self.on_mat(room, t, me), t["bid"][me], self.on_mat(room, t, you), t["bid"][you])

    def _missing(self, g, seat, other, give: List[str], pay: int, get: List[str], money: int) -> int:
        nums = lambda ps: [int(p[4:]) for p in ps if p.startswith("deed")]
        ng, nw = nums(give), nums(get)
        gives = pay + sum(max(self.worth(g, p, seat), self.worth(g, p, other, ng)) for p in give)
        gets = money + sum(self.worth(g, p, seat, nw) for p in get)
        return -((gets - round(gives * 1.1)) // 10) * 10

    def refuses(self, room, seat) -> bool:
        """Eine fertige Farbe gibt der Computer nicht her."""
        g = room.game
        return any(p.startswith("deed") and self.full_group(g, int(p[4:])) for p in self.on_mat(room, g["trade"], self.side(g["trade"], seat)))

    @staticmethod
    def _gap(g, seat, group):
        """Fehlt `seat` in dieser Farbe nur noch etwas, das alles EINEM anderen gehört? → (Besitzer, [Felder])"""
        sq = [i for i in STREETS if GROUP[i] == group]
        miss = [i for i in sq if g["owner"].get(str(i)) != seat]
        owners = {g["owner"].get(str(i)) for i in miss}
        if not miss or len(miss) == len(sq) or len(owners) != 1 or None in owners or any(g["houses"].get(str(i)) or i in g["mort"] for i in sq):
            return None, []
        return owners.pop(), miss

    def find_offer(self, room, seat) -> Optional[dict]:
        """Ein Angebot, das dem Computer eine Farbe voll macht: am liebsten ein Tausch, von dem beide etwas haben, sonst Geld."""
        g = room.game
        if not self.may_start_trade(g, seat) or g["phase"] not in ("roll", "act") or g["sale"]:
            return None
        cash, keep = g["cash"][str(seat)], self.reserve(g, seat)
        for group in sorted(PRIORITY, key=lambda c: -PRIORITY[c]):
            other, want = self._gap(g, seat, group)
            if other is None or (self.auto(room, other) and not real_bot(room, other)):
                continue
            if g["round"] - g["offered"].get(f"{seat}-{group}", -99) < OFFER_PAUSE_ROUNDS:
                continue
            swaps = [[]]
            for back in PRIORITY:
                owner, give = self._gap(g, other, back)
                if back != group and owner == seat:
                    swaps.insert(0, give)
            for give in swaps:
                give, wish = [f"deed{i}" for i in give], [f"deed{i}" for i in want]
                money = max(0, self._missing(g, other, seat, wish, 0, give, 0))
                if cash - money >= keep + (0 if give else 100):
                    return {"type": "offer", "with": other, "give": give, "want": wish, "money": money, "group": group}
        return None

    # ---------- Bauen, Hypotheken, Schulden ----------
    def best_build(self, room, seat) -> Optional[int]:
        """Erst überall drei Häuser (da springt die Miete am stärksten), dann Hotels; beste Farbe zuerst."""
        g = room.game
        keep = self.reserve(g, seat)
        can = [i for i in self.buildable(room, seat) if g["cash"][str(seat)] - house_cost(i) >= keep]
        n = lambda i: g["houses"].get(str(i), 0)
        return min(can, key=lambda i: (n(i) >= 3, -PRIORITY[GROUP[i]], n(i), -RENTS[i][0]), default=None)

    def best_redeem(self, room, seat) -> Optional[int]:
        g = room.game
        can = [i for i in self.mortgageable(room, seat) if i in g["mort"] and g["cash"][str(seat)] - redeem(i) >= self.reserve(g, seat) + 50]
        return min(can, key=lambda i: (not self.full_group(g, i), -PRICE[i]), default=None)

    def raise_cash(self, room, seat) -> Optional[dict]:
        """Geld auftreiben: einzelne Urkunden belasten, dann Häuser der schwächsten Farbe, dann der Rest."""
        g = room.game
        free = [i for i in self.mortgageable(room, seat) if i not in g["mort"]]
        loose = [i for i in free if not self.full_group(g, i)]
        sell = self.sellable(room, seat)
        if loose:
            pick = min(loose, key=lambda i: PRICE[i])
        elif sell:
            i = min(sell, key=lambda i: (PRIORITY[GROUP[i]], i))
            p = self.on_street(room, i)[-1]
            return {"type": "move", "piece": p, "to": "hotels" if p.startswith("hotel") else "houses"}
        elif free:
            pick = min(free, key=lambda i: PRICE[i])
        else:
            return None
        return {"type": "move", "piece": f"deed{pick}", "to": "bank"}

    def out_of_jail(self, room, seat, acts) -> Optional[dict]:
        """Früh raus, solange es viel zu kaufen gibt; spät lieber sitzen bleiben, wenn draußen teure Mieten drohen."""
        g = room.game
        late = sum(1 for i in DEEDS if str(i) not in g["owner"]) <= 6 and self.worst_rent(g, seat) >= 300
        if late and g["jail"][str(seat)] < 2:
            return None
        card = next((a for a in acts if a["type"] == "move" and a["to"] == "jail"), None)
        pay = next((a for a in acts if a["type"] == "pay" and a["to"] == "bank"), None)
        return card or (pay if pay and g["cash"][str(seat)] >= self.reserve(g, seat) + BAIL else None)

    # ---------- Der nächste Handgriff ----------
    def bot_action(self, room, seat) -> Optional[dict]:
        g = room.game
        if g["phase"] == "auction":
            note = self.bot_bid(room, seat)
            return {"type": "pay", "from": f"cash-{seat}", "to": "gebot", "note": note} if note else None
        acts, bot = self.actions(room, seat), real_bot(room, seat)
        t = g["trade"]
        if t and self.side(t, seat):
            if self.waiting_for(room, seat):
                return {"type": "shake"} if bot and self.missing(room, seat) <= 0 and not self.refuses(room, seat) else {"type": "nope"}
            if t["a"] == seat and self.auto(room, seat) and (self.auto(room, t["b"]) or "ends" not in t):
                return {"type": "stop"}                                     # der andere Computer will nicht, oder der Mensch hier ist weg
        if g["debt"] and g["debt"]["from"] == seat:
            return next((a for a in acts if a["type"] == "pay" and a.get("exact")), None) or self.raise_cash(room, seat) or \
                next((a for a in acts if a["type"] == "move" and a["to"] == "box"), None)
        for c in g["claims"]:
            if c["owner"] == seat and not g["debt"] and self.in_hand(room, c["sq"], seat):
                return {"type": "move", "piece": f"deed{c['sq']}", "to": f"place-{c['from']}"}
        if g["turn"] != seat:
            return None
        if g["sale"]:
            buy = next((a for a in acts if a["type"] == "pay" and a.get("exact")), None)
            return buy if buy and self.wants_to_buy(g, g["sale"]["sq"], seat) else {"type": "pass"}
        if bot and g["phase"] in ("roll", "act") and not t:
            i = self.best_redeem(room, seat)
            if i is not None:
                return {"type": "move", "piece": f"deed{i}", "to": "bank"}
            i = self.best_build(room, seat)
            if i is not None:
                return next(a for a in acts if a["type"] == "move" and a["to"] == f"b{i}")
            offer = self.find_offer(room, seat)
            if offer:
                return offer
        if g["phase"] == "roll" and str(seat) in g["jail"]:
            out = self.out_of_jail(room, seat, acts)
            if out:
                return out
        return next((a for a in acts if a["type"] in ("roll", "pass", "draw") or (a["type"] == "move" and a["piece"] == f"token{seat}")), None)

    def bot_pause(self, room, seat, action) -> float:
        """Menschen Zeit lassen: beim Bieten, zum Lesen der Karte und um ihre Miete zu verlangen, bevor weitergewürfelt wird."""
        g = room.game
        if g["phase"] == "auction":
            return random.uniform(0.4, 2.2)
        if g["card"] and action["type"] in ("move", "pay", "pass", "roll"):
            return 1.6
        waits = any(c["from"] != seat and not self.auto(room, c["owner"]) for c in g["claims"])
        return 7.0 if action["type"] == "roll" and waits else 0.0
