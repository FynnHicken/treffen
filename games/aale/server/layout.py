"""Brett „Aale und Rolltreppen“: 10×10 Felder in Schlangenlinie (1 vorn links … 100 hinten links), Startplatz links daneben.

Feld-IDs: f1 … f100, Startplatz "start" (mehrere Figuren nebeneinander),
"box" = Schachtel für Figuren ohne Spieler. Rolltreppen fahren hoch, Aale ziehen runter;
beide malt der Client (games/aale/client/src/board.ts) aus `board.escalators` / `board.eels`.
"""
from tabletop_server.boards import layout

SPACING = 0.8
SIZE = 10

# von → nach (Rolltreppe: hoch, Aal: runter)
ESCALATORS = {3: 22, 8: 30, 20: 41, 28: 55, 36: 57, 51: 72, 63: 81, 71: 92}
EELS = {17: 4, 32: 10, 48: 26, 62: 19, 74: 53, 88: 67, 95: 75, 99: 78}

COLORS = ["red", "blue", "yellow", "green", "purple", "orange"]
NAMES = ["Rot", "Blau", "Gelb", "Grün", "Lila", "Orange"]
PALETTE = {"red": "#d8433b", "blue": "#2f6fd6", "yellow": "#f2c230", "green": "#2f9e5a", "purple": "#8a4fc4",
           "orange": "#ee8a2a", "sand": "#f3e3b8", "sea": "#bfe3e8"}
SEAT_COLORS = [PALETTE[c] for c in COLORS]


def square_xz(n: int):
    """Mitte von Feld n (1…100). Reihe 0 liegt vorn (bei Platz 0), ungerade Reihen laufen von rechts nach links."""
    row, i = divmod(n - 1, SIZE)
    col = i if row % 2 == 0 else SIZE - 1 - i
    x = (col - (SIZE - 1) / 2) * SPACING
    z = ((SIZE - 1) / 2 - row) * SPACING
    return round(x, 4), round(z, 4)


def build_layout() -> dict:
    fields = {}
    for n in range(1, SIZE * SIZE + 1):
        x, z = square_xz(n)
        f = {"x": x, "z": z, "kind": "square", "index": n, "share": True, "color": "sand" if n % 2 else "sea"}
        fields[f"f{n}"] = f
    x1, z1 = square_xz(1)
    # Startplatz (Strand) links neben Feld 1, außerhalb des Rasters
    fields["start"] = {"x": round(x1 - SPACING * 1.35, 4), "z": z1, "kind": "start", "share": True, "r": 0.6}
    # Schachtel in der Tischecke: Figuren ohne Spieler (wie bei Monopoly am Tisch)
    fields["box"] = {"x": -6.2, "z": -5.6, "kind": "box", "share": True, "r": 0.9, "hidden": True}
    pieces = {f"p{s}": {"kind": "pawn", "seat": s, "color": c, "field": "start"} for s, c in enumerate(COLORS)}
    return layout(fields, pieces, palette=PALETTE, spacing=SPACING, cells="square", margin=0.4,
                  dice={"count": 1, "sides": 6}, kind="aale",
                  escalators=[[a, b] for a, b in ESCALATORS.items()], eels=[[a, b] for a, b in EELS.items()])


LAYOUT = build_layout()
