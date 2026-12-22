# Aale und Rolltreppen

Leiterspiel unter Wasser am Treffen-Spieltisch (Engine 2.12, Regel-API 2), für 2–6 Spieler und Computer.

| Datei | Inhalt |
|---|---|
| `server/layout.py` | 10×10-Brett in Schlangenlinie (`f1` … `f100`), Startplatz, Schachtel; Lage der Rolltreppen und Aale |
| `server/rules.py` | Regeln: würfeln, Figur antippen → läuft Feld für Feld, Rolltreppe hoch, Aal runter |
| `server/main.py` | `GameDef` (6 Farben, Platznamen, Lobby-Satz) |
| `client/src/board.ts` | Brett als bedruckter Karton: Meer, Felder, gezeichnete Rolltreppen und Aale |
| `client/src/main.ts` | `startTable()` mit eigenem Brett – Figuren, Würfel, Anzeige kommen aus der Engine |

Regeln: Wer dran ist, würfelt und zieht seine Figur um die Augenzahl. Unten an einer Rolltreppe fährt sie hoch, auf
dem Kopf eines Aals rutscht sie zum Schwanz. Mehrere Figuren dürfen auf einem Feld stehen. Feld 100 muss genau
erreicht werden, sonst bleibt man stehen. Wer zuerst auf 100 steht, gewinnt.
Hausregeln (Standard aus): **Zurückprallen** (überzählige Augen von 100 zurücklaufen), **Bei 6 nochmal würfeln**.

Lokal: `python games/aale/server/main.py` (Port 8101), Client `games/aale/client` (`npm run build`).
Tests: `python -I games/aale/tests/test_rules.py`, Browser `tests/ui/aale_smoke.py`.
Im Hub unter `/aale/` (gemeinsamer Spieleserver, Komplett-Image intern Port 8093). Titelbild: `tests/ui/make_cover.py`,
Test über den Hub: `party-hub/tests/aale_via_hub.py`.
