"""Wo auf dem Tisch was liegt. Das Brett ist das Bild des Spielplans; Maße in Tisch-Einheiten (Mitte = 0,0)."""
import math

from tabletop_server.cards import zone
from tabletop_server.money import money_field

from board import DEEDS, NAME

SEATS = 4
TABLE = (18, 16)                      # Breite, Tiefe des Tisches
BOARD = 9.2                           # Kantenlänge des Bretts
EDGE, TILE = 0.117, 0.738             # schwarzer Rand, Breite eines Straßenfelds
DEPTH = 1.17                          # Tiefe der Felder = Kantenlänge der Ecken
COLORS = ["#d8433a", "#2f7fc4", "#35a35a", "#e2b21f"]
TOKENS = ["car", "hat", "dog", "ship"]


def square_pos(i: int):
    """Mitte des Felds und Blickrichtung (Grad): Los unten rechts, dann im Uhrzeigersinn."""
    side, k = divmod(i, 10)
    mid = BOARD / 2 - EDGE - DEPTH / 2
    along = mid if k == 0 else BOARD / 2 - EDGE - DEPTH - TILE * (k - 0.5)
    x, z = along, mid
    for _ in range(side):             # je Seite eine Vierteldrehung im Uhrzeigersinn
        x, z = -z, x
    return round(x, 3), round(z, 3), side * 90


def at(seat: int, lateral: float, out: float):
    """Punkt aus Sicht eines Platzes: lateral nach rechts, out von der Mitte zu ihm hin."""
    if out > BOARD / 2 and seat % 2:
        out += (TABLE[0] - TABLE[1]) / 2          # links/rechts ist die Tischkante weiter weg
    a = math.radians(seat * 360 / SEATS)
    ox, oz = -math.sin(a), math.cos(a)
    return round(ox * out + oz * lateral, 3), round(oz * out - ox * lateral, 3)


def build() -> dict:
    f = {}
    for i in range(40):
        x, z, ang = square_pos(i)
        f[f"s{i}"] = {"x": x, "z": z, "kind": "square", "share": True, "angle": ang}
    f["box"] = {"x": -7.0, "z": -7.0, "kind": "box", "share": True, "r": 1.0}      # Schachtel: wer aufgibt, räumt seine Figur ab
    f["deck"] = zone(*at(0, -2.75, 2.72), "stack", up=True)                        # Urkunden der Bank
    f["bank"] = money_field(*at(0, 2.2, -2.75), fan=True, r=1.0)                    # Kasse
    f["shake"] = {"x": 0, "z": 0, "kind": "tap", "r": 0.6}                         # Handschlag
    for s in range(SEATS):
        ang = s * 360 / SEATS
        f[f"hand-{s}"] = zone(*at(s, 2.0, 5.15), "hand", owner=s, up=True, angle=ang, r=1.3)
        f[f"cash-{s}"] = money_field(*at(s, -2.45, 5.5), owner=s, angle=ang, r=1.5)
        f[f"place-{s}"] = {"x": at(s, 0, 5.9)[0], "z": at(s, 0, 5.9)[1], "kind": "place", "owner": s, "r": 2.2}
        f[f"sale-{s}"] = zone(*at(s, -0.6, 2.75), "row", up=True, angle=ang, r=0.9)
        f[f"pay-{s}"] = money_field(*at(s, 0.65, 2.75), angle=ang, fan=True, r=1.0)
        for side, d in (("me", 1), ("you", -1)):                                   # Handelsmatte, aus Sicht des Anbieters
            f[f"mat-{s}-{side}"] = zone(*at(s, -0.95, 1.35 * d), "row", up=True, angle=ang, r=1.25)
            f[f"bid-{s}-{side}"] = money_field(*at(s, 1.75, 1.35 * d), angle=ang, fan=True, r=0.9)
        x, z = at(s, 2.35, 0)
        f[f"stop-{s}"] = {"x": x, "z": z, "kind": "tap", "r": 0.45}
    p = {f"token{s}": {"kind": "token", "seat": s, "field": "s0", "color": COLORS[s], "model": TOKENS[s]} for s in range(SEATS)}
    for n, i in enumerate(DEEDS):
        p[f"deed{i}"] = {"kind": "card", "seat": None, "field": "deck", "order": len(DEEDS) - n, "up": True}
    return {"board": {"kind": "monopoly", "size": BOARD, "spacing": 0.8, "inspect": True},
            "dice": {"count": 2, "sides": 6}, "fields": f, "pieces": p,
            "cards": {f"d{i}": {"title": NAME[i]} for i in DEEDS}}


LAYOUT = build()
