# Spieltisch-Engine – Änderungen

Gilt für beide Hälften der Engine, die immer dieselbe Nummer tragen:
`packages/tabletop` (Client, `src/version.ts`) und `packages/tabletop-server` (Server, `tabletop_server/version.py`).
Ein Test (`packages/tabletop-server/tests/test_conformance.py`) prüft, dass beide gleich sind und hier ein Abschnitt steht.

**Versionsschema (SemVer)**

| Teil | Wann erhöhen | Was heißt das für Spiele? |
|---|---|---|
| MAJOR (`3.0.0`) | Regel-Schnittstelle oder Protokoll inkompatibel geändert | Spiele müssen angepasst werden – oder laufen über eine Übersetzungsschicht weiter (wie API 1 in 2.0) |
| MINOR (`2.1.0`) | Neue Möglichkeiten (z. B. Karten, Marker) | Bestehende Spiele laufen unverändert |
| PATCH (`2.0.1`) | Fehlerbehebung | Bestehende Spiele laufen unverändert |

**Welches Spiel läuft mit welcher Version?** Jedes Spiel meldet sie selbst:
`GET /<spiel>/api/health` → `{"version": "<Spiel>", "engine": "<Engine>", "rules_api": <1|2>}`,
im Spiel unten rechts („Schach 1.0.0 · Spieltisch 2.0.0“) und in der Browser-Konsole.
Weil jedes Spiel die Engine beim Bauen als Quellcode einbindet, hat ein frisch gebautes Spiel immer die aktuelle
Engine – es gibt keine „alten Stände“ einzelner Spiele, solange die CI grün ist.

**Ablauf bei einer Änderung an der Engine**
1. Nummer in `version.py` **und** `version.ts` erhöhen, hier einen Abschnitt schreiben.
2. CI prüft automatisch jedes Tisch-Spiel (Pflicht-Prüfung: Computer-Partien, Speichern/Laden, Ansichten)
   plus die Regel- und Browser-Tests der Spiele. Rot = nicht ausrollen.

---

## 2.15.0 – 2026-12-22

Alles, was Monopoly am Tisch noch gefehlt hat. Bestehende Spiele laufen unverändert.

- **Aufsetz-Klang:** Figuren setzen mit einem dumpfen, weichen „Tock“ auf (`place`) statt mit dem hellen Klack, der wie ein
  Würfel klang. Gilt für alle Spiele, auch beim Laufen Feld für Feld.
- **Fristen:** Regeln können mit `deadline(room)` und `on_deadline(room)` etwas nach Ablauf einer Zeit geschehen lassen (Hammer
  einer Versteigerung). Der Spielstand bekommt dann `timer: {left}`. Ohne Leute am Tisch ruht die Frist.
- **Felder:** `spots` (feste Standplätze statt Raster), `y` (liegt höher), `scale` (Karten in einer Auslage oder auf einem Stapel
  größer oder kleiner), Stapel lassen sich mit `angle` drehen.
- **Züge** mit `quiet` sind erlaubt, bekommen aber keinen Ring. Geld mit `glow` leuchtet auch ohne festen Betrag.
- **Eigene Figuren:** `piece(id, spec, layout, show)` bekommt die sichtbare Vorderseite; kleine Gegenstände melden ihre
  Trefferfläche mit `obj.userData.hit = { r, h }`, eigene Karten ihr Maß mit `obj.userData.card = { w, h }`.
- **Vorrat:** Gleiche Teile mit `"pool": True` (Häuser im Baukasten) sind austauschbar: Man greift irgendeins, die Engine nimmt
  das, das laut Regeln ziehen darf.
- **Tippen:** Ist ein Feld mit `share` ein erlaubtes Ziel, gewinnt das Ziel vor der Figur, die schon darauf steht.
- **Fristen** überstehen einen Neustart (`shift_deadline`). Fehler in einem Raum halten die Uhr der anderen nicht mehr an.
- **Festgehaltene Figuren** werden losgelassen, wenn der Zug endet.
- **Lobby-Nachricht:** `TREFFEN_ZUR_LOBBY` trägt `alle`. Der Hub beendet nur dann für alle, wenn der Knopf es sagte und der
  Absender wirklich Host ist.

## 2.14.0 – 2026-12-22

- **Siegerkarte im Hub:** neuer Knopf zurück in die Lobby – beim Host „Spiel beenden – alle zur Lobby“, bei den anderen
  „Zur Lobby“ (nur für einen selbst). Der Client schickt dem Hub dafür `TREFFEN_ZUR_LOBBY` (`postMessage`). Direkt
  geöffnete Spiele zeigen den Knopf nicht.
- **Ton-Knöpfe im Hub:** 🔊 und 🎲 waren dort mit Raumcode und Spielname ausgeblendet, jetzt stehen sie klein am rechten Rand.

## 2.13.0 – 2026-12-22

Klang je Material: Würfel, Karten, Geldscheine – und ein Knopf für „Ton aus“.

- **Würfelklang:** Jeder Aufprall wird neu zusammengesetzt aus Material (`kunststoff` ist Standard, dazu `holz`, `stein`,
  `metall`), Unterlage (Brett, Tisch, Kante, Würfel, Becher) und Zufall. Vorgabe je Spiel mit
  `startTable({ diceSound: 'holz' })`, eigene Sets mit `registerDiceSound(id, {...})`.
- **Knöpfe oben:** 🔊 schaltet allen Ton an/aus, 🎲 wechselt den Würfelklang mit Kostprobe (nur bei Spielen mit Würfeln).
  Beides merkt sich der Browser, für alle Tisch-Spiele gemeinsam.
- **Karten und Geldscheine** klingen nach Papier statt nach Holz (`cardLift`, `cardPlace`).
- **Geschlagene Figuren** fliegen erst raus, wenn die schlagende Figur angekommen ist. Vorher knallte es, während sie noch lief.
- **Zweiklang nach dem Wurf** nur noch, wenn das Spiel es will: `startTable({ cheer: (values, s) => … })`. Mensch: bei
  jeder 6, Aale: bei einer 6 mit Hausregel „Bei 6 nochmal“, sonst nie.
- **Monopoly am Tisch:** Mitspieler sehen und hören die Figur Feld für Feld laufen (`walk=True`).
- Neu exportiert: `diceHit`, `diceRattle`, `diceSounds`, `getDiceSound`, `setDiceSound`, `registerDiceSound`, `isMuted`,
  `cardLift`, `cardPlace`.

## 2.12.0 – 2026-12-22

Geräusche passen zu dem, was man sieht – beim Würfeln und beim Ziehen. Bestehende Spiele laufen unverändert.

- **Freier Blick im Hub:** Läuft der Tisch im Fenster des Hubs, zeigt er Raumcode und Spielname nicht noch einmal – beides
  steht in der Leiste darüber. Die Statuszeile rückt nach oben. Direkt geöffnet bleibt alles wie bisher.
- **Hinweis bei Verbindungsabbruch:** „Verbindung weg – verbinde neu …“ nach 2,5 Sekunden (vorher nur ein roter Punkt).
- **Becher:** klappert, solange er wackelt (vorher Stille, sobald die volle Schüttelstärke erreicht war), auch wenn
  Mitspieler schütteln, und erst, wenn die Würfel wirklich drin sind. Neu: kurzes Rauschen beim Auskippen (`pour`).
- **Ziehen:** Bei Zügen mit `walk` klackt die Figur beim Loslassen auf ihr Feld und läuft dann hörbar los; das letzte
  Feld vor Rolltreppe/Aal klingt wie eine Ankunft.
- **Neu:** `startTable({ rides: { escalator: 'up', eel: 'down' } })` – Züge mit diesem `reason` bekommen einen eigenen
  Klang (`rideUp`, `rideDown`) und dauern mindestens 0,6 s. Genutzt von Aale und Rolltreppen.
- **Neu:** `room.move_piece(…, walk=True)` – die Figur läuft den Weg auch dann Feld für Feld, wenn ein Mitspieler sie
  gerade hält (vorher flog sie bei den anderen direkt ans Ziel, mit einem einzigen Klack).
- **„Du bist dran“ und Fanfare** warten, bis Würfel und Figuren stehen (höchstens 6 s, im Hintergrund-Tab sofort).
- **Fix:** Der Ton wird auch freigeschaltet, wenn die erste Berührung Becher oder Figur trifft, am Handy beim Loslassen
  und nach einer Unterbrechung erneut. Gesperrte Töne werden ausgelassen statt gesammelt nachgeholt.

## 2.11.0 – 2026-12-22

Mehr Tische pro Prozessorkern (Messwerte: Issue #6). Spiele müssen nichts ändern.

- **Postausgang je Verbindung** (`outbox.py`): eine Schlange und ein dauerhafter Sender statt eigener asyncio-Tasks je
  Nachricht und Empfänger. Ein langsames Handy bremst niemanden; staut sich bei ihm zu viel, wird es getrennt und holt
  sich beim Neuverbinden den vollen Stand.
- **Zeiger gebündelt:** Der Server sammelt Zeiger je Raum und schickt höchstens 10-mal pro Sekunde eine Nachricht
  `PRESENCE_BATCH {p: {<id>: Zeiger | null}}` (ersetzt `PRESENCE {from, p}`). Der Client sendet seinen Zeiger auch nur
  noch 10-mal pro Sekunde. Tabs, die beim Update offen waren, sehen bis zum Neuladen keine fremden Zeiger.
- **Spielstände werden erst beim Betreten geladen** (`Store.load` statt `load_all`), dadurch können sich mehrere
  Prozesse eine Datei teilen (`GAMES_WORKERS`, siehe `games-server/start.py`). Ist die Datei kurz gesperrt, wird es
  wiederholt statt das Speichern abzuschalten.

## 2.10.0 – 2026-12-21

Rechteckige Tische – alle sitzen gerade an einer Tischseite, niemand mehr an einer Ecke.

- **Neu:** `tabletop_server.seating`: Tischform und Sitzordnung. `GameDef`/`Variant` nehmen `table=(Breite, Tiefe)` und
  `sides=(vorn, links, hinten, rechts)`, z. B. `sides=(2, 0, 2, 0)` für zwei Teams. Braucht das Layout die Plätze selbst
  (Handkarten, Ablagen), einmal `seating(…)` anlegen, `seating.at(platz, abstand_zur_kante)` benutzen und als `seating=` übergeben.
- **Standard:** bis 5 Spieler 17–18 × 14, zu sechst 3 gegen 3, zu acht 3-1-3-1 an einem breiteren Tisch.
  `seat_angles` gilt weiter, jeder rückt an die nächste Tischseite.
- **Protokoll:** `game.table` und `game.spots` im Zustand.
- **Client:** Tisch, Beine, Stühle, Tischschatten, Würfelgrenzen und Kamera richten sich nach dem Server. Wer außen sitzt, schaut
  trotzdem gerade über den Tisch. `TableScene.setTable()` ersetzt `setSeats()`, `tableW`/`tableD` ersetzen `tableSize`;
  die Option `startTable({tableSize})` entfällt (jetzt `table=` am Server).

## 2.9.1 – 2026-12-21

- **Fix:** Folgt einem Zug sofort ein zweiter Zug derselben Figur (Rolltreppe/Aal, Leiter, Sprungfeld), hängt die
  Animation ihn jetzt hinten an. Vorher brach der zweite Zug das Feld-für-Feld-Laufen ab, die Figur hüpfte danach den
  Rest des ersten Wegs nach und wieder zurück. Der angehängte Sprung dauert je nach Weite etwas länger.
  Steht der Tab im Hintergrund oder ist eine Figur mehr als 16 Schritte im Rückstand, springt sie direkt ans Ziel,
  statt alles nachzuspielen.

## 2.9.0 – 2026-12-21

Spielezimmer – der Tisch steht nicht mehr im Dunkeln. Gilt für alle Spiele ohne Änderung, abschaltbar mit
`startTable({ room: false })` oder `?raum=0` in der Adresse.

- **Zimmer** (`src/room/`): Kamin, Bücher- und Spieleregale, Fenster, Sofa, Tür, Teppich – alles per Code gebaut, keine
  fremden Assets. Das Licht wird beim Aufbau einmal in die Eckpunkte gerechnet (`bake.ts`): keine zusätzlichen Lichtquellen,
  rund ein Dutzend Zeichenaufrufe, weiter Render-on-Demand. Am Handy halb so große Texturen.
- **Möbel** (`furniture.ts`): Tischbeine, ein Stuhl je Platz (folgt der Spielvariante). Stühle, die den Blick auf die
  Platte verdecken würden, blenden sich aus; der eigene ist von der eigenen Seite nie zu sehen.
- Tisch, Figuren und Becher spiegeln das Zimmer statt eines neutralen Studios.
- **Lebendig** (`alive.ts`): Das Kaminfeuer flackert, die Kaminuhr zeigt die Uhrzeit des Geräts, hinter dem Fenster liegt eine
  Landschaft mit echter Tiefe (Sehstrahl bis zu mehreren Ebenen draußen). Im Leerlauf brennt das Feuer nur am PC mit
  Grafikkarte weiter (~20 Bilder/s, nur solange es im Bild ist, ohne Schatten neu zu rechnen); am Handy, ohne GPU, bei zu
  langsamen Geräten und bei „Bewegung reduzieren“ bewegt es sich nur, wenn ohnehin gezeichnet wird. Sonst weiter Render-on-Demand.
- **Kamera**: am PC 53° statt 46° geneigt (Handy unverändert); Herauszoomen endet vor den Wänden.
- Behoben: Platzsets lagen bei schrägen Plätzen (6/8 Spieler, Tandem) spiegelverkehrt zum Namen.

## 2.8.2 – 2026-12-19

- **Fix:** Freies Spiel auf Feldern mit `share` (Leiterspiel, Monopoly am Tisch): Figuren werden dazugestellt statt
  geschlagen. Vorher ging der Zug auf ein besetztes Feld gar nicht (oder schlug die andere Figur zurück).
- **Fix:** Freies Spiel, Schlagen: das Start-/Heimfeld der geschlagenen Figur zählt nicht mehr als besetzt, nur weil
  die ziehende Figur dort noch stand; ein Startplatz mit `share` nimmt immer auf.
- **Fix:** Sieger-Fanfare nur für Gewinner und Zuschauer, nicht mehr auch für alle, die verloren haben.

## 2.8.0 – 2026-12-03

Anfassen statt Knöpfe – Geldscheine, Antippen, Karten lesen, Becher weitergeben. Erstes Spiel damit: `games/monopoly2` (Prototyp).
Alles optional, bestehende Spiele laufen unverändert.

- **Geldscheine** (`tabletop_server.money`, `MoneyLayer`): Regeln rechnen mit Beträgen, auf dem Tisch liegen Scheine (`split`).
  Felder mit `zone: "money"`, Ansicht `money` + `pays`; ziehen = ein Schein, antippen = passender Betrag (`exact`) oder ein
  Schein. Ereignis `MONEY_MOVED`: Scheine fliegen sichtbar. Eigene Summe steht neben dem eigenen Geld.
- **Antippen von Feldern** (`taps`, `TapLayer`) → Aktion an die Regeln, ohne Knopf.
- **Karten lesen**: `layout.board.inspect` – offene Karte antippen = groß vor der Kamera. Züge mit `select: true` heben die
  Karte erst hoch, ein Tipp auf ein Ziel legt sie ab.
- **Becher weitergeben**: `can_pass` → Becher antippen oder wegziehen schickt die Aktion `pass`.
- **Eingreifen außerhalb des Zugs ohne Hinweis**: `anytime: true` – `moves` gelten auch für Plätze, die nicht in `to_move` stehen.
- Felder mit `share: true` (mehrere Figuren nebeneinander, `angle` dreht sie), `r` (Fangradius); Züge mit `walk: true` laufen
  auch beim Antippen Feld für Feld.
- `bot_pause(room, seat, action)`: Computer wartet, damit Menschen noch eingreifen können.
- `startTable({tableSize, noteUrl})`.
- Dokumentiert: Der Würfelbecher ist frei bei `phase: "roll"` und `rolls_left > 0`.

## 2.7.1 – 2026-12-02

Touch-Fix für iOS/Handy beim Gedrückthalten (z. B. Würfelbecher):

- **Keine iOS-Lupe / Textauswahl auf dem Spieltisch**: `app.css` und `tabletop.css` setzen `-webkit-user-select: none`,
  `-webkit-touch-callout: none`, `touch-action: none` und `overscroll-behavior: none` (Eingabefelder bleiben normal
  auswählbar); `TableScene` blockiert `touchstart`-, `selectstart`- und `contextmenu`-Defaults direkt auf dem
  WebGL-Canvas. Wirkt für alle Spieltisch-Spiele.

---

## 2.7.0 – 2026-11-27

Tischgespräch – was am echten Tisch nebenbei passiert. In jedem Spiel mit `startTable`, ohne Spielcode.

- **Reaktionen**: 😊 unten links → Emoji-Leiste (👍 👏 😂 😮 😅 🤔 🔥 ❤️ 😬 🎉); das Emoji steigt bei allen über dem
  eigenen Platz auf. Nachricht `REACT` → `REACTION` (flüchtig wie Zeiger, nicht gespeichert, feste Auswahl, höchstens
  alle 1,2 s). Client: `client.react()`, `client.onReaction()`.
- **Verlauf**: 📜 zeigt die letzten 60 Einträge – Hinweise (NOTE, mit eigenem Text für den Betroffenen), Würfe, Züge
  auf Brettfeldern („e2 → e4“), Start/Ende. Regeln können jedem Ereignis einen Verlaufstext geben (`"log": "…"`).
- Zurücknehmen und Mau-Mau-Farbwunsch melden sich mit „Du …“ beim Betroffenen.

## 2.6.0 – 2026-11-27

Am Tisch: **Schachuhr** und **Zug zurücknehmen** – beides Hausregeln, Standard aus. Schach 1.4.0 (klassisch) und
Dame 1.1.0 bieten die Uhr an.

- **Bedenkzeit** (`clock`: ohne, 1, 3, 5, 10, 15, 30 Minuten je Spieler) für Regeln mit `uses_clock = True`. Die Zeit läuft
  für alle in `to_move` (auch mehrere), ein Zug „drückt die Uhr“. Abgelaufen → verloren (oder `on_timeout(room, seat)`
  der Regeln entscheidet); Server prüft viermal je Sekunde. `play.clock = {left, running}`; übersteht Speichern/Laden
  (Zeit, in der der Server weg war, zählt nicht).
- Client: **3D-Schachuhr** neben dem Brett (zwei Plätze; Ziffernblatt je Spieler zu ihm gedreht, Drücker), eigene Zeit in
  der Statuszeile (unter 20 s rot). Zeichnet nur, wenn sich eine Ziffer ändert. Lage: `layout.board.clock = {x, z}`.
- **Zurücknehmen** (`undo`, nur Spiele ohne Geheimwissen, `GameDef(undo=False)` schaltet ab): Knopf „↩️ Zurücknehmen“;
  alle anderen Menschen am Tisch werden gefragt (Ja/Nein), Computer stimmen immer zu. Zurück geht es bis vor den letzten
  eigenen Zug (spätere Züge anderer gehen mit). Würfe werden nie zurückgenommen. Ereignisse `UNDO_ASKED`,
  `UNDO_CLEARED`, `STATE_RESTORED`; Nachrichten `UNDO`, `UNDO_ANSWER`.
- Auswahl-Hausregeln mit Zahlen prüfen jetzt `choices`.
- Computer-Tempo für Tests: `TABLETOP_BOT_SPEED`. Neuer Test `tests/test_table.py`.

## 2.5.0 – 2026-11-27

**Freies Spiel** – wie am echten Tisch, ohne Regelprüfung. Für jedes Tisch-Spiel automatisch dabei.

- Hausregel „Freies Spiel (ohne Regeln)“ (Schlüssel `free`, Standard **aus**), kommt von der Engine. Abschaltbar je Spiel:
  `GameDef(free_play=False)`. Aufgebaut wird wie gewohnt (`setup` der Regeln), danach gilt:
  alle am Tisch dürfen jede Figur/Karte greifen und auf jedes freie Feld bzw. jede Zone legen, jederzeit würfeln,
  Karten doppelt antippen = umdrehen, Knopf „🔀 … mischen“ je Stapel; Computer spielen nicht mit; der Host beendet die
  Runde mit „🏁 Zurück in die Lobby“. Geheimes bleibt geheim (fremde Hand verdeckt, bis man sich eine Karte nimmt).
- Spielstand im freien Spiel: `{"free": true, "say": …, "acts": …}` statt der Ansicht der Regeln.
- Zonen-Feldern kann man `label` geben (Text des Misch-Knopfs).
- Antippen-Ziel: Liegt auf einer Ziel-Zone schon eine Karte, legt Antippen darauf ab, statt sie zu greifen.
- Neuer Test `tests/test_free.py`.

## 2.4.0 – 2026-11-27

Karten, Stapel, Hände – und Knöpfe für Aktionen ohne Figur. Erstes Kartenspiel: **Mau-Mau** (1.0.0, Vorlage, nicht im Hub),
wieder ohne eigenen Client-Code.

**Neu – Server**
- **Zonen**: Felder mit `zone` = `stack` | `hand` (mit `owner`) | `row` tragen mehrere Gegenstände in einer Reihenfolge
  (`order`); `up` = offen/verdeckt. `room.move_piece(id, feld, up=…)` und `room.flip_piece(id, up)` für Regeln.
- **Geheime Vorderseiten**: Karten (`kind: "card"`) haben eine Vorderseite (`face`), die nur der Server kennt. Spieler
  bekommen sie als `show` nur, wenn sie sie sehen dürfen (offen, eigene Hand; Regeln können `can_see` setzen) – im
  Zustand je Platz und in Ereignissen (`secret` je Platz, `personalize` setzt es ein). Mischen tauscht die Vorderseiten
  zwischen den Karten (gemerkte Karten-IDs helfen nichts). Ereignisse `PIECE_FLIPPED`, `STACK_SHUFFLED`.
- `tabletop_server.cards`: `french_deck`, `card_pieces`, `zone`, `deal_new`, `shuffle`, `pieces_on`, `top`, `card_name`.
- **Aktionen ohne Figur**: jeder Aktionstyp (`pass`, `choose` …); mit `label` und `action_buttons = True` als Knopf
  am Tisch (`acts` im Spielstand). Neue Nachricht `ACT` (nur einfache Werte, Regeln prüfen).
- Pflicht-Prüfung: keine Vorderseite verlässt den Server, `show` nur für die, die sehen dürfen.
- Spielstände speichern `order`, `up`, `face`.

**Neu – Client**
- `createCard` (Vorderseite aus `layout.cards`, Rückseite aus `layout.card_back`); Standard für `kind: "card"`.
- `PieceLayer`: Stapel übereinander, Hand aufgefächert am Platz (die eigene größer, gekippt, sortiert; spielbare Karten
  rücken vor), Auslage in einer Reihe; Karten drehen sich um, wenn sie sichtbar werden. `restPose()`.
- Knöpfe der Regeln unter der Statuszeile (`client.act()`, `client.myActs`); Hinweise erscheinen darunter statt darüber.
- Standard-Brett: `surface: "felt"` (Spielmatte), Stapel als Kartenumriss.
- Punktezeile zeigt nur besetzte Plätze, mit Namen.

**Behoben**: Erlaubte Züge galten nur in einer Phase namens `move` – jetzt in jeder Phase, wenn die Regeln Züge liefern.

## 2.3.0 – 2026-11-27

Spieltisch-App und Bausteine: Ein neues Tisch-Spiel besteht aus Regeln + Brett-Daten, der Client aus einem Aufruf.
Mensch (1.2.0) und Schach (1.3.0) sind umgestellt (je ~400 Zeilen weniger), **Dame** (1.0.0) ist das erste Spiel
ganz ohne eigenen Client-Code und dient als Vorlage.

**Neu – Client**
- **`startTable({id, title, board?, piece?, texts?, hint?, status?, setup?})`**: baut Oberfläche (Raum-Link, Name,
  Statuszeile, Start, Siegerehrung, Würfel-Knopf, Hinweise, Versionen), Tisch, Namensschilder, Hausregeln, Zeiger,
  Figuren, Würfel (wenn das Layout welche hat), Markierungen und das Leuchten am Platz, der am Zug ist. Brett und
  Würfel-Hindernisse werden beim Variantenwechsel neu gebaut. HTML/CSS liegt in der Engine (`app/app.css`).
- **Standard-Anzeige** (`setupHud`) aus dem Spielstand: `say` (Statuszeile), `alerts` („Schach!“, Handy vibriert),
  `scores`, `finished`/`result` (Siegerehrung), Ereignis `NOTE` (kurzer Hinweis an alle, eigener Text für den
  Betroffenen). Platzhalter `{who}`, `{p2}`, `{s2}`; Texte werden escaped.
- **`MarkLayer`**: `marks: [{field, kind: last|alert|hint}]` der Regeln → Felder leuchten (eckig bei `cells: "square"`).
- **Standard-Brett** (`createGenericBoard`): Holzplatte mit gemalten Feldern (rund/eckig, Farben), Linien, rund oder eckig.
- **Standard-Figuren** (`createPiece`): `pawn`, `disc`, `king` (Doppelstein), `stone`, `flip`, `cube`, `cone`, `ring`.
- `PieceLayer({surfaceY})` nimmt auch eine Funktion (Brett mit anderer Höhe nach Variantenwechsel).

**Neu – Server**
- `tabletop_server.boards`: `grid` (Schachbrett-Muster, Löcher), `hexgrid`, `ring_track`, `tray` (Ablagen),
  `seat_point`, `lines_between`, `layout` (Größe aus den Feldern).
- `Variant(seat_names=…, min_players=…, lobby=…)` (auch an `GameDef` für Spiele ohne Varianten) →
  `state.game.seat_names/min_players/lobby`. Start prüft `min_players` der Variante.
- Pflicht-Prüfung prüft die Standard-Anzeige (Platzhalter, Plätze, Felder der Markierungen, NOTE).

**Kompatibel**: Spiele, die `startTable` nicht nutzen, laufen wie bisher (alle Bausteine bleiben einzeln exportiert).

## 2.2.0 – 2026-11-27

Für Schach zu viert (Schach 1.2.0: Teamschach, Tandem, Vierschach).

**Neu**
- `TableScene.setTurnSeat()` nimmt auch mehrere Plätze (Tandem: auf beiden Brettern ist jemand am Zug).
- `Room.auto_member()` / `note_auto()`: Wer vom Computer gespielt wird, sitzt jetzt am Raum (testbar). Dürfen mehrere
  Plätze gleichzeitig handeln, kommen die Computer **reihum** dran – je Stelle in `to_move` (bei Tandem: je Brett).

**Behoben**
- Zwei Computer gleichzeitig am Zug: Bisher spielte immer nur der erste, das zweite Brett stand still.
- `SET_SETTINGS` mit Spielvariante **und** deren Hausregeln in einer Nachricht: Die Variante gilt jetzt zuerst, ihre
  Hausregeln danach (vorher wurden sie verworfen, weil die alte Variante sie nicht kannte).

## 2.1.0 – 2026-11-27

Spielvarianten: Ein Spiel kann mehrere Bretter/Spielarten mitbringen, jede mit eigener Platzzahl und eigenen Regeln.
Erstes Spiel damit: Mensch ärgere dich nicht für 4, 6 und 8 (Mensch 1.1.0).

**Neu**
- **`Variant`** (`tabletop_server.rooms`, exportiert): `Variant(id, titel, seat_colors, layout, rules, seat_angles?,
  players?, hint?)`; `GameDef(…, variants=[…], auto_variant=True|False, variant_label="…")`. Die erste Variante ist der
  Standard. Bestehende Spiele (ein Brett) ändern nichts – sie haben intern eine Variante `standard`.
- **Hausregel „Spielvariante“** kommt von der Engine (Schlüssel `variant`, erscheint nur bei mehreren Varianten). Mit
  `auto_variant` gibt es „automatisch (nach Spielerzahl)“: Kommt jemand in die volle Lobby, wechselt der Tisch auf das
  nächstgrößere Brett und gibt ihm einen Platz; steht jemand auf, geht es zurück. Kein Dialog, keine Rückfrage.
- **Ereignis `BOARD_CHANGED`** (nur in der Lobby): neues `game` (Plätze, Farben, Lage), `layout`, `pieces`, `members`,
  `settings`, `settings_schema`. Passen die Plätze nicht mehr, rücken alle der Reihe nach zusammen; wer keinen Platz hat,
  schaut zu (Menschen vor Computern).
- **Lage der Plätze** (`seat_angles` in Grad, 0 = unten, im Uhrzeigersinn): Partner können nebeneinander sitzen.
  Client: `TableScene.setSeats(n, winkel)`, `seatAngle()`, `onSeatsChanged()`, `setFocusRadius()`; Platzsets und
  Namensschilder bauen sich bei einem Wechsel selbst neu (SeatLabels übernimmt die Werte aus dem Zustand).
- **`to_move` im Spielstand**: Der Raum ergänzt die Liste der Plätze, die handeln dürfen. `TableClient.myTurn` nutzt
  sie – mehrere Plätze gleichzeitig am Zug sind möglich.
- **Figuren nach Regeln (API 2)**: Ob ein Platz eine Figur greifen darf, entscheiden allein `can_touch`/`actions` der
  Regeln, nicht mehr das feste `seat` im Layout (Team-Figuren, Figuren, die den Besitzer wechseln). API 1 wie bisher.
- Optional an Regeln: `can_start(room)` (genügt die Besetzung), `conformance_max_steps` (lange Spiele in der Prüfung).
- `SettingSpec.labels`: Anzeigetexte für Auswahlwerte. `DiceLayer.setObstacles()`, runde Hindernisse (`r`).
- Spielstände speichern die Variante; `/api/health` listet `variants`, `/api/rooms` die Variante je Raum.
- Pflicht-Prüfung spielt **jede Variante** einzeln (mit deren `conformance_settings`); bei mehreren Plätzen am Zug
  wechselt sie zufällig zwischen ihnen. Neuer Test `tests/test_variants.py`.

**Kompatibel**: Mensch-Regeln bleiben API 1. Das klassische 4er-Brett ist Feld für Feld gleich (Test vergleicht),
alte Spielstände laden weiter. Clients ohne `BOARD_CHANGED`-Kenntnis würden es ignorieren – neu laden hilft.

## 2.0.1 – 2026-11-27

- Pflicht-Prüfung (`tests/test_conformance.py`) setzt `TABLETOP_CONFORMANCE=1` für jedes Spiel. Spiele dürfen dann einen
  schnellen Computer nehmen (Schach: eingebauter statt Stockfish), damit die Prüfung kurz bleibt. Keine Änderung für Spiele,
  die das nicht beachten.

## 2.0.0 – 2026-11-27

Erste Version mit Nummer. Neue Regel-Schnittstelle für Spiele jenseits von „würfeln und ziehen“; Schach als erstes Spiel darauf.

**Neu**
- **Regel-API 2** (`tabletop_server.rules.GameRules`): alles, was ein Spieler tun kann, ist eine *Aktion*
  (`{"type": "roll"}`, `{"type": "move", "piece", "to"}`). Pflicht: `setup`, `actions`, `apply`; optional `view`,
  `to_move`, `bot_action`, `can_touch`. Doku im Kopf von `rules.py` und in `docs/tabletop/KONZEPT.md` §12.
- **Ansicht je Platz** (`view(room, seat)`, `shared_view = False`): Server schickt jedem Mitglied nur seinen Spielstand
  (`GAME_UPDATED` mit `views` → `personalize`). Grundlage für Kartenspiele mit Handkarten.
- **Figuren wechseln die Art**: `room.pieces[id]["kind"]` + Ereignis `PIECE_CHANGED` (Bauer → Dame); Client tauscht
  das Modell an Ort und Stelle, Spielstände speichern die Art mit.
- **Antippen, dann Ziel antippen** (`PieceLayer`): Hat eine Figur mehrere Ziele, bleibt sie nach dem Antippen
  angehoben, die Ziele leuchten. Ein Ziel → zieht sofort (wie bisher). Kein Dauer-Rendern beim Warten.
- **Computer denkt außerhalb des Raum-Locks** (`Room.bot_plan` in einem Thread, danach `bot_apply`, wenn sich nichts
  geändert hat) – ein rechnender Schach-Computer bremst niemanden.
- **Versionen**: `ENGINE_VERSION`, `GameDef(version=…)`, `/api/health` und `state.game` mit `version`, `engine`, `rules_api`;
  `TableClient.versions`.
- **Pflicht-Prüfung** (`tabletop_server.conformance.check_game`, Runner `tests/test_conformance.py`) für jedes Spiel unter
  `games/*/server/main.py`.

**Kompatibel**
- Regel-API 1 (`Rules`: `can_roll/on_roll/moves/move/…`) läuft über `LegacyRules` unverändert weiter – Protokoll und
  Verhalten wie 1.x. Mensch ärgere dich nicht wurde **nicht** angefasst und besteht alle bisherigen Tests.
- Clients ignorieren unbekannte Ereignisse (älterer Client + neuer Server bleibt spielbar).

## 1.x – bis 2026-11-26 (ohne Nummer)

M1–M5 aus `docs/tabletop/KONZEPT.md`: Tisch, Präsenz, Figuren, Würfel, Regeln (API 1), Lobby, Hausregeln, Spielstände,
Hub-Tickets, Avatare. Einziges Spiel: Mensch ärgere dich nicht.
