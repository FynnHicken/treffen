# Gemeinsamer Spieleserver für alle Spiele mit games/<spiel>/game.json.
# Build-Kontext ist das Repo-Wurzelverzeichnis (siehe docker-compose.yml). Keine Zeile je Spiel – das macht build-games.sh.

FROM node:22-alpine AS auswahl
COPY games-server/build-games.sh /
COPY games /games
RUN sh /build-games.sh auswahl /games /out

FROM node:22-alpine AS spiele
WORKDIR /repo
COPY packages/boardgame-kit packages/boardgame-kit
COPY packages/tabletop packages/tabletop
COPY games-server/build-games.sh ./
COPY --from=auswahl /out games
RUN sh build-games.sh bauen games /out

FROM python:3.11-slim AS stockfish
COPY games/schach/tools/fetch_stockfish.py /tmp/
RUN python /tmp/fetch_stockfish.py /opt/stockfish

FROM python:3.11-slim
WORKDIR /app
COPY packages/tabletop-server/requirements.txt packages/tabletop-server/
RUN pip install --no-cache-dir -r packages/tabletop-server/requirements.txt
COPY packages/tabletop-server packages/tabletop-server
COPY games-server games-server
COPY --from=spiele /out games
COPY --from=stockfish /opt/stockfish /opt/stockfish
# Monopoly am Tisch nutzt Bilder und Modelle des bisherigen Monopoly
COPY games/monopoly/static/assets games/monopoly/static/assets

EXPOSE 8095
ENV PORT=8095 HOST=0.0.0.0 TREFFEN_DATA_DIR=/app/data
CMD ["python", "games-server/start.py"]
