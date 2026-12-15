"""„Monopoly am Tisch“ über den Hub starten: Host und Gast sitzen am selben Tisch, Host per Ticket, Avatare aus dem Hub,
alle Bilder und Modelle laden, das Spiel startet mit Geldscheinen und der Host würfelt mit dem Becher.

Läuft gegen den Compose-Stack und gegen das Komplett-Image (Dockerfile.fly, Fly und Unraid):
    podman run --rm --network=host -v "$PWD/party-hub/tests":/t:ro,z localhost/mono-ui-test \
        python /t/monopoly2_via_hub.py http://127.0.0.1:8000 [Screenshot-Ordner]
"""
import asyncio, random, string, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1].rstrip("/")
SHOTS = sys.argv[2] if len(sys.argv) > 2 else None
ROOM = "MONO" + "".join(random.choices(string.digits, k=4))
ARGS = ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"]
T = "window.__tisch"
FAILS, BAD, MATERIAL = [], [], []


def ok(c, m):
    print(("  OK  " if c else "  FAIL") + " " + m)
    if not c:
        FAILS.append(m)


def seen(r):
    if "/monopoly2/" in r.url:
        if r.status >= 400:
            BAD.append(f"{r.status} {r.url}")
        elif "/monopoly2/material/" in r.url:
            MATERIAL.append(r.url)


async def enter(browser, name):
    c = await browser.new_context(locale="de-DE", viewport={"width": 1280, "height": 860})
    page = await c.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("response", seen)
    await page.goto(f"{BASE}/?room={ROOM}")
    await page.fill("#welcomeNicknameInput", name)
    await page.click("#btnWelcomeDirectJoin")
    await page.wait_for_timeout(1200)
    return page, errors


async def tisch(page):
    for _ in range(60):
        fr = next((f for f in page.frames if "/monopoly2/" in f.url), None)
        if fr:
            try:
                await fr.wait_for_function(f"{T} && {T}.client.state && {T}.client.me", timeout=1000)
                return fr
            except Exception:
                pass
        await page.wait_for_timeout(500)
    return None


async def until(fr, cond, sec=20):
    try:
        await fr.wait_for_function(cond, timeout=sec * 1000)
        return True
    except Exception:
        return False


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(args=ARGS)
        host, he = await enter(b, "Lukas")
        guest, ge = await enter(b, "Fynn")
        await host.locator('[data-game-id="monopoly2"] .game-btn').click()
        ok(await host.evaluate("fetch('assets/cover_monopoly2.jpg').then(r => r.ok && r.headers.get('content-type') === 'image/jpeg')"), "Titelbild ist da")
        await host.click("#stageStartBtn")
        await host.wait_for_timeout(500)
        await host.click("#launchGameBtn")
        ft, fg = await tisch(host), await tisch(guest)
        ok(ft is not None and fg is not None, "Beide sitzen nach dem Start am Tisch (iframe /monopoly2/)")
        if ft and fg:
            src = await host.evaluate("document.getElementById('gameIframe').src")
            ok("ticket" not in src.split("#")[0], "Ticket nur im Fragment")
            ok(await until(ft, f"{T}.client.isHost") and not await fg.evaluate(f"{T}.client.isHost"), "Nur der Hub-Host ist am Tisch Host")
            v = await ft.evaluate(f"{T}.client.versions")
            ok(v.get("client") == v.get("server"), f"Engine-Versionen Client = Server: {v}")
            ok(await until(ft, f"{T}.labels.avatarShown().filter(Boolean).length === 2"), "Avatare auf beiden Platzschildern")
            await ft.click("#start-btn")
            ok(await until(fg, f"{T}.client.state.status === 'playing'"), "Spiel startet")
            seat = await fg.evaluate(f"{T}.client.me.seat")
            ok(await until(fg, f"Object.entries({T}.client.state.play.money['cash-{seat}']).reduce((a, [v, n]) => a + v * n, 0) === 1500"), "Gast hat 1500 in Scheinen")
            first = ft if await ft.evaluate(f"{T}.client.myTurn") else fg
            page = host if first is ft else guest
            await until(first, f"{T}.pieces.isResting() && {T}.money.isResting() && {T}.dice.isResting()", 40)
            q = await first.evaluate(f"{T}.dice.cupScreenPos()")
            box = await page.locator("#gameIframe").bounding_box()
            x, y = box["x"] + q["x"], box["y"] + q["y"]
            await page.mouse.move(x, y)
            await page.mouse.down()
            for k in range(8):
                await page.mouse.move(x + (30 if k % 2 else -30), y)
            await page.mouse.up()
            ok(await until(ft, f"{T}.client.state.play.phase === 'move'") and await until(fg, f"{T}.client.state.play.phase === 'move'"), "Becher schütteln würfelt, beide sehen es")
            ok(len(MATERIAL) > 5 and not BAD, f"Bilder und Modelle laden ({len(MATERIAL)} geladen, Fehler: {BAD[:3]})")
            if SHOTS:
                await host.wait_for_timeout(2500)
                await host.screenshot(path=f"{SHOTS}/monopoly2-hub.png")
        ok(not he and not ge, f"Keine JS-Fehler ({(he + ge)[:2]})")
        await b.close()
    print("\n" + ("❌ %d Fehler" % len(FAILS) if FAILS else "✅ Monopoly am Tisch über den Hub bestanden"))
    sys.exit(1 if FAILS else 0)

asyncio.run(main())
