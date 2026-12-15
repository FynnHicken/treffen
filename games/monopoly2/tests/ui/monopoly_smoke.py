"""Browser-Test: kaufen, Becher weitergeben, Miete einfordern, bezahlen, Karte ansehen, handeln – nur mit Gesten am Tisch.

    MONO_DICE=1,2,1,2,2,3 python games/monopoly2/tests/ui/fixed_server.py        (Testserver, Port 8199)
    python games/monopoly2/tests/ui/monopoly_smoke.py http://127.0.0.1:8199 <Ordner für Bilder>
"""
import asyncio, os, random, string, sys
from playwright.async_api import async_playwright

BASE, OUT = sys.argv[1].rstrip("/"), sys.argv[2]
os.makedirs(OUT, exist_ok=True)
ROOM = "M" + "".join(random.choices(string.digits, k=5))
T = "window.__tisch"
ARGS = ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"]
FAILS = []


def ok(c, m):
    print(("  OK  " if c else "  FAIL") + " " + m, flush=True)
    if not c:
        FAILS.append(m)


async def until(p, cond, sec=25):
    try:
        await p.wait_for_function(cond, timeout=sec * 1000)
        return True
    except Exception:
        return False


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(args=ARGS)
        errs = []

        async def player(name, **k):
            p = await (await b.new_context(locale="de-DE", **k)).new_page()
            p.on("pageerror", lambda e: errs.append(f"{name}: {e}"))
            p.on("console", lambda m: errs.append(f"{name}: {m.text}") if m.type == "error" else None)
            await p.goto(f"{BASE}/?room={ROOM}&name={name}")
            await p.wait_for_function(f"{T} && {T}.client.state", timeout=30000)
            return p
        anna = await player("Anna", viewport={"width": 1400, "height": 850})
        ben = await player("Ben", viewport={"width": 1100, "height": 720})
        # gegenüber sitzen
        await ben.evaluate(f"{T}.client.sit(2)")
        await until(anna, f"{T}.client.state.members.some(m => m.seat === 2)")
        await anna.click("#start-btn")

        async def rest(p):
            await until(p, f"{T}.pieces.isResting() && {T}.money.isResting() && {T}.dice.isResting()", 30)

        async def shot(p, name):
            await rest(p)
            await p.wait_for_timeout(500)
            await p.screenshot(path=f"{OUT}/{name}.png")

        async def pos(p, js):
            await rest(p)
            q = await p.evaluate(js)
            assert q, js
            return q["x"], q["y"]

        async def tap(p, js):
            await p.mouse.click(*await pos(p, js))

        async def drag(p, js, field):
            x, y = await pos(p, js)
            q = await p.evaluate(f"{T}.pieces.fieldScreenPos('{field}')")
            await p.mouse.move(x, y)
            await p.mouse.down()
            for k in range(1, 9):
                await p.mouse.move(x + (q["x"] - x) * k / 8, y + (q["y"] - y) * k / 8)
                await p.wait_for_timeout(40)
            await p.mouse.up()
        piece = lambda i: f"{T}.pieces.screenPos('{i}')"
        note = lambda f, v: f"{T}.money.screenPos('{f}', {v})"
        field = lambda f: f"{T}.pieces.fieldScreenPos('{f}')"
        cup = f"{T}.dice.cupScreenPos()"
        st = lambda js: f"{T}.client.state.{js}"

        async def turn(p, seat):
            """Becher schütteln, Figur antippen"""
            x, y = await pos(p, cup)
            await p.mouse.move(x, y)
            await p.mouse.down()
            for k in range(8):
                await p.mouse.move(x + (30 if k % 2 else -30), y)
            await p.mouse.up()
            await until(p, st("play.phase === 'move'"))
            await tap(p, piece(f"token{seat}"))
            return await until(p, st("play.phase === 'act'"))

        await until(anna, st("status === 'playing'"))
        await shot(anna, "01_start")
        ok(await turn(anna, 0), "Anna würfelt mit dem Becher und zieht ihre Figur")
        ok(await until(anna, st("pieces.deed3.field === 'sale-0'")), "Urkunde der Turmstraße liegt bereit")
        await shot(anna, "02_kaufen")
        await tap(anna, note("cash-0", 100))
        ok(await until(anna, st("pieces.deed3.field === 'hand-0'")), "Geld antippen = kaufen")
        ok(await anna.evaluate(f"Object.entries({T}.client.state.play.money['cash-0']).reduce((a, [v, n]) => a + v * n, 0)") == 1440, "passender Betrag, Rest gewechselt")
        await tap(anna, cup)
        ok(await until(ben, st("play.turn === 2")), "Becher antippen = weitergeben")
        ok(await turn(ben, 2), "Ben landet auf der Turmstraße")
        ok(await ben.evaluate(st("play.debt")) is None, "… und muss erst mal nichts zahlen")
        await drag(anna, piece("deed3"), "place-2")
        ok(await until(ben, st("play.debt && ") + st("play.debt.left === 4")), "Anna hält Ben die Urkunde hin: Miete!")
        await shot(ben, "03_miete_ben")
        await tap(ben, note("cash-2", 5))
        ok(await until(anna, "!" + st("play.debt")), "Ben tippt sein Geld an: bezahlt")
        x, y = await pos(ben, cup)
        q = await ben.evaluate(field("place-0"))
        await ben.mouse.move(x, y)
        await ben.mouse.down()
        for k in range(1, 7):
            await ben.mouse.move(x + (q["x"] - x) * k / 6, y + (q["y"] - y) * k / 6)
            await ben.wait_for_timeout(50)
        await ben.mouse.up()
        ok(await until(anna, st("play.turn === 0")), "Becher hinüberziehen = weitergeben")
        ok(await turn(anna, 0), "Anna zieht auf die Elisenstraße")
        await tap(anna, note("cash-0", 100))
        await until(anna, st("pieces.deed8.field === 'hand-0'"))

        await tap(anna, piece("deed3"))
        ok(await until(anna, f"{T}.pieces.selectedId() === 'deed3'"), "Karte antippen hebt sie zum Lesen hoch")
        await shot(anna, "04_karte_lesen")
        await anna.mouse.click(*(await pos(anna, field("place-2"))))
        ok(await until(ben, st("play.trade && ") + st("pieces.deed3.field === 'mat-0-me'")), "… Tipp auf Bens Platz beginnt den Handel")
        await drag(ben, note("cash-2", 100), "bid-0-you")
        ok(await until(anna, st("play.money['bid-0-you']['100'] === 1")), "Ben legt einen 100er dazu")
        await tap(ben, note("cash-2", 20))
        ok(await until(anna, st("play.money['bid-0-you']['20'] === 1")), "… und tippt einen 20er dazu")
        await tap(ben, field("shake"))
        ok(await until(anna, st("play.trade.ok.length === 1")), "Ben schlägt ein")
        await shot(anna, "05_handel_anna")
        await shot(ben, "05_handel_ben")
        await tap(anna, field("shake"))
        ok(await until(ben, st("pieces.deed3.field === 'hand-2'")), "Anna auch: getauscht")
        await shot(anna, "06_nach_handel")
        await shot(ben, "06_nach_handel_ben")
        await tap(ben, piece("deed3"))
        await ben.wait_for_timeout(900)
        ok(await ben.evaluate(f"{T}.pieces.modeOf('deed3') === 'selected' && !{T}.pieces.selectedId()"), "Nicht dran: Karte nur ansehen")
        ok(not errs, f"keine Fehler im Browser {errs[:3]}")
        await b.close()
    print("\n" + ("❌ " + ", ".join(FAILS) if FAILS else "✅ alles gut"))
    sys.exit(bool(FAILS))

asyncio.run(main())
