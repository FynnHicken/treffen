"""Spieleliste aus `games/<ordner>/game.json` (E2.8, Issue #6).

Jedes Spiel, das der gemeinsame Spieleserver einbinden und der Hub anzeigen soll, legt eine
`game.json` in seinen Ordner. Neues Spiel = Ordner mit `game.json` anlegen; keine Liste anfassen.

Felder (Pflicht: title, icon, desc, minPlayers, maxPlayers):
  id          Spiel-ID im Hub (Standard: Ordnername), nur a-z, 0-9, _
  server      "tabletop" (Standard, lädt server/main.py) oder "package" (games.<ordner>.server.main)
  path        Pfad im Hub (Standard: /<ordner>/)
  title, icon, desc, cover, minutes, spectators, minPlayers, maxPlayers
  order       Reihenfolge der Kacheln (klein = weiter vorn, Standard 500)

Als Skript (`python games-server/catalog.py [games-ordner]`) gibt es die Liste als JSON aus;
das Komplett-Image legt sie so als feste Datei ab (`/api/games` per nginx).
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from typing import Any, Dict, List

ID_RE = re.compile(r"^[a-z0-9_]{1,32}$")
FOLDER_RE = re.compile(r"^[a-z0-9_-]{1,32}$")
SERVERS = ("tabletop", "package")
REQUIRED = ("title", "icon", "desc", "minPlayers", "maxPlayers")
TEXT_FIELDS = ("title", "icon", "desc", "cover")


class CatalogError(ValueError):
    pass


def load_game(game_json: Path) -> Dict[str, Any]:
    """Liest und prüft eine game.json. Wirft CatalogError mit verständlicher Meldung."""
    folder = game_json.parent.name
    if not FOLDER_RE.match(folder):
        raise CatalogError(f"{game_json}: Ordnername '{folder}' taugt nicht als Pfad")
    try:
        raw = json.loads(game_json.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise CatalogError(f"{game_json}: kein gültiges JSON ({exc})") from exc
    if not isinstance(raw, dict):
        raise CatalogError(f"{game_json}: erwartet ein Objekt")
    missing = [k for k in REQUIRED if k not in raw]
    if missing:
        raise CatalogError(f"{game_json}: es fehlt {', '.join(missing)}")

    game: Dict[str, Any] = {
        "id": raw.get("id", folder),
        "folder": folder,
        "server": raw.get("server", "tabletop"),
        "path": raw.get("path", f"/{folder}/"),
        "title": raw["title"],
        "icon": raw["icon"],
        "desc": raw["desc"],
        "cover": raw.get("cover", ""),
        "minPlayers": raw["minPlayers"],
        "maxPlayers": raw["maxPlayers"],
        "minutes": raw.get("minutes", 15),
        "spectators": bool(raw.get("spectators", False)),
        "order": raw.get("order", 500),
    }
    if not isinstance(game["id"], str) or not ID_RE.match(game["id"]):
        raise CatalogError(f"{game_json}: id '{game['id']}' erlaubt nur a-z, 0-9 und _")
    if game["server"] not in SERVERS:
        raise CatalogError(f"{game_json}: server muss {' oder '.join(SERVERS)} sein")
    if game["path"] != f"/{folder}/":
        # Der Server mountet unter dem Ordnernamen; ein anderer Pfad würde ins Leere zeigen.
        raise CatalogError(f"{game_json}: path muss /{folder}/ sein")
    for key in TEXT_FIELDS:
        if not isinstance(game[key], str):
            raise CatalogError(f"{game_json}: {key} muss Text sein")
    for key in ("minPlayers", "maxPlayers", "minutes", "order"):
        if not isinstance(game[key], int) or isinstance(game[key], bool):
            raise CatalogError(f"{game_json}: {key} muss eine ganze Zahl sein")
    if not 1 <= game["minPlayers"] <= game["maxPlayers"]:
        raise CatalogError(f"{game_json}: minPlayers/maxPlayers passen nicht zusammen")
    return game


def discover(games_root: Path) -> List[Dict[str, Any]]:
    """Alle Spiele mit game.json, sortiert nach order, dann Titel. Doppelte IDs sind ein Fehler."""
    games = [load_game(p) for p in sorted(Path(games_root).glob("*/game.json"))]
    seen: Dict[str, str] = {}
    for g in games:
        if g["id"] in seen:
            raise CatalogError(f"Spiel-ID '{g['id']}' doppelt: {seen[g['id']]} und {g['folder']}")
        seen[g["id"]] = g["folder"]
    games.sort(key=lambda g: (g["order"], g["title"]))
    return games


def public(game: Dict[str, Any]) -> Dict[str, Any]:
    """Was der Hub bekommt (ohne interne Felder)."""
    return {k: v for k, v in game.items() if k not in ("folder", "server")}


if __name__ == "__main__":
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "games"
    print(json.dumps({"games": [public(g) for g in discover(root)]}, ensure_ascii=False, indent=2))
