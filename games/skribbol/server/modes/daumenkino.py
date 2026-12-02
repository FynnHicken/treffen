"""Daumenkino (Animation): Jeder malt den nächsten Frame mit durchscheinendem Vorgängerbild (Onion Skin) → Schleifen-Animation."""
from __future__ import annotations

import random
from typing import List

from ..engine import DrawMode, DrawRoom, is_valid_image, register_mode

ANIM_PROMPTS = [
    "Rakete startet ins All",
    "Katze springt über einen Zaun",
    "Vulkan bricht aus",
    "Blume wächst und blüht auf",
    "Fisch wird von einem Hai gejagt",
    "Schneemann schmilzt in der Sonne",
    "UFO entführt eine Kuh",
    "Männchen tanzt Breakdance",
    "Drache spuckt Feuer",
    "Fußball fliegt ins Tor",
]


class DaumenkinoMode(DrawMode):
    id = "daumenkino"
    name = "Daumenkino"
    icon = "film"
    category = "party"
    description = "Jeder malt den nächsten Frame mit leicht durchscheinendem Vorgängerbild – am Ende läuft eure Animation!"
    min_players = 1
    default_settings = {"drawSeconds": 40, "frames": 4}
    settings_schema = [
        {"key": "drawSeconds", "type": "range", "label": "Zeit pro Frame", "min": 15, "max": 90, "step": 5, "suffix": "s", "default": 40},
        {"key": "frames", "type": "range", "label": "Frames pro Film", "min": 3, "max": 6, "step": 1, "suffix": "", "default": 4},
    ]

    def start(self, room: DrawRoom) -> None:
        pids = room.active_player_ids()
        if not pids:
            return
        total_frames = int(room.settings.get("frames", 4))
        prompts = random.sample(ANIM_PROMPTS, min(len(pids), len(ANIM_PROMPTS)))
        while len(prompts) < len(pids):
            prompts.append(random.choice(ANIM_PROMPTS))

        chains = [
            {"ownerId": pid, "prompt": prompts[idx], "frames": []}
            for idx, pid in enumerate(pids)
        ]
        room.mode_state = {
            "pids": pids,
            "chains": chains,
            "step": 0,
            "totalSteps": total_frames,
            "submitted": set(),
            "revealChain": 0,
        }
        room.phase = "draw"
        room.set_deadline(int(room.settings.get("drawSeconds", 40)))

    def _chain_index_for(self, st: dict, player_id: str) -> int:
        pids: List[str] = st["pids"]
        if player_id not in pids:
            return 0
        return (pids.index(player_id) + st["step"]) % len(pids)

    def _advance(self, room: DrawRoom) -> None:
        st = room.mode_state
        st["step"] += 1
        st["submitted"] = set()
        if st["step"] >= st["totalSteps"]:
            st["revealChain"] = 0
            room.phase = "reveal_flipbook"
            room.set_deadline(None)
        else:
            room.phase = "draw"
            room.set_deadline(int(room.settings.get("drawSeconds", 40)))

    def on_submit(self, room: DrawRoom, player_id: str, payload: dict) -> bool:
        if room.phase != "draw":
            return False
        st = room.mode_state
        if player_id not in st["pids"] or player_id in st["submitted"]:
            return False
        img = payload.get("image")
        if not is_valid_image(img):
            return False

        chain = st["chains"][self._chain_index_for(st, player_id)]
        chain["frames"].append({
            "frame": st["step"] + 1,
            "authorId": player_id,
            "image": img,
        })
        st["submitted"].add(player_id)

        active = [pid for pid in st["pids"] if pid in room.players and room.players[pid].connected]
        if active and all(pid in st["submitted"] for pid in active):
            self._advance(room)
        return True

    def on_action(self, room: DrawRoom, player_id: str, action: dict) -> bool:
        if not room.is_host(player_id):
            return False
        act = action.get("action")
        st = room.mode_state
        if room.phase == "draw" and act == "force_next":
            self._advance(room)
            return True
        if room.phase == "reveal_flipbook":
            n = len(st["chains"])
            if act == "reveal_next" and st["revealChain"] < n - 1:
                st["revealChain"] += 1
                return True
            if act == "reveal_prev" and st["revealChain"] > 0:
                st["revealChain"] -= 1
                return True
            if act == "select_chain":
                idx = int(action.get("chainIndex", 0))
                if 0 <= idx < n:
                    st["revealChain"] = idx
                    return True
        return False

    def on_timeout(self, room: DrawRoom) -> bool:
        if room.phase == "draw":
            self._advance(room)
            return True
        return False

    def view_for(self, room: DrawRoom, player_id: str) -> dict:
        st = room.mode_state
        if room.phase == "draw":
            chain = st["chains"][self._chain_index_for(st, player_id)]
            prev_img = chain["frames"][-1]["image"] if chain["frames"] else None
            return {
                "phase": "draw",
                "round": st["step"] + 1,
                "totalRounds": st["totalSteps"],
                "prompt": f"Frame {st['step'] + 1}/{st['totalSteps']}: {chain['prompt']}",
                "subtitle": "Starte die Szene!" if st["step"] == 0 else "Zeichne den nächsten Bewegungs-Schritt über die durchscheinende Vorlage.",
                "onionSkinImage": prev_img,
                "hasSubmitted": player_id in st["submitted"],
                "submittedIds": list(st["submitted"]),
                "totalExpected": len(st["pids"]),
                "mutators": room.settings.get("mutators", []),
            }

        if room.phase == "reveal_flipbook":
            chain = st["chains"][st["revealChain"]]
            frames = [
                {
                    "frame": f["frame"],
                    "image": f["image"],
                    "author": room.player_meta(f["authorId"]),
                }
                for f in chain["frames"]
            ]
            return {
                "phase": "reveal_flipbook",
                "title": f"Film {st['revealChain'] + 1} / {len(st['chains'])}: {chain['prompt']}",
                "chainIndex": st["revealChain"],
                "totalChains": len(st["chains"]),
                "chainOwners": [room.player_meta(c["ownerId"]) for c in st["chains"]],
                "frames": frames,
                "hasNext": st["revealChain"] < len(st["chains"]) - 1,
                "hasPrev": st["revealChain"] > 0,
            }

        return {"phase": room.phase}


register_mode(DaumenkinoMode())
