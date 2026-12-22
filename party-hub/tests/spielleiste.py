"""Leiste über dem Spiel: im Vollbild fährt sie weg und kommt am oberen Rand wieder, und Raumcode/Spielname
stehen nur noch in ihr – direkt geöffnet zeigen die Spiele beides weiterhin selbst.

    podman run --rm --network=host -v "$PWD/party-hub/tests":/t:ro,z localhost/mono-ui-test \
        python /t/spielleiste.py http://127.0.0.1:8000 [Screenshot-Ordner]
"""
import asyncio, random, string, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1].rstrip("/")
SHOTS = sys.argv[2] if len(sys.argv) > 2 else None
FAILS, ERRORS = [], []
# Kachel, Pfad, fertig geladen, doppelte Angaben, muss weiter da sein, Pfad beim direkten Öffnen
GAMES = [
    ("skribbol_v2", "/skribbol/", "#phaseBanner", [".brand-title", "#roomBadge"], "#phaseBanner"),
    ("monopoly", "/monopoly/", "#lobby-modal-title", [".brand-badge", "#btn-copy-link", "#lobby-room-chip"], "#btn-toggle-logs"),
    ("price_guess", "/price-guess/", "nav button", ["nav img", "h1:has-text('Guess The Price')"], "nav button"),
    ("maumau", "/maumau/", "#table canvas", ["#room-btn", ".hud-title"], "#start-btn"),
]


def ok(c, m):
    print(("  OK  " if c else "  FAIL") + " " + m, flush=True)
    if not c:
        FAILS.append(m)


async def enter(b, **kw):
    room = "".join(random.choices(string.ascii_uppercase, k=6))
    page = await (await b.new_context(**kw)).new_page()
    page.on("pageerror", lambda e: ERRORS.append(str(e)))
    await page.goto(f"{BASE}/?room={room}")
    await page.fill("#welcomeNicknameInput", "Luk")
    await page.click("#btnWelcomeDirectJoin")
    await page.wait_for_timeout(1000)
    return page, room


async def start(page, tile, path, ready):
    await page.click(f'[data-game-id="{tile}"] .game-btn')
    await page.click("#stageStartBtn")
    await page.wait_for_timeout(400)
    await page.click("#launchGameBtn")
    await page.wait_for_function("p => document.getElementById('gameIframe').src.includes(p)", arg=path, timeout=15000)
    fr = page.frame_locator("#gameIframe")
    await fr.locator(ready).first.wait_for(state="visible", timeout=30000)
    await page.wait_for_timeout(1000)
    return fr


async def shown(root, sels):
    return [s for s in sels if await root.locator(s).first.is_visible()]


async def shot(page, name):
    if SHOTS:
        await page.screenshot(path=f"{SHOTS}/leiste-{name}.png")


async def game(b, tile, path, ready, double, keep):
    page, room = await enter(b, viewport={"width": 1280, "height": 800})
    fr = await start(page, tile, path, ready)
    ok(not await shown(fr, double), f"{tile}: im Hub nichts doppelt {await shown(fr, double)}")
    ok(await fr.locator(keep).first.is_visible(), f"{tile}: Bedienung noch da ({keep})")
    await shot(page, tile)
    phone, _ = await enter(b, viewport={"width": 360, "height": 740}, has_touch=True, is_mobile=True)
    await start(phone, tile, path, ready)
    fits = await phone.evaluate("""() => { const r = [...document.querySelectorAll('.game-hud > *')].map(e => e.getBoundingClientRect());
        return r.every((x, i) => x.left >= 0 && x.right <= innerWidth && (!i || x.left >= r[i - 1].right - 1)); }""")
    ok(fits and await phone.locator("#hudRoomCode").is_visible(), f"{tile}: Leiste mit Code passt auf 360 px")
    whole = await phone.evaluate("() => { const t = document.getElementById('hudGameTitle'); return t.scrollWidth <= t.clientWidth; }")
    ok(whole or tile == "price_guess", f"{tile}: Spielname nicht abgeschnitten")
    await shot(phone, tile + "-handy")
    await phone.context.close()
    await page.goto("about:blank")
    await page.goto(f"{BASE}{path}?room={room}&name=Luk")
    await page.locator(ready).first.wait_for(state="visible", timeout=30000)
    for s in double:  # manches erscheint erst, wenn die Verbindung steht
        try:
            await page.locator(s).first.wait_for(state="visible", timeout=10000)
        except Exception:
            pass
    seen = await shown(page, double)
    ok(len(seen) == len(double), f"{tile}: direkt geöffnet stehen Name/Code da {seen}")
    await page.context.close()


async def fullscreen(b):
    page, room = await enter(b, viewport={"width": 1280, "height": 800})
    await start(page, *GAMES[0][:3])
    geo = "() => { const h = document.querySelector('.game-hud').getBoundingClientRect(), " \
          "f = document.getElementById('gameIframe').getBoundingClientRect(); return [h.bottom, f.top, f.height, innerHeight]; }"

    async def bar(want, msg):
        try:
            await page.wait_for_function("w => { const b = document.querySelector('.game-hud').getBoundingClientRect().bottom; "
                                         "return w ? b > 40 : b <= 0; }", arg=want, timeout=4000)
            ok(True, msg)
        except Exception:
            ok(False, f"{msg} {await page.evaluate(geo)}")

    ok(await page.evaluate("getComputedStyle(document.documentElement).overflowY") == "hidden", "Kein Scrollbalken vom Hub")
    await page.click("#gameFullscreenBtn")
    await page.wait_for_function("document.fullscreenElement !== null")
    await page.mouse.move(640, 400)
    await bar(False, "Vollbild: Leiste verschwindet (auch nach Klick auf den Knopf)")
    _, top, height, win = await page.evaluate(geo)
    ok(top == 0 and height == win, f"Spiel füllt den ganzen Bildschirm ({top}, {height}/{win})")
    await shot(page, "vollbild")
    await page.mouse.move(640, 1)
    await bar(True, "Maus am oberen Rand: Leiste kommt")
    _, top, height2, _ = await page.evaluate(geo)
    ok(top == 0 and height2 == height, "Spielfenster behält dabei seine Größe")
    await shot(page, "vollbild-offen")
    await page.mouse.move(640, 400, steps=5)
    await bar(False, "Maus weg: Leiste verschwindet wieder")
    await page.mouse.move(80, 1)
    await bar(True, "Leiste kommt noch einmal")
    await page.click("#backToHubBtn")
    await page.mouse.move(640, 400)
    await page.wait_for_timeout(900)
    await bar(True, "Bei der Rückfrage bleibt sie stehen")
    await page.evaluate("document.exitFullscreen()")
    await page.wait_for_function("!document.documentElement.classList.contains('im-vollbild')")
    _, top, _, _ = await page.evaluate(geo)
    ok(top > 40, "Ohne Vollbild steht die Leiste wieder über dem Spiel")
    await page.evaluate("navigator.clipboard.writeText = t => { window.__kopiert = t; return Promise.resolve(); }")
    await page.click(".hud-room")
    ok((await page.evaluate("window.__kopiert") or "").endswith(f"?room={room}"), "Klick auf den Code kopiert den Einladungslink")
    await page.context.close()


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(args=["--use-gl=swiftshader", "--enable-unsafe-swiftshader"])
        await fullscreen(b)
        for r in await asyncio.gather(*(game(b, *g) for g in GAMES), return_exceptions=True):
            if r is not None:
                ok(False, f"Abbruch: {r}")
        ok(not ERRORS, f"Keine JS-Fehler {ERRORS[:3]}")
        await b.close()
    print(f"\n❌ {len(FAILS)} Fehler" if FAILS else "\n✅ Spielleiste bestanden")
    sys.exit(1 if FAILS else 0)


asyncio.run(main())
