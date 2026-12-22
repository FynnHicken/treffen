"""Wo auf dem Tisch was liegt. Das Brett ist das Bild des Spielplans; Maße in Tisch-Einheiten (Mitte = 0,0)."""
import math

from tabletop_server.cards import zone
from tabletop_server.money import money_field

from board import DEEDS, MAX_HOTELS, MAX_HOUSES, NAME, STREETS, mortgage, redeem
from karten import CHANCE, CHEST, catalog

SEATS = 4
TABLE = (18, 16)                      # Breite, Tiefe des Tisches
BOARD = 9.2                           # Kantenlänge des Bretts
EDGE, TILE = 0.117, 0.738             # schwarzer Rand, Breite eines Straßenfelds
DEPTH = 1.17                          # Tiefe der Felder = Kantenlänge der Ecken
TRAY = 0.22                           # Handelsbrett liegt über den Kartenstapeln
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


def strip_pos(i: int):
    """Mitte des Farbstreifens einer Straße – dort stehen die Häuser."""
    x, z, ang = square_pos(i)
    a, inner = math.radians(ang), DEPTH / 2 - 0.13
    return round(x + math.sin(a) * inner, 3), round(z - math.cos(a) * inner, 3), ang


# „Nur zu Besuch“: auf dem schmalen Rand der Gefängnis-Ecke (unten, dann links herum), nie auf der Zelle
VISIT = [(-3.70, 4.36), (-4.20, 4.38), (-4.37, 3.92), (-4.37, 3.45)]
CELL = (-3.746, 3.741)                # orange Zelle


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
    # Ecke Gefängnis: Besucher stehen am Rand, Insassen in der Zelle
    f["s10"] = {"x": VISIT[0][0], "z": VISIT[0][1], "kind": "square", "share": True, "angle": 0,
                "spots": [[round(x - VISIT[0][0], 3), round(z - VISIT[0][1], 3)] for x, z in VISIT]}
    f["jail"] = {"x": CELL[0], "z": CELL[1], "kind": "jail", "share": True, "angle": 90, "r": 0.5}
    for i in STREETS:
        x, z, ang = strip_pos(i)
        f[f"b{i}"] = {"x": x, "z": z, "kind": "build", "share": True, "angle": ang, "r": 0.75,
                      "spots": [[-0.255, 0], [-0.085, 0], [0.085, 0], [0.255, 0]]}
    # Baukasten auf dem Tisch neben dem Brett: 32 Häuser, 12 Hotels
    f["houses"] = {"x": 5.5, "z": 5.35, "kind": "stock", "share": True, "r": 0.8,
                   "spots": [[round((k % 8 - 3.5) * 0.19, 3), round((k // 8 - 1.5) * 0.2, 3)] for k in range(MAX_HOUSES)]}
    f["hotels"] = {"x": 5.5, "z": 6.13, "kind": "stock", "share": True, "r": 0.4,
                   "spots": [[round((k % 6 - 2.5) * 0.26, 3), round((k // 6 - 0.5) * 0.22, 3)] for k in range(MAX_HOTELS)]}
    # Kartenstapel auf den gestrichelten Feldern in der Brettmitte
    f["chance"] = zone(2.02, 2.03, "stack", angle=-45, r=0.85)
    f["chest"] = zone(-2.03, -2.03, "stack", angle=135, r=0.85)
    # Versteigerung in der Mitte: Urkunde und das Gebot, das gerade gilt
    f["auction"] = zone(-0.75, 0, "row", up=True, scale=1.7)
    f["gebot"] = money_field(0.95, 0.1, fan=True, r=1.6)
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
        f[f"card-{s}"] = zone(*at(s, 0, 1.25), "row", up=True, angle=ang, scale=1.6)                    # gezogene Karte
        f[f"keep-{s}"] = zone(*at(s, -0.75, 5.0), "row", up=True, angle=ang, scale=0.62, owner=s)        # Freikarte aufheben
        for side, d in (("me", 1), ("you", -1)):                                   # Handelsmatte, aus Sicht des Anbieters
            f[f"mat-{s}-{side}"] = zone(*at(s, -0.95, 1.35 * d), "row", up=True, angle=ang, r=1.25, y=TRAY)
            f[f"bid-{s}-{side}"] = money_field(*at(s, 1.75, 1.35 * d), angle=ang, fan=True, r=0.9, y=TRAY)
        x, z = at(s, 2.35, 0)
        f[f"stop-{s}"] = {"x": x, "z": z, "kind": "tap", "r": 0.45}
    p = {f"token{s}": {"kind": "token", "seat": s, "field": "s0", "color": COLORS[s], "model": TOKENS[s]} for s in range(SEATS)}
    for n, i in enumerate(DEEDS):
        p[f"deed{i}"] = {"kind": "card", "seat": None, "field": "deck", "order": len(DEEDS) - n, "up": True}
    for k in range(MAX_HOUSES):
        p[f"haus{k:02d}"] = {"kind": "house", "seat": None, "field": "houses", "pool": True}
    for k in range(MAX_HOTELS):
        p[f"hotel{k:02d}"] = {"kind": "hotel", "seat": None, "field": "hotels", "pool": True}
    for deck, faces in (("chance", CHANCE), ("chest", CHEST)):
        for n in range(len(faces)):
            p[f"{deck}{n:02d}"] = {"kind": "card", "seat": None, "field": deck, "order": n, "up": False}
    return {"board": {"kind": "monopoly", "size": BOARD, "spacing": 0.8, "inspect": True, "tray": TRAY},
            "dice": {"count": 2, "sides": 6}, "fields": f, "pieces": p,
            "cards": {**{f"d{i}": {"title": NAME[i]} for i in DEEDS},
                      **{f"m{i}": {"title": NAME[i], "got": mortgage(i), "back": redeem(i)} for i in DEEDS}, **catalog()}}


LAYOUT = build()
