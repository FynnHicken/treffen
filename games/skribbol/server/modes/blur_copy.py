"""Blur-Kopie Modus: Jemand malt ein Wort → Bild wird geblurred → der nächste malt es nach → Album-Reveal."""
from __future__ import annotations

from typing import Dict, List

from ..engine import DrawMode, DrawRoom, is_valid_image, register_mode
from ..words import pick_words


class BlurCopyMode(DrawMode):
    id = "blur_copy"
    name = "Blur-Kopie"
    icon = "droplet"
    category = "party"
    description = "Runde 1 malt ein Wort, danach wird jedes Bild stark geblurred weitergereicht und nachgemalt."
    min_players = 1
    default_settings = {"drawSeconds": 55, "blurPx": 14}
    settings_schema = [
        {"key": "drawSeconds", "type": "range", "label": "Malzeit", "min": 20, "max": 120, "step": 5, "suffix": "s", "default": 55},
        {"key": "blurPx", "type": "range", "label": "Blur-Stärke", "min": 6, "max": 28, "step": 2, "suffix": "px", "default": 14},
    ]

    def start(self, room: DrawRoom) -> None:
        pids = room.active_player_ids()
        if not pids:
            return
        # Mindestens 2 Schritte (auch im Solo-Test!), bei 2..5 Spielern genau Spielerzahl Schritte (max 4)
        total_steps = max(2, min(4, len(pids)))
        words = pick_words(len(pids))
        chains = []
        for idx, pid in enumerate(pids):
            chains.append({
                "ownerId": pid,
                "originalWord": words[idx],
                "steps": [],  # list of { kind: "draw", authorId, image, blurUsed }
            })
        room.mode_state = {
            "pids": pids,
            "chains": chains,
            "step": 0,
            "totalSteps": total_steps,
            "submitted": set(),
            "revealChain": 0,
            "revealStep": 0,
        }
        room.phase = "draw"
        room.set_deadline(int(room.settings.get("drawSeconds", 55)))

    def _chain_index_for(self, st: dict, player_id: str) -> int:
        pids: List[str] = st["pids"]
        if player_id not in pids:
            return 0
        p_idx = pids.index(player_id)
        return (p_idx + st["step"]) % len(pids)

    def _advance_step(self, room: DrawRoom) -> None:
        st = room.mode_state
        st["step"] += 1
        st["submitted"] = set()
        if st["step"] >= st["totalSteps"]:
            st["revealChain"] = 0
            st["revealStep"] = 0
            room.phase = "reveal"
            room.set_deadline(None)
        else:
            room.phase = "draw"
            room.set_deadline(int(room.settings.get("drawSeconds", 55)))

    def on_submit(self, room: DrawRoom, player_id: str, payload: dict) -> bool:
        if room.phase != "draw":
            return False
        st = room.mode_state
        if player_id not in st["pids"] or player_id in st["submitted"]:
            return False
        img = payload.get("image")
        if not is_valid_image(img):
            return False

        chain_idx = self._chain_index_for(st, player_id)
        blur_px = 0 if st["step"] == 0 else int(room.settings.get("blurPx", 14))
        st["chains"][chain_idx]["steps"].append({
            "kind": "draw",
            "authorId": player_id,
            "image": img,
            "blurUsed": blur_px,
        })
        st["submitted"].add(player_id)

        active = [pid for pid in st["pids"] if pid in room.players and room.players[pid].connected]
        if active and all(pid in st["submitted"] for pid in active):
            self._advance_step(room)
        return True

    def on_action(self, room: DrawRoom, player_id: str, action: dict) -> bool:
        if not room.is_host(player_id):
            return False
        act = action.get("action")
        st = room.mode_state
        if room.phase == "draw" and act == "force_next":
            self._advance_step(room)
            return True
        if room.phase == "reveal":
            chains = st["chains"]
            cur_chain = chains[st["revealChain"]]
            max_step = len(cur_chain["steps"])
            if act == "reveal_next":
                if st["revealStep"] < max_step:
                    st["revealStep"] += 1
                elif st["revealChain"] < len(chains) - 1:
                    st["revealChain"] += 1
                    st["revealStep"] = 0
                return True
            if act == "reveal_prev":
                if st["revealStep"] > 0:
                    st["revealStep"] -= 1
                elif st["revealChain"] > 0:
                    st["revealChain"] -= 1
                    st["revealStep"] = len(chains[st["revealChain"]]["steps"])
                return True
            if act == "select_chain":
                idx = int(action.get("chainIndex", 0))
                if 0 <= idx < len(chains):
                    st["revealChain"] = idx
                    st["revealStep"] = len(chains[idx]["steps"])
                return True
        return False

    def on_timeout(self, room: DrawRoom) -> bool:
        if room.phase == "draw":
            self._advance_step(room)
            return True
        return False

    def view_for(self, room: DrawRoom, player_id: str) -> dict:
        st = room.mode_state
        if room.phase == "draw":
            chain_idx = self._chain_index_for(st, player_id)
            chain = st["chains"][chain_idx]
            step = st["step"]
            blur_px = int(room.settings.get("blurPx", 14))
            ref_img = None
            prompt = None
            subtitle = ""
            if step == 0:
                prompt = chain["originalWord"]
                subtitle = "Runde 1 – male dieses Wort möglichst klar!"
            else:
                prev = chain["steps"][-1] if chain["steps"] else None
                ref_img = prev["image"] if prev else None
                subtitle = "Male das verschwommene Bild so genau wie möglich nach!"
            return {
                "phase": "draw",
                "round": step + 1,
                "totalRounds": st["totalSteps"],
                "prompt": prompt,
                "subtitle": subtitle,
                "referenceImage": ref_img,
                "blurPx": blur_px if ref_img else 0,
                "hasSubmitted": player_id in st["submitted"],
                "submittedIds": list(st["submitted"]),
                "totalExpected": len(st["pids"]),
                "mutators": room.settings.get("mutators", []),
            }

        if room.phase == "reveal":
            chain = st["chains"][st["revealChain"]]
            visible_steps = []
            # Schritt 0 ist immer das Ausgangswort
            visible_steps.append({
                "kind": "text",
                "label": "Ausgangswort",
                "text": chain["originalWord"],
                "author": room.player_meta(chain["ownerId"]),
            })
            for idx, s in enumerate(chain["steps"][: st["revealStep"]]):
                visible_steps.append({
                    "kind": "draw",
                    "label": "Original" if idx == 0 else f"Blur-Kopie #{idx} ({s['blurUsed']}px)",
                    "image": s["image"],
                    "author": room.player_meta(s["authorId"]),
                })
            return {
                "phase": "reveal",
                "title": f"Album {st['revealChain'] + 1} / {len(st['chains'])}",
                "chainIndex": st["revealChain"],
                "totalChains": len(st["chains"]),
                "chainOwners": [room.player_meta(c["ownerId"]) for c in st["chains"]],
                "items": visible_steps,
                "hasNext": (st["revealStep"] < len(chain["steps"])) or (st["revealChain"] < len(st["chains"]) - 1),
                "hasPrev": st["revealStep"] > 0 or st["revealChain"] > 0,
            }

        return {"phase": room.phase}


register_mode(BlurCopyMode())
