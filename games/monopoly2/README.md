# Monopoly am Spieltisch (Prototyp)

Neu auf der Spieltisch-Engine, unabhängig von `games/monopoly` (nur dessen Bilder und Modelle werden gelesen).
**Leitlinie (Luk, 2026-12-03):** Es soll sich anfühlen wie das echte Brettspiel. Interaktionen auf dem Tisch statt Popups,
echte Geldscheine, Miete nur auf Verlangen, Handel nur im eigenen Zug. Handy-Bedienung kommt später.

| Was | Am Tisch |
|---|---|
| Würfeln / Zug beenden | Becher schütteln / Becher antippen oder zum Nächsten ziehen |
| Ziehen | Figur antippen (läuft selbst) oder aufs Zielfeld ziehen |
| Kaufen | Urkunde liegt bereit: Geld antippen (passender Betrag) oder Scheine hinziehen. Nicht kaufen: Becher weitergeben |
| Miete | Besitzer zieht die Urkunde zum Platz des Schuldners. Kein Hinweis; würfelt ein anderer, ist sie verschlafen |
| Bezahlen | Geld antippen oder Scheine zum Empfänger ziehen, gewechselt wird von selbst |
| Handeln | Eigene Urkunde/Schein zum Platz eines anderen ziehen oder dessen Urkunde auf die Mitte. Beide legen und nehmen, 🤝 = einschlagen (jede Änderung hebt es auf), ✋ = abbrechen |
| Karte lesen | Antippen |
| Pleite | Figur in die rote Schachtel |

**Es fehlt noch:** Versteigerung (5-Sekunden-Hammer, braucht Timer in der Engine), Häuser/Hotels, Hypothek, Ereignis- und
Gemeinschaftskarten, Gefängnis, mehr als 4 Plätze, Figurenwahl, Klänge, Handy.
Im Hub als „Monopoly am Tisch“ unter `/monopoly2/` (läuft im `games-server`, im Komplett-Image auf Port 8094).
Ohne Häuser geht kaum jemand pleite – Hausregel „Spieldauer“ in Runden.

```bash
# Client bauen (Repo-Wurzel), dann Server auf http://127.0.0.1:8099
podman run --rm -v "$PWD":/repo:z -w /repo/games/monopoly2/client docker.io/library/node:22-alpine sh -c 'npm ci && npm run build'
podman run --rm --network=host -e TABLETOP_DB= -v "$PWD":/repo:ro,z localhost/mono-test-deps python -u /repo/games/monopoly2/server/main.py
# Tests
podman run --rm -v "$PWD":/repo:ro,z localhost/mono-test-deps sh -c 'cd /tmp && python -I /repo/games/monopoly2/tests/test_rules.py'
```
Browser-Test: Kopf von `tests/ui/monopoly_smoke.py`.
