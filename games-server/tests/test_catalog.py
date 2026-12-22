"""Spieleliste aus games/*/game.json und gemeinsamer Spieleserver (Issue #6).

    python -I games-server/tests/test_catalog.py
"""
import json
import os
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve()
SERVER_DIR = HERE.parents[1]
ROOT = HERE.parents[2]
sys.path.insert(0, str(SERVER_DIR))
import catalog  # noqa: E402

fails = []


def ok(cond, msg):
    print(("  OK   " if cond else "  FAIL ") + msg)
    if not cond:
        fails.append(msg)


def raises(fn):
    try:
        fn()
    except catalog.CatalogError:
        return True
    return False


def write(root, folder, data):
    d = Path(root) / folder
    d.mkdir(parents=True, exist_ok=True)
    (d / "game.json").write_text(data if isinstance(data, str) else json.dumps(data), encoding="utf-8")


BASIS = {"title": "T", "icon": "x", "desc": "d", "minPlayers": 1, "maxPlayers": 4}

print("Echte Spieleliste:")
games = catalog.discover(ROOT / "games")
ids = [g["id"] for g in games]
ok(set(ids) == {"skribbol_v2", "mensch", "schach", "maumau", "monopoly2", "aale"}, f"alle Spiele gefunden: {ids}")
ok(ids[0] == "skribbol_v2", "Reihenfolge nach order (Skribbol vorn)")
ok(all(g["path"] == f"/{g['folder']}/" for g in games), "Pfad = Ordnername")
for g in games:
    cover = g["cover"]
    ok(not cover or (ROOT / "party-hub" / cover).is_file(), f"{g['id']}: Cover {cover or '(keins)'} liegt im Hub")
    main = ROOT / "games" / g["folder"] / "server" / "main.py"
    ok(main.is_file(), f"{g['id']}: server/main.py vorhanden")
ok(not (ROOT / "games" / "dame" / "game.json").exists(), "Dame (Vorlage) bleibt ohne game.json draußen")
ok("folder" not in catalog.public(games[0]) and "server" not in catalog.public(games[0]), "Hub sieht keine internen Felder")

print("Fehlerhafte game.json:")
with tempfile.TemporaryDirectory() as tmp:
    write(tmp, "gut", BASIS)
    g = catalog.discover(Path(tmp))[0]
    ok(g["id"] == "gut" and g["server"] == "tabletop" and g["order"] == 500, "Standardwerte: id = Ordner, tabletop, order 500")
with tempfile.TemporaryDirectory() as tmp:
    write(tmp, "kaputt", "{nicht json")
    ok(raises(lambda: catalog.discover(Path(tmp))), "kaputtes JSON wird gemeldet")
with tempfile.TemporaryDirectory() as tmp:
    write(tmp, "ohne", {"title": "T"})
    ok(raises(lambda: catalog.discover(Path(tmp))), "fehlende Pflichtfelder werden gemeldet")
with tempfile.TemporaryDirectory() as tmp:
    write(tmp, "a", {**BASIS, "id": "gleich"})
    write(tmp, "b", {**BASIS, "id": "gleich"})
    ok(raises(lambda: catalog.discover(Path(tmp))), "doppelte ID wird gemeldet")
for bad in ({"id": "Böse-ID"}, {"server": "go"}, {"path": "/woanders/"}, {"minPlayers": 5},
            {"maxPlayers": "4"}, {"order": True}, {"title": 3}):
    with tempfile.TemporaryDirectory() as tmp:
        write(tmp, "x", {**BASIS, **bad})
        ok(raises(lambda: catalog.discover(Path(tmp))), f"abgelehnt: {bad}")

print("Gemeinsamer Spieleserver lädt alle Spiele:")
import socket
import subprocess
import time
import urllib.request


def get(url):
    try:
        with urllib.request.urlopen(url, timeout=5) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, ""


with socket.socket() as s_:
    s_.bind(("127.0.0.1", 0))
    port = s_.getsockname()[1]
env = {**os.environ, "PORT": str(port), "HOST": "127.0.0.1", "TREFFEN_DATA_DIR": tempfile.mkdtemp()}
proc = subprocess.Popen([sys.executable, "-I", str(SERVER_DIR / "main.py")], env=env,
                        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
base = f"http://127.0.0.1:{port}"
try:
    listed = None
    for _ in range(150):
        if proc.poll() is not None:
            break
        try:
            listed = json.loads(get(base + "/api/games")[1])["games"]
            break
        except Exception:
            time.sleep(0.2)
    ok(listed is not None, "Server startet und antwortet auf /api/games")
    listed = listed or []
    ok([g["id"] for g in listed] == ids, f"/api/games nennt alle Spiele: {[g['id'] for g in listed]}")
    ok(all({"id", "path", "title", "icon", "desc", "cover"} <= set(g) for g in listed), "Einträge haben alles für die Kachel")
    for g in listed:
        if g["id"] != "skribbol_v2":
            code, body = get(base + g["path"] + "api/health")
            got = json.loads(body).get("game") if code == 200 else None
            # Alle Spiele laufen in einem Prozess: jedes muss seine eigenen Module (layout.py, rules.py …) haben
            ok(got == g["id"], f"{g['path']}api/health antwortet als {got!r} ({code})")
        code, body = get(base + g["path"])
        # Gebaute Clients (static/) gibt es nur nach dem Build; ohne sie meldet das Spiel selbst 503 „Client nicht gebaut“
        ok(code in (200, 503), f"{g['path']} ist eingebunden ({code})")
finally:
    proc.terminate()
    out = proc.communicate(timeout=10)[0]
ok("WARN" not in out, "keine Ladewarnung im Server-Log")
# Start der Spiele läuft mit (Speichern, Aufräumen, Schachuhr): jedes Tisch-Spiel öffnet beim Start seine SQLite-Datei
tabletop = [g for g in games if g["server"] == "tabletop"]
started = out.count("[Persistenz] Spielstände in")
ok(started == len(tabletop), f"Start der eingebundenen Spiele läuft mit ({started} von {len(tabletop)} öffnen ihre Spielstände)")
if fails:
    print(out[-3000:])

print()
if fails:
    print(f"❌ {len(fails)} Fehler")
    sys.exit(1)
print("✅ Alle Spieleliste-Tests bestanden")
