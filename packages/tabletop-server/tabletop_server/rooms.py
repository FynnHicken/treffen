"""Räume, Sitzplätze und Mitglieder am Spieltisch – spielneutral.

Protokoll (Server → Client):
  SNAPSHOT {seq, you, state}        voller Zustand (beim Verbinden; Client ersetzt seinen Stand)
  EVENT    {seq, event: {type, …}}  Änderung; seq zählt lückenlos hoch, Lücke → Client fordert SNAPSHOT
  PRESENCE_BATCH {p: {id: Zeiger}}  Zeiger/„hält etwas“ eines anderen Mitglieds (ungeprüft, nicht gespeichert)
  ERROR    {code, message}          nur an den Absender
"""
import copy
import random
import re
import time
from typing import Dict, List, Optional

from .rules import as_game_rules
from .seating import Seating, seating as make_seating
from .version import ENGINE_VERSION

NAME_MAX = 24
_UNSAFE = re.compile(r"[<>\"'`&\x00-\x1f]")


def clean_text(value, max_len: int, fallback: str = "") -> str:
    if not isinstance(value, str):
        return fallback
    cleaned = _UNSAFE.sub("", value).strip()[:max_len]
    return cleaned or fallback


class Variant:
    """Eine Spielart eines Spiels mit eigenem Brett, eigenen Plätzen und eigenen Regeln (ab Engine 2.1).

    Beispiele: Mensch für 4 / 6 / 8, Schach klassisch / im Team / Tandem / zu viert.
    layout: {"fields": {id: {x, z, kind, color?}}, "pieces": {id: {kind, seat, field}},
             "dice": {"count": 1, "sides": 6}}
      - Felder sind Ablageplätze mit Tisch-Koordinaten (Mitte = 0,0; Platz 0 sitzt bei +z).
      - Figuren gehören einem Sitzplatz (`seat`) und stehen anfangs auf `field`.
    seat_angles: Lage der Plätze um den Tisch in Grad (0 = unten, im Uhrzeigersinn von oben gesehen; 90 = links).
      Jeder rückt an die nächste Tischseite; so sitzen Partner nebeneinander (Teamschach, Tandem).
    table, sides, seating: Tischform und Sitzordnung (Engine 2.10, seating.py): table=(Breite, Tiefe),
      sides=(vorn, links, hinten, rechts), oder eine fertige `seating(…)`, wenn das Layout sie auch braucht.
    players: (von, bis) – bei „automatisch“ wählt der Tisch die kleinste Variante, in die alle Sitzenden passen.
    seat_names: Name jedes Platzes („Weiß“, „Rot“ …) – zeigt der Tisch in Statuszeile, Siegerehrung, an leeren Plätzen.
    min_players: so viele müssen sitzen (Menschen + Computer), damit es losgeht (Standard: GameDef.min_players).
    lobby: ein Satz für die Lobby („Weiß sitzt vorn …“) – der Tisch zeigt ihn dem Host über dem Start-Knopf.
    """

    def __init__(self, variant_id: str, title: str, seat_colors: List[str], layout: Optional[dict] = None,
                 rules=None, seat_angles: Optional[List[float]] = None, players: Optional[tuple] = None, hint: str = "",
                 seat_names: Optional[List[str]] = None, min_players: Optional[int] = None, lobby: str = "",
                 table: Optional[tuple] = None, sides: Optional[tuple] = None, seating: Optional[Seating] = None):
        self.id = variant_id
        self.title = title
        self.seat_colors = list(seat_colors)   # Länge = Anzahl Sitzplätze
        self.layout = layout or {"fields": {}, "pieces": {}}
        self.rules = as_game_rules(rules)      # immer API 2 (oder None)
        if seat_angles is not None and len(seat_angles) != len(self.seat_colors):
            raise ValueError(f"Variante {variant_id}: seat_angles passt nicht zur Zahl der Plätze")
        self.seat_angles = [float(a) for a in seat_angles] if seat_angles else None
        if seating is not None and len(seating) != len(self.seat_colors):
            raise ValueError(f"Variante {variant_id}: seating passt nicht zur Zahl der Plätze")
        self.seating = seating or make_seating(len(self.seat_colors), table, sides, self.seat_angles)
        self.players = tuple(players) if players else (1, len(self.seat_colors))
        self.hint = hint
        if seat_names is not None and len(seat_names) != len(self.seat_colors):
            raise ValueError(f"Variante {variant_id}: seat_names passt nicht zur Zahl der Plätze")
        self.seat_names = list(seat_names) if seat_names else None
        self.min_players = min_players
        self.lobby = lobby

    @property
    def seats(self) -> int:
        return len(self.seat_colors)

    def info(self) -> dict:
        return {"id": self.id, "title": self.title, "seats": self.seats}


class GameDef:
    """Was der Tisch über ein Spiel wissen muss.

    Einfaches Spiel (eine Variante): GameDef(id, titel, seat_colors, layout=…, rules=…)
    Mehrere Varianten (Engine 2.1): GameDef(id, titel, variants=[Variant(…), …], auto_variant=True|False)
      - Die erste Variante ist der Standard. Der Host wählt in den Hausregeln („Spielvariante“);
        mit auto_variant=True gibt es dort „automatisch“: Der Tisch nimmt die Variante passend zur Zahl der Sitzenden
        und wechselt in der Lobby von selbst, wenn jemand dazukommt oder geht.
    rules: GameRules (API 2) oder Rules (API 1, wird übersetzt) oder None (freier Tisch).
    version: Version des Spiels selbst (SemVer) – steht mit der Engine-Version in /api/health und im Client.
    free_play: Hausregel „Freies Spiel“ anbieten (Engine 2.5, Standard: aus) – dann prüft der Tisch keine Regeln,
      alle am Tisch dürfen alles bewegen, würfeln, Karten umdrehen und Stapel mischen. Aufgebaut wird wie gewohnt.
    """

    def __init__(self, game_id: str, title: str, seat_colors: Optional[List[str]] = None, min_players: int = 2,
                 layout: Optional[dict] = None, rules=None, version: str = "1.0.0",
                 variants: Optional[List[Variant]] = None, auto_variant: bool = False,
                 variant_label: str = "Spielvariante", seat_names: Optional[List[str]] = None, lobby: str = "",
                 free_play: bool = True, undo: bool = True, table: Optional[tuple] = None,
                 sides: Optional[tuple] = None, seating: Optional[Seating] = None):
        self.id = game_id
        self.title = title
        self.version = version
        self.min_players = min_players
        if variants is None:
            variants = [Variant("standard", title, seat_colors or [], layout, rules, seat_names=seat_names, lobby=lobby,
                                table=table, sides=sides, seating=seating)]
        if not variants or len({v.id for v in variants}) != len(variants):
            raise ValueError("Varianten brauchen eindeutige IDs")
        self.variants: Dict[str, Variant] = {v.id: v for v in variants}
        self.default_variant = variants[0]
        self.auto_variant = bool(auto_variant) and len(variants) > 1
        self.variant_label = variant_label
        self.free_play = free_play
        self.undo = undo
        # Für einfache Spiele und ältere Aufrufer: Werte der Standard-Variante
        self.seat_colors = self.default_variant.seat_colors
        self.layout = self.default_variant.layout
        self.rules = self.default_variant.rules

    @property
    def rules_api(self) -> Optional[int]:
        return self.rules.api_version if self.rules else None

    def info(self) -> dict:
        """Versionen für Client, Hub und Fehlersuche."""
        return {"id": self.id, "title": self.title, "version": self.version,
                "engine": ENGINE_VERSION, "rules_api": self.rules_api}

    @property
    def seats(self) -> int:
        return self.default_variant.seats

    @property
    def max_seats(self) -> int:
        return max(v.seats for v in self.variants.values())

    def variant_setting(self) -> Optional[dict]:
        """Hausregel „Spielvariante“ (nur bei mehreren Varianten)."""
        if len(self.variants) < 2:
            return None
        ids = list(self.variants)
        labels = {v.id: v.title for v in self.variants.values()}
        if self.auto_variant:
            ids = ["auto"] + ids
            labels["auto"] = "automatisch (nach Spielerzahl)"
        hint = " · ".join(f"{v.title}: {v.hint}" for v in self.variants.values() if v.hint)
        spec = {"default": ids[0], "label": self.variant_label, "choices": ids, "labels": labels}
        if hint:
            spec["hint"] = hint
        return spec

    def pick_auto(self, players: int) -> Variant:
        """Kleinste Variante, in die `players` Leute passen (sonst die größte)."""
        fits = [v for v in self.variants.values() if v.players[0] <= players <= v.players[1]]
        if not fits:
            fits = [v for v in self.variants.values() if v.seats >= players] or \
                   [max(self.variants.values(), key=lambda v: v.seats)]
        return min(fits, key=lambda v: v.seats)


HUB_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
HUB_AVATAR_RE = re.compile(r"^/party-ws/avatar/[A-Za-z0-9_-]{1,64}/[A-Za-z0-9_-]{1,64}\.svg$")


def hub_avatar_url(room_id: str, hub_pid) -> Optional[str]:
    """Avatar-Bild des Hubs (party-server rendert es aus Gesicht + Farbe); .json daneben für Canvas."""
    if not isinstance(hub_pid, str) or not HUB_ID_RE.match(hub_pid) or not HUB_ID_RE.match(room_id or ""):
        return None
    return f"/party-ws/avatar/{room_id}/{hub_pid}.svg"


def hub_avatar_url_checked(value) -> Optional[str]:
    return value if isinstance(value, str) and HUB_AVATAR_RE.match(value) else None


class Member:
    def __init__(self, member_id: str, name: str):
        self.id = member_id
        self.name = name
        self.seat: Optional[int] = None        # None = Zuschauer
        self.connected = True
        self.is_bot = False
        self.joined_at = time.time()
        self.disconnected_at: Optional[float] = None
        self.avatar: Optional[str] = None      # Bild-URL aus dem Hub (party-server), nur mit Ticket

    def to_dict(self, game) -> dict:
        """game: alles mit `seat_colors` (Raum, Variante, GameDef)."""
        colors = game.seat_colors
        return {
            "id": self.id,
            "name": self.name,
            "seat": self.seat,
            "color": colors[self.seat] if self.seat is not None and self.seat < len(colors) else "#9ca3af",
            "connected": self.connected,
            "is_bot": self.is_bot,
            "avatar": self.avatar,
        }


class Room:
    def __init__(self, room_id: str, game: GameDef):
        self.id = room_id
        self.game_def = game
        self.seq = 0
        self.members: Dict[str, Member] = {}
        self.host_id: Optional[str] = None
        self.host_claimed = False          # Host per Hub-Ticket bestätigt → nicht mehr überschreibbar
        self.secrets: Dict[str, str] = {}  # member_id -> sha256(Client-Secret)
        self.created_at = time.time()
        self.empty_since: Optional[float] = time.time()
        self.variant_id = game.default_variant.id
        # Gegenstände auf dem Tisch: Figur -> {field, held_by}
        self.pieces: Dict[str, dict] = {}
        self._reset_pieces()
        self.last_roll: Optional[dict] = None
        self.free_cup_seat: Optional[int] = None
        self._rng = random.SystemRandom()       # Würfel: nicht vorhersagbar
        # Spielablauf (nur mit Regeln): lobby → playing → finished
        self.status = "lobby"
        self.game: Optional[dict] = None        # Spielstand der Regeln (wer dran ist, Würfe übrig, …)
        self.game_settings: dict = {}
        # Engine 2.6: Bedenkzeit (Schachuhr) und Züge zurücknehmen
        self.clock: Optional[dict] = None       # {"left": {"0": Sek.}, "running": [Plätze], "since": Zeit}
        self.history: List[dict] = []           # Stände vor jedem Zug (für „zurücknehmen“)
        self.idle_since: Optional[float] = None # seit wann niemand am Tisch ist (Fristen der Regeln ruhen, Engine 2.15)
        self.undo_ask: Optional[dict] = None    # {"by": Mitglied, "seat": Platz, "need": [Mitglieder], "yes": [...]}

    # ---------- Variante (Brett, Plätze, Regeln) ----------
    @property
    def variant(self) -> Variant:
        return self.game_def.variants.get(self.variant_id, self.game_def.default_variant)

    @property
    def rules(self):
        return self.variant.rules

    @property
    def layout(self) -> dict:
        return self.variant.layout

    @property
    def seat_colors(self) -> List[str]:
        return self.variant.seat_colors

    @property
    def seats(self) -> int:
        return self.variant.seats

    def _reset_pieces(self) -> None:
        self.pieces = {}
        for pid, p in self.layout.get("pieces", {}).items():
            d = {"field": p["field"], "held_by": None}
            for k in ("order", "up"):
                if k in p:
                    d[k] = p[k]
            self.pieces[pid] = d

    # ---------- Zonen und Karten (Engine 2.4, siehe cards.py) ----------
    def zone_of(self, field: str) -> Optional[str]:
        return (self.layout.get("fields", {}).get(field) or {}).get("zone")

    def visible_to(self, pid: str, seat: Optional[int]) -> bool:
        """Darf dieser Platz die Vorderseite sehen? Offen → alle; in der eigenen Hand → der Besitzer.
        Regeln können das mit can_see(room, seat, pid) → True/False/None ändern."""
        p = self.pieces.get(pid) or {}
        if p.get("face") is None:
            return False
        if p.get("up"):
            return True
        if seat is None:
            return False
        hook = getattr(self.rules, "can_see", None)
        if hook:
            r = hook(self, seat, pid)
            if r is not None:
                return bool(r)
        f = self.layout.get("fields", {}).get(p["field"]) or {}
        return f.get("zone") == "hand" and f.get("owner") == seat

    def _reveal(self, ev: dict, pid: str) -> dict:
        """Vorderseite ins Ereignis: offen für alle (`show`), sonst nur für die, die sie sehen dürfen (`secret`)."""
        face = self.pieces[pid].get("face")
        if face is None:
            return ev
        if self.pieces[pid].get("up"):
            ev["show"] = face
        else:
            sec = {str(s): {"show": face} for s in range(self.seats) if self.visible_to(pid, s)}
            if sec:
                ev["secret"] = sec
        return ev

    def move_piece(self, pid: str, to: str, up: Optional[bool] = None, reason: Optional[str] = None,
                   by: str = "rules", path: Optional[list] = None, walk: bool = False) -> List[dict]:
        """Gegenstand auf ein Feld legen (für Regeln) → [PIECE_MOVED]. Auf einer Zone kommt er obenauf; `up`
        (offen/verdeckt) folgt der Zone, wenn nicht angegeben. Die Vorderseite sieht nur, wer darf.
        `walk`: Die Figur läuft `path` bei allen Feld für Feld, auch wenn ein Mensch sie gerade hält (Engine 2.12)."""
        p = self.pieces[pid]
        frm = p["field"]
        f = self.layout.get("fields", {}).get(to) or {}
        if f.get("zone"):
            p["order"] = max((q.get("order", 0) for k, q in self.pieces.items() if q["field"] == to and k != pid),
                             default=-1) + 1
            if up is None:
                up = bool(f.get("up", False))
        p["field"], p["held_by"] = to, None
        if up is not None:
            p["up"] = bool(up)
        ev = {"type": "PIECE_MOVED", "piece": pid, "from": frm, "to": to, "by": by, "path": path or [to]}
        for k in ("order", "up"):
            if k in p:
                ev[k] = p[k]
        if reason:
            ev["reason"] = reason
        if walk:
            ev["walk"] = True
        return [self._reveal(ev, pid)]

    def flip_piece(self, pid: str, up: bool) -> List[dict]:
        """Umdrehen (für Regeln) → [PIECE_FLIPPED]."""
        self.pieces[pid]["up"] = bool(up)
        return [self._reveal({"type": "PIECE_FLIPPED", "piece": pid, "up": bool(up)}, pid)]

    def public_pieces(self, seat: Optional[int]) -> Dict[str, dict]:
        """Figuren/Karten für einen Platz – ohne Vorderseiten, die er nicht sehen darf."""
        out = {}
        for pid, p in self.pieces.items():
            d = {k: v for k, v in p.items() if k != "face"}
            if p.get("face") is not None and self.visible_to(pid, seat):
                d["show"] = p["face"]
            out[pid] = d
        return out

    def game_info(self) -> dict:
        v = self.variant
        return {**self.game_def.info(), "seats": v.seats, "seat_colors": v.seat_colors, "seat_angles": v.seat_angles,
                **v.seating.info(),
                "seat_names": v.seat_names, "min_players": self.min_players(), "lobby": v.lobby,
                "variant": v.id, "variant_title": v.title, "rules_api": v.rules.api_version if v.rules else None,
                "variants": [x.info() for x in self.game_def.variants.values()]}

    def min_players(self) -> int:
        """So viele müssen sitzen, damit der Host starten kann (Variante, sonst Spiel/Regeln)."""
        v = self.variant
        if v.min_players is not None:
            return v.min_players
        return max(getattr(self.rules, "min_players", 2) if self.rules else 2, self.game_def.min_players)

    def _wanted_variant(self, extra: int = 0) -> Variant:
        choice = self.settings().get("variant") if len(self.game_def.variants) > 1 else None
        if choice == "auto":
            return self.game_def.pick_auto(self._seated_count() + extra)
        return self.game_def.variants.get(choice, self.variant) if choice else self.variant

    def _seated_count(self) -> int:
        return sum(1 for m in self.members.values() if m.seat is not None)

    def fit_variant(self, extra: int = 0) -> List[dict]:
        """In der Lobby: zur gewünschten Variante wechseln (Hausregel bzw. automatisch nach Spielerzahl)."""
        if self.status != "lobby" or len(self.game_def.variants) < 2:
            return []
        want = self._wanted_variant(extra)
        return self.switch_variant(want.id) if want.id != self.variant_id else []

    def switch_variant(self, variant_id: str) -> List[dict]:
        """Brett tauschen. Plätze rücken der Reihe nach zusammen, wenn sie nicht mehr passen; wer keinen Platz
        mehr hat, schaut zu (Computer gehen). Ein Ereignis BOARD_CHANGED mit allem, was sich ändert."""
        new = self.game_def.variants[variant_id]
        for pid in list(self.pieces):
            self.pieces[pid]["held_by"] = None
        seated = sorted((m for m in self.members.values() if m.seat is not None), key=lambda m: (m.seat, m.joined_at))
        if any(m.seat >= new.seats for m in seated):
            # zusammenrücken (Reihenfolge am Tisch bleibt), Menschen vor Computern
            keep = [m for m in seated if not m.is_bot] + [m for m in seated if m.is_bot]
            keep = sorted(keep[:new.seats], key=lambda m: m.seat)
            for m in seated:
                m.seat = None
            for i, m in enumerate(keep):
                m.seat = i
        for m in list(self.members.values()):
            if m.is_bot and m.seat is None:
                del self.members[m.id]
        self.variant_id = new.id
        self._reset_pieces()
        self.game = None
        return [self.next_event({
            "type": "BOARD_CHANGED", "variant": new.id, "game": self.game_info(), "layout": self.layout,
            "pieces": self.public_pieces(None),
            "members": [m.to_dict(self) for m in sorted(self.members.values(), key=lambda m: m.joined_at)],
            "settings": self.settings(), "settings_schema": self.settings_schema(),
        })]

    def member_at(self, seat) -> Optional["Member"]:
        return next((m for m in self.members.values() if m.seat == seat), None)

    def _play_event(self) -> dict:
        self._clock_update()
        return self._play_event_raw()

    def _play_event_raw(self) -> dict:
        """GAME_UPDATED – bei Spielen mit Geheimwissen mit einer Ansicht je Platz (`views`, nur für den Versand;
        app.py schickt jedem Mitglied nur seine eigene als `play`)."""
        ev = {"type": "GAME_UPDATED", "status": self.status, "play": self.play_state()}
        if self.rules and not self.rules.shared_view and self.game is not None:
            ev["views"] = {str(seat): self.play_state(seat) for seat in range(self.seats)}
        return self.next_event(ev)

    def play_state(self, seat: Optional[int] = None) -> Optional[dict]:
        """Spielstand aus Sicht eines Platzes (None = Zuschauer)."""
        if not self.rules or self.game is None:
            return None
        if self.free:
            return self._free_state(seat)
        st = self.rules.view(self, None if self.rules.shared_view else seat)
        if isinstance(st, dict) and "to_move" not in st:
            # Wer gerade handeln darf (Engine 2.1) – bei Tandem-Schach zwei Plätze gleichzeitig
            st = {**st, "to_move": list(self.rules.to_move(self))}
        if isinstance(st, dict) and self.clock and self.status in ("playing", "finished"):
            st = {**st, "clock": self.clock_view()}
        due = self.deadline() if isinstance(st, dict) else None
        if due is not None:
            st = {**st, "timer": {"left": round(max(0.0, due - time.time()), 1)}}
        if isinstance(st, dict) and self.status == "playing" and self.settings().get("undo"):
            st = {**st, "undoable": sorted({h["seat"] for h in self.history}), "undo_ask": self._undo_public()}
        if isinstance(st, dict) and getattr(self.rules, "action_buttons", False) and "acts" not in st:
            # Aktionen mit `label` zeigt der Tisch als Knöpfe (Engine 2.4) – je Platz nur die eigenen
            seats = [seat] if seat is not None and not self.rules.shared_view else \
                ([] if not self.rules.shared_view else list(self.rules.to_move(self)))
            acts = {str(s): [a for a in self.rules.actions(self, s) if a.get("label")] for s in seats}
            st = {**st, "acts": {k: v for k, v in acts.items() if v}}
        return st

    def seat_of(self, member_id: str) -> Optional[int]:
        m = self.members.get(member_id)
        return m.seat if m else None

    def personalize(self, msg: dict, member_id: str) -> dict:
        """Nachricht für ein Mitglied: aus `views` die eigene Ansicht als `play` einsetzen."""
        ev = msg.get("event") if msg.get("type") == "EVENT" else None
        if not ev or ("views" not in ev and "secret" not in ev):
            return msg
        seat = self.seat_of(member_id)
        out = {k: v for k, v in ev.items() if k not in ("views", "secret")}
        if seat is not None:
            if "views" in ev:
                out["play"] = ev["views"].get(str(seat), out.get("play"))
            if "secret" in ev:
                out.update(ev["secret"].get(str(seat)) or {})     # z. B. die eigene Handkarte
        return {**msg, "event": out}

    # ---------- Zustand ----------
    def state(self, seat: Optional[int] = None) -> dict:
        return {
            "room": self.id,
            "game": self.game_info(),
            "host_id": self.host_id,
            "members": [m.to_dict(self) for m in sorted(self.members.values(), key=lambda m: m.joined_at)],
            "layout": self.layout,
            "pieces": self.public_pieces(seat),
            "last_roll": self.last_roll,
            "status": self.status if self.rules else None,
            "play": self.play_state(seat),
            "settings": self.settings(),
            "settings_schema": self.settings_schema(),
        }

    def next_event(self, event: dict) -> dict:
        self.seq += 1
        return {"type": "EVENT", "seq": self.seq, "event": event}

    def snapshot_for(self, member_id: str) -> dict:
        return {"type": "SNAPSHOT", "seq": self.seq, "you": member_id, "state": self.state(self.seat_of(member_id))}

    # ---------- Mitglieder ----------
    def free_seat(self) -> Optional[int]:
        taken = {m.seat for m in self.members.values() if m.seat is not None}
        return next((i for i in range(self.seats) if i not in taken), None)

    def join(self, member_id: str, name: str, wants_host: bool, hub: Optional[tuple] = None) -> List[dict]:
        """Beitreten bzw. zurückkehren. Gibt die zu sendenden Ereignisse zurück.
        hub: (Raum, Spieler-ID) im Hub aus dem geprüften Ticket – daraus wird die Avatar-URL."""
        self.resume_deadline()
        events = []
        avatar = hub_avatar_url(*hub) if hub else None
        m = self.members.get(member_id)
        if m is None:
            m = Member(member_id, clean_text(name, NAME_MAX, f"Gast {len(self.members) + 1}"))
            if self.status == "lobby" and self.free_seat() is None:
                events += self.fit_variant(extra=1)          # automatisch: größeres Brett, damit alle sitzen
            m.seat = self.free_seat() if self.status == "lobby" else None   # laufendes Spiel → zuschauen
            m.avatar = avatar
            self.members[member_id] = m
            events.append(self.next_event({"type": "MEMBER_JOINED", "member": m.to_dict(self)}))
        else:
            changed = not m.connected or (avatar is not None and avatar != m.avatar)
            if avatar is not None:
                m.avatar = avatar
            m.connected, m.disconnected_at = True, None
            new_name = clean_text(name, NAME_MAX, m.name)
            if new_name != m.name:
                m.name, changed = new_name, True
            if changed:
                events.append(self.next_event({"type": "MEMBER_UPDATED", "member": m.to_dict(self)}))
        if wants_host and not self.host_claimed:
            self.host_claimed = True
            if self.host_id != member_id:
                self.host_id = member_id
                events.append(self.next_event({"type": "HOST_CHANGED", "host_id": member_id}))
        elif self.host_id is None or self.host_id not in self.members:
            self.host_id = member_id
            events.append(self.next_event({"type": "HOST_CHANGED", "host_id": member_id}))
        return events

    def sit(self, member_id: str, seat) -> List[dict]:
        m = self.members.get(member_id)
        if m is None or not isinstance(seat, int) or not (0 <= seat < self.seats):
            return []
        if self.status != "lobby":
            return []                      # während des Spiels bleiben die Plätze, wie sie sind
        if any(o.seat == seat for o in self.members.values() if o.id != member_id):
            return []
        events = self.release_all(member_id)
        m.seat = seat
        return events + [self.next_event({"type": "MEMBER_UPDATED", "member": m.to_dict(self)})]

    def stand_up(self, member_id: str) -> List[dict]:
        m = self.members.get(member_id)
        if m is None or m.seat is None or self.status != "lobby":
            return []
        events = self.release_all(member_id)
        m.seat = None
        events.append(self.next_event({"type": "MEMBER_UPDATED", "member": m.to_dict(self)}))
        return events + self.fit_variant()

    def disconnected(self, member_id: str) -> List[dict]:
        m = self.members.get(member_id)
        if m is None or not m.connected:
            return []
        m.connected, m.disconnected_at = False, time.time()
        return self.release_all(member_id) + [self.next_event({"type": "MEMBER_UPDATED", "member": m.to_dict(self)})]

    # ---------- Würfel ----------
    ROLL_LOCK_SEC = 1.5       # solange rollen die Würfel noch – kein zweiter Wurf

    def roll(self, member_id: str, power=None, now: Optional[float] = None, auto: bool = False) -> List[dict]:
        """Würfeln. Ergebnis bestimmt nur der Server; `throw` beschreibt den Wurf für die Animation
        (alle Clients simulieren mit denselben Startwerten). Ohne Regeln (M3): jeder, der sitzt."""
        now = time.time() if now is None else now
        m = self.members.get(member_id)
        spec = self.layout.get("dice") or {}
        if not m or (not m.connected and not auto) or m.seat is None or not spec:
            return []
        if self.last_roll and now - self.last_roll["at"] < self.ROLL_LOCK_SEC:
            return []
        if self.rules and self.status == "finished":
            return []
        if self.rules and self.status == "playing" and not self.free and not self.can_roll(m.seat):
            return []
        try:
            power = min(1.0, max(0.0, float(power)))
        except (TypeError, ValueError):
            power = 0.6
        if power != power:      # NaN
            power = 0.6
        sides, count = int(spec.get("sides", 6)), int(spec.get("count", 1))
        values = [self._rng.randint(1, sides) for _ in range(count)]
        throw = {"power": round(power, 3), "seed": self._rng.getrandbits(31), "seat": m.seat}
        self.last_roll = {"by": member_id, "values": values, "throw": throw, "at": now}
        events = [self.next_event({"type": "DICE_ROLLED", "by": member_id, "values": values, "throw": throw})]
        if self.free:
            self.free_cup_seat = m.seat
            events.append(self._play_event())
        elif self.rules and self.status == "playing":
            evs = self.rules.apply(self, m.seat, {"type": "roll", "values": values}) or []
            events += [self.next_event(e) for e in evs]
            events += self._let_go()
            events.append(self._play_event())
        return events

    def can_roll(self, seat) -> bool:
        if not self.rules or self.status != "playing" or seat is None:
            return False
        return any(a.get("type") == "roll" for a in self.rules.actions(self, seat))

    # ---------- Spielablauf (mit Regeln) ----------
    def add_bot(self, member_id: str, seat) -> List[dict]:
        """Host setzt einen Computer auf einen freien Platz (nur in der Lobby)."""
        if member_id != self.host_id or self.status != "lobby" or not isinstance(seat, int):
            return []
        if not (0 <= seat < self.seats) or self.member_at(seat):
            return []
        n = sum(1 for m in self.members.values() if m.is_bot) + 1
        bot = Member(f"bot_{seat}", f"Computer {n}")
        bot.is_bot, bot.seat = True, seat
        self.members[bot.id] = bot
        return [self.next_event({"type": "MEMBER_JOINED", "member": bot.to_dict(self)})]

    def remove_bot(self, member_id: str, seat) -> List[dict]:
        if member_id != self.host_id or self.status != "lobby":
            return []
        bot = self.member_at(seat)
        if not bot or not bot.is_bot:
            return []
        del self.members[bot.id]
        return [self.next_event({"type": "MEMBER_LEFT", "id": bot.id})] + self.fit_variant()

    def start(self, member_id: str) -> List[dict]:
        if not self.rules or member_id != self.host_id or self.status != "lobby":
            return []
        players = [m for m in self.members.values() if m.seat is not None]
        if len(players) < self.min_players():
            return []
        if hasattr(self.rules, "can_start") and not self.rules.can_start(self):
            return []
        events = self.release_all_everyone()
        self.status = "playing"
        self.history, self.undo_ask = [], None
        minutes = self.settings().get("clock", 0) if "clock" in self.settings_schema() else 0
        self.clock = {"left": {str(s): minutes * 60.0 for s in range(self.seats)}, "running": [], "since": time.time()} \
            if minutes and not self.free else None
        events += [self.next_event(e) for e in self.rules.setup(self)]
        self.last_roll = None
        return events + [self._play_event()]

    def new_round(self, member_id: str) -> List[dict]:
        """Zurück in die Lobby (Host), Figuren gehen beim nächsten Start ins Häuschen."""
        if not self.rules or member_id != self.host_id or self.status == "lobby":
            return []
        self.status = "lobby"
        self.game = None
        return [self._play_event()]

    # ---------- Raum-Einstellungen (Hausregeln) ----------
    def settings_schema(self) -> dict:
        """Was der Host einstellen kann: {key: {default, label, min?, max?, choices?, labels?}}.
        Zuerst die Spielvariante (bei mehreren), dann die Hausregeln der Regeln der aktuellen Variante."""
        out = {}
        vs = self.game_def.variant_setting()
        if vs:
            out["variant"] = vs
        if self.rules and self.game_def.free_play:
            out["free"] = FREE_SETTING
        if self.rules and getattr(self.rules, "uses_clock", False):
            out["clock"] = CLOCK_SETTING
        if self.rules and self.rules.shared_view and self.game_def.undo:
            out["undo"] = UNDO_SETTING
        out.update(getattr(self.rules, "settings_schema", None) or {})
        return out

    # ---------- Freies Spiel (Engine 2.5) ----------
    @property
    def free(self) -> bool:
        """Freies Spiel läuft: keine Regelprüfung, alle am Tisch dürfen alles."""
        return bool(self.rules) and self.status == "playing" and bool(self.game_def.free_play) \
            and self.game_settings.get("free") is True

    def _free_cup_seat(self, seats: List[int]) -> Optional[int]:
        if not seats:
            return None
        if self.free_cup_seat in seats:
            return self.free_cup_seat
        host_m = self.members.get(self.host_id) if self.host_id else None
        if host_m and host_m.seat in seats:
            return host_m.seat
        return seats[0]

    def _free_state(self, seat: Optional[int]) -> dict:
        seats = sorted(m.seat for m in self.members.values() if m.seat is not None)
        cup_seat = self._free_cup_seat(seats)
        stacks = [fid for fid, f in self.layout.get("fields", {}).items()
                  if f.get("zone") == "stack" and sum(1 for p in self.pieces.values() if p["field"] == fid) >= 2]
        stack_acts = [{"type": "shuffle", "field": fid,
                       "label": "🔀 " + (self.layout["fields"][fid].get("label") or ("Stapel mischen" if len(stacks) == 1 else f"Mischen: {fid}"))}
                      for fid in stacks]
        acts_by_seat = {}
        if stack_acts:
            for s in seats:
                if seat is not None and s != seat:
                    continue
                acts_by_seat[str(s)] = list(stack_acts)
        return {"free": True, "phase": "free", "turn": None, "to_move": [], "cup_seat": cup_seat,
                "say": {"all": "Freies Spiel – Figuren frei ziehen & schlagen, Becher schütteln oder zum Mitspieler ziehen."},
                "acts": acts_by_seat}

    def _free_drop(self, member_id: str, piece_id: str, field_id) -> List[dict]:
        fields = self.layout.get("fields", {})
        piece_specs = self.layout.get("pieces", {})
        p = self.pieces[piece_id]
        f = fields.get(field_id) if isinstance(field_id, str) else None
        if f is None or (field_id == p["field"] and not f.get("zone")):
            return self.release(member_id, piece_id)
        occupied_by = [oid for oid, o in self.pieces.items() if oid != piece_id and o["field"] == field_id]
        # Felder mit `share` (mehrere Figuren nebeneinander, z. B. Leiterspiel, Monopoly) → einfach dazustellen
        if not f.get("zone") and occupied_by and not f.get("share"):
            other_id = occupied_by[0]
            my_seat = piece_specs.get(piece_id, {}).get("seat")
            other_seat = piece_specs.get(other_id, {}).get("seat")
            # Eigene Figur nicht schlagen
            if my_seat is not None and other_seat is not None and my_seat == other_seat:
                return self.release(member_id, piece_id)
            # Gegner-Figur im freien Spiel schlagen → zurück auf deren Start-/Heimfeld
            occupied_fields = {o["field"] for oid, o in self.pieces.items() if oid not in (other_id, piece_id)}
            start_f = piece_specs.get(other_id, {}).get("field")
            home_field = start_f if (start_f and (start_f not in occupied_fields or fields.get(start_f, {}).get("share"))) else None
            if not home_field and other_seat is not None:
                home_field = next(
                    (fid for fid, fs in fields.items()
                     if fs.get("seat") == other_seat and fs.get("zone") in ("home", "bench", "jail") and fid not in occupied_fields),
                    None,
                )
            if not home_field and other_seat is not None:
                home_field = next(
                    (fid for fid, fs in fields.items() if fs.get("seat") == other_seat and fid not in occupied_fields),
                    None,
                )
            if not home_field:
                return self.release(member_id, piece_id)
            evs = self.move_piece(other_id, home_field, reason="captured", by=member_id)
            evs += self.move_piece(piece_id, field_id, by=member_id)
            return [self.next_event(e) for e in evs] + [self._play_event()]
        return [self.next_event(e) for e in self.move_piece(piece_id, field_id, by=member_id)] + [self._play_event()]

    def _free_act(self, member_id: str, act: dict) -> List[dict]:
        t = act.get("type")
        m = self.members.get(member_id)
        if t == "pass_cup":
            seats = sorted(x.seat for x in self.members.values() if x.seat is not None)
            target = act.get("seat")
            if isinstance(target, int) and target in seats:
                self.free_cup_seat = target
                return [self._play_event()]
            if len(seats) >= 2:
                cur = self._free_cup_seat(seats)
                idx = seats.index(cur) if cur in seats else 0
                self.free_cup_seat = seats[(idx + 1) % len(seats)]
                return [self._play_event()]
            return []
        if t == "take_cup" and m and m.seat is not None:
            self.free_cup_seat = m.seat
            return [self._play_event()]
        if t == "flip":
            pid = act.get("piece")
            p = self.pieces.get(pid) if isinstance(pid, str) else None
            if not p or p["held_by"] not in (None, member_id):
                return []
            return [self.next_event({**e, "by": member_id}) for e in self.flip_piece(pid, not p.get("up"))] + [self._play_event()]
        if t == "shuffle":
            fid = act.get("field")
            if not isinstance(fid, str) or self.zone_of(fid) != "stack":
                return []
            from .cards import shuffle
            return [self.next_event(e) for e in shuffle(self, fid)] + [self._play_event()]
        return []

    def settings(self) -> dict:
        """Aktuelle Werte – fehlende/ungültige fallen auf den Standard zurück."""
        out = {}
        for key, spec in self.settings_schema().items():
            v = self.game_settings.get(key, spec.get("default"))
            out[key] = v if valid_setting(spec, v) else spec.get("default")
        return out

    def set_settings(self, member_id: str, values) -> List[dict]:
        """Host ändert Hausregeln – nur in der Lobby, nur bekannte Schlüssel mit gültigem Wert."""
        if member_id != self.host_id or self.status != "lobby" or not isinstance(values, dict):
            return []
        if "variant" in values and len(values) > 1:
            # Variante zuerst: deren Hausregeln gelten erst danach (z. B. Vierschach + „jeder gegen jeden“)
            first = self.set_settings(member_id, {"variant": values["variant"]})
            return first + self.set_settings(member_id, {k: v for k, v in values.items() if k != "variant"})
        schema = self.settings_schema()
        changed = False
        for key, v in values.items():
            spec = schema.get(key)
            if spec is None or not valid_setting(spec, v) or self.settings().get(key) == v:
                continue
            self.game_settings[key] = v
            changed = True
        if not changed:
            return []
        events = self.fit_variant()                     # Variante geändert → neues Brett (enthält die Einstellungen)
        return events or [self.next_event({"type": "SETTINGS_UPDATED", "settings": self.settings()})]

    # ---------- Speichern/Wiederherstellen (persistence.py) ----------
    SAVE_VERSION = 1

    def to_saved(self) -> dict:
        return {
            "v": self.SAVE_VERSION, "id": self.id, "game": self.game_def.id, "variant": self.variant_id, "seq": self.seq,
            "host_id": self.host_id, "host_claimed": self.host_claimed, "secrets": dict(self.secrets),
            "members": [{"id": m.id, "name": m.name, "seat": m.seat, "is_bot": m.is_bot, "joined_at": m.joined_at,
                         "avatar": m.avatar}
                        for m in self.members.values()],
            "pieces": {pid: {k: v for k, v in p.items() if k != "held_by" and v is not None} for pid, p in self.pieces.items()},
            "last_roll": self.last_roll, "status": self.status, "state": self.game,
            "settings": dict(self.game_settings), "created_at": self.created_at,
            "clock": self._clock_saved(), "history": self.history[-40:], "saved_at": self.idle_since or time.time(),
        }

    @classmethod
    def from_saved(cls, data: dict, game: GameDef) -> "Room":
        """Raum aus einem Spielstand. Menschen gelten als getrennt, bis sie wiederkommen (Computer vertritt sie)."""
        if data.get("v") != cls.SAVE_VERSION or data.get("game") != game.id:
            raise ValueError("Spielstand passt nicht zu diesem Spiel/dieser Version")
        room = cls(str(data["id"]), game)
        if data.get("variant") in game.variants:
            room.variant_id = data["variant"]
            room._reset_pieces()
        now = time.time()
        room.seq = int(data.get("seq", 0))
        room.host_id = data.get("host_id")
        room.host_claimed = bool(data.get("host_claimed"))
        room.secrets = {str(k): str(v) for k, v in (data.get("secrets") or {}).items()}
        for md in data.get("members", []):
            m = Member(str(md["id"]), str(md["name"]))
            m.seat, m.is_bot = md.get("seat"), bool(md.get("is_bot"))
            m.joined_at = float(md.get("joined_at", now))
            m.avatar = hub_avatar_url_checked(md.get("avatar"))
            if not m.is_bot:
                m.connected, m.disconnected_at = False, now
            room.members[m.id] = m
        for pid, p in (data.get("pieces") or {}).items():
            if pid in room.pieces:
                room.pieces[pid] = {"field": p["field"], "held_by": None}
                if isinstance(p.get("kind"), str):
                    room.pieces[pid]["kind"] = p["kind"]
                for k, typ in (("order", int), ("up", bool), ("face", str)):
                    if isinstance(p.get(k), typ):
                        room.pieces[pid][k] = p[k]
        room.last_roll = data.get("last_roll")
        room.status = data.get("status", "lobby")
        room.game = data.get("state")
        room.game_settings = dict(data.get("settings") or {})
        c = data.get("clock")
        if isinstance(c, dict) and isinstance(c.get("left"), dict):
            room.clock = {"left": {str(k): float(v) for k, v in c["left"].items()}, "running": [], "since": time.time()}
            room._clock_update()                # Zeit, in der der Server weg war, zählt nicht
        room.history = [h for h in (data.get("history") or []) if isinstance(h, dict) and "seat" in h][-40:]
        room.created_at = float(data.get("created_at", now))
        room.empty_since = now
        room.idle_since = float(data.get("saved_at") or now)
        # Stand einer älteren Spielversion, mit dem die Regeln nichts anfangen können? Dann hier scheitern (der Raum
        # beginnt neu), statt später bei jedem Beitritt und in der Uhr aller Räume.
        room.state()
        room.deadline()
        return room

    # ---------- Bedenkzeit (Engine 2.6) ----------
    def _clock_update(self, now: Optional[float] = None) -> None:
        """Verbrauchte Zeit den laufenden Uhren abziehen, dann laufen die Uhren derer, die jetzt handeln dürfen."""
        c = self.clock
        if not c:
            return
        now = time.time() if now is None else now
        for s in c["running"]:
            c["left"][str(s)] = max(0.0, c["left"].get(str(s), 0.0) - (now - c["since"]))
        c["since"] = now
        c["running"] = list(self.rules.to_move(self)) if self.status == "playing" and self.rules and self.game else []

    def clock_view(self, now: Optional[float] = None) -> Optional[dict]:
        c = self.clock
        if not c:
            return None
        now = time.time() if now is None else now
        left = {k: round(max(0.0, v - ((now - c["since"]) if int(k) in c["running"] else 0)), 2) for k, v in c["left"].items()}
        return {"left": left, "running": list(c["running"])}

    def _clock_saved(self) -> Optional[dict]:
        v = self.clock_view()
        return {"left": v["left"]} if v else None

    def check_clock(self, now: Optional[float] = None) -> List[dict]:
        """Ist bei jemandem die Zeit abgelaufen? → Partie verloren (Regeln können on_timeout selbst regeln)."""
        if not self.clock or self.status != "playing":
            return []
        now = time.time() if now is None else now
        view = self.clock_view(now)
        out = next((s for s in view["running"] if view["left"][str(s)] <= 0), None)
        if out is None:
            return []
        self._clock_update(now)
        hook = getattr(self.rules, "on_timeout", None)
        evs = hook(self, out) if hook else None
        if evs is None:
            g = self.game
            players = g.get("seats") or sorted(m.seat for m in self.members.values() if m.seat is not None)
            winners = [s for s in players if s != out]
            g.update(phase="over", turn=None, finished=winners + [out],
                     result={"winners": winners, "reason": "time", "text": "Zeit abgelaufen"})
            self.status = "finished"
            evs = []
        evs.append({"type": "NOTE", "text": "⏱ {p%d}: Zeit abgelaufen" % out, "you": {str(out): "⏱ Deine Zeit ist abgelaufen"}})
        return [self.next_event(e) for e in evs] + [self._play_event()]

    # ---------- Zeit läuft ab (Engine 2.15) ----------
    def deadline(self) -> Optional[float]:
        """Wann etwas von selbst passiert (Regeln: deadline), z. B. der Hammer einer Versteigerung."""
        hook = getattr(self.rules, "deadline", None)
        return hook(self) if hook and self.status == "playing" and self.game is not None and not self.free else None

    def resume_deadline(self, now: Optional[float] = None) -> None:
        """Jemand ist wieder da: Die Frist läuft mit der Restzeit weiter, die beim Weggehen übrig war (Regeln: shift_deadline)."""
        idle, self.idle_since = self.idle_since, None
        hook = getattr(self.rules, "shift_deadline", None)
        if idle is not None and hook and self.deadline() is not None:
            hook(self, max(0.0, (time.time() if now is None else now) - idle))

    def check_deadline(self, now: Optional[float] = None) -> List[dict]:
        due = self.deadline()
        if due is None or (time.time() if now is None else now) < due:
            return []
        evs = self.rules.on_deadline(self) or []
        return [self.next_event(e) for e in evs] + [self._play_event()]

    # ---------- Zug zurücknehmen (Engine 2.6) ----------
    def _snapshot(self, seat: int) -> dict:
        return {"seat": seat, "game": copy.deepcopy(self.game),
                "pieces": {pid: {k: v for k, v in p.items() if k != "held_by"} for pid, p in self.pieces.items()}}

    def _undo_public(self) -> Optional[dict]:
        a = self.undo_ask
        if not a:
            return None
        return {"seat": a["seat"], "by": a["by"], "need": list(a["need"]), "yes": list(a["yes"])}

    def undo_request(self, member_id: str) -> List[dict]:
        """Zug zurücknehmen: alle anderen Menschen am Tisch müssen zustimmen (Computer stimmen immer zu)."""
        m = self.members.get(member_id)
        if not m or m.seat is None or self.status != "playing" or self.free or not self.settings().get("undo"):
            return []
        if self.undo_ask or not any(h["seat"] == m.seat for h in self.history):
            return []
        need = [o.id for o in self.members.values() if o.seat is not None and o.id != member_id and not o.is_bot
                and o.connected]
        if not need:
            return self._undo(m.seat)
        self.undo_ask = {"by": member_id, "seat": m.seat, "need": need, "yes": []}
        return [self.next_event({"type": "UNDO_ASKED", "by": member_id, "seat": m.seat}), self._play_event_raw()]

    def undo_answer(self, member_id: str, yes) -> List[dict]:
        a = self.undo_ask
        if not a or member_id not in a["need"] or member_id in a["yes"]:
            return []
        if yes is not True:
            self.undo_ask = None
            return [self.next_event({"type": "UNDO_CLEARED", "reason": "declined", "by": member_id}), self._play_event_raw()]
        a["yes"].append(member_id)
        if set(a["yes"]) >= set(a["need"]):
            return self._undo(a["seat"])
        return [self._play_event_raw()]

    def _undo(self, seat: int) -> List[dict]:
        """Stand vor dem letzten Zug dieses Platzes wiederherstellen (spätere Züge anderer gehen mit zurück)."""
        idx = max(i for i, h in enumerate(self.history) if h["seat"] == seat)
        snap = self.history[idx]
        self.history = self.history[:idx]
        self.undo_ask = None
        self.game = copy.deepcopy(snap["game"])
        self.pieces = {pid: {**copy.deepcopy(p), "held_by": None} for pid, p in snap["pieces"].items()}
        events = [self.next_event({"type": "STATE_RESTORED", "by_seat": seat, "pieces": self.public_pieces(None)}),
                  self.next_event({"type": "NOTE", "text": "↩️ {p%d} nimmt den Zug zurück" % seat,
                                   "you": {str(seat): "↩️ Du nimmst den Zug zurück"}})]
        return events + [self._play_event()]

    def release_all_everyone(self) -> List[dict]:
        return [e for mid in list(self.members) for e in self.release_all(mid)]

    def auto_member(self, away_grace_sec: float, now: Optional[float] = None) -> Optional["Member"]:
        """Wer als Nächstes vom Computer gespielt wird: Bots und lange Getrennte unter denen, die handeln dürfen.
        Sind es mehrere (Tandem: beide Bretter), kommen sie reihum dran – sonst spielte immer nur der erste."""
        if not self.rules or self.status != "playing" or not self.game or self.free:
            return None                     # freies Spiel: Computer spielen nicht mit
        now = time.time() if now is None else now
        cands = []          # (Stelle in to_move, Mitglied) – jede Stelle ist eine eigene „Spur“ (Tandem: ein Brett)
        for lane, seat in enumerate(self.rules.to_move(self)):
            m = self.member_at(seat)
            if m and (m.is_bot or (not m.connected and m.disconnected_at and now - m.disconnected_at >= away_grace_sec)):
                cands.append((lane, m))
        if not cands:
            return None
        served = self.__dict__.setdefault("_auto_lanes", {})
        lane, m = min(cands, key=lambda c: served.get(c[0], 0))   # Spur, die am seltensten dran war
        self._auto_pick = (m.seat, lane)
        return m

    def note_auto(self, seat: int) -> None:
        """Der Computer hat für diesen Platz gehandelt (für die Reihenfolge in auto_member)."""
        pick = getattr(self, "_auto_pick", None)
        if pick and pick[0] == seat:
            served = self.__dict__.setdefault("_auto_lanes", {})
            served[pick[1]] = served.get(pick[1], 0) + 1

    def bot_plan(self, seat: int) -> Optional[dict]:
        """Was der Computer an diesem Platz tun will (darf länger rechnen – app.py ruft es außerhalb des Locks)."""
        if not self.rules or self.status != "playing":
            return None
        return self.rules.bot_action(self, seat)

    def bot_pause(self, seat: int, action: Optional[dict]) -> float:
        """Zusätzliche Bedenkzeit des Computers in Sekunden (Regeln: bot_pause) – tut derweil jemand etwas, plant er neu."""
        hook = getattr(self.rules, "bot_pause", None)
        return float(hook(self, seat, action) or 0) if hook and self.status == "playing" and action else 0.0

    def bot_apply(self, seat: int, action: Optional[dict], power: float = 0.6) -> List[dict]:
        """Aktion des Computers (oder Vertretung eines Abwesenden) ausführen."""
        if not self.rules or self.status != "playing" or not action:
            return []
        member = self.member_at(seat)
        if action.get("type") == "roll":
            return self.roll(member.id, power, auto=True) if member else []
        return self.apply_action(member.id if member else "rules", seat, action)

    def bot_move(self, seat: int) -> List[dict]:
        """Planen + ausführen in einem Schritt (Tests, schnelle Regeln)."""
        return self.bot_apply(seat, self.bot_plan(seat))

    def act(self, member_id: str, act) -> List[dict]:
        """Aktion ohne Figur (Knopf am Tisch, z. B. „Weiter“, Farbe wünschen) – nur einfache Werte, Regeln prüfen."""
        m = self.members.get(member_id)
        if not self.rules or self.status != "playing" or not m or m.seat is None or not isinstance(act, dict):
            return []
        t = act.get("type")
        if not isinstance(t, str) or t in ("roll", "move") or len(t) > 32:
            return []
        clean = {k: v for k, v in act.items() if isinstance(k, str) and len(k) <= 32 and k != "label"
                 and isinstance(v, (str, int, float, bool)) and len(str(v)) <= 64}
        if self.free:
            return self._free_act(member_id, clean) if m.connected else []
        return self.apply_action(member_id, m.seat, clean)

    def apply_action(self, by: str, seat: int, action: dict) -> List[dict]:
        """Aktion (außer Würfeln) durch die Regeln; None/ungültig → keine Ereignisse."""
        snap = self._snapshot(seat) if self.settings().get("undo") and action.get("type") != "roll" else None
        try:
            evs = self.rules.apply(self, seat, action)
        except (KeyError, TypeError, ValueError):
            evs = None
        if evs is None:
            return []
        if snap:
            self.history = (self.history + [snap])[-40:]
        out = []
        if self.undo_ask:                       # Stand hat sich geändert → Frage nach dem Zurücknehmen erledigt
            self.undo_ask = None
            out.append(self.next_event({"type": "UNDO_CLEARED", "reason": "moved"}))
        for e in evs:
            e.setdefault("by", by)
            out.append(self.next_event(e))
        return out + self._let_go() + [self._play_event()]

    def _let_go(self) -> List[dict]:
        """Wer etwas hält, das er jetzt nicht mehr anfassen darf, lässt es los (sonst könnte er es anderen vorenthalten)."""
        return [e for pid, p in list(self.pieces.items()) if p["held_by"] and not self._may_touch(p["held_by"], pid)
                for e in self.release(p["held_by"], pid)]

    # ---------- Figuren (M2: ohne Spielregeln) ----------
    def _may_touch(self, member_id: str, piece_id: str) -> bool:
        """Nur wer sitzt, nur Figuren des eigenen Platzes – mit Regeln zusätzlich nur im eigenen Zug."""
        m = self.members.get(member_id)
        spec = self.layout.get("pieces", {}).get(piece_id)
        if not (m and m.connected and m.seat is not None and spec):
            return False
        if self.free:
            return True                     # freies Spiel: wer am Tisch sitzt, darf alles anfassen
        if self.rules:
            # API 2: allein die Regeln entscheiden (Figuren können den Besitzer wechseln, Teams teilen sich Figuren)
            if self.rules.api_version < 2 and spec.get("seat") != m.seat:
                return False
            return self.status == "playing" and self.rules.can_touch(self, m.seat, piece_id)
        return spec.get("seat") == m.seat

    def grab(self, member_id: str, piece_id) -> List[dict]:
        if not isinstance(piece_id, str) or piece_id not in self.pieces or not self._may_touch(member_id, piece_id):
            return []
        p = self.pieces[piece_id]
        if p["held_by"] not in (None, member_id):
            return []
        # Man hält höchstens eine Figur gleichzeitig
        events = [e for other in self.pieces if other != piece_id and self.pieces[other]["held_by"] == member_id
                  for e in self.release(member_id, other)]
        if p["held_by"] == member_id:
            return events
        p["held_by"] = member_id
        return events + [self.next_event({"type": "PIECE_GRABBED", "piece": piece_id, "by": member_id})]

    def release(self, member_id: str, piece_id) -> List[dict]:
        p = self.pieces.get(piece_id) if isinstance(piece_id, str) else None
        if not p or p["held_by"] != member_id:
            return []
        p["held_by"] = None
        return [self.next_event({"type": "PIECE_RELEASED", "piece": piece_id})]

    def release_all(self, member_id: str) -> List[dict]:
        return [e for pid in list(self.pieces) for e in self.release(member_id, pid)]

    def drop(self, member_id: str, piece_id, field_id) -> List[dict]:
        """Absetzen auf ein Feld. Ungültig → Figur wird nur losgelassen (gleitet beim Client zurück)."""
        p = self.pieces.get(piece_id) if isinstance(piece_id, str) else None
        if not p or p["held_by"] != member_id:
            return []
        if self.free:
            return self._free_drop(member_id, piece_id, field_id)
        if self.rules:
            m = self.members.get(member_id)
            out = self.apply_action(member_id, m.seat, {"type": "move", "piece": piece_id, "to": field_id}) \
                if isinstance(field_id, str) and self.status == "playing" else []
            if not out:
                return self.release(member_id, piece_id)
            self.pieces[piece_id]["held_by"] = None
            return out
        fields = self.layout.get("fields", {})
        occupied = any(o["field"] == field_id for oid, o in self.pieces.items() if oid != piece_id)
        if not isinstance(field_id, str) or field_id not in fields or occupied or field_id == p["field"]:
            return self.release(member_id, piece_id)
        frm = p["field"]
        p["field"], p["held_by"] = field_id, None
        return [self.next_event({"type": "PIECE_MOVED", "piece": piece_id, "from": frm, "to": field_id, "by": member_id})]

    def remove_stale(self, older_than_sec: float) -> List[dict]:
        """Lange getrennte Mitglieder entfernen (Platz wird frei), Host ggf. weitergeben."""
        now, events = time.time(), []
        for m in list(self.members.values()):
            if not m.connected and m.disconnected_at and now - m.disconnected_at >= older_than_sec:
                del self.members[m.id]
                events.append(self.next_event({"type": "MEMBER_LEFT", "id": m.id}))
        if events:
            events += self.fit_variant()
        if self.host_id not in self.members:
            successor = next((m for m in sorted(self.members.values(), key=lambda m: m.joined_at)
                              if m.connected and not m.is_bot), None)
            new_host = successor.id if successor else None
            if new_host != self.host_id:
                self.host_id = new_host
                events.append(self.next_event({"type": "HOST_CHANGED", "host_id": new_host}))
        return events


FREE_SETTING = {"default": False, "label": "Freies Spiel (ohne Regeln)",
                "hint": "Wie am echten Tisch: alle dürfen alles bewegen und würfeln, ihr achtet selbst auf die Regeln. "
                        "Karte doppelt antippen = umdrehen. Computer spielen nicht mit."}


CLOCK_SETTING = {"default": 0, "label": "Bedenkzeit je Spieler", "choices": [0, 1, 3, 5, 10, 15, 30],
                 "labels": {"0": "ohne Uhr", "1": "1 Minute", "3": "3 Minuten", "5": "5 Minuten", "10": "10 Minuten",
                            "15": "15 Minuten", "30": "30 Minuten"},
                 "hint": "Schachuhr am Tisch: Wessen Zeit abläuft, verliert."}
UNDO_SETTING = {"default": False, "label": "Züge zurücknehmen (mit Zustimmung)",
                "hint": "Wer sich verzogen hat, darf fragen – die anderen am Tisch müssen zustimmen."}


def valid_setting(spec: dict, value) -> bool:
    """Passt ein Wert zur Einstellung? Typ wie der Standardwert; bei Zahlen min/max, bei Auswahl choices."""
    default = spec.get("default")
    if isinstance(default, bool):
        return isinstance(value, bool)
    if isinstance(default, int):
        if isinstance(value, bool) or not isinstance(value, int):
            return False
        if "choices" in spec:
            return value in spec["choices"]
        return spec.get("min", value) <= value <= spec.get("max", value)
    if "choices" in spec:
        return value in spec["choices"] and not isinstance(value, bool)
    return isinstance(value, type(default))
