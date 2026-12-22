"""Mau-Mau: Spielmatte in der Mitte (Stapel + Ablage), je Platz eine Hand – alles aus Engine-Bausteinen."""
from tabletop_server.boards import layout
from tabletop_server.cards import card_pieces, french_deck, zone
from tabletop_server.seating import seating

CARDS = french_deck(32)
PALETTE = {"felt": "#2f5d46"}
SEAT_COLORS_ALL = ["#e0b440", "#3c9660", "#c0453a", "#3a68b5", "#9b59b6", "#e67e22"]
HAND_INSET = 2.45        # Abstand der Hand von der Tischkante
SEATING = {n: seating(n) for n in (4, 6)}


def build_layout(seats: int) -> dict:
    fields = {"deck": zone(-0.55, 0, "stack", up=False, label="Stapel mischen"),
              "pile": zone(0.55, 0, "stack", up=True, label="Ablage mischen")}
    for s in range(seats):
        x, z = SEATING[seats].at(s, HAND_INSET)
        fields[f"hand-{s}"] = zone(x, z, "hand", owner=s, angle=SEATING[seats].angle(s))
    out = layout(fields, card_pieces(len(CARDS), "deck"), spacing=0.9, shape="round", size=3.4,
                 wood="#2f5d46", kind="felt", surface="felt")
    out["cards"] = CARDS
    out["card_back"] = {"color": "#7a1f2b", "pattern": "#e8c77a"}
    return out


LAYOUTS = {n: build_layout(n) for n in (4, 6)}
