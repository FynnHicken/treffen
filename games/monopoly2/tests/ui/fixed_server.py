"""Testserver mit festgelegten Würfen:  MONO_DICE="1,2,1,2" python fixed_server.py   (danach normal zufällig)"""
import os
import random
import runpy
from pathlib import Path

os.environ.setdefault("TABLETOP_DB", "")
app = runpy.run_path(str(Path(__file__).resolve().parents[2] / "server" / "main.py"), run_name="test")["app"]
from tabletop_server import rooms  # noqa: E402


class Dice(random.SystemRandom):
    def __init__(self):
        super().__init__()
        self.left = [int(x) for x in os.environ.get("MONO_DICE", "").split(",") if x]

    def randint(self, a, b):
        return self.left.pop(0) if self.left else super().randint(a, b)


init = rooms.Room.__init__


def fixed(self, *a, **k):
    init(self, *a, **k)
    self._rng = Dice()


rooms.Room.__init__ = fixed
if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("PORT", "8199")), log_level="warning")
