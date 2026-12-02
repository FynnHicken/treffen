"""Draw-Battle Modus: Alle malen dasselbe Wort → blindes Sterne-Ranking → Podium."""
from __future__ import annotations

import random
from typing import Dict, List

from ..engine import DrawMode, DrawRoom, is_valid_image, register_mode
from ..words import pick_words


class DrawBattleMode(DrawMode):
    id = "draw_battle"
    name = "Draw-Battle"
    icon = "swords"
    category = "party"
    description = "Alle malen dasselbe Wort gleichzeitig – danach blindes Sterne-Ranking und Siegerpodium."
    min_players = 1
    default_settings = {"drawSeconds": 60, "rounds": 2}
    settings_schema = [
        {"key": "drawSeconds", "type": "range", "label": "Malzeit", "min": 20, "max": 120, "step": 5, "suffix": "s", "default": 60},
        {"key": "rounds", "type": "range", "label": "Runden", "min": 1, "max": 5, "step": 1, "suffix": "", "default": 2},
    ]

    def start(self, room: DrawRoom) -> None:
        total_rounds = int(room.settings.get("rounds", 2))
        words = pick_words(total_rounds)
        room.mode_state = {
            "round": 1,
            "totalRounds": total_rounds,
            "words": words,
            "word": words[0],
            "drawings": {},       # player_id -> dataUrl
            "order": [],          # shuffled player_ids for blind voting
            "votes": {},          # voter_id -> { target_id: 1..5 }
            "roundResults": [],
        }
        self._start_draw_phase(room)

    def _start_draw_phase(self, room: DrawRoom) -> None:
        st = room.mode_state
        st["word"] = st["words"][st["round"] - 1]
        st["drawings"] = {}
        st["votes"] = {}
        st["order"] = []
        room.phase = "draw"
        room.set_deadline(int(room.settings.get("drawSeconds", 60)))

    def _start_vote_phase(self, room: DrawRoom) -> None:
        st = room.mode_state
        pids = list(st["drawings"].keys())
        if len(pids) <= 1:
            # Solo-Test oder nur 1 Bild → direkt zur Auswertung
            self._finish_round(room)
            return
        random.shuffle(pids)
        st["order"] = pids
        st["votes"] = {}
        room.phase = "vote"
        room.set_deadline(45)

    def _finish_round(self, room: DrawRoom) -> None:
        st = room.mode_state
        drawings: Dict[str, str] = st["drawings"]
        votes: Dict[str, Dict[str, int]] = st["votes"]

        entries = []
        for pid, img in drawings.items():
            received = [v[pid] for voter, v in votes.items() if voter != pid and pid in v]
            pts = sum(received) * 10
            avg = round(sum(received) / len(received), 1) if received else 0.0
            if pid in room.players:
                room.players[pid].score += pts
            entries.append({
                "player": room.player_meta(pid),
                "image": img,
                "points": pts,
                "avgStars": avg,
                "voteCount": len(received),
            })

        entries.sort(key=lambda e: (-e["points"], -e["avgStars"]))
        st["roundResults"] = entries
        room.phase = "podium"
        room.set_deadline(None)

    def on_submit(self, room: DrawRoom, player_id: str, payload: dict) -> bool:
        st = room.mode_state
        if room.phase == "draw":
            img = payload.get("image")
            if not is_valid_image(img):
                return False
            st["drawings"][player_id] = img
            active = room.active_player_ids()
            if active and all(pid in st["drawings"] for pid in active):
                self._start_vote_phase(room)
            return True

        if room.phase == "vote":
            ratings = payload.get("ratings")
            if not isinstance(ratings, dict):
                return False
            clean: Dict[str, int] = {}
            for target_id, stars in ratings.items():
                if target_id == player_id or target_id not in st["drawings"]:
                    continue
                try:
                    val = max(1, min(5, int(stars)))
                except (TypeError, ValueError):
                    continue
                clean[target_id] = val
            st["votes"][player_id] = clean
            active = room.active_player_ids()
            if active and all(pid in st["votes"] for pid in active):
                self._finish_round(room)
            return True

        return False

    def on_action(self, room: DrawRoom, player_id: str, action: dict) -> bool:
        if not room.is_host(player_id):
            return False
        act = action.get("action")
        st = room.mode_state
        if room.phase == "podium" and act == "next_round":
            if st["round"] < st["totalRounds"]:
                st["round"] += 1
                self._start_draw_phase(room)
            else:
                room.reset_to_lobby()
            return True
        if room.phase == "draw" and act == "force_next":
            self._start_vote_phase(room)
            return True
        if room.phase == "vote" and act == "force_next":
            self._finish_round(room)
            return True
        return False

    def on_timeout(self, room: DrawRoom) -> bool:
        if room.phase == "draw":
            self._start_vote_phase(room)
            return True
        if room.phase == "vote":
            self._finish_round(room)
            return True
        return False

    def view_for(self, room: DrawRoom, player_id: str) -> dict:
        st = room.mode_state
        active = room.active_player_ids()

        if room.phase == "draw":
            submitted = list(st["drawings"].keys())
            return {
                "phase": "draw",
                "round": st["round"],
                "totalRounds": st["totalRounds"],
                "prompt": st["word"],
                "subtitle": "Male dieses Wort so gut (oder lustig) wie möglich!",
                "hasSubmitted": player_id in st["drawings"],
                "submittedIds": submitted,
                "totalExpected": len(active),
                "mutators": room.settings.get("mutators", []),
            }

        if room.phase == "vote":
            # Anonyme Galerie – eigenes Bild ausblenden
            items = [
                {"slotId": pid, "image": st["drawings"][pid]}
                for pid in st["order"]
                if pid != player_id and pid in st["drawings"]
            ]
            return {
                "phase": "vote",
                "round": st["round"],
                "totalRounds": st["totalRounds"],
                "word": st["word"],
                "items": items,
                "hasSubmitted": player_id in st["votes"],
                "submittedIds": list(st["votes"].keys()),
                "totalExpected": len(active),
            }

        if room.phase == "podium":
            leaderboard = sorted(
                [p.public_dict() for p in room.players.values()],
                key=lambda x: -x["score"],
            )
            return {
                "phase": "podium",
                "round": st["round"],
                "totalRounds": st["totalRounds"],
                "isFinal": st["round"] >= st["totalRounds"],
                "word": st["word"],
                "entries": st["roundResults"],
                "leaderboard": leaderboard,
            }

        return {"phase": room.phase}


register_mode(DrawBattleMode())
