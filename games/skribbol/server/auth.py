"""Hub-Ticket-Authentifizierung & Avatar-Hilfen für Treffen Draw-Engine.

Kompatibel mit party-server/server.js (`TREFFEN_TICKET_SECRET`):
Format: base64url(JSON) + "." + base64url(HMAC-SHA256)
Payload: { room, pid, name, host, exp }
"""
import base64
import hashlib
import hmac
import json
import os
import re
import time
from typing import Optional
from urllib.parse import quote

TICKET_SECRET = os.environ.get("TREFFEN_TICKET_SECRET", "").strip().encode()
ROOM_RE = re.compile(r"^[A-Za-z0-9_-]{1,32}$")
CLIENT_SECRET_RE = re.compile(r"^[A-Za-z0-9_-]{16,128}$")


def tickets_enabled() -> bool:
    return bool(TICKET_SECRET)


def hash_secret(secret: Optional[str]) -> Optional[str]:
    """Hash des Browser-Geheimnisses, None bei unbrauchbarem Wert."""
    if not isinstance(secret, str) or not CLIENT_SECRET_RE.match(secret):
        return None
    return hashlib.sha256(secret.encode()).hexdigest()


def _b64decode(part: str) -> bytes:
    return base64.urlsafe_b64decode(part + "=" * (-len(part) % 4))


def verify_ticket(ticket: Optional[str], room_id: str) -> Optional[dict]:
    if not TICKET_SECRET or not isinstance(ticket, str) or len(ticket) > 2048 or ticket.count(".") != 1:
        return None
    body, sig = ticket.split(".", 1)
    expected = hmac.new(TICKET_SECRET, body.encode(), hashlib.sha256).digest()
    try:
        if not hmac.compare_digest(expected, _b64decode(sig)):
            return None
        payload = json.loads(_b64decode(body))
    except Exception:
        return None
    if not isinstance(payload, dict):
        return None
    if str(payload.get("room", "")).upper() != room_id.upper():
        return None
    exp = payload.get("exp")
    if not isinstance(exp, (int, float)) or exp < time.time():
        return None
    return payload


def avatar_url(room_id: str, player_id: str, has_hub_ticket: bool) -> Optional[str]:
    if not has_hub_ticket:
        return None
    return f"/party-ws/avatar/{quote(room_id.upper())}/{quote(player_id)}.svg"


def sanitize_room_id(raw: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_-]", "", (raw or "").strip().upper())[:32]
    return cleaned or "DEMO"


def sanitize_name(raw: str) -> str:
    cleaned = re.sub(r"\s+", " ", (raw or "").strip())[:24]
    return cleaned or "Gast"


def make_color(player_id: str) -> str:
    palette = [
        "#6366f1", "#ec4899", "#f97316", "#10b981",
        "#06b6d4", "#8b5cf6", "#eab308", "#f43f5e",
        "#3b82f6", "#14b8a6", "#a855f7", "#ef4444",
    ]
    h = int(hashlib.md5(player_id.encode()).hexdigest()[:8], 16)
    return palette[h % len(palette)]
