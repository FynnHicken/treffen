"""Spiel starten, als Gast verlassen, wieder einsteigen, beenden, dasselbe Spiel noch einmal starten.

    podman run --rm --network=host -v "$PWD/party-hub/tests":/t:ro,z localhost/mono-ui-test \
        python /t/start_ablauf.py http://127.0.0.1:8000 [Screenshot-Ordner]
"""
import asyncio, random, string, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1].rstrip("/")
SHOTS = sys.argv[2] if len(sys.argv) > 2 else None
ROOM = "".join(random.choices(string.ascii_uppercase, k=6))
FAILS, ERRORS = [], []


def ok(c, m):
    print(("  OK  " if c else "  FAIL") + " " + m, flush=True)
    if not c:
        FAILS.append(m)


async def enter(b, name):
    page = await (await b.new_context(viewport={"width": 1280, "height": 800})).new_page()
    page.on("pageerror", lambda e: ERRORS.append(f"{name}: {e}"))
    await page.goto(f"{BASE}/?room={ROOM}")
    await page.fill("#welcomeNicknameInput", name)
    await page.click("#btnWelcomeDirectJoin")
    await page.wait_for_timeout(1200)
    return page


async def playing(page, want=True):
    """Spielansicht offen (oder zu) und das Spiel im Rahmen geladen"""
    js = "w => { const o = document.getElementById('activeGameOverlay').classList.contains('active'); " \
         "return o === w && (!w || document.getElementById('gameIframe').src.includes('/skribbol/')); }"
    try:
        await page.wait_for_function(js, arg=want, timeout=8000)
        return True
    except Exception:
        return False


async def start(host):
    await host.click('[data-game-id="skribbol_v2"] .game-btn')
    await host.click("#stageStartBtn")
    await host.wait_for_timeout(400)
    await host.click("#launchGameBtn")


async def leave(page):
    await page.click("#backToHubBtn")
    await page.click("#backToHubBtn")


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch()
        host, guest = await enter(b, "Luk"), await enter(b, "Gast")
        titles = await host.locator(".game-title").all_inner_texts()
        ok(not any(t.lower().startswith(("uno", "codenames", "skribbl")) for t in titles), f"Spiele im Hub: {titles}")
        if SHOTS:
            await host.screenshot(path=f"{SHOTS}/hub-spiele.png", full_page=True)
        await start(host)
        ok(await playing(host) and await playing(guest), "Start: beide im Spiel")
        await leave(guest)
        await guest.wait_for_timeout(4000)
        ok(await playing(guest, False), "Gast geht raus und wird nicht zurückgezogen")
        await guest.click('[data-act="rejoin"]')
        ok(await playing(guest), "Gast steigt wieder ein")
        await leave(host)
        ok(await playing(host, False) and await playing(guest, False), "Host beendet: beide in der Lobby")
        await host.wait_for_timeout(500)
        await start(host)
        ok(await playing(host) and await playing(guest), "Dasselbe Spiel startet ein zweites Mal für beide")
        ok(not ERRORS, f"Keine JS-Fehler {ERRORS}")
        await b.close()
    print(f"\n❌ {len(FAILS)} Fehler" if FAILS else "\n✅ Startablauf bestanden")
    sys.exit(1 if FAILS else 0)


asyncio.run(main())
