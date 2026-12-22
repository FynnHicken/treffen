"""Spielplan: 40 Felder im Uhrzeigersinn ab Los. Preise und Mieten wie auf Brett und Besitzrechtkarten."""
from typing import Optional

# (Name, Art, Preis, Gruppe, Mieten ohne Haus / 1–4 Häuser / Hotel)
_S = "street"
SQUARES = [
    ("Los", "go"), ("Badstraße", _S, 60, "braun", (2, 10, 30, 90, 160, 250)), ("Gemeinschaftsfeld", "chest"),
    ("Turmstraße", _S, 60, "braun", (4, 20, 60, 180, 320, 450)), ("Einkommensteuer", "tax", 200), ("Südbahnhof", "rail", 200),
    ("Chausseestraße", _S, 100, "hellblau", (6, 30, 90, 270, 400, 550)), ("Ereignisfeld", "chance"),
    ("Elisenstraße", _S, 100, "hellblau", (6, 30, 90, 270, 400, 550)),
    ("Poststraße", _S, 120, "hellblau", (8, 40, 100, 300, 450, 600)),
    ("Gefängnis", "jail"), ("Seestraße", _S, 140, "pink", (10, 50, 150, 450, 625, 750)), ("Elektrizitätswerk", "util", 150),
    ("Hafenstraße", _S, 140, "pink", (10, 50, 150, 450, 625, 750)), ("Neue Straße", _S, 160, "pink", (12, 60, 180, 500, 700, 900)),
    ("Westbahnhof", "rail", 200), ("Münchener Straße", _S, 180, "orange", (14, 70, 200, 550, 750, 950)),
    ("Gemeinschaftsfeld", "chest"), ("Wiener Straße", _S, 180, "orange", (14, 70, 200, 550, 750, 950)),
    ("Berliner Straße", _S, 200, "orange", (16, 80, 220, 600, 800, 1000)),
    ("Frei Parken", "free"), ("Theaterstraße", _S, 220, "rot", (18, 90, 250, 700, 875, 1050)), ("Ereignisfeld", "chance"),
    ("Museumstraße", _S, 220, "rot", (18, 90, 250, 700, 875, 1050)), ("Opernplatz", _S, 240, "rot", (20, 100, 300, 750, 925, 1100)),
    ("Nordbahnhof", "rail", 200), ("Lessingstraße", _S, 260, "gelb", (22, 110, 330, 800, 975, 1150)),
    ("Schillerstraße", _S, 260, "gelb", (22, 110, 330, 800, 975, 1150)), ("Wasserwerk", "util", 150),
    ("Goethestraße", _S, 280, "gelb", (24, 120, 360, 850, 1025, 1200)),
    ("Geh ins Gefängnis", "gotojail"), ("Rathausplatz", _S, 300, "gruen", (26, 130, 390, 900, 1100, 1275)),
    ("Hauptstraße", _S, 300, "gruen", (26, 130, 390, 900, 1100, 1275)), ("Gemeinschaftsfeld", "chest"),
    ("Bahnhofstraße", _S, 320, "gruen", (28, 150, 450, 1000, 1200, 1400)), ("Hauptbahnhof", "rail", 200),
    ("Ereignisfeld", "chance"), ("Parkstraße", _S, 350, "blau", (35, 175, 500, 1100, 1300, 1500)), ("Zusatzsteuer", "tax", 100),
    ("Schlossallee", _S, 400, "blau", (50, 200, 600, 1400, 1700, 2000)),
]
NAME = [q[0] for q in SQUARES]
KIND = [q[1] for q in SQUARES]
PRICE = [q[2] if len(q) > 2 else 0 for q in SQUARES]
GROUP = [q[3] if len(q) > 3 else q[1] for q in SQUARES]
RENTS = [q[4] if len(q) > 4 else () for q in SQUARES]
DEEDS = [i for i, k in enumerate(KIND) if k in ("street", "rail", "util")]


def group_of(i: int):
    return [j for j in DEEDS if GROUP[j] == GROUP[i]]


STREETS = [i for i in DEEDS if KIND[i] == "street"]
MAX_HOUSES, MAX_HOTELS = 32, 12
HOTEL = 5                                        # so viel zählt ein Hotel in `houses`
BAIL = 50


def house_cost(i: int) -> int:
    return (50, 100, 150, 200)[i // 10]


def mortgage(i: int) -> int:
    return PRICE[i] // 2


def redeem(i: int) -> int:
    """Hypothek auslösen: Betrag plus 10 % Zinsen (aufgerundet)."""
    return mortgage(i) + interest(i)


def interest(i: int) -> int:
    return -(-mortgage(i) // 10)


def rent(i: int, owner: dict, roll: int, houses: Optional[dict] = None, near: bool = False) -> int:
    """Miete. owner: Feld → Platz, houses: Feld → Häuser (5 = Hotel), near: Karte „zum nächsten Bahnhof/Werk“."""
    mine = [j for j in group_of(i) if owner.get(str(j)) == owner[str(i)]]
    if KIND[i] == "rail":
        return 25 * 2 ** (len(mine) - 1) * (2 if near else 1)
    if KIND[i] == "util":
        return roll * (10 if near or len(mine) == 2 else 4)
    n = (houses or {}).get(str(i), 0)
    return RENTS[i][n] if n else RENTS[i][0] * (2 if len(mine) == len(group_of(i)) else 1)
