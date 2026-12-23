# Karte – wo liegt was?

Nur den Abschnitt lesen, den deine Aufgabe braucht (`grep -n "^## " docs/agents/MAP.md`). Einstiegspunkte sind
Funktions-/Variablennamen – mit `grep -n` finden statt Dateien ganz zu lesen.
**Pflege:** Lange gesucht oder etwas Überraschendes gefunden? Eine Zeile im passenden Abschnitt ergänzen (im selben PR).

## Hub (Lobby, Räume, Party-System)
- **Client** `party-hub/js/` (klassische Skripte, Reihenfolge in `index.html` zählt): `state.js` (Zustand, WebSocket), `welcome.js` (Startseite, offene Räume),
  `session.js`, `settings.js`, `messages.js` (Nachrichten vom Server), `start.js` (Aufbau der Seite), `launch.js` (Spiel öffnen und starten), `voting.js`, `slot-machine.js`,
  `share.js`, `account.js` (Konto, Admin). Wichtige Namen: `partyState.games` (nur Spiele mit eigenem Dienst; die übrigen lädt
  `loadGameCatalog()` von `/api/games`), `HUB_SETTING_LABELS`
  (Texte der Raum-Einstellungen), `getGameUrl()` (Spiel-URL; Spiele aus `game.json` alle gleich), `gameTicketFragment()` (Ticket als `#ticket=`),
  `SLOT_GAMES` (Spielautomat, aus `partyState.games`). Kacheln der Lobby: `party-hub/tiles.js` (`HUB_TILES`), Stil `party-hub/hub.css`, Avatare `avatar.js`.
- **Server** `party-server/server.js`: `signTicket()` (HMAC mit `TREFFEN_TICKET_SECRET`), `HUB_SETTINGS_SCHEMA` (neue
  Raum-Einstellung = Eintrag hier + Label im Client), Spiel-IDs in `party-server/games.js` (fest + `/api/games`), Avatare `/party-ws/avatar/<RAUM>/<ID>.svg|json`,
  `wss.on('connection')`. Updater `party-server/updater.js` (Fynns Bereich: Kanäle `stable` = FynnHicken/main,
  `upstream` = dieses Repo).
- **Nginx** `party-hub/nginx.conf` + gemeinsame Routen `party-hub/nginx-locations.conf` – auch fürs Komplett-Image (dort setzt `Dockerfile.fly` 127.0.0.1 statt der Dienstnamen ein). Alles ohne eigene Regel geht an den Spieleserver (`@spiele`), der Prozess hängt vom Raumcode ab (`16-treffen-workers.sh`).
- **Tests** `party-server/test/server.test.mjs`, Browser `party-hub/tests/browser_smoke.py`, `spielleiste.py` (Leiste über dem Spiel, Vollbild), `<spiel>_via_hub.py`.

## Spieltisch-Engine (`packages/tabletop*`)
- **Server** `packages/tabletop-server/tabletop_server/`: `app.py` (FastAPI, `create_app`), `rooms.py` (`GameDef`, `Variant`,
  Räume, Hausregeln, Uhr, Rücknahme, freies Spiel), `rules.py` (Regel-API 2 `GameRules`: `setup/actions/apply/view/to_move/bot_action`,
  Doku im Dateikopf), `boards.py` (`grid`, `hexgrid`, `ring_track`, `tray`, `layout`), `cards.py` (Decks, Zonen, mischen),
  `persistence.py` (SQLite), `auth.py` (Tickets), `conformance.py` (Pflicht-Prüfung), `version.py`.
- **Client** `packages/tabletop/src/`: `app/startTable.ts` (ganze Oberfläche in einem Aufruf), `app/hud.ts` (Statuszeile,
  Siegerehrung aus Regel-Daten), `app/talk.ts` (Reaktionen, Verlauf), `engine/TableScene.ts`, `boards/generic.ts`,
  `objects/` (`PieceLayer` Figuren/Karten/Stapel, `cards.ts`, `pieces.ts`, `MarkLayer`, `ClockLayer`), `dice/`, `net/TableClient.ts`
  + `net/state.ts` (Protokoll), `room/` (Spielezimmer: `room.ts` Wände/Möbel, `bake.ts` eingerechnetes Licht, `textures.ts`, `alive.ts` Feuer/Uhr/Fenster, `furniture.ts` Stühle/Tischbeine), `ui/` (Platzschilder, Einstellungen, Avatare).
- **Konzept** `docs/tabletop/KONZEPT.md`: §12.2 Regel-API, §12.3 „am Tisch statt Dialoge“, §12.5 neues Spiel, §12.7 Varianten,
  §12.8 Karten, §12.9 freies Spiel, §12.10 Uhr/Rücknahme, Fahrplan (E2.8 ein Server für alle, E2.11 Material).
- **Version** `src/version.ts` = `tabletop_server/version.py` = `packages/CHANGELOG.md`.
- **Tests** `packages/tabletop-server/tests/test_{tabletop_ws,variants,free,table,conformance}.py`.

## Neues Tisch-Spiel (Rezept)
Vorlage `games/dame/` kopieren (kein eigener Client-Code nötig), Details `KONZEPT.md` §12.5:
1. `server/layout.py` – Felder/Figuren über `tabletop_server.boards` (Karten: `cards`; Tischform und Plätze: `seating`).
2. `server/rules.py` – `GameRules`; Anzeige nur über Daten (`say`, `alerts`, `scores`, `marks`, `result`).
3. `server/main.py` – `GameDef(…, seat_names, lobby, version)`; Port = nächster freier aus `AGENTS.md`.
4. `client/` aus der Vorlage, `src/main.ts` = `startTable({ id, title })`, Port in `vite.config.ts`.
5. Tests `tests/test_rules.py` (am Ende `check_game`), Browser `tests/ui/<spiel>_smoke.py`, Schritte in `.github/workflows/tests.yml`.
6. Hub erst nach Entscheidung (Issue `entscheidung`). Beispiele: Karten `games/maumau/`, eigenes Brett `games/mensch/`, `games/schach/`.

## Spiel in den Hub einbinden (Tisch-Spiel)
`games/<spiel>/game.json` (Titel, Icon, Text, Spielerzahl, Dauer, `order`, Cover; Felder und Prüfung in
`games-server/catalog.py`) – damit kennen Spieleserver, Hub (Kachel, Abstimmung, Spielautomat, Spiel-URL) und Party-Server
das Spiel. Titelbild `party-hub/assets/cover_<spiel>.jpg` (aus dem echten Tisch: `games/maumau/tests/ui/make_cover.py`).
Mehr ist nicht nötig: Build (`games-server/build-games.sh`), nginx und Komplett-Image nehmen jeden Ordner mit `game.json`.
Test `party-hub/tests/<spiel>_via_hub.py` (der große CI-Lauf nimmt ihn von selbst). `games-server/tests/test_catalog.py` prüft Liste und Laden.
Im Hub (`window.parent !== window` → Klasse `im-hub`) zeigt ein Spiel Name und Raumcode nicht selbst, beides steht in der Leiste; der Spieltisch macht das von allein.

## Aale und Rolltreppen (Leiterspiel am Spieltisch, im Hub)
`games/aale/` – `server/layout.py` (10×10-Brett, Lage der Rolltreppen und Aale), `server/rules.py`, Client `src/board.ts` (gemaltes Brett).
Einzeln Port 8101, Komplett-Image intern 8093. Tests: `tests/test_rules.py`, `tests/ui/aale_smoke.py`, `party-hub/tests/aale_via_hub.py`.

## Monopoly am Spieltisch (neu, Prototyp, nicht im Hub)
`games/monopoly2/` – eigenständig neu, vom bisherigen Monopoly kommen nur Bilder/Modelle (`/material`, nur gelesen).
`server/rules.py` (Spielablauf im Dateikopf), `bots.py` (Computer), `karten.py` (Ereignisse), `layout.py` (Plätze am Tisch), `board.py` (Felder, Mieten); Client `src/board.ts`
(Brett, Handelsmatte), `src/pieces.ts`. Stand und Fahrplan: `games/monopoly2/README.md`. Port 8099.

## Monopoly 3D
- **Server** `games/monopoly/server/`: `main.py` (API, WebSocket, Raum-Lock, Bot-Treiber, Timer), `game_state.py` (Spiellogik,
  `CARD_TEXTS_DE`), `bot_ai.py`, `auth.py` (Ticket-Prüfung, Vorbild), `persistence.py`.
- **Client** Vite-Projekt `games/monopoly/client/`: `src/legacy/game_client.js` (~3900 Zeilen: HUD, Modals),
  `src/legacy/board3d.js` (Three.js), `src/style.css` (Handy-Layout am Ende). Gemeinsames: `packages/boardgame-kit/`.
- **Doku/Tests** `games/monopoly/DEVELOPMENT.md` (§2 lokal starten, §3 Tests, Roadmap); `tests/run_tests.sh`, UI `tests/ui/walkthrough.py`.
- **Tabus** `static/assets/` nicht verändern.

## Andere Spiele (fremder Code, angepasst)
Guess The Price `games/guess-the-price/apps/{client,server}` (Ticket
`apps/server/src/domain/hub/hub-ticket.ts`, Produktfotos + Lizenzen `apps/client/public/products/QUELLEN.md`).
Früher dabei: skribbl, UNO, Codenames – letzter Stand samt Bildern, Tönen und Wortlisten unter dem Git-Tag `alte-spiele`.
Skribbol `games/skribbol/` (eigene Zeichen-Engine, `README.md`; Test `tests/test_raum.py`: Uhr, wer ist wer, Maler geht).
Guess the Meme `games/guess-the-meme/` (Regeln `server/game.py`, Host-Ticket `server/auth.py`; Test `tests/test_game.py`).
CS2-Inventar `games/cs2/` (React Router, PostgreSQL; was angepasst ist: Kopf der `README.md`).
Lokal kaum Tests – abgesichert durch die Browser-Tests über den Hub im großen CI-Lauf (von Hand starten).

## Infrastruktur & Deployment
- **Compose** `docker-compose.yml` (+ `docker-compose.caddy.yml` für HTTPS), `./start.sh` (erzeugt `TREFFEN_TICKET_SECRET` in `.env`), `./stop.sh`.
- **Fly.io** `Dockerfile.fly`, `fly_entrypoint.sh`, `fly_nginx_extra.conf`, `fly.toml`; Deploy per Workflow `.github/workflows/deploy-fly.yml` (Fynn).
- **GHCR** `.github/workflows/publish-ghcr.yml` baut `Dockerfile.fly` bei jedem Push auf `main` → `ghcr.io/noblebrains/treffen:latest` (+ `:sha-…`).
- **Unraid** `scripts/unraid-update.sh`. Mac mini: `AGY_INSTRUCTIONS.md`.
- **CI** `.github/workflows/tests.yml`: bei Push/PR nur `schnell` (= `scripts/check.sh`); von Hand gestartet alles: `monopoly`, `hub`, `tabletop` (Browser), `build` (Images, Spiele über den Hub). An/aus und warum: Issue mit Label `ci-status`.
  `review-gate.yml` (PR braucht Label `review-ok`) ist zurzeit abgeschaltet.

## Testen & lokal starten
- `./scripts/check.sh` (`--list`, `--all`): passende schnelle Prüfungen, Python/Node im Container.
- Tisch-Spiel lokal: `KONZEPT.md` §10 (Server starten, Client bauen, Browser-Test mit Screenshots). Browser-Tests laufen im
  Image `games/monopoly/tests/ui/Containerfile` (`podman build -t localhost/mono-ui-test …`).
- Container-Mounts mit `:z`. Eigene Testserver auf freien Ports (z. B. 8195+), nicht auf denen des laufenden Stacks.
