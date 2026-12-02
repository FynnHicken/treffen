# Vision

**Ändern nur Luk** (Agenten schlagen Änderungen per Issue mit Label `entscheidung` vor).

**Treffen** ist ein selbst gehosteter, werbefreier Spieleabend für Freunde und Familie: Man trifft sich in einem Raum
im Hub, stimmt ab, und alle springen gemeinsam ins selbe Spiel – am Handy oder am PC, ohne Konto, ohne Werbung.

## Leitlinien
1. **Spielgefühl vor allem anderen.** Es soll sich anfühlen wie am echten Tisch: Handgriffe statt Dialoge und Popups
   (Würfelbecher schütteln, Karte selbst aufdecken, Figur greifen). Rückfragen an Spieler so wenige wie möglich.
2. **Der Server ist die Wahrheit.** Regeln, Zufall und Rechte prüft immer der Server; alles von Clients wird bereinigt
   und escaped; Host-Recht nur per signiertem Hub-Ticket.
3. **Neue Spiele sollen billig sein.** Was mehrere Spiele brauchen, gehört in die Spieltisch-Engine
   (`packages/tabletop*`) oder den Baukasten (`packages/boardgame-kit`), nicht in ein einzelnes Spiel. Ein neues
   Tisch-Spiel ist idealerweise nur `layout.py` + `rules.py` + Tests + ein Aufruf `startTable()`.
4. **Updates machen nichts kaputt.** Engine mit SemVer und Übersetzungsschicht für alte Regel-APIs, gepinnte
   Abhängigkeiten, CI muss grün sein, `main` nur per geprüftem PR.
5. **Das Original ist der Standard.** Hausregeln und Freiheiten gibt es, aber als Host-Einstellung, standardmäßig aus.
6. **Handy ist gleichwertig.** Jede Oberfläche funktioniert am Handy hoch und quer.
7. **Alles auf Deutsch.** Geld in Euro, in Monopoly DM.

## Aktueller Fokus (Stand 2026-11-28)
- Spieltisch-Engine ausbauen und weitere Spiele darauf bringen (zuletzt Mau-Mau als erstes reines Kartenspiel im Hub).
- Monopoly perfektionieren.
- Sicherer werden, Spiele leichter hinzufügen, schlanker arbeiten (Agenten über Issues/PRs, wenig Tokens).
