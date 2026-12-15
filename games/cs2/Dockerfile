# Treffen: angepasstes Image (ohne Sentry-Quellkarten, Migration beim Start über start.sh)
FROM node:24-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npx prisma generate && npm run build && npm prune --omit=dev --no-audit --no-fund
# Übersetzungen stecken schon im Build; aus dem Paket lädt der Server nur die englische (spart ~240 MB)
RUN find node_modules/@ianlucas/cs2-lib/dist/translations -name '*.mjs' ! -name 'english.mjs' -delete

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/package.json /app/prisma.config.ts /app/start.sh ./
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/build ./build
ENV NODE_ENV=production PORT=3010
EXPOSE 3010
ENTRYPOINT ["./start.sh"]
