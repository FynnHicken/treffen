"""CS2-Inventar über den Hub: Host und Gast (Handy) sind mit Hub-Name und Avatar angemeldet, jeder hat sein eigenes
Inventar, eine Kiste lässt sich per Klick öffnen, und das Inventar bleibt im selben Browser auch in einem neuen Raum.

Läuft gegen den Compose-Stack und gegen das Komplett-Image (Dockerfile.fly, Fly und Unraid).
Die Skin-Bilder kommen von einem fremden Server, der Test braucht also Internet:
    podman run --rm --network=host -v "$PWD/party-hub/tests":/t:ro,z localhost/mono-ui-test \
        python /t/cs2_via_hub.py http://127.0.0.1:8000 [Screenshot-Ordner]
"""
import asyncio, json, random, string, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1].rstrip("/")
SHOTS = sys.argv[2] if len(sys.argv) > 2 else None
ROOMS = ["CSGO" + "".join(random.choices(string.digits, k=5)) for _ in range(2)]
PHONE = dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
KISTE = 11422  # Waffenkiste „Kilowatt“
KEY = 11423  # passender Schlüssel
FAILS, BAD, ERRORS = [], [], []


def ok(c, m):
    print(("  OK  " if c else "  FAIL") + " " + m, flush=True)
    if not c:
        FAILS.append(m)


async def enter(ctx, name, room):
    page = await ctx.new_page()
    page.on("pageerror", lambda e: ERRORS.append(f"{name}: {e}"))
    page.on("response", lambda r: BAD.append(f"{r.status} {r.url}") if r.status >= 400 and r.url.startswith(BASE) else None)
    await page.goto(f"{BASE}/?room={room}")
    await page.fill("#welcomeNicknameInput", name)
    await page.click("#btnWelcomeDirectJoin")
    await page.wait_for_timeout(1200)
    return page


async def launch(page):
    await page.locator('[data-game-id="cs2"] .game-btn').click()
    await page.click("#stageStartBtn")
    await page.wait_for_timeout(500)
    await page.click("#launchGameBtn")


async def app(page):
    """Frame mit geladenem Inventar (nach der Anmeldung unter /cs2/hub)"""
    for _ in range(60):
        fr = next((f for f in page.frames if f.url.split("#")[0].endswith("/cs2/")), None)
        if fr:
            try:
                await fr.wait_for_function("!!document.body && document.body.innerText.includes('AK-47')", timeout=1000)
                return fr
            except Exception:
                pass
        await page.wait_for_timeout(500)
    return None


async def avatar_ok(fr, name):
    try:
        await fr.wait_for_function("""n => { const i = [...document.images].find(i => i.alt === n);
            return !!i && i.src.startsWith('data:image/svg+xml') && i.complete && i.naturalWidth > 0; }""", arg=name, timeout=8000)
        return True
    except Exception:
        return False


async def items(fr):
    r = await fr.evaluate("fetch('/cs2/api/action/resync').then(r => r.json())")
    inv = json.loads(r.get("inventory") or "{}")
    return r["syncedAt"], list((inv.get("items") or {}).values())


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(args=["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"])
        hc = await b.new_context(locale="de-DE", viewport={"width": 1280, "height": 860})
        gc = await b.new_context(locale="de-DE", **PHONE)
        host, guest = await enter(hc, "Lukas", ROOMS[0]), await enter(gc, "Mia", ROOMS[0])
        await launch(host)
        fh, fg = await app(host), await app(guest)
        ok(fh is not None and fg is not None, "Beide sehen nach dem Start ihr Inventar (Gast am Handy)")
        if not (fh and fg):
            if SHOTS:
                await host.screenshot(path=f"{SHOTS}/cs2-fehler.png")
            return await finish(b)
        ok("ticket" not in (await host.evaluate("document.getElementById('gameIframe').src")).split("#")[0], "Ticket nur im Fragment")
        ok(await avatar_ok(fh, "Lukas"), "Host ist mit Name und Avatar aus dem Hub angemeldet")

        # Kiste und Schlüssel herstellen (dieselbe Schnittstelle wie „Gegenstand herstellen“), dann per Klick öffnen
        synced, _ = await items(fh)
        key = await fh.evaluate("""async ([synced, kiste, key]) => (await fetch('/cs2/api/action/sync', { method: 'POST',
            headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ syncedAt: synced, actions: [
                { type: 'add', item: { id: kiste } }, { type: 'add', item: { id: key } }] }) })).status""", [synced, KISTE, KEY])
        ok(key == 200, f"Kiste und Schlüssel hergestellt ({key})")
        await fh.evaluate("location.reload()")
        await host.wait_for_timeout(1500)
        fh = await app(host)
        await fh.get_by_text("Kilowatt").first.click()
        await fh.get_by_text("Behälter öffnen").last.click()
        await host.wait_for_timeout(1000)
        label = await fh.get_by_text("Kistenschlüssel").first.bounding_box()
        await host.mouse.click(label["x"] + 40, label["y"] - 50)  # das Bild über dem Namen
        await host.wait_for_timeout(2500)
        if SHOTS:
            await host.screenshot(path=f"{SHOTS}/cs2-kiste.png")
        await finish_open(host, fh)
        await host.wait_for_timeout(9000)
        _, mine = await items(fh)
        ok(len(mine) == 1 and mine[0]["id"] not in (KISTE, KEY), f"Kiste geöffnet, Fund liegt im Inventar: {[i['id'] for i in mine]}")
        if SHOTS:
            await host.screenshot(path=f"{SHOTS}/cs2-fund.png")
            await guest.screenshot(path=f"{SHOTS}/cs2-handy.png")
        _, theirs = await items(fg)
        ok(theirs == [], "Das Inventar des Gasts ist davon unberührt")

        again = await enter(hc, "Luk", ROOMS[1])
        await launch(again)
        fa = await app(again)
        ok(fa is not None and await avatar_ok(fa, "Luk"), "Neuer Raum: neuer Hub-Name wird übernommen")
        if fa:
            _, kept = await items(fa)
            ok([i["id"] for i in kept] == [i["id"] for i in mine], "… das Inventar ist noch da")
        await finish(b)


async def finish_open(page, fr):
    await fr.locator("button", has_text="Behälter öffnen").last.click(timeout=8000)
    await page.wait_for_timeout(2500)
    if SHOTS:
        await page.screenshot(path=f"{SHOTS}/cs2-rad.png")


async def finish(b):
    ok(not BAD, f"Keine fehlenden Dateien oder Serverfehler ({BAD[:3]})")
    ok(not ERRORS, f"Keine JS-Fehler ({ERRORS[:2]})")
    await b.close()
    print("\n" + ("❌ %d Fehler" % len(FAILS) if FAILS else "✅ CS2-Inventar über den Hub bestanden"))
    sys.exit(1 if FAILS else 0)

asyncio.run(main())
