"""Duo / Team-Malen: 2+ Maler zeichnen gleichzeitig auf demselben Canvas, alle anderen raten."""
from __future__ import annotations

from typing import List

from ..engine import DrawRoom, register_mode
from .classic import ClassicSkribblMode


class DuoTeamMode(ClassicSkribblMode):
    id = "duo_team"
    name = "Duo & Team"
    icon = "users"
    category = "live"
    description = "Zwei (oder mehr) Maler zeichnen gleichzeitig auf derselben Leinwand – optional mit Team-Wertung!"
    min_players = 2
    default_settings = {"drawSeconds": 80, "rounds": 2, "drawerCount": 2, "teamScoring": True}
    settings_schema = [
        {"key": "drawSeconds", "type": "range", "label": "Malzeit", "min": 30, "max": 150, "step": 5, "suffix": "s", "default": 80},
        {"key": "rounds", "type": "range", "label": "Runden", "min": 1, "max": 5, "step": 1, "suffix": "", "default": 2},
        {"key": "drawerCount", "type": "range", "label": "Gleichzeitige Maler", "min": 2, "max": 4, "step": 1, "suffix": "", "default": 2},
        {"key": "teamScoring", "type": "bool", "label": "Team-Wertung (Blau vs. Koralle)", "default": True},
    ]

    def start(self, room: DrawRoom) -> None:
        pids = room.active_player_ids()
        if not pids:
            return
        team_scoring = bool(room.settings.get("teamScoring", True))
        if team_scoring and len(pids) >= 2:
            for idx, pid in enumerate(pids):
                if pid in room.players:
                    room.players[pid].team = "Team Blau" if idx % 2 == 0 else "Team Koralle"
        else:
            for pid in pids:
                if pid in room.players:
                    room.players[pid].team = None

        super().start(room)
        if team_scoring and len(pids) >= 2:
            room.mode_state["teamScores"] = {"Team Blau": 0, "Team Koralle": 0}

    def _next_drawers(self, room: DrawRoom) -> List[str]:
        st = room.mode_state
        order: List[str] = st["turnOrder"]
        if not order:
            return []
        n = len(order)
        # Mindestens 1 Rater übrig lassen (bei 2 Spielern malen beide zusammen zum Testen!)
        requested = int(room.settings.get("drawerCount", 2))
        if n <= 2:
            k = n
        else:
            k = max(2, min(requested, n - 1))
        start_idx = st["turnIndex"] % n
        return [order[(start_idx + offset) % n] for offset in range(k)]


register_mode(DuoTeamMode())
