"""Regeln „Aale und Rolltreppen“ (Leiterspiel unter Wasser) für den Spieltisch – API 2.

Ablauf je Zug:
- Wer dran ist, würfelt (Becher). Die eigene Figur leuchtet; antippen oder auf das Zielfeld ziehen → sie läuft
  Feld für Feld (Startplatz zählt als Feld 0).
- Landet sie unten an einer Rolltreppe, fährt sie hoch; landet sie auf dem Kopf eines Aals, rutscht sie zum Schwanz.
- Mehrere Figuren dürfen auf einem Feld stehen, niemand wird geschlagen.
- Feld 100 muss genau erreicht werden: Wer zu viel würfelt, bleibt stehen.
  Hausregel „Zurückprallen“ (Standard aus): überzählige Augen läuft man von 100 wieder zurück.
- Hausregel „Bei 6 nochmal“ (Standard aus).
- Wer zuerst auf 100 steht, gewinnt.
"""
from typing import List, Optional

from layout import EELS, ESCALATORS
from tabletop_server.rules import GameRules

GOAL = 100


def fid(n: int) -> str:
    return "start" if n == 0 else f"f{n}"


class AaleRules(GameRules):
    settings_schema = {
        "bounce": {"default": False, "label": "Zurückprallen",
                   "hint": "Wer über Feld 100 hinaus würfelt, läuft die überzähligen Augen wieder zurück, statt stehen zu bleiben."},
        "six_again": {"default": False, "label": "Bei 6 nochmal würfeln",
                      "hint": "Nach einer 6 ist man gleich noch einmal dran."},
    }
    min_players = 2
    conformance_max_steps = 4000

    # ---------- Hilfen ----------
    def _target(self, g, pos: int, r: int):
        """Zielfeld und Weg (Feldnummern) für r Augen ab pos; None, wenn man stehen bleibt."""
        t = pos + r
        if t <= GOAL:
            return t, list(range(pos + 1, t + 1))
        if not g["settings"].get("bounce"):
            return None
        back = t - GOAL
        return GOAL - back, list(range(pos + 1, GOAL + 1)) + list(range(GOAL - 1, GOAL - back - 1, -1))

    def _next(self, room) -> None:
        g = room.game
        i = g["seats"].index(g["turn"])
        g.update(turn=g["seats"][(i + 1) % len(g["seats"])], phase="roll", dice=None, target=None, path=None)

    # ---------- Ablauf ----------
    def setup(self, room) -> List[dict]:
        seats = sorted(m.seat for m in room.members.values() if m.seat is not None)
        events: List[dict] = []
        for pid, spec in room.layout["pieces"].items():
            home = "start" if spec["seat"] in seats else "box"       # Figuren ohne Spieler zurück in die Schachtel
            if room.pieces[pid]["field"] != home:
                events += room.move_piece(pid, home, reason="reset")
        room.game = {"seats": seats, "turn": seats[0], "phase": "roll", "dice": None, "target": None, "path": None,
                     "pos": {str(s): 0 for s in seats}, "last": None, "result": None, "settings": room.settings()}
        return events

    def actions(self, room, seat) -> List[dict]:
        g = room.game or {}
        if seat is None or g.get("turn") != seat or g.get("phase") in (None, "over"):
            return []
        if g["phase"] == "roll":
            return [{"type": "roll"}]
        if g["phase"] == "move":
            return [{"type": "move", "piece": f"p{seat}", "to": fid(g["target"]), "walk": True,
                     "path": [fid(n) for n in g["path"]]}]
        return []

    def apply(self, room, seat, action) -> Optional[List[dict]]:
        g = room.game
        legal = self.actions(room, seat)
        t = action.get("type")
        if t == "roll" and any(a["type"] == "roll" for a in legal):
            return self._roll(room, seat, action["values"][0])
        if t == "move":
            m = next((a for a in legal if a["type"] == "move" and a["piece"] == action.get("piece")
                      and a["to"] == action.get("to")), None)
            if m:
                return self._walk(room, seat, m)
        return None

    def _roll(self, room, seat, r: int) -> List[dict]:
        g = room.game
        g["dice"] = r
        pos = g["pos"][str(seat)]
        hit = self._target(g, pos, r)
        if hit is None:
            self._next(room)
            return [{"type": "NOTE", "text": f"🌊 {{p{seat}}} hat eine {r} – zu viel für Feld {GOAL}, bleibt stehen.",
                     "you": {str(seat): f"🌊 Eine {r} ist zu viel – du brauchst genau {GOAL - pos}."}}]
        g["target"], g["path"] = hit
        g["phase"] = "move"
        return []

    def _walk(self, room, seat, m) -> List[dict]:
        g = room.game
        pid = f"p{seat}"
        to = g["target"]
        ev = room.move_piece(pid, fid(to), path=m["path"], walk=True)
        last = {"from": g["pos"][str(seat)], "to": to}
        if to in ESCALATORS:
            top = ESCALATORS[to]
            ev += room.move_piece(pid, fid(top), reason="escalator", path=[fid(top)])
            ev.append({"type": "NOTE", "text": f"🛗 {{p{seat}}} fährt die Rolltreppe hoch: {to} → {top}!",
                       "you": {str(seat): f"🛗 Rolltreppe! Du fährst von {to} hoch auf {top}."}})
            to = top
        elif to in EELS:
            tail = EELS[to]
            ev += room.move_piece(pid, fid(tail), reason="eel", path=[fid(tail)])
            ev.append({"type": "NOTE", "text": f"⚡ Ein Aal schnappt {{p{seat}}}: {to} → {tail}!",
                       "you": {str(seat): f"⚡ Aal! Du rutschst von {to} runter auf {tail}."}})
            to = tail
        g["pos"][str(seat)] = to
        last["end"] = to
        g["last"] = last
        if to == GOAL:
            g.update(phase="over", turn=None, target=None, path=None,
                     result={"winners": [seat], "reason": "goal", "text": "{p%d} ist als Erste:r oben!" % seat})
            room.status = "finished"
            return ev
        if g["dice"] == 6 and g["settings"].get("six_again"):
            g.update(phase="roll", dice=None, target=None, path=None)
        else:
            self._next(room)
        return ev

    def bot_action(self, room, seat) -> Optional[dict]:
        acts = self.actions(room, seat)
        return acts[0] if acts else None

    # ---------- Ansicht ----------
    def view(self, room, seat) -> dict:
        g = room.game or {}
        if not g:
            return {}
        v = {k: g.get(k) for k in ("seats", "turn", "phase", "dice", "result")}
        n = len(room.seat_colors)
        v["scores"] = [g["pos"].get(str(s), 0) for s in range(n)]
        v["scores_label"] = "Feld"
        acts = self.actions(room, seat)
        v["moves"] = [{k: a[k] for k in ("piece", "to", "walk")} for a in acts if a["type"] == "move"]
        v["rolls_left"] = 1 if g.get("phase") == "roll" and seat == g.get("turn") else 0
        marks = []
        last = g.get("last")
        if last:
            if last["end"] != last["to"]:
                marks.append({"field": fid(last["to"]), "kind": "hint"})
            marks.append({"field": fid(last["end"]), "kind": "last"})
        v["marks"] = marks
        if g.get("phase") == "roll":
            pos = g["pos"][str(g["turn"])]
            extra = f" Du brauchst genau {GOAL - pos}." if GOAL - pos <= 6 and not g["settings"].get("bounce") else ""
            v["say"] = {"me": f"Du bist dran – greif den Becher und würfle!{extra}", "all": "{who} würfelt …"}
        elif g.get("phase") == "move":
            v["say"] = {"me": f"Eine {g['dice']}! Tipp deine Figur an – sie schwimmt auf Feld {g['target']}.",
                        "all": f"{{who}} hat eine {g['dice']} und schwimmt los …"}
        if g.get("phase") == "over":
            v["finished"] = sorted(g["seats"], key=lambda s: -g["pos"][str(s)])
        return v

