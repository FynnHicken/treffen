"""Titelbild für die Hub-Karte (party-hub/assets/cover_monopoly2.jpg) aus dem echten 3D-Tisch erzeugen.

    TABLETOP_BOT_SPEED=5 python games/monopoly2/tests/ui/fixed_server.py        (Testserver, Port 8199)
    python games/monopoly2/tests/ui/make_cover.py http://127.0.0.1:8199 <Ordner>
"""
import asyncio, random, sys
from playwright.async_api import async_playwright
BASE, OUT = sys.argv[1], sys.argv[2]
ARGS = ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"]
T = "window.__tisch"


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(args=ARGS)
        p = await (await b.new_context(viewport={"width": 1200, "height": 896}, locale="de-DE")).new_page()
        await p.goto(f"{BASE}/?room=COVER{random.randint(100, 999)}&name=Anna")
        await p.wait_for_function(f"{T} && {T}.client.state && {T}.client.me")
        await p.evaluate(f"[1,2,3].forEach(s => {T}.client.addBot(s))")
        await p.wait_for_function(f"{T}.client.state.members.filter(m => m.seat !== null).length === 4", timeout=5000)
        await p.wait_for_timeout(600)
        await p.click("#start-btn")
        await p.wait_for_function(f"{T}.client.state.status === 'playing'")

        async def at(js):
            await p.wait_for_function(f"{T}.pieces.isResting() && {T}.money.isResting() && {T}.dice.isResting()", timeout=30000)
            return await p.evaluate(js)
        # ein paar Runden: würfeln, ziehen, kaufen, Becher weitergeben
        for _ in range(4):
            await p.wait_for_function(f"{T}.client.myTurn && {T}.client.state.play.phase === 'roll'", timeout=90000)
            q = await at(f"{T}.dice.cupScreenPos()")
            await p.mouse.move(q["x"], q["y"])
            await p.mouse.down()
            for k in range(8):
                await p.mouse.move(q["x"] + (30 if k % 2 else -30), q["y"])
            await p.mouse.up()
            await p.wait_for_function(f"{T}.client.state.play.phase === 'move'", timeout=20000)
            q = await at(f"{T}.pieces.screenPos('token0')")
            await p.mouse.click(q["x"], q["y"])
            await p.wait_for_function(f"{T}.client.state.play.phase !== 'move'", timeout=20000)
            if await p.evaluate(f"Object.values({T}.client.state.pieces).some(v => v.field === 'sale-0')"):
                q = await at(f"{T}.money.screenPos('cash-0', 100)")
                if q:
                    await p.mouse.click(q["x"], q["y"])
                    await p.wait_for_timeout(1500)
            if await p.evaluate(f"{T}.client.state.play.debt"):
                break
            q = await at(f"{T}.dice.cupScreenPos()")
            await p.mouse.click(q["x"], q["y"])
            await p.wait_for_timeout(800)
        await at("1")
        await p.add_style_tag(content="header, .top-center, .hint, .versions, .toast, .tt-presence-label, .talk, .tt-acts { display: none !important; }")
        await p.wait_for_timeout(1200)
        await p.screenshot(path=f"{OUT}/cover_monopoly2.jpg", type="jpeg", quality=86)
        await b.close()
asyncio.run(main())
