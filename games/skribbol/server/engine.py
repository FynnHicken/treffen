"""Kern der Skribbol Draw-Engine.

Ein Spielmodus erbt von `DrawMode` und meldet sich per `register_mode(...)` an.
Der Raum (`DrawRoom`) verwaltet alles Spielneutrale:
- Spieler, Host-Rechte (Treffen Hub-Ticket), Avatare & Reconnects
- Lobby-Einstellungen & zuschaltbare Chaos-Mutatoren
- Live-Canvas-Synchronisation (`DRAW_OP`: Striche, Füllung, Leeren) für 1 oder mehrere Maler gleichzeitig
- Live-Chat & Rate-Verarbeitung (`CHAT`)
- Sekunden-Ticker für Timer & progressive Buchstaben-Hinweise
- Fliegende Emoji-Reaktionen (`REACT` → `REACTION`)
"""
from __future__ import annotations

import asyncio
import time
import uuid
from dataclasses import dataclass
from typing import Any, Dict, List, Optional

from fastapi import WebSocket

from .auth import avatar_url, hash_secret, make_color, sanitize_name, verify_ticket

ENGINE_VERSION = "1.0.0"

MAX_IMAGE_CHARS = 750_000
MAX_LIVE_OPS = 4000
VALID_IMAGE_PREFIXES = ("data:image/png;base64,", "data:image/webp;base64,", "data:image/jpeg;base64,")

# Emojis ausschließlich für Live-Reaktionen
ALLOWED_REACTIONS = ["👍", "😂", "🔥", "🤯", "❤️", "🎨", "👏", "💀", "😮", "👑"]

MUTATOR_SPECS = [
    {
        "id": "blind",
        "label": "Blinder Stift",
        "icon": "eye-off",
        "hint": "Du siehst deine eigenen Striche nicht – alle anderen schon!",
    },
    {
        "id": "one_stroke",
        "label": "Ein-Strich-Pflicht",
        "icon": "activity",
        "hint": "Sobald du absetzt, ist dein Strich beendet.",
    },
    {
        "id": "limited_palette",
        "label": "Nur 4 Farben",
        "icon": "palette",
        "hint": "Zufällige Mini-Farbpalette pro Runde.",
    },
    {
        "id": "fading_ink",
        "label": "Verblassende Tinte",
        "icon": "sparkles",
        "hint": "Striche verblassen nach wenigen Sekunden auf deiner Ansicht.",
    },
]


def is_valid_image(data_url: Any) -> bool:
    if not isinstance(data_url, str) or len(data_url) > MAX_IMAGE_CHARS:
        return False
    return data_url.startswith(VALID_IMAGE_PREFIXES)


def levenshtein(a: str, b: str) -> int:
    if a == b:
        return 0
    if not a:
        return len(b)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        curr = [i]
        for j, cb in enumerate(b, 1):
            cost = 0 if ca == cb else 1
            curr.append(min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost))
        prev = curr
    return prev[-1]


@dataclass
class Player:
    id: str
    name: str
    color: str
    avatar_url: Optional[str] = None
    is_host: bool = False
    connected: bool = True
    score: int = 0
    team: Optional[str] = None
    ws: Optional[WebSocket] = None
    last_reaction_at: float = 0.0
    key_hash: Optional[str] = None  # Hash des Browser-Geheimnisses, nie nach außen geben

    def public_dict(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "color": self.color,
            "avatarUrl": self.avatar_url,
            "isHost": self.is_host,
            "connected": self.connected,
            "score": self.score,
            "team": self.team,
        }


class DrawMode:
    """Basisklasse für alle Spielmodi von Skribbol."""

    id: str = "base"
    name: str = "Basis"
    icon: str = "pencil"
    category: str = "live"  # "live" | "party"
    description: str = ""
    min_players: int = 1
    default_settings: Dict[str, Any] = {}
    # Deklarative Lobby-Einstellungen: [{key, type:"range"|"bool", label, min?, max?, step?, suffix?, default}]
    settings_schema: List[Dict[str, Any]] = []

    def meta(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "icon": self.icon,
            "category": self.category,
            "description": self.description,
            "minPlayers": self.min_players,
            "defaultSettings": dict(self.default_settings),
            "settingsSchema": list(self.settings_schema),
        }

    def start(self, room: "DrawRoom") -> None:
        raise NotImplementedError

    def can_draw(self, room: "DrawRoom", player_id: str) -> bool:
        return False

    def on_live_stroke_end(self, room: "DrawRoom", player_id: str) -> bool:
        """Wird ausgelöst, wenn ein Spieler im Live-Modus einen Strich beendet (z. B. Imposter)."""
        return False

    def on_submit(self, room: "DrawRoom", player_id: str, payload: dict) -> bool:
        return False

    def on_action(self, room: "DrawRoom", player_id: str, action: dict) -> bool:
        return False

    def on_chat(self, room: "DrawRoom", player_id: str, text: str) -> Optional[dict]:
        """Verarbeitet eine Chat-/Rate-Nachricht. Gibt optional ein Event zum Senden zurück."""
        return None

    def on_tick(self, room: "DrawRoom") -> bool:
        """Wird im 1-Sekunden-Takt gerufen, solange ein Timer läuft."""
        return False

    def on_timeout(self, room: "DrawRoom") -> bool:
        return False

    def view_for(self, room: "DrawRoom", player_id: str) -> dict:
        return {"phase": "lobby"}


_MODES: Dict[str, DrawMode] = {}


def register_mode(mode: DrawMode) -> DrawMode:
    _MODES[mode.id] = mode
    return mode


def get_mode(mode_id: str) -> Optional[DrawMode]:
    return _MODES.get(mode_id)


def list_modes() -> List[dict]:
    return [m.meta() for m in _MODES.values()]


class DrawRoom:
    def __init__(self, room_id: str):
        self.room_id = room_id.upper()
        self.players: Dict[str, Player] = {}
        self.player_order: List[str] = []
        self.mode_id: str = "classic"
        self.settings: Dict[str, Any] = {
            "drawSeconds": 75,
            "rounds": 3,
            "blurPx": 14,
            "drawerCount": 2,
            "teamScoring": True,
            "mutators": [],
        }
        self.phase: str = "lobby"
        self.deadline: Optional[float] = None
        self.mode_state: Dict[str, Any] = {}
        self.live_ops: List[dict] = []
        self.chat_log: List[dict] = []
        self._timer_task: Optional[asyncio.Task] = None
        self.created_at = time.time()

    @property
    def mode(self) -> DrawMode:
        return _MODES.get(self.mode_id) or next(iter(_MODES.values()))

    def active_player_ids(self) -> List[str]:
        return [pid for pid in self.player_order if pid in self.players and self.players[pid].connected]

    def player_meta(self, player_id: str) -> dict:
        p = self.players.get(player_id)
        if not p:
            return {"id": player_id, "name": "Spieler", "color": "#4f46e5", "avatarUrl": None, "team": None}
        return {
            "id": p.id,
            "name": p.name,
            "color": p.color,
            "avatarUrl": p.avatar_url,
            "team": p.team,
        }

    def clear_live_canvas(self) -> None:
        self.live_ops = []

    def push_chat(self, kind: str, text: str, author_id: Optional[str] = None, only_player_id: Optional[str] = None) -> dict:
        entry = {
            "id": f"c-{int(time.time() * 1000)}-{len(self.chat_log)}",
            "kind": kind,  # "chat" | "system" | "guessed" | "close"
            "text": text,
            "author": self.player_meta(author_id) if author_id else None,
            "onlyFor": only_player_id,
        }
        if not only_player_id:
            self.chat_log.append(entry)
            if len(self.chat_log) > 80:
                self.chat_log = self.chat_log[-80:]
        return entry

    def set_deadline(self, seconds: Optional[int]) -> None:
        self.cancel_timer()
        if seconds is None or seconds <= 0:
            self.deadline = None
            return
        self.deadline = time.time() + seconds
        self._timer_task = asyncio.create_task(self._run_timer())

    def cancel_timer(self) -> None:
        # Läuft die Uhr gerade selbst ab (on_timeout → nächste Phase → set_deadline), darf sie sich nicht abbrechen:
        # Sonst geht der neue Stand nie an die Spieler raus.
        task, self._timer_task = self._timer_task, None
        if task and not task.done() and task is not asyncio.current_task():
            task.cancel()

    async def _run_timer(self) -> None:
        try:
            while self.deadline is not None and self.phase != "lobby":
                now = time.time()
                if now >= self.deadline:
                    self.deadline = None
                    changed = self.mode.on_timeout(self)
                    if changed:
                        await self.broadcast_state()
                    return
                await asyncio.sleep(1.0)
                if self.phase != "lobby" and self.deadline is not None:
                    tick_changed = self.mode.on_tick(self)
                    if tick_changed:
                        await self.broadcast_state()
                    if self._timer_task is not asyncio.current_task():
                        return      # on_tick hat eine neue Frist gesetzt, die läuft jetzt in einer eigenen Uhr
        except asyncio.CancelledError:
            return

    def add_or_update_player(
        self,
        ws: WebSocket,
        name: str,
        key: Optional[str],
        ticket: Optional[str],
    ) -> Player:
        """Wer jemand ist, sagt nur das Hub-Ticket oder das Geheimnis des Browsers. Die Spieler-ID steht im Spielstand
        und in der Avatar-Adresse, die kennen alle."""
        payload = verify_ticket(ticket, self.room_id)
        has_ticket = payload is not None
        key_hash = hash_secret(key)
        known = next((p.id for p in self.players.values() if key_hash and p.key_hash == key_hash), None)
        if payload:
            pid = str(payload.get("pid") or known or f"p-{uuid.uuid4().hex[:10]}")[:64]
            display_name = sanitize_name(str(payload.get("name") or name))
            ticket_host = bool(payload.get("host"))
        else:
            pid = known or f"p-{uuid.uuid4().hex[:10]}"
            display_name = sanitize_name(name)
            ticket_host = False

        av_url = avatar_url(self.room_id, pid, has_ticket)
        existing = self.players.get(pid)
        if existing:
            existing.ws = ws
            existing.connected = True
            existing.name = display_name
            if av_url:
                existing.avatar_url = av_url
            if ticket_host:
                for other in self.players.values():
                    other.is_host = False
                existing.is_host = True
            player = existing
        else:
            is_host = ticket_host or (not any(p.is_host and p.connected for p in self.players.values()))
            if ticket_host:
                for other in self.players.values():
                    other.is_host = False
            player = Player(
                id=pid,
                name=display_name,
                color=make_color(pid),
                avatar_url=av_url,
                is_host=is_host,
                connected=True,
                ws=ws,
            )
            self.players[pid] = player
            self.player_order.append(pid)
        if key_hash:
            for other in self.players.values():     # ein Geheimnis gehört immer nur zu einem Platz
                if other.key_hash == key_hash:
                    other.key_hash = None
            player.key_hash = key_hash
        self._ensure_host()
        return player

    def disconnect_player(self, player_id: str, ws: WebSocket) -> None:
        p = self.players.get(player_id)
        if p and p.ws is ws:
            p.connected = False
            p.ws = None
            self._ensure_host()

    def _ensure_host(self) -> None:
        connected = [self.players[pid] for pid in self.player_order if pid in self.players and self.players[pid].connected]
        if not connected:
            return
        if not any(p.is_host for p in connected):
            for p in self.players.values():
                p.is_host = False
            connected[0].is_host = True

    def is_host(self, player_id: str) -> bool:
        p = self.players.get(player_id)
        return bool(p and p.is_host)

    def reset_to_lobby(self) -> None:
        self.cancel_timer()
        self.phase = "lobby"
        self.deadline = None
        self.mode_state = {}
        self.live_ops = []
        self.chat_log = []
        for p in self.players.values():
            p.team = None

    def build_state_for(self, player_id: str) -> dict:
        remaining = max(0, int(round(self.deadline - time.time()))) if self.deadline else None
        mode_view = self.mode.view_for(self, player_id) if self.phase != "lobby" else {"phase": "lobby"}
        return {
            "type": "STATE_SYNC",
            "engineVersion": ENGINE_VERSION,
            "roomId": self.room_id,
            "selfId": player_id,
            "isHost": self.is_host(player_id),
            "phase": self.phase,
            "remainingSec": remaining,
            "modeId": self.mode_id,
            "modes": list_modes(),
            "mutatorsSpec": MUTATOR_SPECS,
            "settings": dict(self.settings),
            "players": [self.players[pid].public_dict() for pid in self.player_order if pid in self.players],
            "chat": self.chat_log[-50:],
            "view": mode_view,
        }

    async def send_state(self, player_id: str) -> None:
        p = self.players.get(player_id)
        if not p or not p.ws or not p.connected:
            return
        try:
            await p.ws.send_json(self.build_state_for(player_id))
        except Exception:
            pass

    async def send_live_replay(self, player_id: str) -> None:
        p = self.players.get(player_id)
        if not p or not p.ws or not p.connected or not self.live_ops:
            return
        try:
            await p.ws.send_json({"type": "LIVE_REPLAY", "ops": self.live_ops})
        except Exception:
            pass

    async def broadcast_state(self) -> None:
        tasks = [self.send_state(pid) for pid in self.active_player_ids()]
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)

    async def broadcast_event(self, payload: dict, exclude_id: Optional[str] = None) -> None:
        tasks = []
        for pid in self.active_player_ids():
            if pid == exclude_id:
                continue
            ws = self.players[pid].ws
            if ws:
                tasks.append(ws.send_json(payload))
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)

    async def send_event(self, player_id: str, payload: dict) -> None:
        p = self.players.get(player_id)
        if p and p.ws and p.connected:
            try:
                await p.ws.send_json(payload)
            except Exception:
                pass

    async def handle_message(self, player_id: str, data: dict) -> None:
        msg_type = data.get("type")

        if msg_type == "UPDATE_SETTINGS":
            if not self.is_host(player_id) or self.phase != "lobby":
                return
            if "modeId" in data and data["modeId"] in _MODES:
                self.mode_id = data["modeId"]
                # Defaults des neuen Modus ergänzen, falls noch nicht gesetzt
                for spec in self.mode.settings_schema:
                    self.settings.setdefault(spec["key"], spec.get("default"))
            # Generische Validierung anhand von `settings_schema` des aktuellen Modus
            schema_by_key = {s["key"]: s for s in self.mode.settings_schema}
            for key, spec in schema_by_key.items():
                if key not in data:
                    continue
                if spec["type"] == "bool":
                    self.settings[key] = bool(data[key])
                elif spec["type"] == "range":
                    try:
                        lo = int(spec.get("min", 1))
                        hi = int(spec.get("max", 300))
                        self.settings[key] = max(lo, min(hi, int(data[key])))
                    except (TypeError, ValueError):
                        pass
            if "mutators" in data and isinstance(data["mutators"], list):
                valid_ids = {m["id"] for m in MUTATOR_SPECS}
                self.settings["mutators"] = [m for m in data["mutators"] if m in valid_ids]
            await self.broadcast_state()

        elif msg_type == "START_GAME":
            if not self.is_host(player_id) or self.phase != "lobby":
                return
            self.chat_log = []
            self.live_ops = []
            for p in self.players.values():
                p.score = 0
                p.team = None
            self.mode.start(self)
            await self.broadcast_state()

        elif msg_type == "SUBMIT":
            if self.phase == "lobby":
                return
            changed = self.mode.on_submit(self, player_id, data)
            if changed:
                await self.broadcast_state()

        elif msg_type == "ACTION":
            act = data.get("action")
            if act == "back_to_lobby" and self.is_host(player_id):
                self.reset_to_lobby()
                await self.broadcast_state()
                return
            if self.phase != "lobby":
                changed = self.mode.on_action(self, player_id, data)
                if changed:
                    await self.broadcast_state()

        elif msg_type == "DRAW_OP":
            if self.phase == "lobby" or not self.mode.can_draw(self, player_id):
                return
            op = data.get("op")
            if not isinstance(op, dict):
                return
            kind = op.get("k")
            if kind == "stroke_end":
                changed = self.mode.on_live_stroke_end(self, player_id)
                if changed:
                    await self.broadcast_state()
                return
            if kind == "clear":
                self.live_ops = []
                await self.broadcast_event({"type": "DRAW_OP", "from": player_id, "op": {"k": "clear"}}, exclude_id=player_id)
                return
            if kind in ("seg", "fill"):
                clean_op = {"k": kind, "by": player_id}
                if kind == "seg":
                    try:
                        clean_op.update({
                            "x0": round(float(op["x0"]), 1),
                            "y0": round(float(op["y0"]), 1),
                            "x1": round(float(op["x1"]), 1),
                            "y1": round(float(op["y1"]), 1),
                            "c": str(op.get("c", "#111827"))[:16],
                            "s": max(1, min(60, int(op.get("s", 10)))),
                        })
                    except (KeyError, TypeError, ValueError):
                        return
                elif kind == "fill":
                    try:
                        clean_op.update({
                            "x": int(float(op["x"])),
                            "y": int(float(op["y"])),
                            "c": str(op.get("c", "#111827"))[:16],
                        })
                    except (KeyError, TypeError, ValueError):
                        return
                if len(self.live_ops) < MAX_LIVE_OPS:
                    self.live_ops.append(clean_op)
                await self.broadcast_event({"type": "DRAW_OP", "from": player_id, "op": clean_op}, exclude_id=player_id)

        elif msg_type == "CHAT":
            text = str(data.get("text") or "").strip()[:120]
            if not text:
                return
            res = self.mode.on_chat(self, player_id, text)
            if res is None:
                entry = self.push_chat("chat", text, author_id=player_id)
                await self.broadcast_event({"type": "CHAT_MSG", "entry": entry})
            else:
                if res.get("private"):
                    await self.send_event(player_id, {"type": "CHAT_MSG", "entry": res["private"]})
                if res.get("public"):
                    await self.broadcast_event({"type": "CHAT_MSG", "entry": res["public"]})
                if res.get("stateChanged"):
                    await self.broadcast_state()

        elif msg_type == "REACT":
            emoji = data.get("emoji")
            p = self.players.get(player_id)
            now = time.time()
            if p and emoji in ALLOWED_REACTIONS and (now - p.last_reaction_at) >= 0.8:
                p.last_reaction_at = now
                await self.broadcast_event({
                    "type": "REACTION",
                    "emoji": emoji,
                    "player": self.player_meta(player_id),
                })


class RoomManager:
    def __init__(self):
        self.rooms: Dict[str, DrawRoom] = {}

    def get_or_create(self, room_id: str) -> DrawRoom:
        key = room_id.upper()
        if key not in self.rooms:
            self.rooms[key] = DrawRoom(key)
        return self.rooms[key]
