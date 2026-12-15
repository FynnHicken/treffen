"""Geldscheine (Engine 2.8) – Bausteine für Spiele mit Geld zum Anfassen.

Die Regeln rechnen mit **Beträgen** (ganze Zahlen), auf dem Tisch liegen **Scheine**: `split(1500)` sagt, welche.
So kann kein Geld entstehen oder verschwinden, und gewechselt wird nebenbei („die Bank wechselt“).

Felder: `money_field(x, z, owner=…, angle=…)` – dort liegt Geld. `fan=True`: kleiner Haufen statt fester Plätze je Wert.
Spielstand (view):
    "money": {"cash-0": split(1500), …}                         was wo liegt
    "pays":  [{"from": "cash-0", "to": "pay-0", "exact": 200}]  wohin dieser Platz gerade Scheine legen darf
        Schein ziehen → genau dieser Schein; Schein antippen → bei `exact` der ganze Betrag, sonst dieser eine Schein
        (auf das erste Ziel). `"tap": False`: nur durch Ziehen.
Der Client schickt {"type": "pay", "from", "to", "note": 100} bzw. {…, "exact": 200}; die Regeln prüfen in `apply`.
Bewegung: Ereignis `money_moved(von, nach, betrag)` – die Scheine fliegen bei allen sichtbar hinüber.
"""
from typing import Dict, List, Optional

NOTES = (500, 100, 50, 20, 10, 5, 1)
#: Kleingeld, das jeder gern vor sich hat (so beginnt auch das Original: 2×500, 4×100, 1×50, 1×20, 2×10, 1×5, 5×1)
CHANGE = ((1, 5), (5, 1), (10, 2), (20, 1), (50, 1), (100, 4))


def greedy(amount: int) -> Dict[str, int]:
    """Möglichst wenige Scheine."""
    out = {}
    for n in NOTES:
        k, amount = divmod(max(0, amount), n)
        if k:
            out[str(n)] = k
    return out


def split(amount: int) -> Dict[str, int]:
    """Scheine mit brauchbarem Kleingeld (für das Geld eines Spielers)."""
    amount, small = max(0, int(amount)), {}
    for n, want in CHANGE:
        # nur so viel Kleingeld, dass der Rest noch aufgeht
        k = min(want, amount // n)
        small[n] = k
        amount -= k * n
    for n, k in greedy(amount).items():
        small[int(n)] = small.get(int(n), 0) + k
    return {str(n): small[n] for n in NOTES if small.get(n)}


def total(notes: Dict[str, int]) -> int:
    return sum(int(n) * k for n, k in notes.items())


def money_field(x: float, z: float, owner: Optional[int] = None, angle: float = 0, fan: bool = False, **extra) -> dict:
    f = {"x": round(x, 4), "z": round(z, 4), "kind": "money", "zone": "money", "angle": angle, "hidden": True, **extra}
    if owner is not None:
        f["owner"] = owner
    if fan:
        f["fan"] = True
    return f


def money_moved(frm: str, to: str, amount: int) -> List[dict]:
    return [{"type": "MONEY_MOVED", "from": frm, "to": to, "amount": amount, "notes": greedy(amount)}] if amount > 0 else []
