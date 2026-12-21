# Gemeinsamer Spieleserver für alle eigenen Treffen-Spiele (Mensch, Schach, Mau-Mau, Monopoly am Tisch, Skribbol).
# Build-Kontext ist das Repo-Wurzelverzeichnis (siehe docker-compose.yml).

# 1) Alle TypeScript/Vite-Clients der Spieltisch-Spiele in einem Node-Stage bauen
FROM node:22-alpine AS clients
WORKDIR /repo
COPY packages/boardgame-kit packages/boardgame-kit
COPY packages/tabletop packages/tabletop

COPY games/mensch/client/package.json games/mensch/client/package-lock.json games/mensch/client/
RUN cd games/mensch/client && npm ci --no-audit --no-fund
COPY games/mensch/client games/mensch/client
RUN cd games/mensch/client && npm run build

COPY games/schach/client/package.json games/schach/client/package-lock.json games/schach/client/
RUN cd games/schach/client && npm ci --no-audit --no-fund
COPY games/schach/client games/schach/client
RUN cd games/schach/client && npm run build

COPY games/maumau/client/package.json games/maumau/client/package-lock.json games/maumau/client/
RUN cd games/maumau/client && npm ci --no-audit --no-fund
COPY games/maumau/client games/maumau/client
RUN cd games/maumau/client && npm run build

COPY games/monopoly2/client/package.json games/monopoly2/client/package-lock.json games/monopoly2/client/
RUN cd games/monopoly2/client && npm ci --no-audit --no-fund
COPY games/monopoly2/client games/monopoly2/client
RUN cd games/monopoly2/client && npm run build

COPY games/aale/client/package.json games/aale/client/package-lock.json games/aale/client/
RUN cd games/aale/client && npm ci --no-audit --no-fund
COPY games/aale/client games/aale/client
RUN cd games/aale/client && npm run build

# 2) Stockfish für Schach holen
FROM python:3.11-slim AS stockfish
COPY games/schach/tools/fetch_stockfish.py /tmp/
RUN python /tmp/fetch_stockfish.py /opt/stockfish

# 3) Gemeinsamer Python/FastAPI-Container für alle Spiele
FROM python:3.11-slim
WORKDIR /app

COPY packages/tabletop-server/requirements.txt /app/packages/tabletop-server/
RUN pip install --no-cache-dir -r /app/packages/tabletop-server/requirements.txt

COPY packages/tabletop-server /app/packages/tabletop-server
COPY games-server /app/games-server

# Spieltisch-Spiele (Server + gebaute Static-Clients)
COPY games/mensch/server /app/games/mensch/server
COPY games/mensch/game.json /app/games/mensch/game.json
COPY --from=clients /repo/games/mensch/static /app/games/mensch/static

COPY games/schach/server /app/games/schach/server
COPY games/schach/game.json /app/games/schach/game.json
COPY --from=clients /repo/games/schach/static /app/games/schach/static
COPY --from=stockfish /opt/stockfish /opt/stockfish

COPY games/maumau/server /app/games/maumau/server
COPY games/maumau/game.json /app/games/maumau/game.json
COPY --from=clients /repo/games/maumau/static /app/games/maumau/static

# Monopoly am Tisch (Bilder und Modelle liegen beim bisherigen Monopoly)
COPY games/monopoly2/server /app/games/monopoly2/server
COPY games/monopoly2/game.json /app/games/monopoly2/game.json
COPY --from=clients /repo/games/monopoly2/static /app/games/monopoly2/static

# Aale und Rolltreppen
COPY games/aale/server /app/games/aale/server
COPY games/aale/game.json /app/games/aale/game.json
COPY --from=clients /repo/games/aale/static /app/games/aale/static
COPY games/monopoly/static/assets /app/games/monopoly/static/assets

# Skribbol (Draw-Engine)
COPY games/skribbol /app/games/skribbol

EXPOSE 8095
ENV PORT=8095 \
    HOST=0.0.0.0 \
    TREFFEN_DATA_DIR=/app/data

CMD ["python", "games-server/main.py"]
