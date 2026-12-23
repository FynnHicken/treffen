"""Identität und Hub-Tickets für Guess the Meme (gleiches Verfahren wie `games/monopoly/server/auth.py`).

1. Geheimnis: Jeder Browser schickt als erste Nachricht ein zufälliges Geheimnis. Der Server merkt sich nur den Hash.
   Die Spieler-ID im Spielstand sehen alle, sie beweist deshalb nichts.
2. Hub-Ticket: Der Party-Server signiert {room, pid, name, host, exp} mit `TREFFEN_TICKET_SECRET`. Nur daraus kommt das
   Host-Recht aus dem Hub.
"""
import base64
import hashlib
import hmac
import json
import os
import re
import time
from typing import Optional

TICKET_SECRET = os.environ.get("TREFFEN_TICKET_SECRET", "").strip().encode()
CLIENT_SECRET_RE = re.compile(r"^[A-Za-z0-9_-]{16,128}$")


def hash_secret(secret) -> Optional[str]:
    """Hash des Browser-Geheimnisses, None bei unbrauchbarem Wert."""
    if not isinstance(secret, str) or not CLIENT_SECRET_RE.match(secret):
        return None
    return hashlib.sha256(secret.encode()).hexdigest()


def _b64decode(part: str) -> bytes:
    return base64.urlsafe_b64decode(part + "=" * (-len(part) % 4))


def verify_ticket(ticket, room_id: str) -> Optional[dict]:
    """Inhalt des Tickets, wenn Signatur, Raum und Ablaufzeit stimmen, sonst None."""
    if not TICKET_SECRET or not isinstance(ticket, str) or len(ticket) > 2048 or ticket.count(".") != 1:
        return None
    body, sig = ticket.split(".")
    expected = hmac.new(TICKET_SECRET, body.encode(), hashlib.sha256).digest()
    try:
        if not hmac.compare_digest(expected, _b64decode(sig)):
            return None
        payload = json.loads(_b64decode(body))
    except Exception:
        return None
    if not isinstance(payload, dict) or not payload.get("pid"):
        return None
    if str(payload.get("room", "")).upper() != room_id.upper():
        return None
    exp = payload.get("exp")
    if not isinstance(exp, (int, float)) or exp < time.time():
        return None
    return payload
