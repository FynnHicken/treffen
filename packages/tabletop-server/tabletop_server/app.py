"""FastAPI-App für ein Tisch-Spiel: WebSocket, Räume, Präsenz, Auslieferung des Clients.

    from tabletop_server import GameDef, create_app
    app = create_app(GameDef("mensch", "Mensch ärgere dich nicht", ["#f2c230", ...]), client_dist=Path(...))

Lehren aus Monopoly, hier von Anfang an eingebaut:
- Jede Verbindung hat einen eigenen Postausgang (outbox.py) – ein langsames Handy bremst nicht den ganzen Raum.
- Zeiger gehen gebündelt raus: höchstens PRESENCE_TICK_SEC-mal eine Nachricht je Mitglied, egal wie viele sich bewegen.
- Spielstände werden erst geladen, wenn jemand den Raum betritt – mehrere Prozesse können sich eine Datei teilen.
- Ereignisse mit laufender Nummer statt bei jeder Änderung den vollen Zustand.
- Erste Nachricht AUTH {secret}, Spieler-ID daran gebunden; bot_-IDs gesperrt; Host per Hub-Ticket.
"""
import asyncio
import os
import json
import random
import math
import re
import time
from pathlib import Path
from typing import Dict, Optional

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import auth
from .outbox import Outbox, close_quietly
from .persistence import FLUSH_INTERVAL_SEC, Store
from .rooms import GameDef, Room

SAFE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,40}$")
STALE_MEMBER_SEC = 90.0          # so lange bleibt ein getrennter Platz reserviert
EMPTY_ROOM_TTL_SEC = 30 * 60
PRESENCE_MAX_PER_SEC = 30
PRESENCE_TICK_SEC = 0.1          # Zeiger eines Raums sammeln und zusammen verschicken
REACTIONS = ("👍", "👏", "😂", "😮", "😅", "🤔", "🔥", "❤️", "😬", "🎉")    # Engine 2.7: Reaktionen am Platz
REACT_MIN_GAP_SEC = 1.2
AWAY_GRACE_SEC = float(os.environ.get("TABLETOP_AWAY_GRACE_SEC", "20"))  # danach spielt der Computer
# Tempo der Computer; TABLETOP_BOT_SPEED=4 → viermal so schnell (Browser-Tests mit ganzen Computer-Partien)
BOT_SPEED = max(0.1, float(os.environ.get("TABLETOP_BOT_SPEED", "1")))
BOT_ROLL_DELAY = 1.1 / BOT_SPEED          # Computer „greift zum Becher“
BOT_THINK_DELAY = 2.9 / BOT_SPEED         # nach dem Wurf bis zum Zug: Becher schütteln (~0,6 s), Würfel rollen, kurz schauen
BOT_STEP_DELAY = 0.24 / BOT_SPEED         # je Feld, das eine Figur hüpft
TABLE_EXTENT = 10.0              # Zeiger-Koordinaten müssen auf/um den Tisch liegen


def create_app(game: GameDef, client_dist: Optional[Path] = None, db_path: Optional[str] = None) -> FastAPI:
    """db_path: SQLite-Datei für Spielstände (Standard: Umgebungsvariable TABLETOP_DB; leer = aus)."""
    app = FastAPI(title=f"Treffen-Spieltisch: {game.title}")
    store = Store(os.environ.get("TABLETOP_DB", "") if db_path is None else db_path)
    rooms: Dict[str, Room] = {}
    outboxes: Dict[str, Dict[str, Outbox]] = {}     # room -> member -> Postausgang der Verbindung
    pointers: Dict[str, Dict[str, Optional[dict]]] = {}   # room -> member -> Zeiger seit dem letzten Versand
    locks: Dict[str, asyncio.Lock] = {}
    drivers: Dict[str, asyncio.Task] = {}
    app.state.rooms, app.state.store = rooms, store

    def lock(room_id: str) -> asyncio.Lock:
        return locks.setdefault(room_id, asyncio.Lock())

    def send(room_id: str, member_id: str, msg: dict):
        box = outboxes.get(room_id, {}).get(member_id)
        if box is not None:
            box.put(json.dumps(msg))

    def broadcast(room_id: str, msgs, exclude: Optional[str] = None):
        """Legt die Nachrichten bei allen im Raum in den Postausgang (ohne await, Reihenfolge bleibt)."""
        if not msgs:
            return
        if any(m.get("type") == "EVENT" for m in msgs):        # Reaktionen ändern nichts Speicherwertes
            store.mark_dirty(room_id)
        targets = outboxes.get(room_id)
        if not targets:
            return
        room = rooms.get(room_id)
        personal = room is not None and any("views" in (m.get("event") or {}) or "secret" in (m.get("event") or {})
                                            for m in msgs)
        shared = None if personal else [json.dumps(m) for m in msgs]
        for mid, box in targets.items():
            if mid == exclude:
                continue
            # Spiele mit Geheimwissen: jedes Mitglied bekommt nur seine eigene Ansicht
            for payload in shared or [json.dumps(room.personalize(m, mid)) for m in msgs]:
                box.put(payload)

    def move_pointer(room_id: str, member_id: str, p: Optional[dict]):
        """Zeiger vormerken; None = Zeiger verschwindet. Der erste seit dem letzten Versand stellt den Wecker."""
        waiting = pointers.get(room_id)
        if waiting is None:
            waiting = pointers[room_id] = {}
            asyncio.get_running_loop().call_later(PRESENCE_TICK_SEC, flush_pointers, room_id)
        waiting[member_id] = p

    def flush_pointers(room_id: str):
        moved = pointers.pop(room_id, None)
        if not moved:
            return
        payload = json.dumps({"type": "PRESENCE_BATCH", "p": moved})
        for mid, box in outboxes.get(room_id, {}).items():
            if box.busy or (len(moved) == 1 and mid in moved):
                continue                    # es staut sich, oder es wäre nur der eigene Zeiger
            box.put(payload)

    def auto_member(room: Room):
        """Mitglied am Zug, falls der Computer für es spielt (Bot oder lange getrennt), sonst None (reihum, Room)."""
        return room.auto_member(AWAY_GRACE_SEC)

    def kick_driver(room_id: str):
        task = drivers.get(room_id)
        if task and not task.done():
            return
        room = rooms.get(room_id)
        if room and auto_member(room):
            drivers[room_id] = asyncio.create_task(drive(room_id))

    async def drive(room_id: str):
        """Spielt Computer-Züge – ein Schritt pro Durchlauf, Warten außerhalb des Locks."""
        delay = BOT_ROLL_DELAY
        try:
            while True:
                await asyncio.sleep(delay)
                room = rooms.get(room_id)
                if not room or not outboxes.get(room_id):
                    return                                  # niemand schaut zu → pausieren
                async with lock(room_id):
                    m = auto_member(room)
                    if not m:
                        return
                    seat, seq = m.seat, room.seq
                # Überlegen außerhalb des Locks (Schach-Computer rechnet etwas), danach prüfen, ob sich nichts geändert hat
                action = await asyncio.to_thread(room.bot_plan, seat)
                # Regeln können Computer warten lassen, damit Menschen noch eingreifen können (Engine 2.8)
                pause = room.bot_pause(seat, action)
                if pause > 0:
                    await asyncio.sleep(pause / BOT_SPEED)
                async with lock(room_id):
                    if room.seq != seq or not auto_member(room):
                        delay = 0.2
                        continue
                    room.note_auto(seat)
                    if action and action.get("type") == "roll":
                        events = room.bot_apply(seat, action, 0.45 + random.random() * 0.4)
                        delay = BOT_THINK_DELAY       # auch vor dem nächsten Versuch: erst muss der Würfel liegen
                        if not events:
                            delay = 0.5                     # Sperre nach letztem Wurf → kurz warten
                    else:
                        events = room.bot_apply(seat, action)
                        path = next((e["event"].get("path") or [] for e in events
                                     if e["event"]["type"] == "PIECE_MOVED"), [])
                        delay = BOT_ROLL_DELAY + BOT_STEP_DELAY * len(path)
                        if not events:
                            return
                broadcast(room_id, events)
        except asyncio.CancelledError:
            pass
        except Exception as e:
            print(f"[{room_id}] Fehler im Bot-Treiber: {e!r}")

    async def housekeeping():
        while True:
            await asyncio.sleep(5)
            now = time.time()
            for room_id, room in list(rooms.items()):
                async with lock(room_id):
                    # Während des Spiels behalten Getrennte ihren Platz (der Computer vertritt sie)
                    events = room.remove_stale(STALE_MEMBER_SEC) if room.status != "playing" else []
                if events:
                    broadcast(room_id, events)
                kick_driver(room_id)
                if outboxes.get(room_id):
                    room.empty_since = None
                elif room.empty_since is None:
                    room.empty_since = now
                elif now - room.empty_since >= EMPTY_ROOM_TTL_SEC:
                    rooms.pop(room_id, None)
                    outboxes.pop(room_id, None)
                    drivers.pop(room_id, None)
                    locks.pop(room_id, None)
                    store.forget(room_id)

    async def clock_loop():
        """Schachuhr: abgelaufene Zeit beenden die Partie (Engine 2.6). Fristen der Regeln (Engine 2.15): Hammer fällt."""
        while True:
            await asyncio.sleep(0.25)
            for room_id, room in list(rooms.items()):
                try:
                    if room.status != "playing" or not (room.clock or room.deadline() is not None):
                        continue
                    async with lock(room_id):
                        events = room.check_clock() if room.clock else []
                        if not outboxes.get(room_id):       # niemand da: Fristen ruhen, wie die Computer auch
                            room.idle_since = room.idle_since or time.time()
                        elif not events:
                            events = room.check_deadline()
                    if events:
                        broadcast(room_id, events)
                        kick_driver(room_id)
                except Exception as e:                      # ein Fehler in einem Raum hält die Uhren der anderen nicht an
                    print(f"[{room_id}] Fehler bei Uhr/Frist: {e!r}")

    async def persist_loop():
        while True:
            await asyncio.sleep(FLUSH_INTERVAL_SEC)
            store.flush(rooms)

    @app.on_event("startup")
    async def _start():
        store.purge_old()
        asyncio.create_task(housekeeping())
        asyncio.create_task(persist_loop())
        asyncio.create_task(clock_loop())

    @app.on_event("shutdown")
    async def _stop():
        for room_id in rooms:
            store.mark_dirty(room_id)
        store.flush(rooms)

    @app.get("/api/health")
    async def health():
        return {"ok": True, "game": game.id, "rooms": len(rooms), **{k: v for k, v in game.info().items() if k != "id"},
                "variants": [{**v.info(), "rules_api": v.rules.api_version if v.rules else None}
                             for v in game.variants.values()]}

    @app.get("/api/rooms")
    async def list_rooms():
        return {"rooms": [
            {"room": r.id, "members": sum(1 for m in r.members.values() if m.connected),
             "seats": r.seats, "variant": r.variant_id, "taken": sum(1 for m in r.members.values() if m.seat is not None)}
            for r in rooms.values() if outboxes.get(r.id)
        ]}

    @app.websocket("/ws/{room_id}/{member_id}")
    async def ws_endpoint(websocket: WebSocket, room_id: str, member_id: str):
        if not SAFE_ID_RE.match(room_id) or not SAFE_ID_RE.match(member_id) or member_id.startswith("bot_"):
            await websocket.close(code=1008)
            return
        room_id = room_id.upper()
        await websocket.accept()

        # 1) AUTH
        try:
            first = json.loads(await asyncio.wait_for(websocket.receive_text(), auth.AUTH_TIMEOUT_SEC))
        except Exception:
            await websocket.close(code=1008)
            return
        secret = first.get("secret") if isinstance(first, dict) and first.get("action") == "AUTH" else None
        if not auth.valid_client_secret(secret):
            await websocket.close(code=1008)
            return
        room = rooms.get(room_id)
        if room is None:
            room = rooms[room_id] = store.load(room_id, lambda data: Room.from_saved(data, game)) or Room(room_id, game)
        digest = auth.hash_secret(secret)
        if room.secrets.get(member_id, digest) != digest:
            await websocket.send_text(json.dumps({"type": "ERROR", "code": "ID_IN_USE",
                                                  "message": "Diese ID gehört einem anderen Browser."}))
            await websocket.close(code=4003)
            return
        room.secrets[member_id] = digest

        old = outboxes.setdefault(room_id, {}).get(member_id)
        box = outboxes[room_id][member_id] = Outbox(websocket)
        if old is not None:
            old.stop()
            await close_quietly(old.ws, 4000)   # zweiter Tab/Reconnect ersetzt den alten

        presence_budget, presence_t = PRESENCE_MAX_PER_SEC, time.monotonic()
        react_t = 0.0
        joined = False
        try:
            while True:
                try:
                    data = json.loads(await websocket.receive_text())
                except (ValueError, TypeError):
                    continue
                if not isinstance(data, dict):
                    continue
                action = data.get("action")

                if action == "REACT":
                    # Reaktion (Emoji am Platz, Engine 2.7): flüchtig wie Zeiger, nicht gespeichert, gedrosselt
                    now = time.monotonic()
                    emoji = data.get("emoji")
                    if joined and emoji in REACTIONS and now - react_t >= REACT_MIN_GAP_SEC:
                        react_t = now
                        broadcast(room_id, [{"type": "REACTION", "from": member_id, "emoji": emoji}])
                    continue

                if action == "PRESENCE":
                    if not joined:
                        continue
                    now = time.monotonic()
                    presence_budget = min(PRESENCE_MAX_PER_SEC, presence_budget + (now - presence_t) * PRESENCE_MAX_PER_SEC)
                    presence_t = now
                    if presence_budget < 1:
                        continue
                    presence_budget -= 1
                    p = clean_presence(data.get("p"))
                    if p is not None:
                        move_pointer(room_id, member_id, p)
                    continue

                async with lock(room_id):
                    if action == "JOIN":
                        hub_pid = None
                        if auth.tickets_enabled():
                            ticket = auth.verify_ticket(data.get("ticket"), room_id)
                            wants_host = bool(ticket and ticket.get("host") is True)
                            if ticket:   # Raumcode aus dem Ticket: so wie der Hub ihn schreibt (Großbuchstaben)
                                hub_pid = (str(ticket.get("room", "")).upper(), ticket.get("pid"))
                        else:
                            wants_host = False
                        events = room.join(member_id, data.get("name"), wants_host, hub_pid)
                        joined = True
                        send(room_id, member_id, room.snapshot_for(member_id))
                        broadcast(room_id, events, exclude=member_id)
                    elif not joined:
                        continue
                    elif action == "SYNC":
                        send(room_id, member_id, room.snapshot_for(member_id))
                    elif action == "SIT":
                        broadcast(room_id, room.sit(member_id, data.get("seat")))
                    elif action == "STAND":
                        broadcast(room_id, room.stand_up(member_id))
                    elif action == "ROLL":
                        broadcast(room_id, room.roll(member_id, data.get("power")))
                    elif action == "START":
                        broadcast(room_id, room.start(member_id))
                    elif action == "SET_SETTINGS":
                        broadcast(room_id, room.set_settings(member_id, data.get("settings")))
                    elif action == "NEW_ROUND":
                        broadcast(room_id, room.new_round(member_id))
                    elif action == "ADD_BOT":
                        broadcast(room_id, room.add_bot(member_id, data.get("seat")))
                    elif action == "REMOVE_BOT":
                        broadcast(room_id, room.remove_bot(member_id, data.get("seat")))
                    elif action == "UNDO":
                        broadcast(room_id, room.undo_request(member_id))
                    elif action == "UNDO_ANSWER":
                        broadcast(room_id, room.undo_answer(member_id, data.get("yes")))
                    elif action == "ACT":
                        broadcast(room_id, room.act(member_id, data.get("act")))
                    elif action == "GRAB":
                        broadcast(room_id, room.grab(member_id, data.get("piece")))
                    elif action == "RELEASE":
                        broadcast(room_id, room.release(member_id, data.get("piece")))
                    elif action == "DROP":
                        events = room.drop(member_id, data.get("piece"), data.get("field"))
                        broadcast(room_id, events)
                        if events and events[-1]["event"]["type"] == "PIECE_RELEASED":
                            send(room_id, member_id, {"type": "ERROR", "code": "DROP_REJECTED",
                                                   "piece": data.get("piece"), "message": "Dort kann die Figur nicht hin."})
                kick_driver(room_id)
        except WebSocketDisconnect:
            pass
        except Exception as e:
            print(f"[{room_id}] Fehler bei {member_id}: {e!r}")
        finally:
            box.stop()
            if outboxes.get(room_id, {}).get(member_id) is box:
                del outboxes[room_id][member_id]
                async with lock(room_id):
                    events = room.disconnected(member_id)
                broadcast(room_id, events)
                move_pointer(room_id, member_id, None)

    if client_dist is not None:
        index = client_dist / "index.html"
        # check_dir=False: auch wenn der Client erst nach dem Serverstart gebaut wird
        app.mount("/assets", StaticFiles(directory=str(client_dist / "assets"), check_dir=False), name="assets")

        @app.middleware("http")
        async def cache_headers(request, call_next):
            response = await call_next(request)
            if request.url.path.startswith("/assets/"):
                response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
            return response

        @app.get("/")
        async def root():
            if not index.is_file():
                return JSONResponse({"error": "Client nicht gebaut (npm run build)"}, status_code=503)
            return FileResponse(str(index), headers={"Cache-Control": "no-cache"})

    return app


def clean_presence(p) -> Optional[dict]:
    """Zeigerdaten prüfen: {x, z} auf dem Tisch, optional down (gedrückt) und hold (Objekt-ID)."""
    if p is None:
        return None
    if not isinstance(p, dict):
        return None
    try:
        x, z = float(p.get("x")), float(p.get("z"))
    except (TypeError, ValueError):
        return None
    if not (math.isfinite(x) and math.isfinite(z)) or abs(x) > TABLE_EXTENT or abs(z) > TABLE_EXTENT:
        return None
    out = {"x": round(x, 3), "z": round(z, 3), "down": bool(p.get("down"))}
    hold = p.get("hold")
    if isinstance(hold, str) and SAFE_ID_RE.match(hold):
        out["hold"] = hold
    return out
