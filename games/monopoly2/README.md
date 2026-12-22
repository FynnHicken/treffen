# Monopoly am Spieltisch

Neu auf der Spieltisch-Engine, unabhängig von `games/monopoly` (nur dessen Bilder und Modelle werden gelesen).
**Leitlinie (Luk, 2026-12-03):** Es soll sich anfühlen wie das echte Brettspiel. Interaktionen auf dem Tisch statt Popups,
echte Geldscheine, Miete nur auf Verlangen, Handel nur im eigenen Zug. Handy-Bedienung kommt später.

| Was | Am Tisch |
|---|---|
| Würfeln / Zug beenden | Becher schütteln / Becher antippen oder zum Nächsten ziehen |
| Ziehen | Figur antippen (läuft selbst) oder aufs Zielfeld ziehen |
| Kaufen | Urkunde liegt bereit: Geld antippen (passender Betrag) oder Scheine hinziehen |
| Miete | Besitzer zieht die Urkunde zum Platz des Schuldners. Kein Hinweis; würfelt ein anderer, ist sie verschlafen |
| Bezahlen | Geld antippen oder Scheine zum Empfänger ziehen, gewechselt wird von selbst |
| Handeln | Eigene Urkunde/Schein zum Platz eines anderen ziehen oder dessen Urkunde auf die Mitte. Beide legen und nehmen, 🤝 = einschlagen (jede Änderung hebt es auf), ✋ = abbrechen |
| Versteigern | Becher weitergeben, ohne zu kaufen. Schein antippen = Gebot um so viel erhöhen (höchstens 100 M auf einmal). Nach 5 Sekunden ohne neues Gebot fällt der Hammer |
| Ereignis, Gemeinschaft | Leuchtenden Stapel antippen. Die Karte liegt offen da und gilt sofort; Freikarten hebt man auf |
| Gefängnis | Figur in die Zelle setzen. Raus: Pasch, 50 M antippen oder Freikarte auf die Zelle legen; nach drei Versuchen wird gezahlt. Besucher stehen am Rand des Felds |
| Bauen, verkaufen | Haus aus dem Kasten auf den Farbstreifen ziehen, zurück in den Kasten = halber Preis. Gleichmäßig, 32 Häuser, 12 Hotels |
| Hypothek | Urkunde zur Kasse ziehen: belastet (rote Seite), noch einmal: ausgelöst plus 10 % |
| Karte lesen | Antippen |
| Pleite | Figur in die rote Schachtel |

**Hausregeln:** Spieldauer in Runden, ohne Versteigerung, bauen nur auf der Farbe, auf der man steht (Standard: wie im Original).

**Computer** (`server/bots.py`): kaufen, bieten, bauen, belasten, verkaufen und machen von sich aus Angebote, auch an Menschen.
Ein Angebot liegt 30 Sekunden, 🤝 nimmt an, ✋ lehnt ab. Für Abwesende wird nur gewürfelt, gezogen, gekauft und gezahlt.

**Vereinfacht:** Geht jemand an die Bank pleite, kommen seine Urkunden unbelastet zurück zum Kauf (statt sofort versteigert zu
werden). Bei „nächstes Werk“ zählt der letzte Wurf. Wer durch Pleite belastete Urkunden bekommt, zahlt keine Zinsen.
Gebaut und belastet wird nur im eigenen Zug (belastet und verkauft auch bei Schulden). Knappe Häuser werden nicht versteigert: Wer zuerst baut, bekommt sie.

**Es fehlt noch:** mehr als 4 Plätze, Figurenwahl, eigene Ansicht fürs Handy.
Im Hub als „Monopoly am Tisch“ unter `/monopoly2/` (läuft im `games-server`, im Komplett-Image auf Port 8094).
Texte der Karten: `server/karten.py`, gezeichnet werden sie in `client/src/pieces.ts`.

```bash
# Client bauen (Repo-Wurzel), dann Server auf http://127.0.0.1:8099
podman run --rm -v "$PWD":/repo:z -w /repo/games/monopoly2/client docker.io/library/node:22-alpine sh -c 'npm ci && npm run build'
podman run --rm --network=host -e TABLETOP_DB= -v "$PWD":/repo:ro,z localhost/mono-test-deps python -u /repo/games/monopoly2/server/main.py
# Tests
podman run --rm -v "$PWD":/repo:ro,z localhost/mono-test-deps sh -c 'cd /tmp && python -I /repo/games/monopoly2/tests/test_rules.py'
```
Browser-Test: Kopf von `tests/ui/monopoly_smoke.py`.
