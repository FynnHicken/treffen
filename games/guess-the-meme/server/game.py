"""Hitster-Spiellogik für Guess the Meme (Meme-Timeline)."""

from __future__ import annotations

import asyncio
import random
import time
import uuid
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Set

from memes import get_deck

AVATAR_COLORS = [
    "#f59e0b", "#ec4899", "#38bdf8", "#a855f7",
    "#22c55e", "#ef4444", "#14b8a6", "#f97316",
    "#6366f1", "#eab308", "#fb7185", "#06b6d4",
]

STEAL_SECONDS = 10.0
MAX_TOKENS = 5


def is_slot_valid(timeline: List[dict], slot: int, year: int) -> bool:
    """Prüft, ob `year` an Position `slot` (0..len) korrekt eingeordnet ist.
    Gleiche Jahre zählen wie im echten Hitster immer als richtig (<=).
    """
    if slot < 0 or slot > len(timeline):
        return False
    left_ok = slot == 0 or int(timeline[slot - 1]["year"]) <= year
    right_ok = slot == len(timeline) or year <= int(timeline[slot]["year"])
    return left_ok and right_ok


def insert_sorted(timeline: List[dict], card: dict) -> int:
    """Fügt eine Karte chronologisch (nach Jahr) in die Timeline ein und liefert den Index."""
    y = int(card["year"])
    idx = 0
    while idx < len(timeline) and int(timeline[idx]["year"]) <= y:
        idx += 1
    timeline.insert(idx, card)
    return idx


def public_card(card: dict, reveal: bool) -> dict:
    """Maskiert Jahr und Fun-Fact, solange die Karte noch nicht aufgelöst ist."""
    base = {
        "id": card["id"],
        "title": card["title"],
        "hint": card["hint"],
        "category": card["category"],
        "emoji": card["emoji"],
        "accent": card["accent"],
        "image": card["image"],
    }
    if reveal:
        base["year"] = card["year"]
        base["fact"] = card["fact"]
    return base


@dataclass
class Player:
    id: str
    name: str
    color: str
    timeline: List[dict] = field(default_factory=list)
    tokens: int = 2
    streak: int = 0
    connected: bool = True

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "color": self.color,
            "timeline": [public_card(c, reveal=True) for c in self.timeline],
            "cardCount": len(self.timeline),
            "tokens": self.tokens,
            "streak": self.streak,
            "connected": self.connected,
        }


class MemeRoom:
    def __init__(self, room_code: str):
        self.room_code = room_code
        self.players: Dict[str, Player] = {}
        self.order: List[str] = []
        self.host_id: Optional[str] = None
        self.settings = {
            "targetCards": 10,
            "allowSteal": True,
            "era": "all",
        }
        self.phase: str = "lobby"  # lobby | placing | steal | reveal | finished
        self.deck: List[dict] = []
        self.discard: List[dict] = []
        self.turn_index: int = 0
        self.round_number: int = 0
        self.current_card: Optional[dict] = None
        self.placed_slot: Optional[int] = None
        self.steals: Dict[str, int] = {}
        self.steal_order: List[str] = []
        self.steal_passed: Set[str] = set()
        self.steal_deadline: Optional[float] = None
        self.last_result: Optional[dict] = None
        self.winner_id: Optional[str] = None
        self._steal_task: Optional[asyncio.Task] = None
        self._on_change = None  # async callback(room)

    def _cancel_steal_timer(self) -> None:
        if self._steal_task and not self._steal_task.done():
            self._steal_task.cancel()
        self._steal_task = None
        self.steal_deadline = None

    def add_or_reconnect(self, name: str, player_id: Optional[str] = None) -> Player:
        clean_name = (name or "Gast").strip()[:24] or "Gast"
        # 1. Reconnect über player_id
        if player_id and player_id in self.players:
            p = self.players[player_id]
            p.connected = True
            if clean_name:
                p.name = clean_name
            return p
        # 2. Reconnect über gleichen Namen, falls getrennt
        for p in self.players.values():
            if p.name.lower() == clean_name.lower() and not p.connected:
                p.connected = True
                return p
        # 3. Neuer Spieler
        pid = player_id or uuid.uuid4().hex[:10]
        color = AVATAR_COLORS[len(self.players) % len(AVATAR_COLORS)]
        p = Player(
            id=pid,
            name=clean_name,
            color=color,
            tokens=2 if self.settings["allowSteal"] else 0,
        )
        # Falls Spiel schon läuft: Nachzügler bekommt 1 Startkarte
        if self.phase != "lobby" and self.deck:
            p.timeline.append(self._draw_card())
        self.players[pid] = p
        self.order.append(pid)
        if not self.host_id or self.host_id not in self.players:
            self.host_id = pid
        return p

    def mark_disconnected(self, player_id: str) -> None:
        p = self.players.get(player_id)
        if not p:
            return
        p.connected = False
        # Wenn Host weg ist, an nächsten verbundenen Spieler übergeben
        if self.host_id == player_id:
            nxt = next((pid for pid in self.order if self.players[pid].connected), None)
            if nxt:
                self.host_id = nxt

    def active_player_id(self) -> Optional[str]:
        if not self.order:
            return None
        return self.order[self.turn_index % len(self.order)]

    def _draw_card(self) -> Optional[dict]:
        if not self.deck and self.discard:
            self.deck = list(self.discard)
            self.discard.clear()
            random.shuffle(self.deck)
        if not self.deck:
            return None
        return self.deck.pop()

    def update_settings(self, player_id: str, patch: dict) -> Optional[str]:
        if player_id != self.host_id or self.phase != "lobby":
            return "Nur der Host kann in der Lobby Einstellungen ändern."
        if "targetCards" in patch:
            val = int(patch["targetCards"])
            if val in (5, 7, 10, 12):
                self.settings["targetCards"] = val
        if "allowSteal" in patch:
            self.settings["allowSteal"] = bool(patch["allowSteal"])
        if "era" in patch and patch["era"] in ("all", "classic", "modern"):
            self.settings["era"] = patch["era"]
        return None

    def start_game(self, player_id: str) -> Optional[str]:
        if player_id != self.host_id:
            return "Nur der Host kann das Spiel starten."
        if not self.order:
            return "Mindestens 1 Spieler nötig."
        self._cancel_steal_timer()
        self.deck = get_deck(self.settings["era"])
        random.shuffle(self.deck)
        self.discard = []
        self.round_number = 1
        self.turn_index = 0
        self.placed_slot = None
        self.steals = {}
        self.steal_order = []
        self.steal_passed = set()
        self.last_result = None
        self.winner_id = None

        # Verbundene Spieler nach vorne sortieren
        connected_ids = [pid for pid in self.order if self.players[pid].connected]
        disconnected_ids = [pid for pid in self.order if not self.players[pid].connected]
        self.order = connected_ids + disconnected_ids

        start_tokens = 2 if self.settings["allowSteal"] else 0
        for pid in self.order:
            p = self.players[pid]
            p.timeline = []
            p.tokens = start_tokens
            p.streak = 0
            starter = self._draw_card()
            if starter:
                p.timeline.append(starter)

        self.current_card = self._draw_card()
        if not self.current_card:
            return "Nicht genügend Meme-Karten im Deck."
        self.phase = "placing"
        return None

    def skip_card(self, player_id: str) -> Optional[str]:
        if self.phase != "placing" or player_id != self.active_player_id():
            return "Du bist gerade nicht am Zug."
        p = self.players[player_id]
        if p.tokens < 1:
            return "Du hast keine Tokens mehr zum Überspringen."
        if not self.deck:
            return "Keine Karten mehr im Stapel."
        p.tokens -= 1
        if self.current_card:
            self.discard.append(self.current_card)
        self.current_card = self._draw_card()
        return None

    def place_card(self, player_id: str, slot: int) -> Optional[str]:
        if self.phase != "placing" or player_id != self.active_player_id():
            return "Du bist gerade nicht am Zug."
        p = self.players[player_id]
        if slot < 0 or slot > len(p.timeline):
            return "Ungültige Position in der Timeline."
        self.placed_slot = slot
        self.steals = {}
        self.steal_order = []
        self.steal_passed = set()

        # Prüfen, ob andere verbundene Spieler mit Tokens dazwischenfunken können
        other_with_tokens = [
            pid for pid in self.order
            if pid != player_id and self.players[pid].connected and self.players[pid].tokens > 0
        ]
        if self.settings["allowSteal"] and other_with_tokens:
            self.phase = "steal"
            self.steal_deadline = time.time() + STEAL_SECONDS
            self._start_steal_timer()
        else:
            self._resolve_turn()
        return None

    def _start_steal_timer(self) -> None:
        self._cancel_steal_timer()
        self.steal_deadline = time.time() + STEAL_SECONDS

        async def _countdown():
            try:
                await asyncio.sleep(STEAL_SECONDS)
                if self.phase == "steal":
                    self._resolve_turn()
                    if self._on_change:
                        await self._on_change(self)
            except asyncio.CancelledError:
                pass

        self._steal_task = asyncio.create_task(_countdown())

    def steal_card(self, player_id: str, slot: int) -> Optional[str]:
        if self.phase != "steal":
            return "Dazwischenfunken ist gerade nicht aktiv."
        active_id = self.active_player_id()
        if player_id == active_id:
            return "Du kannst dir nicht selbst dazwischenfunken."
        p = self.players.get(player_id)
        if not p or p.tokens < 1:
            return "Du hast keine Tokens mehr."
        if player_id in self.steals:
            return "Du hast bereits einen Tipp abgegeben."
        active = self.players[active_id]
        if slot < 0 or slot > len(active.timeline) or slot == self.placed_slot:
            return "Wähle eine andere Position als der aktive Spieler."
        if slot in self.steals.values():
            return "Auf diese Position hat schon jemand gesetzt."
        p.tokens -= 1
        self.steals[player_id] = slot
        self.steal_order.append(player_id)
        self.steal_passed.add(player_id)
        self._check_steal_done()
        return None

    def pass_steal(self, player_id: str) -> Optional[str]:
        if self.phase != "steal":
            return None
        if player_id == self.active_player_id():
            return None
        self.steal_passed.add(player_id)
        self._check_steal_done()
        return None

    def _check_steal_done(self) -> None:
        active_id = self.active_player_id()
        eligible = [
            pid for pid in self.order
            if pid != active_id and self.players[pid].connected and (self.players[pid].tokens > 0 or pid in self.steals)
        ]
        if all(pid in self.steal_passed for pid in eligible):
            self._cancel_steal_timer()
            self._resolve_turn()

    def _resolve_turn(self) -> None:
        self._cancel_steal_timer()
        active_id = self.active_player_id()
        active = self.players[active_id]
        card = self.current_card
        year = int(card["year"])
        slot = int(self.placed_slot)

        correct = is_slot_valid(active.timeline, slot, year)
        winner_id: Optional[str] = None
        stolen = False
        inserted_at: Optional[int] = None
        bonus_token = False

        steal_attempts = []
        for sid in self.steal_order:
            s_slot = self.steals[sid]
            s_ok = is_slot_valid(active.timeline, s_slot, year)
            steal_attempts.append({
                "playerId": sid,
                "playerName": self.players[sid].name,
                "slot": s_slot,
                "correct": s_ok,
            })

        if correct:
            inserted_at = insert_sorted(active.timeline, card)
            winner_id = active.id
            active.streak += 1
            if self.settings["allowSteal"] and active.streak % 3 == 0 and active.tokens < MAX_TOKENS:
                active.tokens += 1
                bonus_token = True
        else:
            active.streak = 0
            # Hat ein Dazwischenfunker die richtige Lücke getroffen?
            steal_winner = next((a["playerId"] for a in steal_attempts if a["correct"]), None)
            if steal_winner:
                thief = self.players[steal_winner]
                inserted_at = insert_sorted(thief.timeline, card)
                winner_id = thief.id
                stolen = True
            else:
                self.discard.append(card)

        self.last_result = {
            "correct": correct,
            "stolen": stolen,
            "bonusToken": bonus_token,
            "activePlayerId": active.id,
            "activePlayerName": active.name,
            "placedSlot": slot,
            "insertedAt": inserted_at,
            "winnerId": winner_id,
            "winnerName": self.players[winner_id].name if winner_id else None,
            "card": public_card(card, reveal=True),
            "stealAttempts": steal_attempts,
        }

        # Siegbedingung prüfen
        target = self.settings["targetCards"]
        if winner_id and len(self.players[winner_id].timeline) >= target:
            self.winner_id = winner_id
            self.phase = "finished"
        else:
            self.phase = "reveal"

    def next_turn(self, player_id: str) -> Optional[str]:
        if self.phase != "reveal":
            return "Gerade keine Auflösung aktiv."
        if player_id not in (self.host_id, self.active_player_id()):
            return "Nur der aktive Spieler oder Host kann weiterschalten."

        # Nächster verbundener Spieler
        n = len(self.order)
        for step in range(1, n + 1):
            cand_idx = (self.turn_index + step) % n
            if self.players[self.order[cand_idx]].connected:
                self.turn_index = cand_idx
                break
        else:
            self.turn_index = (self.turn_index + 1) % n

        self.round_number += 1
        self.placed_slot = None
        self.steals = {}
        self.steal_order = []
        self.steal_passed = set()
        self.last_result = None
        self.current_card = self._draw_card()

        if not self.current_card:
            # Deck komplett leer -> wer am meisten Karten hat, gewinnt
            best = max(self.players.values(), key=lambda pl: len(pl.timeline))
            self.winner_id = best.id
            self.phase = "finished"
            return None

        self.phase = "placing"
        return None

    def back_to_lobby(self, player_id: str) -> Optional[str]:
        if player_id != self.host_id:
            return "Nur der Host kann zurück in die Lobby."
        self._cancel_steal_timer()
        self.phase = "lobby"
        self.current_card = None
        self.last_result = None
        self.winner_id = None
        return None

    def serialize(self) -> dict:
        active_id = self.active_player_id()
        reveal = self.phase in ("reveal", "finished")
        return {
            "roomCode": self.room_code,
            "phase": self.phase,
            "hostId": self.host_id,
            "settings": self.settings,
            "roundNumber": self.round_number,
            "deckCount": len(self.deck),
            "activePlayerId": active_id,
            "players": [self.players[pid].to_dict() for pid in self.order if pid in self.players],
            "currentCard": public_card(self.current_card, reveal=reveal) if self.current_card else None,
            "placedSlot": self.placed_slot,
            "steals": [
                {
                    "playerId": sid,
                    "playerName": self.players[sid].name,
                    "color": self.players[sid].color,
                    "slot": self.steals[sid],
                }
                for sid in self.steal_order
            ],
            "stealPassed": list(self.steal_passed),
            "stealRemainingMs": max(0, int((self.steal_deadline - time.time()) * 1000)) if self.steal_deadline else 0,
            "lastResult": self.last_result,
            "winnerId": self.winner_id,
        }
