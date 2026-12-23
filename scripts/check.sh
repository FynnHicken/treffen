#!/usr/bin/env bash
# Schnelle Prüfung vor dem PR:   ./scripts/check.sh [--all] [--list] [--base <ref>]
#
# Findet die geänderten Dateien (gegen origin/main + nicht committete Änderungen) und führt nur die
# passenden schnellen Prüfungen aus. Die CI ruft bei jedem Push und PR dasselbe Skript auf. Browser-Tests und
# Image-Builds laufen nur im großen Lauf (GitHub → Actions → Tests → „Run workflow“).
# Python und Node laufen in Containern (podman oder docker), auf dem Rechner muss nichts installiert sein.
#
# Ausgabe: eine Zeile pro Prüfung (PASS / FAIL / CI), bei FAIL die letzten Logzeilen, am Ende eine Zeile
# für die PR-Beschreibung. Exit 0 = alles gelaufen und grün, 1 = Fehler, 3 = konnte nicht alles prüfen.
#
#   --all         alle schnellen Prüfungen
#   --list        nur zeigen, was geprüft würde
#   --base <ref>  Vergleichsbasis (Standard: origin/main)
#   --no-fetch    kein git fetch
#   --jobs <n>    so viele Prüfungen gleichzeitig (Standard: 4)
# Umgebung: CONFORMANCE_GAMES=2 für eine schnellere Pflicht-Prüfung (CI: 10)
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 2
ROOT="$PWD"
BASE="origin/main" MODE="changed" LIST=0 FETCH=1 JOBS=4
while [[ $# -gt 0 ]]; do
  case "$1" in
    --all) MODE="all"; shift ;;
    --list) LIST=1; shift ;;
    --base) BASE="$2"; shift 2 ;;
    --no-fetch) FETCH=0; shift ;;
    --jobs) JOBS="$2"; shift 2 ;;
    -h|--help) sed -n '2,19p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unbekannte Option: $1" >&2; exit 2 ;;
  esac
done

ENGINE="$(command -v podman || command -v docker || true)"
(( FETCH == 1 )) && { git fetch --quiet origin 2>/dev/null || echo "WARN: git fetch fehlgeschlagen, vergleiche mit lokalem $BASE"; }
SHA="$(git rev-parse --short=10 HEAD)"
BEHIND="$(git rev-list --count "HEAD..$BASE" 2>/dev/null || echo '?')"
# Commits seit $BASE + geänderte/hinzugefügte Dateien, die Git kennt (Neues erst nach `git add` – fremde
# nicht eingecheckte Ordner lösen so keine Prüfungen aus)
CHANGED="$( { git diff --name-only "$BASE...HEAD" 2>/dev/null; git diff --name-only HEAD; } | sort -u )"
has() { [[ "$MODE" == "all" ]] || printf '%s\n' "$CHANGED" | grep -qE "$1"; }

STEPS=()   # "name|art|argument"   art: py (Testdatei), node (ordner:befehl), sh (Befehl), ci (Hinweis)
add() { STEPS+=("$1|$2|$3"); }

ENGINE_TOUCHED=0
has '^packages/(tabletop|tabletop-server)/' && ENGINE_TOUCHED=1
if (( ENGINE_TOUCHED == 1 )); then
  for t in test_tabletop_ws test_outbox test_persistence test_seating test_variants test_free test_table; do add "engine:$t" py "packages/tabletop-server/tests/$t.py"; done
fi
CONF=0
for g in $(ls -d games/*/server/main.py 2>/dev/null | cut -d/ -f2); do
  grep -q "tabletop_server" "games/$g/server/main.py" || continue      # nur Tisch-Spiele
  if (( ENGINE_TOUCHED == 1 )) || has "^games/$g/"; then
    CONF=1
    for f in games/"$g"/tests/test_*.py; do [[ -f "$f" ]] && add "$g:$(basename "$f" .py)" py "$f"; done
    [[ -f "games/$g/client/package.json" ]] && add "$g:client-build" node "games/$g/client:npm ci --silent --no-audit --no-fund && npm run build --silent"
  fi
done
(( CONF == 1 )) && add "engine:pflicht-pruefung" py "packages/tabletop-server/tests/test_conformance.py ${CONFORMANCE_GAMES:-10}"

has '^games/monopoly/' && add "monopoly:suite" sh "./games/monopoly/tests/run_tests.sh"
has '^(games/monopoly/client/|packages/boardgame-kit/)' && add "monopoly:client-build" node "games/monopoly/client:npm ci --silent --no-audit --no-fund && npm run build --silent"
has '^games/skribbol/' && add "skribbol:raum" py "games/skribbol/tests/test_raum.py"
has '^games/guess-the-meme/' && add "guess-the-meme:regeln" py "games/guess-the-meme/tests/test_game.py"
has '^(games-server/|games/[^/]+/game\.json)' && add "games-server:spieleliste" py "games-server/tests/test_catalog.py"
has '^party-server/' && add "hub:party-server" node "party-server:npm ci --silent --no-audit --no-fund && npm test --silent"
has '^party-hub/.*\.js$' && add "hub:js-syntax" node ".:for f in party-hub/*.js party-hub/js/*.js; do node --check \"\$f\" || exit 1; done"
if has '^(docker-compose[^/]*\.yml|party-hub/.*\.conf|Dockerfile|games/[^/]+/Dockerfile|fly_|Caddyfile)'; then
if [[ -n "$ENGINE" ]] && ! "$ENGINE" compose version >/dev/null 2>&1; then
    add "infra:compose-config" ci "hier ist kein compose installiert – prüft die CI bei jedem Push"
  else
    add "infra:compose-config" sh "\"$ENGINE\" compose -f docker-compose.yml config -q >/dev/null && \"$ENGINE\" compose -f docker-compose.yml -f docker-compose.caddy.yml config -q >/dev/null"
  fi
fi
has '\.sh$' && add "infra:shell-syntax" sh 'for f in $(git ls-files "*.sh"); do bash -n "$f" || exit 1; done'
for g in guess-the-price; do
  has "^games/$g/" && add "$g" ci "keine schnellen lokalen Tests – Browser-Test über den Hub im großen CI-Lauf"
done

NOTE=""
if (( ENGINE_TOUCHED == 1 )) && [[ "$MODE" != "all" ]] && ! printf '%s\n' "$CHANGED" | grep -qx 'packages/CHANGELOG.md'; then
  NOTE="WARN: Engine geändert, aber packages/CHANGELOG.md nicht – Version erhöhen (tabletop/src/version.ts = tabletop_server/version.py)."
fi

if (( ${#STEPS[@]} == 0 )); then
  echo "CHECK treffen @ $SHA: nichts zu prüfen (nur Doku o. Ä. geändert)."; exit 0
fi
if (( LIST == 1 )); then
  echo "Geändert gegenüber $BASE:"; printf '%s\n' "$CHANGED" | sed '/^$/d; s/^/  /' | head -30
  echo "Prüfungen:"; for s in "${STEPS[@]}"; do IFS='|' read -r n k a <<<"$s"; echo "  - $n ($k)"; done
  [[ -n "$NOTE" ]] && echo "$NOTE"; exit 0
fi
[[ -n "$ENGINE" ]] || { echo "FEHLER: podman oder docker wird gebraucht (Python/Node laufen im Container)."; exit 3; }

# Python-Image mit den Engine-Abhängigkeiten, einmal gebaut und wiederverwendet (neu, wenn sich requirements.txt ändert)
PY_IMG=""
py_image() {
  [[ -n "$PY_IMG" ]] && return 0
  local h; h="$(git hash-object packages/tabletop-server/requirements.txt | cut -c1-12)"
  PY_IMG="localhost/treffen-check-py:$h"
  "$ENGINE" image inspect "$PY_IMG" >/dev/null 2>&1 && return 0
  echo "      (baue einmalig $PY_IMG …)"
  printf 'FROM docker.io/library/python:3.11-slim\nCOPY requirements.txt /r.txt\nRUN pip install -q --no-cache-dir -r /r.txt\n' \
    | "$ENGINE" build -q -t "$PY_IMG" -f - packages/tabletop-server >/dev/null
}

LOGS="$(mktemp -d "${TMPDIR:-/tmp}/treffen-check-XXXXXX")"
pass=0 fail=0 ci=0 failed=()
run_step() {   # name art argument → Log, Ergebnis und Dauer in $LOGS
  local log="$LOGS/${1//[:\/]/_}" start rc; start=$(date +%s)
  case "$2" in
    py)   "$ENGINE" run --rm -v "$ROOT":/w:z -e TABLETOP_DB= -e TABLETOP_BOT_SPEED=5 -w /tmp "$PY_IMG" \
            sh -c "python -I /w/$3" >"$log.log" 2>&1 ;;
    # npm-Pakete bleiben im Volume treffen-check-npm; ein hängender Download bricht nach 60 s ab und wird wiederholt
    node) "$ENGINE" run --rm -v "$ROOT":/w:z -v treffen-check-npm:/root/.npm -e npm_config_prefer_offline=true \
            -e npm_config_fetch_timeout=60000 -w "/w/${3%%:*}" docker.io/library/node:22-alpine sh -c "${3#*:}" >"$log.log" 2>&1 ;;
    sh)   bash -c "$3" >"$log.log" 2>&1 ;;
  esac
  rc=$?
  echo "$rc $(( $(date +%s) - start ))" >"$log.rc"
}
# Python-Image vorab, damit parallele Prüfungen es nicht mehrfach bauen
if printf '%s\n' "${STEPS[@]}" | grep -q '|py|'; then
  py_image >"$LOGS/py-image.log" 2>&1 || { echo "FEHLER: Python-Image lässt sich nicht bauen:"; tail -n 30 "$LOGS/py-image.log"; exit 3; }
fi
for s in "${STEPS[@]}"; do
  IFS='|' read -r name kind arg <<<"$s"
  [[ "$kind" == ci ]] && continue
  while (( $(jobs -rp | wc -l) >= JOBS )); do wait -n; done
  run_step "$name" "$kind" "$arg" &
done
wait
for s in "${STEPS[@]}"; do
  IFS='|' read -r name kind arg <<<"$s"
  if [[ "$kind" == ci ]]; then echo "CI    $name ($arg)"; ci=$((ci + 1)); continue; fi
  log="$LOGS/${name//[:\/]/_}" rc=1 dur='?'
  [[ -f "$log.rc" ]] && read -r rc dur <"$log.rc"
  if (( rc == 0 )); then echo "PASS  $name (${dur}s)"; pass=$((pass + 1))
  else
    echo "FAIL  $name (${dur}s) – letzte 30 Zeilen:"; tail -n 30 "$log.log" | sed 's/^/      /'
    fail=$((fail + 1)); failed+=("$name")
  fi
done
[[ -n "$NOTE" ]] && echo "$NOTE"
[[ "$BEHIND" != "0" ]] && echo "WARN: $BEHIND Commit(s) hinter $BASE – rebasen und erneut prüfen."
if (( fail == 0 )); then
  rm -rf "$LOGS"
  echo "CHECK treffen @ $SHA: OK ($pass bestanden$( ((ci)) && echo ", $ci nur im großen CI-Lauf"))"; exit 0
fi
echo "CHECK treffen @ $SHA: FEHLER in ${failed[*]} ($pass bestanden). Logs: $LOGS"; exit 1
