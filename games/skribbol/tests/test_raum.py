"""Skribbol: Uhr und Identität im Raum.

    python -I games/skribbol/tests/test_raum.py
"""
import asyncio
import base64
import hashlib
import hmac
import json
import os
import sys
import time
from pathlib import Path

os.environ["TREFFEN_TICKET_SECRET"] = "test"
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server import engine, modes  # noqa: E402,F401

FAILS = []


def ok(cond, msg):
    print(("  OK   " if cond else "  FAIL ") + msg)
    if not cond:
        FAILS.append(msg)


class Leitung:
    """Verbindung eines Spielers: merkt sich, was ankommt. sleep(0) = echtes Warten wie im Netz."""

    def __init__(self):
        self.states = []

    async def _add(self, data):
        await asyncio.sleep(0)
        if data.get("type") == "STATE_SYNC":
            self.states.append(data["phase"])

    async def send_json(self, data, *_a, **_k):
        await self._add(data)

    async def send_text(self, text):
        await self._add(json.loads(text))


def ticket(pid, name, host=False, room="UHR", exp=60):
    body = base64.urlsafe_b64encode(json.dumps({"room": room, "pid": pid, "name": name, "host": host, "exp": time.time() + exp}).encode()).decode().rstrip("=")
    sig = base64.urlsafe_b64encode(hmac.new(b"test", body.encode(), hashlib.sha256).digest()).decode().rstrip("=")
    return f"{body}.{sig}"


async def uhr():
    print("Uhr: jeder Ablauf kommt sofort bei allen an")
    room = engine.DrawRoom("UHR")
    lines = [Leitung() for _ in range(3)]
    ids = [room.add_or_update_player(ws, name=n, key=None, ticket=None).id for ws, n in zip(lines, ("Anna", "Ben", "Carl"))]
    real = room.set_deadline
    room.set_deadline = lambda s: real(s / 50 if s else s)      # 50-mal so schnell
    room.settings.update(rounds=1, drawSeconds=25)
    await room.handle_message(ids[0], {"type": "START_GAME"})
    ok(room.phase == "choose_word", f"Spiel läuft: {room.phase}")
    for _ in range(500):
        await asyncio.sleep(0.05)
        if room.phase == "podium":
            break
    await asyncio.sleep(0.1)
    for ws, n in zip(lines, ("Anna", "Ben", "Carl")):
        seen = [p for i, p in enumerate(ws.states) if i == 0 or p != ws.states[i - 1]]
        want = ["choose_word", "live_draw", "turn_end"] * 3 + ["podium"]
        ok(seen == want, f"{n} sieht jede Phase genau einmal: {seen}")


async def maler_weg():
    print("Maler geht")
    from server.modes import classic
    classic.DRAWER_GONE_SECONDS = 2
    room = engine.DrawRoom("UHR")
    lines = [Leitung() for _ in range(3)]
    ids = [room.add_or_update_player(ws, name=n, key=None, ticket=None).id for ws, n in zip(lines, ("Anna", "Ben", "Carl"))]
    room.settings.update(rounds=1, drawSeconds=75)
    await room.handle_message(ids[0], {"type": "START_GAME"})
    maler = room.mode_state["drawerIds"][0]
    room.mode._start_live_draw(room, "Banane")
    room.disconnect_player(maler, room.players[maler].ws)
    await asyncio.sleep(1.5)
    ok(room.phase == "live_draw", "Kurz weg (Neuladen): der Zug läuft weiter")
    for _ in range(40):
        await asyncio.sleep(0.1)
        if room.phase == "turn_end":
            break
    ok(room.phase == "turn_end", "Bleibt der Maler weg, endet der Zug von selbst")
    await asyncio.sleep(0.1)
    rest = next(ws for i, ws in zip(ids, lines) if i != maler)
    ok(rest.states[-1] == "turn_end", "Die anderen sehen das sofort")
    uhren = [t for t in asyncio.all_tasks() if "_run_timer" in repr(t.get_coro())]
    ok(len(uhren) == 1, f"Es läuft genau eine Uhr ({len(uhren)})")
    room.cancel_timer()


async def wer():
    print("Identität: nur Ticket oder Geheimnis")
    room = engine.DrawRoom("UHR")
    key = "a" * 32
    host = room.add_or_update_player(Leitung(), name="egal", key=key, ticket=ticket("hub1", "Anna", True))
    gast = room.add_or_update_player(Leitung(), name="egal", key="b" * 32, ticket=ticket("hub2", "Ben"))
    ok(host.is_host and not gast.is_host and host.name == "Anna", "Host und Name kommen aus dem Ticket")
    fremd = room.add_or_update_player(Leitung(), name="Anna", key="hub1", ticket=None)
    ok(fremd.id != host.id and not fremd.is_host, "Name und Spieler-ID des Hosts reichen nicht")
    ok("key" not in json.dumps(host.public_dict()).lower(), "Das Geheimnis steht nicht im Spielstand")
    room.disconnect_player(host.id, host.ws)
    back = room.add_or_update_player(Leitung(), name="Anna", key=key, ticket=ticket("hub1", "Anna", True, exp=-5))
    ok(back is host and len(room.players) == 3, "Mit abgelaufenem Ticket erkennt der Server den Browser wieder")
    room.disconnect_player(host.id, host.ws)
    room.add_or_update_player(Leitung(), name="Anna", key=key, ticket=ticket("hub1", "Anna", True))
    ok([p.name for p in room.players.values() if p.is_host] == ["Anna"], "Wieder da: der Hub-Host ist wieder der einzige Host")


asyncio.run(uhr())
asyncio.run(maler_weg())
asyncio.run(wer())
print("\n" + (f"❌ {len(FAILS)} Fehler" if FAILS else "✅ Skribbol-Raum: alles gut"))
sys.exit(1 if FAILS else 0)
