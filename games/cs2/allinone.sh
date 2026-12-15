#!/bin/sh
# Nur für das Komplett-Image (Dockerfile.fly): startet PostgreSQL und die App im selben Container.
# Datenbank und Sitzungsschlüssel liegen neben den Hub-Konten – ein eingebundener Ordner reicht für alles.
set -e
DATA=/app/party-server/data/cs2
PGDATA="$DATA/postgres"
PGBIN=/usr/lib/postgresql/15/bin
SOCKET=/run/cs2-postgres

mkdir -p "$PGDATA" "$SOCKET"
chown -R postgres:postgres "$PGDATA" "$SOCKET"
chmod 700 "$PGDATA"
as_postgres() { setpriv --reuid=postgres --regid=postgres --init-groups env HOME=/tmp "$@"; }

if [ ! -s "$PGDATA/PG_VERSION" ]; then
    as_postgres "$PGBIN/initdb" -D "$PGDATA" -U cs2 --auth=trust --encoding=UTF8 --locale=C.UTF-8 >/dev/null
fi
# Nach einem harten Stopp bleibt die PID-Datei liegen; hier läuft sicher noch kein PostgreSQL
rm -f "$PGDATA/postmaster.pid"
# Kein Netzwerk-Port, nur der lokale Socket
as_postgres "$PGBIN/postgres" -D "$PGDATA" -k "$SOCKET" -c listen_addresses= -c unix_socket_permissions=0700 \
    -c shared_buffers=32MB -c max_connections=30 -c log_min_messages=error &

if [ ! -s "$DATA/session-secret" ]; then
    (umask 077; head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n' > "$DATA/session-secret")
fi

cd /app/cs2
export PATH="/opt/node24/bin:$PATH" NODE_ENV=production PORT=3010
export SESSION_SECRET="$(cat "$DATA/session-secret")"
export TREFFEN_PARTY_SERVER_URL=http://127.0.0.1:3001
# root darf an den Socket; der Datenbankname ist der von initdb angelegte
export DATABASE_URL="postgres://cs2@localhost/postgres?host=$SOCKET"
exec ./start.sh
