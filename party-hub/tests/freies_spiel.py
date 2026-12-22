"""Freies Spiel und Ton-Knopf am Tisch (Engine 2.14), von Hand gespielt: schlagen (Mensch → Häuschen, Schach → Ablage),
Becher zum Mitspieler ziehen oder ihm wegnehmen, Ton aus/an im Hub.

    podman run --rm --network=host -v "$PWD/party-hub/tests":/t:ro,z localhost/mono-ui-test \
        python /t/freies_spiel.py http://127.0.0.1:8000 [Screenshot-Ordner]
"""
import asyncio, random, string, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1].rstrip("/")
SHOTS = sys.argv[2] if len(sys.argv) > 2 else None
FAILS, ERRORS = [], []
T = "window.__tisch"
SMALL = {"width": 720, "height": 480}      # ohne Grafikkarte zählt jeder Bildpunkt
# Jeden gestarteten Ton mitzählen
COUNT = """window.__toene = 0;
for (const C of [OscillatorNode, AudioBufferSourceNode]) {
    const start = C.prototype.start;
    C.prototype.start = function (...a) { window.__toene++; return start.apply(this, a); };
}"""


def ok(c, m):
    print(("  OK  " if c else "  FAIL") + " " + m, flush=True)
    if not c:
        FAILS.append(m)


async def until(page, cond, sec=15):
    try:
        await page.wait_for_function(cond, timeout=sec * 1000)
        return True
    except Exception:
        return False


async def shot(page, name):
    if SHOTS:
        await page.screenshot(path=f"{SHOTS}/frei-{name}.png")


async def table(b, game):
    """Anna (Host) und Ben am selben Tisch, freies Spiel läuft."""
    room = "".join(random.choices(string.ascii_uppercase, k=6))
    pages = []
    for name in ("Anna", "Ben"):
        ctx = await b.new_context(viewport=SMALL, locale="de-DE")
        await ctx.add_init_script(COUNT)
        p = await ctx.new_page()
        p.on("pageerror", lambda e: ERRORS.append(str(e)))
        await p.goto(f"{BASE}/{game}/?room={room}&name={name}")
        await p.wait_for_function(f"{T} && {T}.client.state && {T}.client.me", timeout=30000)
        pages.append(p)
    anna, ben = pages
    await anna.evaluate(f"{T}.client.setSettings({{free: true}})")
    ok(await until(anna, f"{T}.client.state.settings.free === true"), f"{game}: Hausregel „Freies Spiel“ an")
    await anna.click("#start-btn")
    for p in pages:
        ok(await until(p, f"{T}.client.state.status === 'playing' && {T}.client.state.play.free"), f"{game}: läuft frei")
    await anna.wait_for_timeout(1200)                       # Becher und Figuren kommen zur Ruhe
    return anna, ben


async def pull(page, src, dst):
    await page.mouse.move(src["x"], src["y"])
    await page.mouse.down()
    for i in range(1, 7):
        await page.mouse.move(src["x"] + (dst["x"] - src["x"]) * i / 6, src["y"] + (dst["y"] - src["y"]) * i / 6)
        await page.wait_for_timeout(25)
    await page.wait_for_timeout(150)


async def move(page, piece, field):
    await pull(page, await page.evaluate(f"{T}.pieces.screenPos('{piece}')"),
               await page.evaluate(f"{T}.pieces.fieldScreenPos('{field}')"))
    await page.mouse.up()


def on(piece, field):
    return f"{T}.client.state.pieces['{piece}'].field === '{field}'"


async def screen(page, vec):
    return await page.evaluate(f"""() => {{ const t = {T}.table, p = ({vec}).clone().project(t.camera),
        r = t.renderer.domElement.getBoundingClientRect();
        return {{ x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height }}; }}""")


async def cup_at(page):
    return await screen(page, f"{T}.dice.cup.position.clone().setY({T}.dice.cup.position.y + 0.4)")


async def mensch(b):
    anna, ben = await table(b, "mensch")
    seat = await ben.evaluate(f"{T}.client.me.seat")
    mine, his = await anna.evaluate(f"""[0, {seat}].map(s => Object.entries({T}.client.state.layout.pieces).find(([, p]) => p.seat === s)[0])""")
    home = await ben.evaluate(f"{T}.client.state.pieces['{his}'].field")
    # Volles Häuschen: Dort lässt sich niemand schlagen – Annas Figur geht sichtbar zurück an ihren Platz
    await move(anna, mine, home)
    back = f"(() => {{ const p = {T}.pieces, v = p.vis.get('{mine}'), f = p.fieldPos({T}.client.state.pieces['{mine}'].field);" \
           " return v.mode === 'rest' && !v.pendingField && Math.hypot(v.pos.x - f.x, v.pos.z - f.z) < 0.05; })()"
    await anna.wait_for_timeout(400)
    ok(await until(anna, back) and not await anna.evaluate(on(mine, home)), "Nicht schlagbar: Figur kehrt zurück")
    await move(ben, his, "t7")
    ok(await until(anna, on(his, "t7")), "Ben stellt eine Figur auf die Bahn")
    await anna.wait_for_timeout(900)
    # Mitschreiben, was Bens Figur in dem Moment tut, in dem sie geschlagen wird
    for p in (anna, ben):
        await p.evaluate(f"""() => {{ const p = {T}.pieces, f = p.onMoved; window.__zug = null;
            p.onMoved = function (id, to, by, path, reason, ...r) {{ f.call(this, id, to, by, path, reason, ...r);
                if (reason === 'captured') window.__zug = [this.vis.get('{mine}').mode, !!this.vis.get(id).waiting]; }}; }}""")
    await move(anna, mine, "t7")
    ok(await until(ben, on(mine, "t7")) and await until(ben, on(his, home)), "Anna zieht darauf: Bens Figur muss zurück ins Häuschen")
    ok(await until(ben, f"!{T}.pieces.isTravelling()"), "… und beide Figuren kommen zur Ruhe")
    seen = [await p.evaluate("window.__zug") for p in (anna, ben)]
    ok(["hop", True] in seen and ["hop", False] not in seen, f"Geschlagene Figur wartet, bis Annas angekommen ist {seen}")

    # Ins Zielhaus: eigener Dreiklang (C5 E5 G5) statt Holz-Klack
    await ben.evaluate("""() => { const f = AudioParam.prototype.setValueAtTime; window.__hz = [];
        AudioParam.prototype.setValueAtTime = function (v, t) { window.__hz.push(v); return f.call(this, v, t); }; }""")
    await ben.mouse.click(700, 240)                         # Browser geben Ton erst nach einer Berührung frei
    goal = await ben.evaluate(f"Object.entries({T}.client.state.layout.fields).find(([, f]) => f.kind === 'goal' && f.color === 'yellow')[0]")
    await move(anna, mine, goal)
    ok(await until(ben, on(mine, goal)) and await until(ben, f"!{T}.pieces.isTravelling()")
       and await ben.evaluate("window.__hz.includes(659.25)"), "Annas Figur steht im Zielhaus, mit eigenem Klang")

    # Becher zu Ben ziehen
    await pull(anna, await cup_at(anna), await screen(anna, f"{T}.dice.cupPosition({seat})"))
    ok(await anna.evaluate(f"{T}.dice.passRing.visible"), "Beim Ziehen leuchtet Bens Platz auf")
    await shot(anna, "becher")
    await anna.mouse.up()
    for p, who in ((anna, "Anna"), (ben, "Ben")):
        ok(await until(p, f"{T}.client.state.play.cup_seat === {seat} && {T}.dice.cupSeat === {seat} && !{T}.dice.travel"),
           f"Becher steht bei Ben (Bild von {who})")
    ok(not await anna.evaluate(f"{T}.client.state.last_roll"), "Weitergeben würfelt nicht")

    # Anna nimmt ihn Ben wieder weg und schüttelt; währenddessen zieht Ben – der Becher bleibt bei Anna
    for p in (anna, ben):
        await p.evaluate(f"""() => {{ const d = {T}.dice, f = d.moveCupTo; window.__wege = [];
            d.moveCupTo = function (s) {{ if (s !== this.cupSeat) window.__wege.push(s); f.call(this, s); }}; }}""")
    at = await cup_at(anna)
    await anna.mouse.move(at["x"], at["y"])
    await anna.mouse.down()
    for i in range(6):
        await anna.mouse.move(at["x"] + (12 if i % 2 else -12), at["y"])
        await anna.wait_for_timeout(120)
        if i == 2:
            await ben.evaluate(f"{T}.client.grab('{his}'), {T}.client.drop('{his}', 't9')")
    ok(await until(anna, on(his, "t9")), "Ben zieht, während Anna schüttelt")
    await anna.mouse.up()
    for p, who in ((anna, "Anna"), (ben, "Ben")):
        ok(await until(p, f"{T}.client.state.play.cup_seat === 0 && !!{T}.client.state.last_roll && !{T}.dice.isRolling()", 25)
           and await p.evaluate("window.__wege") == [0], f"Weggenommener Becher geht genau einmal zu Anna (Bild von {who}) {await p.evaluate('window.__wege')}")
    await anna.evaluate(f"{T}.client.act({{type: 'pass_cup', seat: {seat}}})")
    ok(await until(ben, f"{T}.dice.cupSeat === {seat} && !{T}.dice.travel"), "… und wieder zu Ben")
    await anna.context.close()

    # Ben würfelt von Hand – mit Ton, dann ohne
    seed = f"({T}.client.state.last_roll?.throw.seed ?? 0)"

    async def roll():
        before = await ben.evaluate(f"[{seed}, window.__toene]")
        at = await cup_at(ben)
        await ben.mouse.move(at["x"], at["y"])
        await ben.mouse.down()
        for i in range(5):
            await ben.mouse.move(at["x"] + (12 if i % 2 else -12), at["y"])
            await ben.wait_for_timeout(40)
        await ben.mouse.up()
        ok(await until(ben, f"{seed} !== {before[0]}"), "Ben würfelt mit dem Becher")
        await until(ben, f"!{T}.dice.isRolling()", 20)
        return await ben.evaluate("window.__toene") - before[1]
    ok(await roll() > 0, "Mit Ton: Würfel sind zu hören")
    await ben.click(".talk-btn[data-open='sound']")
    ok(await roll() == 0, "Ton aus: kein einziger Ton")
    await ben.click(".talk-btn[data-open='sound']")
    ok(await roll() > 0, "Ton wieder an")
    await ben.context.close()


async def schach(b):
    anna, ben = await table(b, "schach")
    await move(anna, "w-Q-d1", "d7")
    for p, who in ((anna, "Anna"), (ben, "Ben")):
        ok(await until(p, on("w-Q-d1", "d7")) and await until(p, on("b-P-d7", "x-b-0")),
           f"Schach: geschlagener Bauer liegt in der Ablage (Bild von {who})")
    ok(await until(ben, f"!{T}.pieces.isTravelling()"), "Schach: Figuren stehen")
    await anna.wait_for_timeout(300)
    await shot(anna, "schach")
    for p in (anna, ben):
        await p.context.close()


async def full_table(b):
    """Voller Tisch: Die Plätze liegen eng – Schütteln darf den Becher nicht an den Nachbarn geben."""
    page = await (await b.new_context(viewport=SMALL)).new_page()
    page.on("pageerror", lambda e: ERRORS.append(str(e)))
    room = "".join(random.choices(string.ascii_uppercase, k=6))
    await page.goto(f"{BASE}/aale/?room={room}&name=Luk")
    await page.wait_for_function(f"{T} && {T}.client.state && {T}.client.me && {T}.dice", timeout=30000)
    for s in range(1, 6):
        await page.evaluate(f"{T}.client.addBot({s})")
    ok(await until(page, f"{T}.client.state.members.length === 6"), "Aale: sechs am Tisch")
    swing, reach = await page.evaluate(f"""() => {{
        const d = {T}.dice, home = d.cupPosition(0), at = (x, z) => d.findPassTarget(home.clone().add({{ x, y: 0, z }}), home);
        let swing = 9;                                    // kleinster Ausschlag, bei dem ein Nachbar anspringt
        for (let r = 0; r < 9; r += 0.1) for (let w = 0; w < 6.3; w += 0.1)
            if (at(Math.cos(w) * r, Math.sin(w) * r) !== null) swing = Math.min(swing, r);
        return [swing, [1, 2, 3, 4, 5].every(s => d.findPassTarget(d.cupPosition(s), home) === s)]; }}""")
    ok(swing > 1.5, f"Aale zu sechst: Schütteln gibt den Becher nicht weiter (erst ab {swing:.1f} Einheiten)")
    ok(reach, "… und jeder Platz ist zum Weitergeben erreichbar")
    await page.context.close()


async def sound_in_hub(b):
    ctx = await b.new_context(viewport={"width": 1000, "height": 640})
    page = await ctx.new_page()
    page.on("pageerror", lambda e: ERRORS.append(str(e)))
    room = "".join(random.choices(string.ascii_uppercase, k=6))
    await page.goto(f"{BASE}/?room={room}")
    await page.fill("#welcomeNicknameInput", "Luk")
    await page.click("#btnWelcomeDirectJoin")
    await page.click('[data-game-id="maumau"] .game-btn')
    await page.click("#stageStartBtn")
    await page.wait_for_timeout(400)
    await page.click("#launchGameBtn")
    btn = page.frame_locator("#gameIframe").locator(".talk-btn[data-open='sound']")
    await btn.wait_for(state="visible", timeout=30000)
    ok(await btn.inner_text() == "🔊" and await btn.get_attribute("title") == "Ton ausschalten", "Hub: Ton-Knopf ist im Spiel zu sehen")
    await btn.click()
    ok(await btn.inner_text() == "🔇" and await btn.get_attribute("aria-label") == "Ton einschalten", "Hub: Ton aus")
    await shot(page, "ton-im-hub")
    other = await ctx.new_page()
    await other.goto(f"{BASE}/aale/?room={room}X&name=Luk")
    await other.locator(".talk-btn[data-open='sound']").wait_for(state="visible", timeout=30000)
    ok(await other.inner_text(".talk-btn[data-open='sound']") == "🔇", "Die Wahl gilt auch im nächsten Spiel")
    await ctx.close()


async def main():
    async with async_playwright() as pw:
        async def alone(part):                     # eigener Browser: die Teile bremsen sich beim Zeichnen nicht aus
            b = await pw.chromium.launch(args=["--use-gl=swiftshader", "--enable-unsafe-swiftshader"])
            try:
                await part(b)
            except Exception as e:
                ok(False, f"{part.__name__} abgebrochen: {e}")
            await b.close()

        async def short():
            for part in (schach, full_table, sound_in_hub):
                await alone(part)
        await asyncio.gather(alone(mensch), short())
        ok(not ERRORS, f"Keine JS-Fehler {ERRORS[:3]}")
    print(f"\n❌ {len(FAILS)} Fehler" if FAILS else "\n✅ Freies Spiel und Ton-Knopf bestanden")
    sys.exit(1 if FAILS else 0)


asyncio.run(main())
