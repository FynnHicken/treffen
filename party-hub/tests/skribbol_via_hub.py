"""Skribbol (eigene Draw-Engine) über den Hub: Host am Rechner, Gast am Handy. Beide landen im selben
Raum, der Host startet, einer malt und der Strich kommt beim anderen an. Danach läuft die Wortwahl ab: Beide müssen
sofort sehen, dass es weitergeht.

Läuft gegen den Compose-Stack und gegen das Komplett-Image (Dockerfile.fly, Fly und Unraid):
    podman run --rm --network=host -v "$PWD/party-hub/tests":/t:ro,z localhost/mono-ui-test \
        python /t/skribbol_via_hub.py http://127.0.0.1:8000 [screenshot-ordner]
"""
import asyncio, random, string, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1].rstrip("/")
SHOTS = sys.argv[2] if len(sys.argv) > 2 else None
ROOM = "SKOL" + "".join(random.choices(string.digits, k=4))
FAILS = []
PHONE = {"viewport": {"width": 390, "height": 844}, "is_mobile": True, "has_touch": True}
INK = """() => { const c = document.getElementById('drawCanvas');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i+3] > 0 && d[i] + d[i+1] + d[i+2] < 600) n++;
  return n; }"""


def ok(c, m):
    print(("  OK  " if c else "  FAIL") + " " + m)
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


async def frame(page, timeout_s=20):
    for _ in range(timeout_s * 2):
        fr = next((f for f in page.frames if "/skribbol/" in f.url), None)
        if fr:
            try:
                await fr.wait_for_selector("#lobbyView:not(.hidden)", timeout=500)
                return fr
            except Exception:
                pass
        await page.wait_for_timeout(500)
    return None


async def shot(page, name):
    if SHOTS:
        await page.screenshot(path=f"{SHOTS}/skribbol-{name}.png")


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch()
        host, he = await enter(b, "Lukas")
        phone, pe = await enter(b, "Mia", phone=True)

        await host.locator('[data-game-id="skribbol_v2"] .game-btn').click()
        await host.click("#stageStartBtn")
        await host.wait_for_timeout(500)
        await host.click("#launchGameBtn")

        fh, fp = await frame(host), await frame(phone)
        ok(fh is not None and fp is not None, "Beide landen in der Skribbol-Lobby (Handy eingeschlossen)")
        if not (fh and fp):
            await shot(host, "fehler-host"); await shot(phone, "fehler-handy")
            return await finish(b, he + pe)
        try:
            for fr in (fh, fp):
                await fr.wait_for_function("document.getElementById('playerCount').textContent === '2'", timeout=8000)
            ok(True, "Derselbe Raum mit zwei Spielern (WebSocket läuft)")
        except Exception:
            ok(False, "Derselbe Raum mit zwei Spielern (WebSocket läuft)")
        ok(await fh.locator("#startGameBtn").is_visible() and not await fp.locator("#startGameBtn").is_visible(),
           "Nur der Hub-Host darf starten (Ticket gilt)")
        await shot(host, "1-lobby")

        await fh.click("#startGameBtn")
        drawer = None
        for _ in range(20):
            for me, other in (((fh, host), (fp, phone)), ((fp, phone), (fh, host))):
                if await me[0].locator("#wordChoices button").count():
                    drawer, guesser = me, other
            if drawer:
                break
            await host.wait_for_timeout(500)
        ok(drawer is not None, "Spiel startet, einer wählt ein Wort")
        if drawer:
            await drawer[0].locator("#wordChoices button").first.click()
            await drawer[1].wait_for_timeout(1000)
            canvas = drawer[0].locator("#drawCanvas")
            await canvas.scroll_into_view_if_needed()
            box = await canvas.bounding_box()
            before = await guesser[0].evaluate(INK)
            m = drawer[1].mouse
            await m.move(box["x"] + box["width"] * .3, box["y"] + box["height"] * .3)
            await m.down()
            await m.move(box["x"] + box["width"] * .7, box["y"] + box["height"] * .6, steps=12)
            await m.up()
            await drawer[1].wait_for_timeout(1000)
            after = await guesser[0].evaluate(INK)
            ok(after > before, f"Der Strich kommt beim anderen an ({before} → {after} Pixel)")
            await shot(drawer[1], "2-maler"); await shot(guesser[1], "3-rater")

            # Wort raten → Zugende → nächste Wortwahl. Ab hier drückt niemand mehr etwas, nur die Uhr läuft (6 s, dann 15 s)
            word = (await drawer[0].inner_text("#wordHintBar")).strip()
            await guesser[0].fill("#chatInput", word)
            await guesser[0].click("#chatSendBtn")
            await seen(guesser[0], "#turnEndOverlay", 5, "Erraten: das Zugende erscheint")
            await seen(guesser[0], "#wordChoices button", 10, "Nach 6 s wählt der Nächste sein Wort")
            for fr, who in ((fh, "Host"), (fp, "Gast")):
                try:
                    await fr.wait_for_selector("#chooseOverlay", state="hidden", timeout=20000)
                    ok(True, f"Wortwahl abgelaufen: beim {who} geht es sofort weiter")
                except Exception:
                    ok(False, f"Wortwahl abgelaufen: beim {who} geht es sofort weiter")
        await finish(b, he + pe)


async def seen(fr, selector, seconds, msg):
    try:
        await fr.wait_for_selector(selector, timeout=seconds * 1000)
        ok(True, msg)
    except Exception:
        ok(False, msg)


async def finish(b, errors):
    ok(not errors, f"Keine JS-Fehler ({errors[:2]})")
    await b.close()
    print("\n" + ("❌ %d Fehler" % len(FAILS) if FAILS else "✅ Skribbol über den Hub bestanden"))
    sys.exit(1 if FAILS else 0)

asyncio.run(main())
