#!/bin/sh
# Baut alle Spiele mit game.json für den gemeinsamen Spieleserver (läuft im Docker-Build, siehe games-server/Dockerfile
# und Dockerfile.fly). Neues Spiel = Ordner mit game.json, hier ändert sich nichts.
#
#   build-games.sh auswahl <games> <ziel>   nur Ordner mit game.json kopieren (damit der Build-Cache greift)
#   build-games.sh bauen   <games> <ziel>   Clients bauen, dann game.json + server + Client nach <ziel>/<spiel>/
set -eu
MODE="$1" GAMES="$2" OUT="$3"
mkdir -p "$OUT"

if [ "$MODE" = auswahl ]; then
    for json in "$GAMES"/*/game.json; do
        dir=$(dirname "$json"); mkdir -p "$OUT/$(basename "$dir")"
        for part in game.json server client; do
            [ -e "$dir/$part" ] && cp -r "$dir/$part" "$OUT/$(basename "$dir")/"
        done
    done
    exit 0
fi

# Höchstens zwei gleichzeitig: schnell genug und auch auf einem NAS baubar
for pkg in "$GAMES"/*/client/package.json; do dirname "$pkg"; done |
    xargs -P 2 -I{} sh -ec 'cd "{}"; echo "baue {}"; npm ci --silent --no-audit --no-fund; npm run build --silent'

for json in "$GAMES"/*/game.json; do
    dir=$(dirname "$json"); target="$OUT/$(basename "$dir")"; mkdir -p "$target"
    cp -r "$dir/game.json" "$dir/server" "$target/"
    if [ -f "$dir/client/package.json" ]; then cp -r "$dir/static" "$target/"      # mit Vite gebaut
    elif [ -d "$dir/client" ]; then cp -r "$dir/client" "$target/"; fi             # fertiges HTML/JS
done
