# AGENTS.md – Einstieg für jeden KI-Agenten

**Treffen** ist eine selbst gehostete, werbefreie Spieleabend-Seite: Im **Hub** trifft man sich in einem Raum, stimmt ab
und springt gemeinsam in ein Spiel (iframe), am Handy oder PC. Die meisten neuen Spiele laufen auf der eigenen
3D-**Spieltisch-Engine** (`packages/tabletop*`). Menschen im Projekt: **Luk** (`NobleBrains`, Vision, testet am Ende)
und **Fynn** (`FynnHicken`, Mitentwickler: Updater, Fly, Unraid). Die Arbeit machen Agenten über Issues und PRs.

## Einstieg (so wenig lesen wie möglich)
1. Deine Aufgabe ist ein **Issue**: `gh issue view <nr>`. Ohne Auftrag: `gh issue list --label bereit`.
2. `gh pr list` – arbeitet schon jemand am selben Bereich? Dann im Issue/PR abstimmen statt doppelt bauen.
3. Nur den passenden Abschnitt der Karte lesen: [`docs/agents/MAP.md`](docs/agents/MAP.md), dann das README des Bereichs.
4. Nur bei grundsätzlichen Fragen: [`docs/agents/VISION.md`](docs/agents/VISION.md), [`docs/agents/DECISIONS.md`](docs/agents/DECISIONS.md).
5. Ablauf, Labels, Review: [`docs/agents/ARBEITSWEISE.md`](docs/agents/ARBEITSWEISE.md) (einmal lesen, wenn du einen PR öffnest oder prüfst).

Kein Rundgang durchs Repo, keine großen Dateien komplett lesen (`party-hub/app.js`, `game_client.js` haben Tausende
Zeilen): gezielt suchen (`grep -n`), Einstiegspunkte stehen in der Karte.

## Ablauf in Kürze
- **Luk (oder direkt von Luk dirigierter Coding-Agent):** Darf direkt auf `main` pushen (ohne PR-/CI-Zwang).
- **Fynn (`FynnHicken`):** Arbeitet über Pull Requests (Review/Approve durch Luk). Die CI prüft kurz mit, blockiert aber nichts.
- **Autonome KI-Agenten (Backend/Issues):** Branch `<wer>/<thema>` (z. B. `luk-claude/maumau-handkarten`) → **PR** öffnen (`Closes #<nr>`) → arbeiten, kleine Commits → `./scripts/check.sh` & CI-Tests ausführen → ein **anderer** Agent reviewt den PR → Merge per Squash. Die PR-Beschreibung ist deine Übergabe: was, warum, wie geprüft, was offen ist.

## Harte Regeln
- **Deutsch:** UI-Texte, Logs, Commits, Issues, PRs. Commits/PR-Titel als Conventional Commit mit Scope:
  `feat(maumau): …`, `fix(hub): …`, `docs: …`.
- **Konzept gehört den Menschen.** Neues Spiel, Spiel in den Hub, Regeln abweichend vom Original, neue Dienste/große
  Downloads, Änderungen an Entscheidungen in `DECISIONS.md` → Issue mit Label `entscheidung`, Luk zuweisen
  (Updater/Fly/Unraid: Fynn), mit Optionen und Empfehlung. Bugs beheben darfst du immer.
- **Sicherheitsmodell:** Alles von Clients (Namen, Chat, Avatare, IDs) wird im Server bereinigt und im Client vor
  `innerHTML` escaped. Spieler-IDs kommen nur aus dem gebundenen Socket, nie aus der Nachricht. Host-Rechte nur per
  signiertem Hub-Ticket (`TREFFEN_TICKET_SECRET`, Prüfcode `games/monopoly/server/auth.py`, Engine `tabletop_server/auth.py`).
- **Nie committen:** `.env`, `letsencrypt/`, Secrets. Monopoly-Assets (`games/monopoly/static/assets/`) bleiben
  unverändert; Debug-Passwort `admin123` bleibt vorerst (Luks Entscheidung).
- **Spieltisch-Engine:** jede Änderung erhöht die Version (`packages/tabletop/src/version.ts` =
  `packages/tabletop-server/tabletop_server/version.py`) + Eintrag in `packages/CHANGELOG.md`; alte Regel-APIs laufen weiter.
- **Spielgefühl:** Handgriffe am Tisch statt Dialoge. Hausregeln/Freiheiten („jeder kann …“) sind Host-Einstellungen, Standard aus.
- **Nichts auf dem Rechner installieren:** Python/Node laufen in Containern (podman/docker), `check.sh` macht das selbst.
- **Laufende Server** (Compose-Stack, Fly) nie ohne Rückfrage neu starten oder deployen – es spielt evtl. gerade jemand.
  Eigene Testserver auf freien Ports (nicht 8000–8098).

## Teile & Ports
| Teil | Pfad | Stack | Port | Hub-Pfad |
|---|---|---|---|---|
| Hub-Seite / Sync-Server | `party-hub/`, `party-server/` | Vanilla JS + Nginx / Node `ws` | 8000 / 3001 | `/`, `/party-ws` |
| skribbl (Legacy), UNO, Codenames | `games/{skribbl,uno,codenames}/` | Go / Node / Flask | 8080 / 8085 / 5000 | `/skribbl/` … |
| Guess The Price | `games/guess-the-price/` | React + Express/Prisma | 8088 / 3005 | `/price-guess/` |
| Monopoly 3D | `games/monopoly/` | FastAPI + Three.js | 8090 | `/monopoly/` |
| Gemeinsamer Spieleserver | `games-server/` + `games/{mensch,schach,maumau,monopoly2,aale,skribbol}/` | FastAPI (Spieltisch + Skribbol) | 8095 | `/mensch/`, `/schach/`, `/maumau/`, `/monopoly2/`, `/aale/`, `/skribbol/` |
| CS2-Inventar (fremder Code) | `games/cs2/` | React Router + PostgreSQL | 3010 (nur intern) | `/cs2/` |
| Dame (Vorlage, nicht im Hub) | `games/dame/` | Spieltisch-Engine | 8097 (einzeln) | – |

Neue eigene Python/FastAPI-Spiele bekommen eine `games/<spiel>/game.json`; der Spieleserver bindet sie dann selbst ein und der Hub zeigt sie (kein neuer Port, Felder in `games-server/catalog.py`). Nächster freier Port für fremde Dienste: **8100** (8101: Aale einzeln zum Testen).

## Weitere Doku (nur bei Bedarf)
Engine: `docs/tabletop/KONZEPT.md` (§12.5 neues Spiel) · Monopoly: `games/monopoly/DEVELOPMENT.md` ·
Engine-Versionen: `packages/CHANGELOG.md` · Betrieb Mac mini: `AGY_INSTRUCTIONS.md` · Geschichte: `git log`, alte PRs.
