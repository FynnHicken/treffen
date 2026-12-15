"""Ein gemeinsamer Spieleserver für alle eigenen Treffen-Spiele (FastAPI).

Bündelt alle Python/FastAPI-Spiele in einem einzigen Prozess auf einem Port (8095):
  /mensch/    -> Mensch ärgere dich nicht (Spieltisch-Engine)
  /schach/    -> Schach (Spieltisch-Engine + Stockfish)
  /maumau/    -> Mau-Mau (Spieltisch-Engine)
  /monopoly2/ -> Monopoly am Tisch (Spieltisch-Engine, Prototyp)
  /aale/      -> Aale und Rolltreppen (Spieltisch-Engine)
  /skribbol/  -> Skribbol (Draw-Engine)

Jedes Spiel bleibt dabei intern eine eigenständige FastAPI-App unter `games/<slug>/`
und kann bei Bedarf jederzeit auch wieder einzeln gestartet oder skaliert werden.
"""
from __future__ import annotations

import importlib
import importlib.util
import os
import sys
from pathlib import Path
from typing import Dict, List

from fastapi import FastAPI

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("TREFFEN_DATA_DIR", str(ROOT / "data")))
DATA_DIR.mkdir(parents=True, exist_ok=True)

# Spieltisch-Engine in sys.path verfügbar machen
TABLETOP_PATH = os.environ.get("TABLETOP_SERVER_PATH", str(ROOT / "packages" / "tabletop-server"))
if TABLETOP_PATH not in sys.path:
    sys.path.insert(0, TABLETOP_PATH)
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

# Reihenfolge der eingebundenen Spiele: (slug, mode)
# mode="tabletop": lädt games/<slug>/server/main.py isoliert
# mode="package":  lädt games.<slug>.server.main als Python-Paket
REGISTERED_GAMES = [
    ("mensch", "tabletop"),
    ("schach", "tabletop"),
    ("maumau", "tabletop"),
    ("monopoly2", "tabletop"),
    ("aale", "tabletop"),
    ("skribbol", "package"),
]


def _purge_game_local_modules(games_root: Path) -> None:
    """Entfernt lokale Hilfsmodule (layout, rules, …) anderer Spiele aus sys.modules."""
    games_prefix = str(games_root.resolve())
    to_remove = []
    for mod_name, mod in list(sys.modules.items()):
        if mod_name.startswith("games.") or mod_name.startswith("tabletop_server"):
            continue
        mod_file = getattr(mod, "__file__", None)
        if mod_file and str(Path(mod_file).resolve()).startswith(games_prefix):
            to_remove.append(mod_name)
    for mod_name in to_remove:
        sys.modules.pop(mod_name, None)


def _load_tabletop_app(slug: str) -> FastAPI:
    game_dir = ROOT / "games" / slug
    server_dir = game_dir / "server"
    main_py = server_dir / "main.py"
    if not main_py.exists():
        raise FileNotFoundError(f"Spiel-Entrypoint nicht gefunden: {main_py}")

    # Andere Spiel-Server-Pfade aus sys.path entfernen, eigenen nach vorn
    games_prefix = str((ROOT / "games").resolve())
    sys.path[:] = [p for p in sys.path if not str(Path(p).resolve()).startswith(games_prefix)]
    _purge_game_local_modules(ROOT / "games")
    sys.path.insert(0, str(server_dir))

    # Eigene SQLite-Datei je Spiel im gemeinsamen Datenverzeichnis
    prev_db = os.environ.get("TABLETOP_DB")
    os.environ["TABLETOP_DB"] = str(DATA_DIR / f"{slug}.sqlite3")
    try:
        spec = importlib.util.spec_from_file_location(f"treffen_game_{slug}_main", str(main_py))
        assert spec and spec.loader
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod.app
    finally:
        if prev_db is None:
            os.environ.pop("TABLETOP_DB", None)
        else:
            os.environ["TABLETOP_DB"] = prev_db


def _load_package_app(slug: str) -> FastAPI:
    mod = importlib.import_module(f"games.{slug}.server.main")
    return mod.app


app = FastAPI(title="Treffen Games Server", version="1.0.0")
mounted_games: List[Dict[str, str]] = []

for slug, kind in REGISTERED_GAMES:
    try:
        sub_app = _load_tabletop_app(slug) if kind == "tabletop" else _load_package_app(slug)
        app.mount(f"/{slug}", sub_app)
        mounted_games.append({"id": slug, "path": f"/{slug}/", "kind": kind})
        print(f"[games-server] Mounted /{slug}/ ({kind})", flush=True)
    except Exception as exc:
        print(f"[games-server] WARN: Konnte '{slug}' nicht laden: {exc}", flush=True)


@app.get("/api/health")
def health():
    return {
        "ok": True,
        "service": "games-server",
        "games": mounted_games,
    }


@app.get("/api/games")
def list_games():
    return {"games": mounted_games}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        app,
        host=os.environ.get("HOST", "0.0.0.0"),
        port=int(os.environ.get("PORT", "8095")),
    )
