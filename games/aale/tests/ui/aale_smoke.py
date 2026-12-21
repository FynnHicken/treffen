"""Browser-Test Aale und Rolltreppen: Brett lädt ohne Fehler, Partie mit Computern läuft, Figuren schwimmen.

    podman run --rm --network=host -v "$PWD/games/aale":/work:z -w /work localhost/mono-ui-test \
        python tests/ui/aale_smoke.py http://127.0.0.1:8101 /work/tests/ui/shots
"""
import asyncio, os, random, sys
from playwright.async_api import async_playwright

BASE, OUT = sys.argv[1].rstrip("/"), sys.argv[2]
os.makedirs(OUT, exist_ok=True)
ARGS = ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"]
FAILS = []


def ok(c, m):
    print(("  OK  " if c else "  FAIL") + " " + m)
    if not c:
        FAILS.append(m)


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(args=ARGS)
        p = await (await b.new_context(viewport={"width": 1280, "height": 900}, locale="de-DE")).new_page()
        errs = []
        p.on("pageerror", lambda e: errs.append(str(e)))
        p.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        await p.goto(f"{BASE}/?room=AALE{random.randint(100, 999)}&name=Anna")
        await p.wait_for_function("window.__tisch && __tisch.client.state", timeout=20000)
        ok(await p.evaluate("document.title") == "Aale und Rolltreppen", "Titel")
        for s in (1, 2, 3):
            await p.evaluate(f"__tisch.client.addBot({s})")
            await p.wait_for_timeout(300)
        await p.wait_for_timeout(1500)
        await p.screenshot(path=f"{OUT}/aale_lobby.png")
        await p.click("#start-btn")
        ok(await p.wait_for_function("__tisch.client.state.status === 'playing'", timeout=10000) is not None, "Partie läuft")
        for _ in range(60):
            st = await p.evaluate("({roll: __tisch.client.canRoll, mv: __tisch.client.myTurn && __tisch.client.state.play.phase === 'move' ? __tisch.client.state.play.moves[0] : null})")
            if st["roll"]:
                await p.evaluate("__tisch.dice.throwDice(0.6)")
            elif st["mv"]:
                await p.evaluate(f"__tisch.client.grab('{st['mv']['piece']}'); __tisch.client.drop('{st['mv']['piece']}', '{st['mv']['to']}')")
            await p.wait_for_timeout(700)
        scores = await p.evaluate("__tisch.client.state.play.scores")
        ok(max(scores) > 0, f"Figuren sind unterwegs ({scores})")
        await p.screenshot(path=f"{OUT}/aale_spiel.png")
        ok(not errs, f"keine Fehler in der Konsole {errs[:3]}")
        await b.close()
    if FAILS:
        sys.exit(1)
    print("✅ Browser-Test bestanden")

asyncio.run(main())
