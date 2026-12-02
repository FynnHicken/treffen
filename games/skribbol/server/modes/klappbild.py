"""Klappbild (Exquisite Corpse): Kopf → Körper → Beine mit schmalem Übergangs-Streifen → zusammengesetzte Enthüllung."""
from __future__ import annotations

from typing import List

from ..engine import DrawMode, DrawRoom, is_valid_image, register_mode

SECTIONS = [
    {"id": "head", "title": "Kopf", "subtitle": "Male den Kopf (lass den Hals unten leicht über den Rand ragen!)."},
    {"id": "body", "title": "Körper", "subtitle": "Knüpfe oben am Übergang an und male den Oberkörper."},
    {"id": "legs", "title": "Beine & Füße", "subtitle": "Knüpfe oben am Übergang an und vollende die Figur!"},
]


class KlappbildMode(DrawMode):
    id = "klappbild"
    name = "Klappbild"
    icon = "layers"
    category = "party"
    description = "Jeder malt blind Kopf, Körper oder Beine und sieht nur einen schmalen Übergangs-Streifen des Vorgängers."
    min_players = 1
    default_settings = {"drawSeconds": 50}
    settings_schema = [
        {"key": "drawSeconds", "type": "range", "label": "Malzeit je Teil", "min": 20, "max": 120, "step": 5, "suffix": "s", "default": 50},
    ]

    def start(self, room: DrawRoom) -> None:
        pids = room.active_player_ids()
        if not pids:
            return
        chains = [{"ownerId": pid, "parts": []} for pid in pids]
        room.mode_state = {
            "pids": pids,
            "chains": chains,
            "step": 0,
            "totalSteps": 3,
            "submitted": set(),
            "revealChain": 0,
        }
        room.phase = "draw"
        room.set_deadline(int(room.settings.get("drawSeconds", 50)))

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
            room.phase = "reveal_composite"
            room.set_deadline(None)
        else:
            room.phase = "draw"
            room.set_deadline(int(room.settings.get("drawSeconds", 50)))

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
        sec = SECTIONS[st["step"]]
        chain["parts"].append({
            "section": sec["title"],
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
        if room.phase == "reveal_composite":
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
            sec = SECTIONS[st["step"]]
            prev_img = chain["parts"][-1]["image"] if chain["parts"] else None
            return {
                "phase": "draw",
                "round": st["step"] + 1,
                "totalRounds": st["totalSteps"],
                "prompt": f"Klappbild: {sec['title']}",
                "subtitle": sec["subtitle"],
                "seamImage": prev_img,
                "hasSubmitted": player_id in st["submitted"],
                "submittedIds": list(st["submitted"]),
                "totalExpected": len(st["pids"]),
                "mutators": room.settings.get("mutators", []),
            }

        if room.phase == "reveal_composite":
            chain = st["chains"][st["revealChain"]]
            parts = [
                {
                    "section": p["section"],
                    "image": p["image"],
                    "author": room.player_meta(p["authorId"]),
                }
                for p in chain["parts"]
            ]
            return {
                "phase": "reveal_composite",
                "title": f"Kreatur {st['revealChain'] + 1} / {len(st['chains'])}",
                "chainIndex": st["revealChain"],
                "totalChains": len(st["chains"]),
                "chainOwners": [room.player_meta(c["ownerId"]) for c in st["chains"]],
                "parts": parts,
                "hasNext": st["revealChain"] < len(st["chains"]) - 1,
                "hasPrev": st["revealChain"] > 0,
            }

        return {"phase": room.phase}


register_mode(KlappbildMode())
