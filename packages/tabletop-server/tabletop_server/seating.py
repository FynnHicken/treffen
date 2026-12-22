"""Tischform und Sitzordnung (ab Engine 2.10): Alle sitzen gerade an einer Tischseite, niemand an einer Ecke.

Der Server legt Maße und Plätze fest, der Client stellt danach Tisch, Stühle, Namensschilder, Becher und Kamera auf.

    seating(6)                               → 3 gegen 3 an einem breiten Tisch
    seating(4, sides=(2, 0, 2, 0))           → je zwei nebeneinander (z. B. Codenames)
    seating(4, table=(16, 16))               → Maße selbst wählen (Breite, Tiefe)

sides = (vorn, links, hinten, rechts). Platz 0 sitzt vorn in der Mitte (bei gerader Zahl rechts davon), danach geht es
im Uhrzeigersinn weiter (von oben gesehen) – also in Zugreihenfolge um den Tisch.
Maße in Tisch-Einheiten (1 ≈ 5,4 cm), Mitte = (0, 0), vorn = +z, rechts = +x.
"""
import math
from typing import Dict, List, Optional, Sequence, Tuple

DEPTH = 14.0            # Tiefe, wenn nichts angegeben ist
WIDTH = 17.0            # Breite, wenn auch links/rechts jemand sitzt
WIDTH_OPEN = 18.0       # … und wenn die kurzen Seiten frei sind
SEAT_GAP = 6.0          # Abstand zweier Nachbarn an derselben Seite
MIN_GAP = 5.4           # darunter stoßen Stühle und Namensschilder aneinander
MAX_GAP = 7.0
RAND = 1.6              # an jeder Seite bleibt zusammen so viel frei (runde Tischecken)

SIDES: Dict[int, Tuple[int, int, int, int]] = {
    0: (0, 0, 0, 0), 1: (1, 0, 0, 0), 2: (1, 0, 1, 0), 3: (1, 1, 0, 1), 4: (1, 1, 1, 1),
    5: (1, 1, 2, 1), 6: (3, 0, 3, 0), 7: (3, 1, 2, 1), 8: (3, 1, 3, 1),
}


def default_sides(seats: int) -> Tuple[int, int, int, int]:
    if seats in SIDES:
        return SIDES[seats]
    rest = max(0, seats - 2)
    return (rest + 1) // 2, 1, rest // 2, 1


class Seating:
    """Tischmaße + Plätze. spots[i] = Punkt an der Tischkante und Blickrichtung (0 = vorn, 90 = links, 180, 270)."""

    def __init__(self, width: float, depth: float, spots: List[dict]):
        self.width, self.depth, self.spots = float(width), float(depth), spots

    def __len__(self) -> int:
        return len(self.spots)

    def angle(self, seat: int) -> float:
        return self.spots[seat]["angle"]

    def at(self, seat: int, inset: float, right: float = 0.0) -> Tuple[float, float]:
        """Punkt aus Sicht eines Platzes: inset von der Kante zur Tischmitte hin, right nach rechts."""
        s = self.spots[seat]
        a = math.radians(s["angle"])
        ox, oz = -math.sin(a), math.cos(a)
        return round(s["x"] - ox * inset + oz * right, 4), round(s["z"] - oz * inset - ox * right, 4)

    def info(self) -> dict:
        return {"table": {"w": self.width, "d": self.depth}, "spots": self.spots}


def _spot(side: int, along: float, width: float, depth: float) -> dict:
    """along: Abstand von der Seitenmitte, im Uhrzeigersinn positiv"""
    out = depth / 2 if side % 2 == 0 else width / 2
    a = math.radians(side * 90)
    ox, oz, tx, tz = -math.sin(a), math.cos(a), -math.cos(a), -math.sin(a)
    return {"x": round(ox * out + tx * along, 4) + 0.0, "z": round(oz * out + tz * along, 4) + 0.0, "angle": side * 90}


def seating(seats: int, table: Optional[Sequence[float]] = None, sides: Optional[Sequence[int]] = None,
            angles: Optional[Sequence[float]] = None) -> Seating:
    """Sitzordnung für `seats` Plätze.

    table: (Breite, Tiefe); ohne Angabe so groß, dass alle nebeneinander passen.
    sides: Plätze je Seite (vorn, links, hinten, rechts). Alternativ
    angles: Richtung jedes Platzes in Grad, frei nummeriert (Variant.seat_angles, z. B. Partner nebeneinander) –
      jeder rückt an die nächste Tischseite.
    """
    if sides is not None and angles is not None:
        raise ValueError("Sitzordnung: entweder sides oder angles angeben")
    where: List[Tuple[int, Optional[float]]]        # je Platz: Seite und (bei angles) Abweichung von der Seitenmitte
    if angles is not None:
        if len(angles) != seats:
            raise ValueError("Sitzordnung: angles passt nicht zur Zahl der Plätze")
        where = [(round(a / 90) % 4, a - round(a / 90) * 90) for a in angles]
    else:
        n = tuple(sides) if sides is not None else default_sides(seats)
        if len(n) != 4 or min(n) < 0 or sum(n) != seats:
            raise ValueError(f"Sitzordnung: sides={n} passt nicht zu {seats} Plätzen")
        ring = [(side, float(k)) for side in range(4) for k in range(n[side])]
        first = max(0, (n[0] - 1) // 2)             # Platz 0 = vorn in der Mitte
        where = ring[first:] + ring[:first]
    count = [sum(1 for s, _ in where if s == side) for side in range(4)]
    if table is None:
        need = [c * SEAT_GAP + RAND for c in count]
        w = max(WIDTH if count[1] or count[3] else WIDTH_OPEN, need[0], need[2])
        d = max(DEPTH, need[1], need[3])
    else:
        w, d = float(table[0]), float(table[1])
    spots: List[Optional[dict]] = [None] * seats
    for side in range(4):
        row = sorted((off, i) for i, (s, off) in enumerate(where) if s == side)
        if not row:
            continue
        length = w if side % 2 == 0 else d
        gap = min(MAX_GAP, (length - RAND) / len(row))
        if len(row) > 1 and gap < MIN_GAP:
            raise ValueError(f"Sitzordnung: {len(row)} Plätze passen nicht an eine {length:g} lange Tischseite")
        for k, (_, i) in enumerate(row):
            spots[i] = _spot(side, (k - (len(row) - 1) / 2) * gap, w, d)
    return Seating(w, d, spots)       # type: ignore[arg-type]
