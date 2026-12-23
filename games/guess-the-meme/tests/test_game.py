"""Guess the Meme: Regeln, Host-Rechte, Abwesende und der echte Server über WebSocket.

    python -I games/guess-the-meme/tests/test_game.py
"""
import asyncio
import base64
import hashlib
import hmac
import json
import os
import socket
import sys
import time
from pathlib import Path

os.environ["TREFFEN_TICKET_SECRET"] = "test"
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
import game  # noqa: E402
import main  # noqa: E402
import uvicorn  # noqa: E402
import websockets  # noqa: E402

FAILS = []
HOST = {"pid": "h1", "name": "Anna", "host": True}
GAST = {"pid": "h2", "name": "Ben", "host": False}


def ok(cond, msg):
    print(("  OK   " if cond else "  FAIL ") + msg)
    if not cond:
        FAILS.append(msg)


def sign(payload, room, exp=60, secret=b"test"):
    body = base64.urlsafe_b64encode(json.dumps({**payload, "room": room, "exp": time.time() + exp}).encode()).decode().rstrip("=")
    return body + "." + base64.urlsafe_b64encode(hmac.new(secret, body.encode(), hashlib.sha256).digest()).decode().rstrip("=")


def host_rechte():
    print("Host-Rechte")
    r = game.MemeRoom("A")
    ben, anna = r.join("", "k2", GAST), None
    ok(r.host_id is None, "Ein Gast, der zuerst da ist, wird nicht Host")
    ok(r.tick(0) == (False, None) and r.tick(5)[0] is False, "Das Spiel wartet kurz auf den Host")
    anna = r.join("", "k1", HOST)
    r.tick(6)
    ok(r.host_id == anna.id and r.tick(60)[0] is False, "Der Hub-Host bekommt die Rechte und behält sie")
    r.mark_disconnected(anna.id)
    r.tick(100); r.tick(104)
    ok(r.host_id == anna.id, "Neuladen (4 s weg) kostet keine Rechte")
    ok(r.join("", "k1", HOST) is anna and r.tick(105)[0] is False and len(r.players) == 2, "Wieder da, gleicher Platz")
    r.mark_disconnected(anna.id)
    r.join("Fremder", "k9")
    r.order.reverse()      # der Fremde stünde vorn
    r.tick(200)
    changed, note = r.tick(200 + game.HOST_GRACE)
    ok(changed and r.host_id == ben.id and "Ben" in note, f"Host bleibt weg: ein Mitspieler aus dem Hub übernimmt ({note})")
    r.join("", "k1", HOST)
    ok(r.host_id == anna.id, "Kommt der Hub-Host zurück, hat er seine Rechte wieder")
    solo = game.MemeRoom("B")
    p = solo.join("Solo", "k5")
    ok(solo.host_id == p.id, "Ohne Hub ist der Erste sofort Host")


def wer_ist_wer():
    print("Identität")
    r = game.MemeRoom("A")
    anna = r.join("", "k1", HOST)
    r.mark_disconnected(anna.id)
    ok(r.join("Anna", "k9") is not anna, "Mit dem Namen kommt man nicht an einen Platz aus dem Hub")
    ok(r.join("x", "k1") is anna, "Ohne gültiges Ticket zählt das Geheimnis des Browsers")
    ok("k1" not in json.dumps(r.serialize()) and "h1" not in json.dumps(r.serialize()), "Weder Geheimnis noch Hub-ID im Spielstand")
    ok(game.clean_name("<b>Eva</b>\n") == "bEva/b" and game.clean_name(None) == "Gast", "Namen werden bereinigt")


async def abwesend():
    print("Abwesende")
    r = game.MemeRoom("A")
    anna, ben, carl = r.join("", "k1", HOST), r.join("", "k2", GAST), r.join("", "k3", {"pid": "h3", "name": "Carl"})
    r.start_game(anna.id)
    ok(r.active_player_id() == anna.id, "Anna ist dran")
    card = r.current_card
    r.mark_disconnected(anna.id)
    r.tick(0)
    ok(r.tick(5) == (False, None) and r.active_player_id() == anna.id, "5 s weg: das Spiel wartet")
    changed, note = r.tick(game.AWAY_SECONDS)
    ok(changed and r.active_player_id() == ben.id and r.phase == "placing", f"Danach ist der Nächste dran ({note})")
    ok(r.current_card is card and r.round_number == 2, "Das Meme bleibt liegen")
    ok(r.place_card(ben.id, 0) is None, "Ben kann einordnen")
    r = game.MemeRoom("A")
    anna, ben = r.join("", "k1", HOST), r.join("", "k2", GAST)
    r.start_game(anna.id)
    r.mark_disconnected(anna.id); r.tick(0); r.tick(9)
    r.join("", "k1", HOST)
    r.tick(9.5); r.mark_disconnected(anna.id); r.tick(12)
    ok(r.active_player_id() == anna.id, "Wer zurückkommt, bleibt dran, die Wartezeit beginnt neu")
    r.mark_disconnected(ben.id)
    ok(r.tick(500) == (False, None) and r.phase == "placing", "Niemand da: das Spiel bleibt stehen")


async def dazwischenfunken():
    print("Dazwischenfunken")
    game.STEAL_SECONDS = 0.2
    r, seen = game.MemeRoom("A"), []

    async def melden(room):
        await asyncio.sleep(0.01)       # langsame Leitung: die Meldung braucht wirklich Zeit
        seen.append(room.phase)

    r._on_change = melden
    anna, ben = r.join("", "k1", HOST), r.join("", "k2", GAST)
    r.start_game(anna.id)
    r.place_card(anna.id, 0)
    ok(r.phase == "steal", "Ben darf dazwischenfunken")
    await asyncio.sleep(0.4)
    ok(r.phase == "reveal" and seen == ["reveal"], f"Zeit um: das Ergebnis kommt bei allen an ({seen})")
    r.next_turn(anna.id)
    r.place_card(ben.id, 0)
    r.pass_steal(anna.id)
    ok(r.phase == "reveal", "Passen alle, geht es sofort weiter")
    await asyncio.sleep(0.4)
    ok(seen == ["reveal"], "Die alte Uhr meldet sich danach nicht mehr")


async def partie():
    print("Echter Server")
    game.AWAY_SECONDS = game.HOST_GRACE = 1.5
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(main.app, host="127.0.0.1", port=port, log_level="warning"))
    task = asyncio.create_task(server.serve())
    while not server.started:
        await asyncio.sleep(0.05)
    url = f"ws://127.0.0.1:{port}/ws?room="

    class Spieler:
        async def rein(self, room, **hello):
            self.ws = await websockets.connect(url + room)
            await self.ws.send(json.dumps({"action": "join", **hello}))
            w = json.loads(await self.ws.recv())
            self.id, self.state, self.log = w["playerId"], w["state"], []
            self.task = asyncio.create_task(self.lesen())
            return self

        async def lesen(self):
            try:
                async for raw in self.ws:
                    m = json.loads(raw)
                    if m["type"] == "state":
                        self.state = m["state"]
                    else:
                        self.log.append(m)
            except websockets.ConnectionClosed:
                pass

        async def tu(self, action, **kw):
            await self.ws.send(json.dumps({"action": action, **kw}))
            await asyncio.sleep(0.15)

    raum = "EINSEHRLANGERRAUMCODE-1234"
    ben = await Spieler().rein(raum, name="x", key="b" * 32, ticket=sign(GAST, raum))
    anna = await Spieler().rein(raum, name="x", key="a" * 32, ticket=sign(HOST, raum))
    await asyncio.sleep(0.2)
    ok(ben.state["hostId"] == anna.id and [p["name"] for p in ben.state["players"]] == ["Ben", "Anna"], "Ticket gilt auch bei langem Raumcode")
    eve = await Spieler().rein(raum, name="Anna", key="e" * 32, pid=anna.id, ticket=sign(HOST, raum, secret=b"falsch"))
    ok(eve.id not in (anna.id, ben.id), "Fremde ID und gefälschtes Ticket bringen nichts")
    await eve.tu("start_game")
    ok(eve.state["phase"] == "lobby" and eve.log[-1]["type"] == "error", "Wer nicht Host ist, startet nicht")
    await eve.ws.close()
    await anna.tu("start_game")
    ok(ben.state["phase"] == "placing" and ben.state["activePlayerId"] == ben.id, "Der Host startet, Ben ist dran")
    for quatsch in ("kein json", "[1,2]", '"x"', '{"action":"place_card","slot":"abc"}', '{"action":"update_settings","settings":[1]}', '{"action":"place_card","slot":null}'):
        await ben.ws.send(quatsch)
    await asyncio.sleep(0.3)
    ok(ben.state["phase"] == "placing" and ben.ws.state.name == "OPEN", "Unsinn vom Client wirft niemanden raus")
    await ben.ws.close()
    await asyncio.sleep(3.5)
    ok(anna.state["activePlayerId"] == anna.id and any(m["type"] == "notice" for m in anna.log), f"Ben geht: Anna ist von selbst dran ({[m.get('message') for m in anna.log]})")
    stumm = await websockets.connect(url + raum)
    await stumm.send(json.dumps({"action": "start_game"}))
    try:
        await asyncio.wait_for(stumm.recv(), 3)
        ok(False, "Ohne Beitritt keine Daten")
    except websockets.ConnectionClosed as e:
        ok(e.rcvd.code == 4401, "Ohne Beitritt wird die Verbindung geschlossen")
    await anna.ws.close()
    server.should_exit = True
    await task


host_rechte()
wer_ist_wer()
asyncio.run(abwesend())
asyncio.run(dazwischenfunken())
asyncio.run(partie())
print("\n" + (f"❌ {len(FAILS)} Fehler" if FAILS else "✅ Guess the Meme: alles gut"))
sys.exit(1 if FAILS else 0)
