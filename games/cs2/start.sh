#!/bin/sh -e
# Treffen: wartet auf PostgreSQL (kann beim ersten Start etwas dauern), dann Tabellen anlegen und starten
n=0
until ./node_modules/.bin/prisma migrate deploy; do
    n=$((n + 1))
    [ "$n" -lt 30 ] || exit 1
    sleep 2
done
exec node ./build/server/index.js
