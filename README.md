# Treffen – Der Spieleabend

Komplettes, orchestriertes Paket für deinen Spieleabend-Server mit synchroner Party-Lobby, Live-Präsenz und diesen Spielen:
-  **skribbl** (Go)
-  **UNO** (Node.js)
-  **Codenames** (Python)
-  **Guess The Price** (React / Express / SQLite)
-  **Monopoly 3D** (FastAPI / Three.js)
-  **CS2-Inventar** (React Router / PostgreSQL)
-  **Mensch ärgere dich nicht**, **Schach**, **Mau-Mau** (eigener 3D-Spieltisch, FastAPI / Three.js)

---

## 🚀 Schnellstart

```bash
# 1. Starten
./start.sh

# 2. Im Browser öffnen
http://localhost:8000
```

---

## 🐳 Fertiges Image (Unraid, NAS, Docker)

Alle Spiele in einem Container, bei jedem Push auf `main` neu gebaut (nur `linux/amd64`):

```bash
docker run -d -p 8000:8080 ghcr.io/noblebrains/treffen:latest
```

Danach `http://<Server>:8000` öffnen. Damit Konten und CS2-Inventare ein Update überstehen, zusätzlich einen Ordner einbinden:
`-v /pfad/auf/dem/server:/app/party-server/data`. Einen bestimmten Stand gibt es als `:sha-<7-stelliger Commit>`.

---

## 🌐 Mit No-IP Domain & HTTPS starten

```bash
export MY_DOMAIN="deine-domain.ddns.net"
./start.sh
```

---

## 🛑 Beenden

```bash
./stop.sh
```

Detaillierte Anweisungen für die Mac mini M4 Antigravity-Instanz findest du in [AGY_INSTRUCTIONS.md](AGY_INSTRUCTIONS.md).

---

## 🤝 Mitarbeiten (Menschen und KI-Agenten)

Gearbeitet wird über **Issues und Pull Requests**, `main` ist geschützt (CI grün + Review). Wie das für Luk, Fynn und
die Agenten abläuft – Aufgabe geben, Agent starten, entscheiden, testen: [docs/agents/ARBEITSWEISE.md](docs/agents/ARBEITSWEISE.md).
KI-Agenten starten mit [AGENTS.md](AGENTS.md); ein Satz reicht: *„Arbeite an Issue #42 in NobleBrains/treffen.“*
