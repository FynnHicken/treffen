"""Monopoly am Spieltisch (neu, Prototyp).  Start: python games/monopoly2/server/main.py  (Port 8099, Client vorher bauen)"""
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, os.environ.get("TABLETOP_SERVER_PATH", str(ROOT / "packages" / "tabletop-server")))

from fastapi.staticfiles import StaticFiles  # noqa: E402
from tabletop_server import GameDef, create_app  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
from layout import COLORS, LAYOUT, TABLE  # noqa: E402
from rules import MonopolyRules  # noqa: E402

GAME_VERSION = "0.1.0"
GAME = GameDef("monopoly2", "Monopoly", COLORS, layout=LAYOUT, rules=MonopolyRules(), version=GAME_VERSION, free_play=False, table=TABLE,
               lobby="Setzt euch hin oder holt Computer an freie Plätze – dann starten.")
CLIENT_DIST = Path(os.environ.get("MONOPOLY2_CLIENT_DIST", Path(__file__).resolve().parents[1] / "static"))
# Bilder und Modelle liegen beim bisherigen Monopoly und werden nur gelesen
MATERIAL = Path(os.environ.get("MONOPOLY_ASSETS", ROOT / "games" / "monopoly" / "static" / "assets"))
DB_PATH = os.environ.get("TABLETOP_DB", str(Path(__file__).resolve().parents[1] / "data" / "monopoly2.sqlite3"))

app = create_app(GAME, client_dist=CLIENT_DIST, db_path=DB_PATH)
app.mount("/material", StaticFiles(directory=str(MATERIAL), check_dir=False), name="material")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host=os.environ.get("HOST", "0.0.0.0"), port=int(os.environ.get("PORT", "8099")))
