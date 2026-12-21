"""Speichern mit mehreren Prozessen: gleichzeitiger Start auf einer frischen Datei, Sperre beim Schreiben, Laden.

    python -I packages/tabletop-server/tests/test_persistence.py
"""
import json
import sqlite3
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = str(Path(__file__).resolve().parents[1])
sys.path.insert(0, ROOT)
from tabletop_server.persistence import Store  # noqa: E402

fails = []


def ok(cond, msg):
    print(("  OK   " if cond else "  FAIL ") + msg)
    if not cond:
        fails.append(msg)


class Room:
    status = "playing"

    def to_saved(self):
        return {"zug": 7}


OPEN = """import sys, time
sys.path.insert(0, sys.argv[1])
from tabletop_server.persistence import Store
time.sleep(max(0, float(sys.argv[3]) - time.time()))
sys.exit(0 if Store(sys.argv[2]).enabled else 1)"""

with tempfile.TemporaryDirectory() as tmp:
    bad = 0
    for n in range(8):
        start = str(time.time() + 0.4)
        procs = [subprocess.Popen([sys.executable, "-I", "-c", OPEN, ROOT, f"{tmp}/frisch{n}.sqlite3", start],
                                  stdout=subprocess.DEVNULL) for _ in range(4)]
        bad += sum(p.wait() != 0 for p in procs)
    ok(bad == 0, f"Gleichzeitiger Start: alle 32 Prozesse können speichern ({bad} nicht)")

    path = f"{tmp}/spiel.sqlite3"
    a, b = Store(path), Store(path)
    ok(a.enabled and b.enabled, "Zwei Prozesse, eine Datei")
    a._conn.execute("PRAGMA busy_timeout=50")
    other = sqlite3.connect(path, isolation_level=None)
    other.execute("BEGIN IMMEDIATE")
    a.mark_dirty("R1")
    a.flush({"R1": Room()})
    other.execute("ROLLBACK")
    ok(b.load("R1", lambda d: d) is None, "Datei gesperrt: noch nicht gespeichert")
    a.flush({"R1": Room()})
    ok(b.load("R1", lambda d: d) == {"zug": 7}, "… beim nächsten Mal nachgeholt, der andere Prozess kann den Raum laden")

    a._conn.execute("UPDATE rooms SET state = ?", (json.dumps({"alt": 1}),))
    ok(b.load("R1", lambda d: d["zug"]) is None and a.load("R1", lambda d: d) is None,
       "Unpassender Stand wird verworfen, der Raum fängt neu an")

print()
if fails:
    print(f"❌ {len(fails)} Fehler")
    sys.exit(1)
print("✅ Alle Speicher-Tests bestanden")
