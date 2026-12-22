"""Postausgang je Verbindung: Reihenfolge, langsame Clients, Flüchtiges weglassen.

    python -I packages/tabletop-server/tests/test_outbox.py
"""
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from tabletop_server import outbox  # noqa: E402
from tabletop_server.outbox import BUSY_WAITING, MAX_WAITING, Outbox  # noqa: E402

outbox.SEND_TIMEOUT_SEC = 0.2
fails = []


def ok(cond, msg):
    print(("  OK   " if cond else "  FAIL ") + msg)
    if not cond:
        fails.append(msg)


class Ws:
    def __init__(self, stuck=False):
        self.sent, self.closed, self.stuck = [], None, stuck

    async def send_text(self, p):
        if self.stuck:
            await asyncio.sleep(60)
        self.sent.append(p)

    async def close(self, code):
        self.closed = code


async def main():
    ws = Ws()
    box = Outbox(ws)
    for i in range(100):
        box.put(str(i))
    await asyncio.sleep(0.02)
    ok(ws.sent == [str(i) for i in range(100)], "Alles kommt an, in der richtigen Reihenfolge")
    ok(not box.busy and ws.closed is None, "Danach leer und verbunden")

    slow, fast = Ws(stuck=True), Ws()
    a, b = Outbox(slow), Outbox(fast)
    for i in range(BUSY_WAITING + 1):
        a.put("x"), b.put("x")
        await asyncio.sleep(0)
    ok(len(fast.sent) >= BUSY_WAITING and a.busy, "Ein hängender Client bremst die anderen nicht, er gilt als beschäftigt")
    await asyncio.sleep(0.3)
    ok(slow.closed == 1011, "Hängt eine Nachricht zu lange, wird getrennt")

    flood = Ws(stuck=True)
    c = Outbox(flood)
    for i in range(MAX_WAITING * 3):
        c.put("x")
        if i % 50 == 0:
            await asyncio.sleep(0)
    ok(len(c._waiting) <= MAX_WAITING, "Die Schlange wächst nicht unbegrenzt")
    await asyncio.sleep(0.3)
    ok(flood.closed == 1011, "Übergelaufen: getrennt, der Client holt sich danach den vollen Stand")

    gone = Ws()
    d = Outbox(gone)
    d.stop()
    d.put("zu spät")
    await asyncio.sleep(0.02)
    ok(gone.sent == [] and gone.closed is None, "Nach dem Trennen geht nichts mehr raus")

asyncio.run(main())
print()
if fails:
    print(f"❌ {len(fails)} Fehler")
    sys.exit(1)
print("✅ Alle Postausgang-Tests bestanden")
