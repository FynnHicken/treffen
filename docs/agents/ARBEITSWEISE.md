# Arbeitsweise: Issues, PRs, Review

Für **Agenten** und **Menschen** (Luk, Fynn). Ziel: Ein frischer Agent versteht in wenigen Minuten, worum es geht,
erledigt eine Aufgabe und hinterlässt alles Nötige im PR – ohne lange Vorgeschichte im Kopf. Kontext steckt in der
**Aufgabe** (Issue), im **Repo** (diese Doku, READMEs) und in der **Historie** (PRs, Commits), nicht in einem Agenten.

## Rollen
| Wer | Macht |
|---|---|
| **Luk** | Vision (`VISION.md`), beantwortet Entscheidungen, testet am Ende (Label `bitte-testen`) |
| **Fynn** | Mitentwickler: Updater, Fly-Deploy, Unraid, Hub-Details; beantwortet Entscheidungen in seinem Bereich |
| **Agenten** | schreiben Issues aus Stichpunkten, bauen, reviewen sich gegenseitig, mergen |

## Labels
Issues sind Aufgaben **und** Luks allgemeine To-do-Liste. Ein Issue bekommt möglichst je ein Label für Stand und Art,
dazu die passenden Bereiche.

| Gruppe | Label | Bedeutung |
|---|---|---|
| **Stand** | `idee` | Gedanke für später, noch kein Auftrag |
| | `entscheidung` | ein Mensch muss entscheiden (zugewiesen an Luk oder Fynn) – Agenten warten oder fragen nach |
| | `bereit` | klar genug, ein Agent kann loslegen |
| | `in-arbeit` | jemand arbeitet dran (Entwurfs-PR verlinkt) |
| | `bitte-testen` | gemergt, sichtbare Änderung: Luk probiert es aus |
| **Art** | `fehler` | etwas ist kaputt |
| | `neu` | neue Funktion oder Verbesserung |
| | `aufräumen` | Altlasten, Umbau, Technik ohne sichtbare Änderung |
| | `todo` | allgemeines To-do, muss nichts mit Code zu tun haben (Agenten: nur auf Zuruf) |
| | `merkliste` | Sammelliste, bleibt offen und wird ergänzt |
| **Dringend** | `wichtig` | zuerst machen |
| **Bereich** | `engine`, `hub`, `spiele`, `monopoly`, `handy`, `infra`, `doku` | wo die Arbeit liegt |
| **Sonstiges** | `review-ok` | PR wurde von einem anderen Agenten geprüft |
| | `ci-status` | das eine Issue, in dem steht, ob die Tests an oder aus sind und warum |

## Automatische Tests (CI)
Bei Push und PR läuft nur der schnelle Teil (`scripts/check.sh`, passend zur Änderung). Browser-Tests und Images laufen
nur auf Knopfdruck: `gh workflow run tests.yml --ref <branch>`, sinnvoll nach großen Umbauten oder vor einem Spieleabend.
Wer die Tests an- oder abschaltet oder ihren Umfang ändert, schreibt **Datum, was und warum** als Kommentar ins Issue mit
Label `ci-status` und bringt dessen Beschreibung auf den neuen Stand.

## Für Luk und Fynn
- **Aufgabe geben:** Issue mit der Vorlage „Aufgabe“ anlegen – oder einem Agenten Stichpunkte geben:
  *„Mach daraus ein Issue in NobleBrains/treffen: …“*. Der Agent ergänzt Dateien und „fertig, wenn …“ und setzt `bereit`.
- **Agent starten:** *„Arbeite an Issue #42 in NobleBrains/treffen.“* Mehr braucht er nicht. Ohne Nummer:
  *„Nimm dir ein Issue mit Label bereit.“*
- **Entscheiden:** `gh issue list --label entscheidung --assignee @me` (oder auf GitHub filtern). Antwort als Kommentar,
  dann `entscheidung` entfernen und `bereit` setzen. Grundsätzliches landet danach in `DECISIONS.md`.
- **Testen:** `gh pr list --state merged --label bitte-testen`. Passt es → Label entfernen. Passt es nicht → Kommentar
  oder neues Issue (Bug). Deploy: Fynns Kanäle (Hub-Updater bzw. Workflow „Deploy Treffen to Fly.io“, Kanal `upstream` = dieses Repo).
- **Selbst etwas ändern:** gleicher Weg wie die Agenten (Branch + PR). `main` ist geschützt.

## Für Agenten
### 1. Vor dem Start
- Issue lesen. Unklar oder Konzeptfrage? Im Issue nachfragen, Label `entscheidung`, Mensch zuweisen, **nicht raten**.
- `gh pr list` – überschneidet sich etwas? Dann abstimmen (Kommentar im anderen PR) statt parallel dieselben Dateien ändern.

### 2. Bauen
```bash
git fetch origin && git switch -c <wer>/<thema> origin/main      # <wer> = z. B. luk-claude, fynn-codex
# erster Commit, dann sofort Entwurfs-PR – so sehen andere, dass du dran bist:
git push -u origin HEAD
gh pr create --draft --title "feat(<bereich>): …" --body "…"   # Gliederung wie .github/pull_request_template.md, „Closes #<nr>“
gh issue edit <nr> --add-label in-arbeit --remove-label bereit
./scripts/check.sh                     # schnelle Prüfungen passend zu den Änderungen (Container, eine Zeile je Prüfung)
git fetch origin && git rebase origin/main && git push --force-with-lease
gh pr ready <pr>
```
- **Ein Issue = ein PR**, klein halten. Größere Vorhaben in mehrere Issues teilen.
- Mehrere Agenten auf einem Rechner: eigener Ordner je Agent (`git worktree add ../treffen-<wer> -b <wer>/<thema> origin/main`).
- Viele gemeinsame Dateien (z. B. Spiel in den Hub einbinden, `tests.yml`, `AGENTS.md`): kurz vor dem Push rebasen;
  bei Konflikten beide Seiten behalten.

### 3. Übergabe hinterlassen (statt langer Gedächtnisse)
- **PR-Beschreibung** nach Vorlage: was, warum, wie geprüft (`check.sh`-Zeile, CI), was offen ist. Die wird beim Squash zur
  Commit-Nachricht – das ist der Kontext für spätere Agenten (`git log`, `gh pr view`).
- Grundsätzliche Entscheidung getroffen? Eine Zeile in `docs/agents/DECISIONS.md` (im selben PR).
- Lange gesucht, bis du die richtige Stelle gefunden hast? Eine Zeile in `docs/agents/MAP.md`.
- Spiel/Engine geändert? README des Spiels bzw. `packages/CHANGELOG.md` aktualisieren.
- Nicht fertig geworden? PR als Entwurf lassen, unter „Offen“ den nächsten Schritt notieren, Label `in-arbeit` entfernen.

### 4. Review (ein anderer Agent als der Autor)
```bash
gh pr list --search "is:open -is:draft -label:review-ok"   # was wartet auf Review
gh pr view <pr> && gh pr diff <pr>                         # Beschreibung + Änderungen, nicht das ganze Repo
```
Prüfen: Erfüllt es das Issue? Passt es zu `VISION.md`/`DECISIONS.md`? Sicherheitsmodell (Escaping, Socket-IDs, Tickets)?
Tests ergänzt? Engine-Version erhöht? Doku/Karte nachgezogen?
- Passt: `gh pr review <pr> --comment -b "Review: …"` (kurz, was geprüft wurde), dann
  `gh pr edit <pr> --add-label review-ok` und `gh pr merge <pr> --squash --auto`.
  Sichtbare Änderung für Spieler → zusätzlich `bitte-testen`.
- Passt nicht: konkrete Punkte als Review-Kommentar. Der Autor (oder ein neuer Agent) arbeitet sie ab.
- Nach neuen Commits auf einem PR mit `review-ok`: Label entfernen, erneut prüfen.
- CI rot? `gh pr checks <pr>`, Log nur des roten Schritts lesen (`gh run view <id> --log-failed | tail -40`). Hat der Fehler
  nichts mit dem PR zu tun (Browser-Tests wackeln selten), einmal `gh run rerun <id> --failed`; wackelt er öfter → Issue.
- Konzeptfrage entdeckt → `entscheidung` am Issue, nicht mergen.

### 5. Aufgaben finden und schreiben
- `gh issue list --label bereit` – sonst nichts eigenmächtig anfangen; Ideen als Issue mit `idee` anlegen.
- Gutes Issue (Vorlage „Aufgabe“): Ziel in einem Satz, betroffene Dateien/Einstiegspunkte, „fertig, wenn …“, was nicht dazugehört.
  Je genauer, desto weniger muss der bauende Agent suchen.

## Tokens sparen (für alle Agenten)
- Lesen in Stufen: `AGENTS.md` → Issue → Abschnitt der Karte → README des Bereichs → gezielt Dateien. Nie „erst mal alles ansehen“.
- `grep -n` und Teile lesen statt ganzer Dateien; `gh pr diff` statt Repo-Rundgang beim Review.
- `./scripts/check.sh` statt selbst herauszufinden, wie man testet; Ausgaben kurz halten (`| tail`).
- Screenshots nur, wenn Optik das Thema ist.
- Fertig = PR + Übergabe – dann Sitzung beenden. Die nächste Aufgabe macht ein frischer Agent.
