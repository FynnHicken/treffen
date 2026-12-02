"""Stille Post (Gartic Phone): Satz ausdenken → Malen → Raten → Malen → gemeinsamer Album-Reveal."""
from __future__ import annotations

from typing import List

from ..engine import DrawMode, DrawRoom, is_valid_image, register_mode
from ..words import pick_fun_prompt


class StillePostMode(DrawMode):
    id = "stille_post"
    name = "Stille Post"
    icon = "message-circle"
    category = "party"
    description = "Jeder denkt sich einen Satz aus, der nächste malt ihn, der übernächste rät – bis zum Album-Reveal."
    min_players = 1
    default_settings = {"drawSeconds": 60}
    settings_schema = [
        {"key": "drawSeconds", "type": "range", "label": "Malzeit", "min": 25, "max": 120, "step": 5, "suffix": "s", "default": 60},
    ]

    def start(self, room: DrawRoom) -> None:
        pids = room.active_player_ids()
        if not pids:
            return
        # Ablauf: prompt (0) -> draw (1) -> guess (2) -> [draw (3) -> guess (4)...]
        # Mindestens 3 Schritte (Prompt -> Malen -> Raten), bei größeren Gruppen bis 5 Schritte
        n = len(pids)
        total_steps = 3 if n <= 3 else min(5, n if n % 2 == 1 else n - 1)
        chains = [{"ownerId": pid, "steps": []} for pid in pids]
        room.mode_state = {
            "pids": pids,
            "chains": chains,
            "step": 0,
            "totalSteps": total_steps,
            "submitted": set(),
            "revealChain": 0,
            "revealStep": 1,
        }
        room.phase = "prompt"
        room.set_deadline(45)

    def _chain_index_for(self, st: dict, player_id: str) -> int:
        pids: List[str] = st["pids"]
        if player_id not in pids:
            return 0
        return (pids.index(player_id) + st["step"]) % len(pids)

    def _step_phase(self, step: int) -> str:
        if step == 0:
            return "prompt"
        return "draw" if step % 2 == 1 else "guess"

    def _fill_missing(self, room: DrawRoom) -> None:
        st = room.mode_state
        phase = self._step_phase(st["step"])
        for pid in st["pids"]:
            if pid in st["submitted"]:
                continue
            chain = st["chains"][self._chain_index_for(st, pid)]
            if phase == "prompt":
                chain["steps"].append({"kind": "text", "authorId": pid, "text": pick_fun_prompt()})
            elif phase == "guess":
                chain["steps"].append({"kind": "text", "authorId": pid, "text": "??? (Zeit abgelaufen)"})

    def _advance_step(self, room: DrawRoom) -> None:
        self._fill_missing(room)
        st = room.mode_state
        st["step"] += 1
        st["submitted"] = set()
        if st["step"] >= st["totalSteps"]:
            st["revealChain"] = 0
            st["revealStep"] = 1
            room.phase = "reveal"
            room.set_deadline(None)
        else:
            next_phase = self._step_phase(st["step"])
            room.phase = next_phase
            if next_phase == "draw":
                room.set_deadline(int(room.settings.get("drawSeconds", 60)))
            else:
                room.set_deadline(40)

    def on_submit(self, room: DrawRoom, player_id: str, payload: dict) -> bool:
        st = room.mode_state
        if player_id not in st["pids"] or player_id in st["submitted"]:
            return False

        chain = st["chains"][self._chain_index_for(st, player_id)]
        if room.phase in ("prompt", "guess"):
            text = str(payload.get("text") or "").strip()[:100]
            if not text:
                return False
            chain["steps"].append({"kind": "text", "authorId": player_id, "text": text})
            st["submitted"].add(player_id)
        elif room.phase == "draw":
            img = payload.get("image")
            if not is_valid_image(img):
                return False
            chain["steps"].append({"kind": "draw", "authorId": player_id, "image": img})
            st["submitted"].add(player_id)
        else:
            return False

        active = [pid for pid in st["pids"] if pid in room.players and room.players[pid].connected]
        if active and all(pid in st["submitted"] for pid in active):
            self._advance_step(room)
        return True

    def on_action(self, room: DrawRoom, player_id: str, action: dict) -> bool:
        if not room.is_host(player_id):
            return False
        act = action.get("action")
        st = room.mode_state
        if room.phase in ("prompt", "draw", "guess") and act == "force_next":
            self._advance_step(room)
            return True
        if room.phase == "reveal":
            chains = st["chains"]
            cur = chains[st["revealChain"]]
            max_step = len(cur["steps"])
            if act == "reveal_next":
                if st["revealStep"] < max_step:
                    st["revealStep"] += 1
                elif st["revealChain"] < len(chains) - 1:
                    st["revealChain"] += 1
                    st["revealStep"] = 1
                return True
            if act == "reveal_prev":
                if st["revealStep"] > 1:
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
        if room.phase in ("prompt", "draw", "guess"):
            self._advance_step(room)
            return True
        return False

    def view_for(self, room: DrawRoom, player_id: str) -> dict:
        st = room.mode_state
        if room.phase == "prompt":
            return {
                "phase": "prompt",
                "round": 1,
                "totalRounds": st["totalSteps"],
                "title": "Denk dir einen lustigen Satz aus!",
                "placeholder": "z. B. Ein wütender Pinguin auf einem Skateboard",
                "suggestion": pick_fun_prompt(),
                "hasSubmitted": player_id in st["submitted"],
                "submittedIds": list(st["submitted"]),
                "totalExpected": len(st["pids"]),
            }

        if room.phase == "draw":
            chain = st["chains"][self._chain_index_for(st, player_id)]
            prev = chain["steps"][-1] if chain["steps"] else {"text": pick_fun_prompt()}
            return {
                "phase": "draw",
                "round": st["step"] + 1,
                "totalRounds": st["totalSteps"],
                "prompt": prev.get("text", "Überraschung!"),
                "subtitle": "Male genau das, was oben steht!",
                "hasSubmitted": player_id in st["submitted"],
                "submittedIds": list(st["submitted"]),
                "totalExpected": len(st["pids"]),
                "mutators": room.settings.get("mutators", []),
            }

        if room.phase == "guess":
            chain = st["chains"][self._chain_index_for(st, player_id)]
            prev = chain["steps"][-1] if chain["steps"] else {}
            return {
                "phase": "guess",
                "round": st["step"] + 1,
                "totalRounds": st["totalSteps"],
                "title": "Was soll das darstellen?",
                "image": prev.get("image"),
                "hasSubmitted": player_id in st["submitted"],
                "submittedIds": list(st["submitted"]),
                "totalExpected": len(st["pids"]),
            }

        if room.phase == "reveal":
            chain = st["chains"][st["revealChain"]]
            items = []
            for idx, s in enumerate(chain["steps"][: st["revealStep"]]):
                if s["kind"] == "text":
                    items.append({
                        "kind": "text",
                        "label": "Ausgangssatz" if idx == 0 else "Geraten",
                        "text": s["text"],
                        "author": room.player_meta(s["authorId"]),
                    })
                else:
                    items.append({
                        "kind": "draw",
                        "label": "Gemalt",
                        "image": s["image"],
                        "author": room.player_meta(s["authorId"]),
                    })
            return {
                "phase": "reveal",
                "title": f"Album {st['revealChain'] + 1} / {len(st['chains'])}",
                "chainIndex": st["revealChain"],
                "totalChains": len(st["chains"]),
                "chainOwners": [room.player_meta(c["ownerId"]) for c in st["chains"]],
                "items": items,
                "hasNext": (st["revealStep"] < len(chain["steps"])) or (st["revealChain"] < len(st["chains"]) - 1),
                "hasPrev": st["revealStep"] > 1 or st["revealChain"] > 0,
            }

        return {"phase": room.phase}


register_mode(StillePostMode())
