"""Aale und Rolltreppen (Leiterspiel unter Wasser) auf dem Treffen-Spieltisch (3D).

Ganzes Spiel = Regeln (rules.py) + Brett (layout.py) + diese Datei; der Client malt nur das Brett mit Aalen und
Rolltreppen (games/aale/client/src/board.ts).

Start:  python games/aale/server/main.py   (Port 8101, Client vorher bauen: games/aale/client)
Im gemeinsamen Spieleserver: /aale/ (games-server/main.py).
"""
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, os.environ.get("TABLETOP_SERVER_PATH", str(ROOT / "packages" / "tabletop-server")))

from tabletop_server import GameDef, create_app  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
from layout import LAYOUT, NAMES, SEAT_COLORS  # noqa: E402
from rules import AaleRules  # noqa: E402

GAME_VERSION = "1.0.0"

GAME = GameDef("aale", "Aale und Rolltreppen", SEAT_COLORS, min_players=2, layout=LAYOUT, rules=AaleRules(),
               version=GAME_VERSION, seat_names=NAMES,
               lobby="Setzt euch hin (2–6) oder holt Computer dazu – dann starten. Wer zuerst auf Feld 100 ist, gewinnt.")
CLIENT_DIST = Path(os.environ.get("AALE_CLIENT_DIST", Path(__file__).resolve().parents[1] / "static"))
DB_PATH = os.environ.get("TABLETOP_DB", str(Path(__file__).resolve().parents[1] / "data" / "aale.sqlite3"))

app = create_app(GAME, client_dist=CLIENT_DIST, db_path=DB_PATH)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host=os.environ.get("HOST", "0.0.0.0"), port=int(os.environ.get("PORT", "8101")))
