"""Imposter-Modus: Alle malen reihum je 1 Strich auf derselben Leinwand – ein Spieler kennt das Wort nicht!"""
from __future__ import annotations

import random
from typing import Dict, List

from ..engine import DrawMode, DrawRoom, levenshtein, register_mode
from ..words import pick_words


class ImposterMode(DrawMode):
    id = "imposter"
    name = "Imposter"
    icon = "user-x"
    category = "live"
    description = "Alle malen reihum genau 1 Strich auf derselben Leinwand – ein Spieler ist der Imposter und kennt das Wort nicht!"
    min_players = 2
    default_settings = {"turnSeconds": 20, "strokeRounds": 2}
    settings_schema = [
        {"key": "turnSeconds", "type": "range", "label": "Zeit pro Strich", "min": 10, "max": 45, "step": 5, "suffix": "s", "default": 20},
        {"key": "strokeRounds", "type": "range", "label": "Durchgänge", "min": 1, "max": 3, "step": 1, "suffix": "", "default": 2},
    ]

    def start(self, room: DrawRoom) -> None:
        pids = room.active_player_ids()
        if not pids:
            return
        word = pick_words(1)[0]
        imposter_id = random.choice(pids)
        order = list(pids)
        random.shuffle(order)
        total_rounds = int(room.settings.get("strokeRounds", 2))
        room.clear_live_canvas()
        room.mode_state = {
            "word": word,
            "imposterId": imposter_id,
            "order": order,
            "round": 1,
            "totalRounds": total_rounds,
            "turnIndex": 0,
            "votes": {},          # voter_id -> suspect_id
            "accusedId": None,
            "imposterGuess": "",
            "winner": "",         # "artists" | "imposter"
            "reason": "",
        }
        room.push_chat("system", "Imposter gestartet! Jeder malt reihum genau 1 Strich.")
        self._start_stroke_turn(room)

    def _current_drawer(self, st: dict) -> str:
        order: List[str] = st["order"]
        return order[st["turnIndex"] % len(order)]

    def _start_stroke_turn(self, room: DrawRoom) -> None:
        st = room.mode_state
        drawer = self._current_drawer(st)
        name = room.player_meta(drawer)["name"]
        room.phase = "live_draw"
        room.set_deadline(int(room.settings.get("turnSeconds", 20)))
        room.push_chat("system", f"Runde {st['round']}/{st['totalRounds']}: {name} malt 1 Strich.")

    def _advance_stroke(self, room: DrawRoom) -> None:
        st = room.mode_state
        st["turnIndex"] += 1
        if st["turnIndex"] >= len(st["order"]):
            st["turnIndex"] = 0
            st["round"] += 1
        if st["round"] > st["totalRounds"]:
            self._start_vote_phase(room)
        else:
            self._start_stroke_turn(room)

    def _start_vote_phase(self, room: DrawRoom) -> None:
        st = room.mode_state
        st["votes"] = {}
        room.phase = "vote_player"
        room.set_deadline(45)
        room.push_chat("system", "Alle Striche sind gesetzt! Stimmt ab, wer der Imposter ist.")

    def _resolve_votes(self, room: DrawRoom) -> None:
        st = room.mode_state
        counts: Dict[str, int] = {}
        for target in st["votes"].values():
            counts[target] = counts.get(target, 0) + 1
        if counts:
            max_votes = max(counts.values())
            top = [pid for pid, c in counts.items() if c == max_votes]
            accused = top[0] if len(top) == 1 else None
        else:
            accused = None

        st["accusedId"] = accused
        if accused == st["imposterId"]:
            # Imposter wurde entlarvt → letzte Chance, das Wort zu erraten!
            room.phase = "imposter_guess"
            room.set_deadline(25)
            imp_name = room.player_meta(st["imposterId"])["name"]
            room.push_chat("system", f"{imp_name} wurde entlarvt – letzte Chance, das Wort zu erraten!")
        else:
            st["winner"] = "imposter"
            imp_name = room.player_meta(st["imposterId"])["name"]
            st["reason"] = f"Nicht entlarvt! {imp_name} war der Imposter."
            if st["imposterId"] in room.players:
                room.players[st["imposterId"]].score += 300
            room.phase = "podium"
            room.set_deadline(None)

    def _resolve_imposter_guess(self, room: DrawRoom, guess: str) -> None:
        st = room.mode_state
        st["imposterGuess"] = guess
        word_norm = st["word"].strip().lower()
        guess_norm = guess.strip().lower()
        imp_id = st["imposterId"]
        imp_name = room.player_meta(imp_id)["name"]

        if guess_norm and (guess_norm == word_norm or (len(word_norm) >= 5 and levenshtein(guess_norm, word_norm) <= 1)):
            st["winner"] = "imposter"
            st["reason"] = f"{imp_name} hat das Wort „{st['word']}“ trotzdem erraten und gewinnt!"
            if imp_id in room.players:
                room.players[imp_id].score += 250
        else:
            st["winner"] = "artists"
            st["reason"] = f"Die Künstler gewinnen! {imp_name} (Imposter) lag daneben. Das Wort war „{st['word']}“."
            for pid in st["order"]:
                if pid != imp_id and pid in room.players:
                    room.players[pid].score += 150
        room.phase = "podium"
        room.set_deadline(None)

    def can_draw(self, room: DrawRoom, player_id: str) -> bool:
        if room.phase != "live_draw":
            return False
        return player_id == self._current_drawer(room.mode_state)

    def on_live_stroke_end(self, room: DrawRoom, player_id: str) -> bool:
        if room.phase == "live_draw" and player_id == self._current_drawer(room.mode_state):
            self._advance_stroke(room)
            return True
        return False

    def on_submit(self, room: DrawRoom, player_id: str, payload: dict) -> bool:
        st = room.mode_state
        if room.phase == "vote_player":
            suspect = payload.get("suspectId")
            if suspect not in st["order"] or suspect == player_id:
                return False
            st["votes"][player_id] = suspect
            active = [pid for pid in st["order"] if pid in room.players and room.players[pid].connected]
            if active and all(pid in st["votes"] for pid in active):
                self._resolve_votes(room)
            return True

        if room.phase == "imposter_guess" and player_id == st["imposterId"]:
            guess = str(payload.get("text") or "").strip()[:80]
            self._resolve_imposter_guess(room, guess)
            return True

        return False

    def on_action(self, room: DrawRoom, player_id: str, action: dict) -> bool:
        if not room.is_host(player_id):
            return False
        act = action.get("action")
        if act == "force_next":
            if room.phase == "live_draw":
                self._advance_stroke(room)
                return True
            if room.phase == "vote_player":
                self._resolve_votes(room)
                return True
            if room.phase == "imposter_guess":
                self._resolve_imposter_guess(room, "")
                return True
        if room.phase == "podium" and act == "next_round":
            room.reset_to_lobby()
            return True
        return False

    def on_timeout(self, room: DrawRoom) -> bool:
        if room.phase == "live_draw":
            self._advance_stroke(room)
            return True
        if room.phase == "vote_player":
            self._resolve_votes(room)
            return True
        if room.phase == "imposter_guess":
            self._resolve_imposter_guess(room, "")
            return True
        return False

    def view_for(self, room: DrawRoom, player_id: str) -> dict:
        st = room.mode_state
        is_imposter = player_id == st["imposterId"]

        if room.phase == "live_draw":
            drawer = self._current_drawer(st)
            return {
                "phase": "live_draw",
                "round": st["round"],
                "totalRounds": st["totalRounds"],
                "drawerIds": [drawer],
                "drawerNames": [room.player_meta(drawer)["name"]],
                "isDrawer": player_id == drawer,
                "singleStrokeTurn": True,
                "hasGuessed": False,
                "displayWord": "DU BIST DER IMPOSTER" if is_imposter else st["word"],
                "wordLength": len(st["word"]),
                "guessedIds": [],
                "mutators": ["one_stroke"] + [m for m in room.settings.get("mutators", []) if m != "one_stroke"],
                "teamScores": {},
            }

        if room.phase == "vote_player":
            candidates = [room.player_meta(pid) for pid in st["order"] if pid != player_id]
            return {
                "phase": "vote_player",
                "title": "Wer ist der Imposter?",
                "subtitle": "Wähle die Person, die das geheime Wort vermutlich nicht kannte.",
                "candidates": candidates,
                "hasSubmitted": player_id in st["votes"],
                "submittedIds": list(st["votes"].keys()),
                "totalExpected": len(st["order"]),
            }

        if room.phase == "imposter_guess":
            imp = room.player_meta(st["imposterId"])
            return {
                "phase": "imposter_guess",
                "isImposter": is_imposter,
                "imposter": imp,
                "title": "Letzte Chance: Errate das geheime Wort!" if is_imposter else f"{imp['name']} wurde entlarvt!",
                "subtitle": "Triffst du das Wort, gewinnst du trotzdem." if is_imposter else f"Warte darauf, ob {imp['name']} das Wort errät…",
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
                "word": f"{st['word']} — {st['reason']}",
                "entries": [],
                "leaderboard": leaderboard,
                "teamScores": {},
            }

        return {"phase": room.phase}


register_mode(ImposterMode())
