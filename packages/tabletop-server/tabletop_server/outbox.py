"""Postausgang je Verbindung: eine Schlange, ein dauerhafter Sender (Engine 2.11).

Vorher startete jede Nachricht je Empfänger eigene asyncio-Tasks (gather + wait_for) – unter Last der größte Posten
des Servers. Jetzt legt der Raum Nachrichten nur ab (`put`, ohne await), ein Task je Verbindung schickt sie der Reihe
nach. Ein langsames Handy bremst dadurch niemanden: Kommt es nicht hinterher, wird es getrennt, verbindet sich neu und
holt den vollen Stand (SNAPSHOT).
"""
import asyncio
from collections import deque
from typing import Deque, Optional

from fastapi import WebSocket

SEND_TIMEOUT_SEC = 3.0     # so lange darf eine einzelne Nachricht hängen
MAX_WAITING = 256          # so viele Nachrichten dürfen warten, dann gilt der Client als abgehängt
BUSY_WAITING = 8           # ab hier lohnen flüchtige Nachrichten (Zeiger) nicht mehr


class Outbox:
    def __init__(self, ws: WebSocket):
        self.ws = ws
        self._waiting: Deque[str] = deque()
        self._wake = asyncio.Event()
        self._closed = False
        self._task = asyncio.create_task(self._run())

    @property
    def busy(self) -> bool:
        """Es staut sich: Flüchtiges weglassen, die nächste Zeigerposition kommt ohnehin gleich."""
        return len(self._waiting) >= BUSY_WAITING

    def put(self, payload: str) -> None:
        if self._closed:
            return
        if len(self._waiting) >= MAX_WAITING:
            self._waiting.clear()
            self._closed = True         # der Sender hängt gerade in send_text; sein Timeout trennt die Verbindung
            self._wake.set()
            return
        self._waiting.append(payload)
        self._wake.set()

    def stop(self) -> None:
        """Verbindung ist weg: nichts mehr senden."""
        self._closed = True
        self._waiting.clear()
        self._task.cancel()

    async def _run(self) -> None:
        try:
            while not self._closed:
                await self._wake.wait()
                self._wake.clear()
                while self._waiting:
                    async with asyncio.timeout(SEND_TIMEOUT_SEC):
                        await self.ws.send_text(self._waiting.popleft())
        except asyncio.CancelledError:
            raise
        except Exception:
            pass                        # zu langsam oder schon weg
        self._closed = True
        self._waiting.clear()
        await close_quietly(self.ws, 1011)


async def close_quietly(ws: Optional[WebSocket], code: int) -> None:
    if ws is None:
        return
    try:
        async with asyncio.timeout(SEND_TIMEOUT_SEC):
            await ws.close(code=code)
    except Exception:
        pass
