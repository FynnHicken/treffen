"""FastAPI-Server für Skribbol (Treffen Draw-Engine)."""
import asyncio
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, Query, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .auth import sanitize_room_id, tickets_enabled
from .engine import ENGINE_VERSION, RoomManager, list_modes
from . import modes as _register_modes  # noqa: F401

BASE_DIR = Path(__file__).resolve().parent.parent
CLIENT_DIR = BASE_DIR / "client"

app = FastAPI(title="Skribbol – Treffen Draw-Engine", version=ENGINE_VERSION)
manager = RoomManager()
JOIN_TIMEOUT = 10.0


@app.get("/api/health")
def health():
    return {
        "ok": True,
        "game": "skribbol",
        "title": "Skribbol",
        "version": ENGINE_VERSION,
        "ticketsEnabled": tickets_enabled(),
        "modes": [m["id"] for m in list_modes()],
        "rooms": len(manager.rooms),
    }


@app.get("/api/modes")
def api_modes():
    return {"modes": list_modes()}


@app.websocket("/ws/{room_id}")
async def ws_room(
    ws: WebSocket,
    room_id: str,
    name: str = Query(default="Gast"),
    ticket: Optional[str] = Query(default=None),
):
    await ws.accept()
    key = None
    if ticket is None:
        # Erste Nachricht: {type: "JOIN", name, key, ticket}. Geheimnis und Ticket stehen so nie in einer Adresse (Logs).
        # Mit Ticket in der Adresse kommen nur noch Seiten, die vor dem Update geladen wurden.
        try:
            hello = await asyncio.wait_for(ws.receive_json(), JOIN_TIMEOUT)
        except Exception:
            hello = None
        if not isinstance(hello, dict) or hello.get("type") != "JOIN":
            try:
                await ws.close(code=4401)
            except RuntimeError:
                pass
            return
        name, key, ticket = str(hello.get("name") or "Gast"), hello.get("key"), hello.get("ticket")
    room = manager.get_or_create(sanitize_room_id(room_id))
    player = room.add_or_update_player(ws, name=name, key=key, ticket=ticket)
    try:
        await room.broadcast_state()
        await room.send_live_replay(player.id)
        while True:
            data = await ws.receive_json()
            if isinstance(data, dict):
                await room.handle_message(player.id, data)
    except WebSocketDisconnect:
        room.disconnect_player(player.id, ws)
        await room.broadcast_state()
    except Exception:
        room.disconnect_player(player.id, ws)
        await room.broadcast_state()


@app.get("/")
def index():
    return FileResponse(CLIENT_DIR / "index.html")


app.mount("/", StaticFiles(directory=str(CLIENT_DIR)), name="client")
