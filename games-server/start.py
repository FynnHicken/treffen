"""Startet den Spieleserver – auf Wunsch mehrfach, um mehrere Prozessorkerne zu nutzen.

GAMES_WORKERS=1 (Standard): ein Prozess auf PORT.
GAMES_WORKERS=N: N Prozesse auf PORT, PORT+1, … Jeder Raum gehört fest zu einem davon: nginx wählt den Prozess nach dem
Raumcode in /<spiel>/ws/<RAUM> (party-hub/16-treffen-workers.sh, dort muss dieselbe Zahl gelten). `uvicorn --workers`
ginge nicht: Räume liegen im Arbeitsspeicher, die Leute eines Raums landeten in verschiedenen Prozessen.
"""
import os
import signal
import subprocess
import sys
import time
from pathlib import Path

MAIN = str(Path(__file__).resolve().parent / "main.py")
MAX_WORKERS = 8


def worker_count() -> int:
    try:
        return max(1, min(MAX_WORKERS, int(os.environ.get("GAMES_WORKERS") or 1)))
    except ValueError:
        return 1


def main() -> None:
    n, port = worker_count(), int(os.environ.get("PORT", "8095"))
    if n == 1:
        os.execv(sys.executable, [sys.executable, MAIN])

    stopping = False

    def spawn(i: int) -> subprocess.Popen:
        return subprocess.Popen([sys.executable, MAIN], env={**os.environ, "PORT": str(port + i)})

    procs = [spawn(i) for i in range(n)]
    print(f"[games-server] {n} Prozesse auf Port {port}–{port + n - 1}", flush=True)

    def stop(*_):
        nonlocal stopping
        stopping = True
        for p in procs:
            p.terminate()           # jeder schreibt dabei seine Spielstände

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    while not stopping:
        time.sleep(1)
        for i, p in enumerate(procs):
            if not stopping and p.poll() is not None:
                print(f"[games-server] Prozess {i + 1} endete mit {p.returncode}, starte neu", flush=True)
                procs[i] = spawn(i)
    for p in procs:
        p.wait()


if __name__ == "__main__":
    main()
