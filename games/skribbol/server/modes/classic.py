"""Klassisch (Vanilla Skribbl): 3-Wörter-Auswahl → Live-Malen → Raten im Chat mit Hinweisen & Punkten."""
from __future__ import annotations

import random
import time
from typing import Dict, List, Optional, Set

from ..engine import DrawMode, DrawRoom, levenshtein, register_mode
from ..words import pick_words


DRAWER_GONE_SECONDS = 8  # so lange darf der Maler fehlen (Neuladen), dann endet der Zug

def build_masked_word(word: str, revealed_indices: Set[int]) -> str:
    out = []
    for i, ch in enumerate(word):
        if ch in (" ", "-", "'"):
            out.append(ch)
        elif i in revealed_indices:
            out.append(ch)
        else:
            out.append("_")
    return "".join(out)


class ClassicSkribblMode(DrawMode):
    id = "classic"
    name = "Klassisch"
    icon = "pencil"
    category = "live"
    description = "Ein Maler wählt aus 3 Wörtern und zeichnet live – alle anderen raten im Chat um Punkte."
    min_players = 1
    default_settings = {"drawSeconds": 75, "rounds": 3}
    settings_schema = [
        {"key": "drawSeconds", "type": "range", "label": "Malzeit", "min": 25, "max": 150, "step": 5, "suffix": "s", "default": 75},
        {"key": "rounds", "type": "range", "label": "Runden", "min": 1, "max": 6, "step": 1, "suffix": "", "default": 3},
    ]

    def start(self, room: DrawRoom) -> None:
        pids = room.active_player_ids()
        if not pids:
            return
        total_rounds = int(room.settings.get("rounds", 3))
        room.mode_state = {
            "round": 1,
            "totalRounds": total_rounds,
            "turnOrder": list(pids),
            "turnIndex": 0,
            "usedWords": set(),
            "drawerIds": [],
            "chooserId": None,
            "choices": [],
            "word": "",
            "revealed": set(),
            "guessed": {},          # player_id -> points
            "turnPoints": {},       # player_id -> points gained this turn
            "drawDuration": int(room.settings.get("drawSeconds", 75)),
            "drawStartedAt": 0.0,
            "hintsGiven": 0,
            "teamScores": {},
        }
        self._start_choose_phase(room)

    def _next_drawers(self, room: DrawRoom) -> List[str]:
        st = room.mode_state
        order: List[str] = st["turnOrder"]
        if not order:
            return []
        return [order[st["turnIndex"] % len(order)]]

    def _start_choose_phase(self, room: DrawRoom) -> None:
        st = room.mode_state
        room.clear_live_canvas()
        drawers = self._next_drawers(room)
        if not drawers:
            room.reset_to_lobby()
            return
        st["drawerIds"] = drawers
        st["chooserId"] = drawers[0]
        choices = pick_words(3, exclude=st["usedWords"])
        st["choices"] = choices
        st["word"] = ""
        st["revealed"] = set()
        st["guessed"] = {}
        st["turnPoints"] = {}
        st["hintsGiven"] = 0
        room.phase = "choose_word"
        room.set_deadline(15)

        names = ", ".join(room.player_meta(d)["name"] for d in drawers)
        room.push_chat("system", f"{names} wählt ein Wort…")

    def _start_live_draw(self, room: DrawRoom, chosen_word: str) -> None:
        st = room.mode_state
        st["word"] = chosen_word
        st["usedWords"].add(chosen_word)
        st["choices"] = []
        st["drawDuration"] = int(room.settings.get("drawSeconds", 75))
        st["drawStartedAt"] = time.time()
        st["hintsGiven"] = 0
        room.clear_live_canvas()
        room.phase = "live_draw"
        st["drawerGoneAt"] = None
        room.set_deadline(st["drawDuration"])

        names = ", ".join(room.player_meta(d)["name"] for d in st["drawerIds"])
        room.push_chat("system", f"{names} malt jetzt! ({len(chosen_word)} Zeichen)")

    def _end_turn(self, room: DrawRoom, reason: str = "") -> None:
        st = room.mode_state
        word = st["word"]
        msg = f"Das Wort war „{word}“."
        if reason:
            msg = f"{reason} {msg}"
        room.push_chat("system", msg)
        room.phase = "turn_end"
        room.set_deadline(6)

    def _advance_turn(self, room: DrawRoom) -> None:
        st = room.mode_state
        st["turnIndex"] += 1
        if st["turnIndex"] >= len(st["turnOrder"]):
            st["turnIndex"] = 0
            st["round"] += 1
            # Aktive Spieler für neue Runde aktualisieren
            active = room.active_player_ids()
            if active:
                st["turnOrder"] = active
        if st["round"] > st["totalRounds"]:
            room.phase = "podium"
            room.set_deadline(None)
        else:
            self._start_choose_phase(room)

    def can_draw(self, room: DrawRoom, player_id: str) -> bool:
        if room.phase != "live_draw":
            return False
        return player_id in room.mode_state.get("drawerIds", [])

    def on_submit(self, room: DrawRoom, player_id: str, payload: dict) -> bool:
        st = room.mode_state
        if room.phase == "choose_word" and player_id == st.get("chooserId"):
            word = payload.get("word")
            if word in st.get("choices", []):
                self._start_live_draw(room, word)
                return True
        return False

    def on_action(self, room: DrawRoom, player_id: str, action: dict) -> bool:
        if not room.is_host(player_id):
            return False
        act = action.get("action")
        if act == "force_next":
            if room.phase == "choose_word":
                choices = room.mode_state.get("choices") or ["Banane"]
                self._start_live_draw(room, random.choice(choices))
                return True
            if room.phase == "live_draw":
                self._end_turn(room, "Runde übersprungen.")
                return True
            if room.phase == "turn_end":
                self._advance_turn(room)
                return True
        if room.phase == "podium" and act == "next_round":
            room.reset_to_lobby()
            return True
        return False

    def _award_points(self, room: DrawRoom, player_id: str, pts: int) -> None:
        st = room.mode_state
        if player_id in room.players:
            room.players[player_id].score += pts
            team = room.players[player_id].team
            if team:
                st["teamScores"][team] = st["teamScores"].get(team, 0) + pts
        st["turnPoints"][player_id] = st["turnPoints"].get(player_id, 0) + pts

    def on_chat(self, room: DrawRoom, player_id: str, text: str) -> Optional[dict]:
        st = room.mode_state
        if room.phase != "live_draw":
            return None

        word = st.get("word", "")
        drawers = set(st.get("drawerIds", []))
        if player_id in drawers:
            # Maler darf das Wort nicht im Chat verraten
            if word and word.lower() in text.lower():
                priv = room.push_chat("close", "Psst – du darfst das Wort nicht verraten!", only_player_id=player_id)
                return {"private": priv}
            return None

        if player_id in st["guessed"]:
            # Schon erraten → Nachricht nicht an noch Ratende verraten, wenn das Wort drinsteht
            if word and word.lower() in text.lower():
                priv = room.push_chat("close", "Du hast das Wort bereits erraten.", only_player_id=player_id)
                return {"private": priv}
            return None

        guess_norm = text.strip().lower()
        word_norm = word.strip().lower()
        if not word_norm:
            return None

        if guess_norm == word_norm:
            rem = max(0.0, (room.deadline or time.time()) - time.time())
            dur = max(1, st.get("drawDuration", 75))
            ratio = min(1.0, rem / dur)
            pts = int(round(120 + ratio * 280))
            st["guessed"][player_id] = pts
            self._award_points(room, player_id, pts)

            drawer_bonus = 50
            for d_id in drawers:
                self._award_points(room, d_id, drawer_bonus)

            p_name = room.player_meta(player_id)["name"]
            pub = room.push_chat("guessed", f"{p_name} hat das Wort erraten! (+{pts})")

            # Prüfen ob alle potenziellen Rater fertig sind
            guessers = [pid for pid in room.active_player_ids() if pid not in drawers]
            if guessers and all(pid in st["guessed"] for pid in guessers):
                self._end_turn(room, "Alle haben es erraten!")
            return {"public": pub, "stateChanged": True}

        # "Nah dran!"-Erkennung
        if len(word_norm) >= 4 and levenshtein(guess_norm, word_norm) <= (1 if len(word_norm) <= 6 else 2):
            priv = room.push_chat("close", f"„{text}“ ist ganz nah dran!", only_player_id=player_id)
            return {"private": priv}

        return None

    def on_tick(self, room: DrawRoom) -> bool:
        if room.phase != "live_draw" or not room.deadline:
            return False
        st = room.mode_state
        # Malt niemand mehr (alle Maler weg), müssen die anderen nicht die ganze Zeit absitzen
        if any(room.players[d].connected for d in st["drawerIds"] if d in room.players):
            st["drawerGoneAt"] = None
        elif not st.get("drawerGoneAt"):
            st["drawerGoneAt"] = time.time()
        elif time.time() - st["drawerGoneAt"] >= DRAWER_GONE_SECONDS:
            self._end_turn(room, "Niemand malt mehr.")
            return True

        word = st.get("word", "")
        if len(word) < 4:
            return False
        dur = max(1, st.get("drawDuration", 75))
        rem = room.deadline - time.time()
        ratio = rem / dur

        target_hints = 0
        if ratio <= 0.25:
            target_hints = 2
        elif ratio <= 0.55:
            target_hints = 1

        if target_hints > st.get("hintsGiven", 0):
            candidates = [i for i, ch in enumerate(word) if ch not in (" ", "-", "'") and i not in st["revealed"]]
            if len(candidates) > 1:
                st["revealed"].add(random.choice(candidates))
                st["hintsGiven"] = target_hints
                return True
        return False

    def on_timeout(self, room: DrawRoom) -> bool:
        st = room.mode_state
        if room.phase == "choose_word":
            choices = st.get("choices") or ["Banane"]
            self._start_live_draw(room, random.choice(choices))
            return True
        if room.phase == "live_draw":
            self._end_turn(room, "Zeit abgelaufen!")
            return True
        if room.phase == "turn_end":
            self._advance_turn(room)
            return True
        return False

    def view_for(self, room: DrawRoom, player_id: str) -> dict:
        st = room.mode_state
        drawers = st.get("drawerIds", [])
        is_drawer = player_id in drawers
        has_guessed = player_id in st.get("guessed", {})

        if room.phase == "choose_word":
            return {
                "phase": "choose_word",
                "round": st["round"],
                "totalRounds": st["totalRounds"],
                "drawerIds": drawers,
                "drawerNames": [room.player_meta(d)["name"] for d in drawers],
                "isChooser": player_id == st.get("chooserId"),
                "isDrawer": is_drawer,
                "choices": st["choices"] if player_id == st.get("chooserId") else [],
                "teamScores": st.get("teamScores", {}),
            }

        if room.phase == "live_draw":
            word = st.get("word", "")
            display_word = word if (is_drawer or has_guessed) else build_masked_word(word, st.get("revealed", set()))
            return {
                "phase": "live_draw",
                "round": st["round"],
                "totalRounds": st["totalRounds"],
                "drawerIds": drawers,
                "drawerNames": [room.player_meta(d)["name"] for d in drawers],
                "isDrawer": is_drawer,
                "hasGuessed": has_guessed,
                "displayWord": display_word,
                "wordLength": len(word),
                "guessedIds": list(st.get("guessed", {}).keys()),
                "mutators": room.settings.get("mutators", []),
                "teamScores": st.get("teamScores", {}),
            }

        if room.phase == "turn_end":
            gains = [
                {"player": room.player_meta(pid), "points": pts}
                for pid, pts in sorted(st.get("turnPoints", {}).items(), key=lambda kv: -kv[1])
            ]
            return {
                "phase": "turn_end",
                "round": st["round"],
                "totalRounds": st["totalRounds"],
                "word": st.get("word", ""),
                "drawerIds": drawers,
                "gains": gains,
                "teamScores": st.get("teamScores", {}),
            }

        if room.phase == "podium":
            leaderboard = sorted(
                [p.public_dict() for p in room.players.values()],
                key=lambda x: -x["score"],
            )
            return {
                "phase": "podium",
                "round": st["totalRounds"],
                "totalRounds": st["totalRounds"],
                "isFinal": True,
                "word": "Endergebnis",
                "entries": [],
                "leaderboard": leaderboard,
                "teamScores": st.get("teamScores", {}),
            }

        return {"phase": room.phase}


register_mode(ClassicSkribblMode())
