"""FastAPI + WebSocket Server für Guess the Meme (Port 8099)."""

from __future__ import annotations

import json
import os
import sys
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

from game import MemeRoom  # noqa: E402

app = FastAPI(title="Treffen – Guess the Meme")

rooms: Dict[str, MemeRoom] = {}
connections: Dict[str, Dict[str, Set[WebSocket]]] = {}


def get_room(code: str) -> MemeRoom:
    room_code = (code or "DEMO").strip().upper()[:16] or "DEMO"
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


@app.get("/health")
async def health():
    return JSONResponse({"status": "ok", "game": "guess-the-meme", "rooms": len(rooms)})


@app.get("/")
async def index():
    return FileResponse(STATIC_DIR / "index.html")


@app.websocket("/ws")
async def ws_endpoint(
    websocket: WebSocket,
    room: str = Query("DEMO"),
    name: str = Query("Gast"),
    pid: str = Query(""),
):
    await websocket.accept()
    r = get_room(room)
    player = r.add_or_reconnect(name=name, player_id=pid or None)

    room_conns = connections.setdefault(r.room_code, {})
    room_conns.setdefault(player.id, set()).add(websocket)

    # Identität & initialen State senden
    await websocket.send_text(json.dumps({
        "type": "welcome",
        "playerId": player.id,
        "state": r.serialize(),
    }, ensure_ascii=False))
    await broadcast_state(r)

    try:
        while True:
            raw = await websocket.receive_text()
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                continue
            action = msg.get("action")
            err = None

            if action == "update_settings":
                err = r.update_settings(player.id, msg.get("settings") or {})
            elif action == "start_game":
                err = r.start_game(player.id)
            elif action == "place_card":
                err = r.place_card(player.id, int(msg.get("slot", -1)))
            elif action == "skip_card":
                err = r.skip_card(player.id)
            elif action == "steal_card":
                err = r.steal_card(player.id, int(msg.get("slot", -1)))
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
