#!/bin/sh
# Verteilt die Räume auf die Prozesse des Spieleservers (GAMES_WORKERS, Standard 1, siehe games-server/start.py):
# $games_port hängt nur vom Raumcode ab, alle Leute eines Raums landen im selben Prozess.
# Anfragen ohne Raum (Seiten, Bilder) haben denselben leeren Schlüssel und gehen immer an denselben Prozess.
set -e
OUT="${1:-/etc/nginx/treffen-workers.conf}"
n="${GAMES_WORKERS:-1}"
case "$n" in ''|*[!0-9]*) n=1 ;; esac
[ "$n" -ge 1 ] || n=1
[ "$n" -le 8 ] || n=8
{
    echo 'map $request_uri $games_room { ~^/[a-z0-9_-]+/ws/(?<raum>[^/?]+) $raum; default ""; }'
    echo 'split_clients "$games_room" $games_port {'
    i=0
    while [ "$i" -lt $((n - 1)) ]; do
        echo "    $((100 / n))% $((8095 + i));"
        i=$((i + 1))
    done
    echo "    * $((8095 + n - 1));"
    echo '}'
} > "$OUT"
echo "treffen: Spieleserver mit $n Prozess(en)"
