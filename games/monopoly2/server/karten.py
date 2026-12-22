"""Ereignis- und Gemeinschaftskarten. Texte sind eigene; `do` sagt den Regeln, was passiert:

get n / pay n            Geld von der Bank / an die Bank
gift n / treat n         n von jedem Mitspieler / n an jeden Mitspieler
repair haus hotel        Kosten je Gebäude
go feld                  vorrücken (über Los gibt es Gehalt)
near rail|util           zum nächsten Bahnhof (doppelte Miete) / Werk (zehnfache Augenzahl)
back n / jail / free     zurück / ins Gefängnis / Freikarte zum Aufheben
"""
CHANCE = {
    "e1": ("💸", "Dein Mieter zahlt endlich die alte Rechnung: Nimm 50 M.", ("get", 50)),
    "e2": ("📈", "Du hast rechtzeitig verkauft. Die Bank zahlt dir 150 M.", ("get", 150)),
    "e3": ("🚲", "Falsch geparkt, und das ausgerechnet vor der Feuerwehr: 15 M an die Bank.", ("pay", 15)),
    "e4": ("🔧", "Die Heizungen streiken. Zahle 25 M für jedes Haus und 100 M für jedes Hotel.", ("repair", 25, 100)),
    "e5": ("🍕", "Die Runde geht auf dich! Jeder Mitspieler bekommt 50 M.", ("treat", 50)),
    "e6": ("🧭", "Alles auf Anfang: Lauf weiter bis Los und hol dir dein Gehalt.", ("go", 0)),
    "e7": ("🎒", "Klassentreffen am Südbahnhof. Lauf dorthin!", ("go", 5)),
    "e8": ("🦆", "Enten füttern in der Seestraße. Lauf dorthin!", ("go", 11)),
    "e9": ("🎭", "Du hast Freikarten für heute Abend: Lauf zum Opernplatz!", ("go", 24)),
    "e10": ("🥂", "Einweihungsfeier in der Schlossallee, und du stehst auf der Liste. Lauf dorthin!", ("go", 39)),
    "e11": ("🚉", "Du musst zum nächsten Bahnhof rennen. Gehört er jemandem, kostet die Eile doppelte Miete.", ("near", "rail")),
    "e12": ("🧳", "Koffer vergessen! Ab zum nächsten Bahnhof. Gehört er jemandem, zahlst du doppelte Miete.", ("near", "rail")),
    "e13": ("🔌", "Der Zähler spinnt. Lauf zum nächsten Werk – gehört es jemandem, zahlst du 10 M je Auge deines Wurfs.", ("near", "util")),
    "e14": ("🔑", "Schlüssel verloren: Lauf drei Felder zurück und such ihn.", ("back", 3)),
    "e15": ("🚨", "Der Nachbar hat gepetzt. Du musst ins Gefängnis, ohne Umweg über Los.", ("jail",)),
    "e16": ("🗝️", "Du hast noch etwas gut beim Wärter. Heb die Karte auf: Sie holt dich einmal aus dem Gefängnis.", ("free",)),
}
CHEST = {
    "g1": ("🎨", "Dein Bild hängt jetzt im Rathaus. Dafür gibt es 25 M.", ("get", 25)),
    "g2": ("🧺", "Beim Hofflohmarkt gut verkauft: 50 M für dich.", ("get", 50)),
    "g3": ("🧮", "Der Kassierer hat sich vertippt und merkt es nicht: 200 M für dich.", ("get", 200)),
    "g4": ("🎁", "Unter den Dielen lag ein Umschlag: 100 M für dich.", ("get", 100)),
    "g5": ("🥈", "Zweiter Platz beim Kuchenbacken: 10 M Preisgeld.", ("get", 10)),
    "g6": ("🏺", "Omas Vase war doch etwas wert: 100 M für dich.", ("get", 100)),
    "g7": ("🧾", "Beim Nachrechnen fällt auf: Du bekommst 20 M vom Amt zurück.", ("get", 20)),
    "g8": ("🏝️", "Der Urlaub fällt aus, das Geld bleibt dir: 100 M.", ("get", 100)),
    "g9": ("🎂", "Alles Gute! Jeder Mitspieler schenkt dir 10 M.", ("gift", 10)),
    "g10": ("📚", "Die Bibliothek hätte ihre Bücher gern wieder. Mahngebühr: 50 M.", ("pay", 50)),
    "g11": ("🦷", "Einmal Zähne richten, bitte: 50 M.", ("pay", 50)),
    "g12": ("🛶", "Bootsausflug mit Bergung: 100 M.", ("pay", 100)),
    "g13": ("🚧", "Neuer Gehweg vor deinen Häusern: 40 M für jedes Haus, 115 M für jedes Hotel.", ("repair", 40, 115)),
    "g14": ("🏁", "Rückenwind! Lauf weiter bis Los und hol dir dein Gehalt.", ("go", 0)),
    "g15": ("👮", "Zu laut gefeiert. Du musst ins Gefängnis, ohne Umweg über Los.", ("jail",)),
    "g16": ("🎟️", "Du kennst jemanden, der jemanden kennt. Heb die Karte auf: Sie holt dich einmal aus dem Gefängnis.", ("free",)),
}
CARDS = {**CHANCE, **CHEST}
DECK_OF = {**{k: "chance" for k in CHANCE}, **{k: "chest" for k in CHEST}}
DECK_NAME = {"chance": "Ereigniskarte", "chest": "Gemeinschaftskarte"}


def catalog() -> dict:
    """Vorderseiten für layout["cards"] – gezeichnet werden sie im Client (pieces.ts)."""
    return {k: {"title": DECK_NAME[DECK_OF[k]], "text": text, "icon": icon, "deck": DECK_OF[k]}
            for k, (icon, text, _) in CARDS.items()}
