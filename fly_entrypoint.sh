#!/bin/sh
set -e

echo "🚀 Starting Treffen All-In-One services on Fly.io..."

# Gemeinsamer Ticket-Schlüssel für Hub, Monopoly und Mensch. Am besten per `fly secrets set` setzen;
# sonst pro Start zufällig (alle Dienste laufen in diesem einen Prozessbaum, Tickets leben nur 30 min).
if [ -z "$TREFFEN_TICKET_SECRET" ]; then
    TREFFEN_TICKET_SECRET=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
fi
export TREFFEN_TICKET_SECRET

# 1. Party Server (Node.js WebSocket on port 3001)
echo "Starting party-server..."
cd /app/party-server && PORT=3001 GAMES_CATALOG_URL=http://127.0.0.1:8095/api/games node server.js &

# 2. Skribbl (Go on port 8081)
if [ -f /app/skribbl/scribblers ]; then
    echo "Starting skribbl..."
    cd /app/skribbl && PORT=8081 ROOT_PATH=/skribbl ./scribblers &
fi

# 3. UNO (Node.js on port 8085)
if [ -f /app/uno/build/build.js ]; then
    echo "Starting uno..."
    cd /app/uno && PORT=8085 node build/build.js &
fi

# 4. Monopoly (Python on port 8090)
if [ -f /app/monopoly/server/main.py ]; then
    echo "Starting monopoly..."
    cd /app/monopoly && PORT=8090 HOST=0.0.0.0 python3 server/main.py &
fi

# 4b. Gemeinsamer Spieleserver (ab Port 8095, GAMES_WORKERS Prozesse). Spielstände liegen im Datenordner des
# Party-Servers: wer den als Volume einbindet, behält laufende Partien auch bei einem Update.
echo "Starting games-server..."
(cd /app && exec env PORT=8095 HOST=127.0.0.1 TREFFEN_DATA_DIR=/app/party-server/data/games \
    MONOPOLY_ASSETS=/app/monopoly/static/assets python3 games-server/start.py) &
GAMES_PID=$!

# 4e. Guess the Meme (Python on port 8099)
if [ -f /app/meme/server/main.py ]; then
    echo "Starting guess-the-meme..."
    cd /app/meme && PORT=8099 HOST=0.0.0.0 python3 server/main.py &
fi

# 4g. CS2-Inventar (Node 24 on port 3010 + PostgreSQL)
if [ -f /app/cs2/allinone.sh ]; then
    echo "Starting cs2..."
    sh /app/cs2/allinone.sh &
fi

# 5. Codenames (Python on port 5000)
if [ -d /app/codenames/codenames ]; then
    echo "Starting codenames..."
    cd /app/codenames && python3 -m codenames &
fi

# 6. Guess The Price (Node.js on port 3005)
if [ -d /app/gtp-server ]; then
    echo "Starting guess-the-price backend..."
    cd /app/gtp-server && PORT=3005 DATABASE_URL="file:/app/gtp-server/prisma/dev.db" node dist/app.js &
fi

# 7. Start Nginx in foreground on port 8080 (Fly.io target)
echo "Starting nginx reverse proxy on port 8080..."
sh /app/nginx/15-treffen-resolver.sh
sh /app/nginx/16-treffen-workers.sh
nginx -g "daemon off;" &
NGINX_PID=$!

# Beim Stoppen (Update, Neustart) erst den Spieleserver beenden lassen: er schreibt dabei die laufenden Partien.
# Mit nginx als Hauptprozess wäre der Container sofort weg und die letzten Züge verloren.
stoppen() {
    trap '' TERM INT QUIT
    echo "Stoppe Treffen, speichere laufende Partien..."
    kill -TERM "$GAMES_PID" 2>/dev/null || true
    wait "$GAMES_PID" || true
    kill -QUIT "$NGINX_PID" 2>/dev/null || true
    exit 0
}
trap stoppen TERM INT QUIT
# Endet nginx von selbst, endet auch der Container (wie vorher) und wird neu gestartet
wait "$NGINX_PID"
