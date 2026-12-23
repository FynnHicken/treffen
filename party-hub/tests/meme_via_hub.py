"""Guess the Meme über den Hub: Host am Rechner, Gast am Handy. Nur der Hub-Host hat Host-Rechte (auch wenn der Gast
zuerst da ist und nach dem Neuladen), und wenn der Spieler am Zug geht, ist der andere von selbst dran.

Läuft gegen den Compose-Stack und gegen das Komplett-Image (Dockerfile.fly, Fly und Unraid):
    podman run --rm --network=host -v "$PWD/party-hub/tests":/t:ro,z localhost/mono-ui-test \
        python /t/meme_via_hub.py http://127.0.0.1:8000 [screenshot-ordner]
"""
import asyncio, random, string, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1].rstrip("/")
SHOTS = sys.argv[2] if len(sys.argv) > 2 else None
ROOM = "MEME" + "".join(random.choices(string.digits, k=4))
FAILS = []
PHONE = {"viewport": {"width": 390, "height": 844}, "is_mobile": True, "has_touch": True}


def ok(c, m):
    print(("  OK  " if c else "  FAIL") + " " + m, flush=True)
    if not c:
        FAILS.append(m)


async def enter(browser, name, phone=False):
    c = await browser.new_context(**(PHONE if phone else {"viewport": {"width": 1280, "height": 860}}), locale="de-DE")
    page = await c.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    await page.goto(f"{BASE}/?room={ROOM}")
    await page.fill("#welcomeNicknameInput", name)
    await page.click("#btnWelcomeDirectJoin")
    await page.wait_for_timeout(1200)
    return page, errors


async def frame(page, timeout_s=25):
    for _ in range(timeout_s * 2):
        f = next((f for f in page.frames if "/meme/" in f.url), None)
        if f:
            try:
                if "verbinde" not in await f.inner_text("#roomInfo", timeout=500):
                    return f
            except Exception:
                pass
        await page.wait_for_timeout(500)
    return None


async def until(fn, seconds):
    for _ in range(int(seconds * 4)):
        if await fn():
            return True
        await asyncio.sleep(.25)
    return False


async def shot(page, name):
    if SHOTS:
        await page.screenshot(path=f"{SHOTS}/meme-{name}.png")


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch()
        host, he = await enter(b, "Lukas")
        phone, pe = await enter(b, "Mia", phone=True)

        # Der Host kommt absichtlich später ins Spiel als der Gast
        async def spaeter(route):
            await asyncio.sleep(3)
            await route.continue_()
        await host.route("**/meme/static/app.js*", spaeter)

        await host.locator('[data-game-id="meme"] .game-btn').click()
        await host.click("#stageStartBtn")
        await host.wait_for_timeout(500)
        await host.click("#launchGameBtn")
        fp = await frame(phone)
        ok(fp is not None and not await fp.locator("#startGameBtn").is_visible(), "Der Gast ist zuerst da und trotzdem nicht Host")
        fh = await frame(host)
        ok(fh is not None, "Der Host kommt nach")
        if not (fh and fp):
            await shot(host, "fehler-host"); await shot(phone, "fehler-handy")
            return await finish(b, he + pe)
        ok(await until(lambda: fh.locator("#startGameBtn").is_visible(), 5), "Der Hub-Host darf starten (Ticket gilt)")
        ok("ticket" not in fh.url.split("#")[0], "Das Ticket steht nur im Fragment")
        ok(await fp.locator(".lobby-player").count() == 2, f"Beide in der Liste: {await fp.locator('.lobby-player').all_inner_texts()}")
        await shot(host, "1-lobby")

        await fh.click("#startGameBtn")
        ok(await until(lambda: fp.locator("#gameView").is_visible(), 6), "Das Spiel startet bei beiden")
        await host.unroute("**/meme/static/app.js*")
        await host.reload()
        await host.wait_for_timeout(1500)
        fh = await frame(host)
        ok(fh is not None and await until(lambda: fh.locator("#lobbyBackBtn").is_visible(), 6), "Nach dem Neuladen ist der Host noch Host")
        ok(not await fp.locator("#lobbyBackBtn").is_visible(), "Der Gast hat dabei keine Rechte bekommen")
        ok(await fh.locator(".player-chip").count() == 2, "Kein doppelter Spieler nach dem Neuladen")
        await shot(phone, "2-spiel-handy")

        # Der Spieler am Zug geht
        dran = "Du bist dran"
        if dran in await fh.inner_text("#turnBanner"):
            geht, bleibt, page = host, fp, phone
        else:
            geht, bleibt, page = phone, fh, host
        await geht.context.close()
        ok(await until(lambda: _hat(bleibt, "ist gerade weg"), 8), "Die Anzeige sagt, dass jemand weg ist")
        await shot(page, "3-weg")
        ok(await until(lambda: _hat(bleibt, dran), 15), "Danach ist der andere von selbst dran")
        await shot(page, "4-weiter")
        await finish(b, he + pe)


async def _hat(f, text):
    return text in await f.inner_text("#turnBanner")


async def finish(b, errors):
    ok(not errors, f"Keine JS-Fehler ({errors[:2]})")
    await b.close()
    print("\n" + ("❌ %d Fehler" % len(FAILS) if FAILS else "✅ Guess the Meme über den Hub bestanden"))
    sys.exit(1 if FAILS else 0)

asyncio.run(main())
