"""FastAPI + WebSocket Server für Guess the Meme (Port 8099)."""

from __future__ import annotations

import asyncio
import json
import os
import sys
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Dict, Set

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Query
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

# Lokale Module aus server/ laden
SERVER_DIR = Path(__file__).resolve().parent
STATIC_DIR = SERVER_DIR.parent / "static"
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from auth import hash_secret, verify_ticket  # noqa: E402
from game import MemeRoom  # noqa: E402

JOIN_TIMEOUT = 10.0


@asynccontextmanager
async def lifespan(_app: FastAPI):
    clock = asyncio.create_task(clock_loop())
    yield
    clock.cancel()


app = FastAPI(title="Treffen – Guess the Meme", lifespan=lifespan)

rooms: Dict[str, MemeRoom] = {}
connections: Dict[str, Dict[str, Set[WebSocket]]] = {}


def get_room(code: str) -> MemeRoom:
    room_code = (code or "DEMO").strip().upper()[:32] or "DEMO"
    if room_code not in rooms:
        r = MemeRoom(room_code)
        r._on_change = broadcast_state
        rooms[room_code] = r
        connections[room_code] = {}
    return rooms[room_code]


async def broadcast_json(room_code: str, payload: dict) -> None:
    text = json.dumps(payload, ensure_ascii=False)
    dead = []
    for pid, sockets in list(connections.get(room_code, {}).items()):
        for ws in list(sockets):
            try:
                await ws.send_text(text)
            except Exception:
                dead.append((pid, ws))
    for pid, ws in dead:
        connections.get(room_code, {}).get(pid, set()).discard(ws)


async def broadcast_state(room: MemeRoom) -> None:
    await broadcast_json(room.room_code, {"type": "state", "state": room.serialize()})


async def clock_loop() -> None:
    """Lässt jeden Raum weiterlaufen, wenn der Host oder der Spieler am Zug weg ist."""
    while True:
        await asyncio.sleep(1)
        for r in list(rooms.values()):
            try:
                changed, notice = r.tick(time.monotonic())
                if changed:
                    await broadcast_state(r)
                if notice:
                    await broadcast_json(r.room_code, {"type": "notice", "message": notice})
            except Exception as e:      # ein kaputter Raum hält die anderen nicht an
                print(f"[Raum {r.room_code}] Uhr: {e!r}", flush=True)


async def read_message(websocket: WebSocket) -> dict:
    """Nächste Nachricht als dict; Unlesbares wird zu {}."""
    try:
        msg = json.loads(await websocket.receive_text())
    except (json.JSONDecodeError, KeyError):
        return {}
    return msg if isinstance(msg, dict) else {}


def slot_of(msg: dict) -> int:
    slot = msg.get("slot")
    return slot if isinstance(slot, int) and not isinstance(slot, bool) else -1


@app.get("/health")
async def health():
    return JSONResponse({"status": "ok", "game": "guess-the-meme", "rooms": len(rooms)})


@app.get("/")
async def index():
    return FileResponse(STATIC_DIR / "index.html")


@app.websocket("/ws")
async def ws_endpoint(websocket: WebSocket, room: str = Query("DEMO")):
    await websocket.accept()
    # Erste Nachricht: {action: "join", name, key, ticket}. Geheimnis und Ticket stehen so nie in einer Adresse (Logs).
    try:
        hello = await asyncio.wait_for(read_message(websocket), JOIN_TIMEOUT)
    except (asyncio.TimeoutError, WebSocketDisconnect):
        hello = {}
    if hello.get("action") != "join":
        try:
            await websocket.close(code=4401)
        except RuntimeError:
            pass
        return
    r = get_room(room)
    player = r.join(
        name=hello.get("name"),
        key_hash=hash_secret(hello.get("key")),
        ticket=verify_ticket(hello.get("ticket"), r.room_code),
    )

    room_conns = connections.setdefault(r.room_code, {})
    room_conns.setdefault(player.id, set()).add(websocket)

    try:
        # Identität & initialen State senden
        await websocket.send_text(json.dumps({
            "type": "welcome",
            "playerId": player.id,
            "state": r.serialize(),
        }, ensure_ascii=False))
        await broadcast_state(r)

        while True:
            msg = await read_message(websocket)
            action = msg.get("action")
            if not action:
                continue
            err = None

            if action == "update_settings":
                err = r.update_settings(player.id, msg.get("settings"))
            elif action == "start_game":
                err = r.start_game(player.id)
            elif action == "place_card":
                err = r.place_card(player.id, slot_of(msg))
            elif action == "skip_card":
                err = r.skip_card(player.id)
            elif action == "steal_card":
                err = r.steal_card(player.id, slot_of(msg))
            elif action == "pass_steal":
                err = r.pass_steal(player.id)
            elif action == "next_turn":
                err = r.next_turn(player.id)
            elif action == "play_again":
                err = r.start_game(player.id)
            elif action == "back_to_lobby":
                err = r.back_to_lobby(player.id)
            elif action == "react":
                emoji = str(msg.get("emoji", ""))[:8]
                if emoji:
                    await broadcast_json(r.room_code, {
                        "type": "reaction",
                        "playerId": player.id,
                        "playerName": player.name,
                        "emoji": emoji,
                    })
                continue

            if err:
                await websocket.send_text(json.dumps({"type": "error", "message": err}, ensure_ascii=False))
            else:
                await broadcast_state(r)

    except WebSocketDisconnect:
        pass
    finally:
        room_conns.get(player.id, set()).discard(websocket)
        if not room_conns.get(player.id):
            r.mark_disconnected(player.id)
            await broadcast_state(r)


app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

if __name__ == "__main__":
    import uvicorn

    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "8099"))
    uvicorn.run(app, host=host, port=port)
