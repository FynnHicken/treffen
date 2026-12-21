"""Ein gemeinsamer Spieleserver für alle eigenen Treffen-Spiele (FastAPI).

Bündelt alle Python/FastAPI-Spiele in einem einzigen Prozess auf einem Port (8095).
Eingebunden wird jeder Ordner `games/<ordner>/` mit einer `game.json` (siehe catalog.py), unter
`/<ordner>/`. `/api/games` liefert die Liste an Hub und Party-Server.

Jedes Spiel bleibt dabei intern eine eigenständige FastAPI-App unter `games/<slug>/`
und kann bei Bedarf jederzeit auch wieder einzeln gestartet oder skaliert werden.
"""
from __future__ import annotations

import importlib
from contextlib import AsyncExitStack, asynccontextmanager
import importlib.util
import os
import sys
from pathlib import Path
from typing import Any, Dict, List

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, RedirectResponse

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("TREFFEN_DATA_DIR", str(ROOT / "data")))
DATA_DIR.mkdir(parents=True, exist_ok=True)

# Spieltisch-Engine in sys.path verfügbar machen
TABLETOP_PATH = os.environ.get("TABLETOP_SERVER_PATH", str(ROOT / "packages" / "tabletop-server"))
if TABLETOP_PATH not in sys.path:
    sys.path.insert(0, TABLETOP_PATH)
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

# Welche Spiele eingebunden werden, steht in games/<ordner>/game.json (siehe catalog.py).
# server="tabletop": lädt games/<ordner>/server/main.py isoliert
# server="package":  lädt games.<ordner>.server.main als Python-Paket
sys.path.insert(0, str(Path(__file__).resolve().parent))
import catalog  # noqa: E402


def _purge_game_local_modules(games_root: Path) -> None:
    """Entfernt lokale Hilfsmodule (layout, rules, …) anderer Spiele aus sys.modules."""
    games_prefix = str(games_root.resolve()) + os.sep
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
    games_prefix = str((ROOT / "games").resolve()) + os.sep
    sys.path[:] = [p for p in sys.path if not (str(Path(p).resolve()) + os.sep).startswith(games_prefix)]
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


mounted_games: List[Dict[str, Any]] = []
mounted_apps: List[FastAPI] = []


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Startet und stoppt die eingebundenen Spiele mit.

    Starlette führt Start/Stopp (on_event, lifespan) eingebundener Apps nicht selbst aus. Ohne das liefen im
    gemeinsamen Server weder Speichern noch Aufräumen noch die Schachuhr der Spiele.
    """
    async with AsyncExitStack() as stack:
        for sub_app in mounted_apps:
            await stack.enter_async_context(sub_app.router.lifespan_context(sub_app))
        yield


app = FastAPI(title="Treffen Games Server", version="1.2.0", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

for game in catalog.discover(ROOT / "games"):
    slug = game["folder"]
    try:
        sub_app = _load_tabletop_app(slug) if game["server"] == "tabletop" else _load_package_app(slug)
        # Vor dem Mount: /aale → /aale/. Relativ, weil der Server hinter nginx Host und Port nicht kennt.
        app.add_api_route(f"/{slug}", lambda target=game["path"]: RedirectResponse(target), include_in_schema=False)
        app.mount(f"/{slug}", sub_app)
        mounted_apps.append(sub_app)
        mounted_games.append(game)
        print(f"[games-server] Mounted /{slug}/ ({game['server']})", flush=True)
    except Exception as exc:
        print(f"[games-server] WARN: Konnte '{slug}' nicht laden: {exc}", flush=True)


@app.get("/api/health")
def health():
    return {
        "ok": True,
        "service": "games-server",
        "games": [{"id": g["id"], "path": g["path"], "kind": g["server"]} for g in mounted_games],
    }


@app.get("/api/games")
def list_games():
    """Spieleliste für Hub und Party-Server (nur Spiele, die wirklich geladen sind)."""
    return {"games": [catalog.public(g) for g in mounted_games]}


@app.exception_handler(404)
async def not_found(request: Request, _exc):
    """nginx schickt alles hierher, was es selbst nicht kennt. Wer sich im Browser vertippt, landet in der Lobby."""
    if request.method == "GET" and request.url.path != "/" and "text/html" in request.headers.get("accept", ""):
        return RedirectResponse("/")
    return JSONResponse({"error": "Nicht gefunden"}, status_code=404)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        app,
        host=os.environ.get("HOST", "0.0.0.0"),
        port=int(os.environ.get("PORT", "8095")),
    )
