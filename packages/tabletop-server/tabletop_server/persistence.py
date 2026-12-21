"""Spielstände in SQLite: laufende Partien überstehen einen Neustart oder ein Update des Servers.

Muster wie bei Monopoly (games/monopoly/server/persistence.py), hier spielneutral und als JSON statt
pickle (ein Spielstand kann so nie Code ausführen):
- `mark_dirty(room_id)` bei jedem Broadcast; `flush()` schreibt geänderte Räume alle FLUSH_INTERVAL_SEC
  Sekunden und beim Herunterfahren.
- Gespeichert werden nur Räume mit laufendem oder beendetem Spiel – Lobbys sind schnell neu erstellt.
- Geladen wird ein Raum erst, wenn ihn jemand betritt (`load`). Zu alte, unpassende oder kaputte Einträge werden
  dabei gelöscht, der Raum fängt dann neu an.

Pfad: `TABLETOP_DB` (z. B. data/mensch.sqlite3); leer = Speichern aus.
"""
import json
import sqlite3
import time
from pathlib import Path
from typing import Callable, Dict, Optional, Set

FLUSH_INTERVAL_SEC = 2.0
MAX_AGE_SEC = 24 * 3600


def _use_wal(conn: sqlite3.Connection) -> None:
    """WAL einschalten. Starten mehrere Prozesse gleichzeitig auf einer frischen Datei (GAMES_WORKERS), meldet SQLite
    beim Umschalten sofort „locked“, ohne die übliche Wartezeit – deshalb hier selbst wiederholen."""
    for attempt in range(100):
        try:
            conn.execute("PRAGMA journal_mode=WAL")
            return
        except sqlite3.OperationalError as e:
            if "locked" not in str(e) or attempt == 99:
                raise
            time.sleep(0.05)


class Store:
    def __init__(self, path: Optional[str]):
        self.path = (path or "").strip()
        self._dirty: Set[str] = set()
        self._conn: Optional[sqlite3.Connection] = None
        self.disabled_reason: Optional[str] = None if self.path else "kein Pfad (TABLETOP_DB)"

    @property
    def enabled(self) -> bool:
        return self._connect() is not None

    def _connect(self) -> Optional[sqlite3.Connection]:
        if self._conn is not None or self.disabled_reason:
            return self._conn
        try:
            Path(self.path).parent.mkdir(parents=True, exist_ok=True)
            conn = sqlite3.connect(self.path, isolation_level=None, check_same_thread=False)
            _use_wal(conn)
            conn.execute("PRAGMA synchronous=NORMAL")
            conn.execute("""CREATE TABLE IF NOT EXISTS rooms (
                room_id TEXT PRIMARY KEY,
                updated_at REAL NOT NULL,
                state TEXT NOT NULL
            )""")
            self._conn = conn
            print(f"[Persistenz] Spielstände in {self.path}")
        except Exception as e:
            self.disabled_reason = repr(e)
            print(f"[Persistenz] ⚠️ deaktiviert ({e!r}) – Spiele gehen bei Neustart verloren")
        return self._conn

    def mark_dirty(self, room_id: str) -> None:
        self._dirty.add(room_id)

    def flush(self, rooms: Dict[str, object]) -> None:
        """Schreibt alle geänderten Räume. Läuft im Event-Loop ohne await → konsistenter Schnappschuss."""
        conn = self._connect()
        if conn is None or not self._dirty:
            self._dirty.clear()
            return
        pending, self._dirty = list(self._dirty), set()
        now = time.time()
        for room_id in pending:
            room = rooms.get(room_id)
            try:
                if room is None or getattr(room, "status", "lobby") == "lobby":
                    conn.execute("DELETE FROM rooms WHERE room_id = ?", (room_id,))
                    continue
                conn.execute(
                    "INSERT INTO rooms (room_id, updated_at, state) VALUES (?, ?, ?) "
                    "ON CONFLICT(room_id) DO UPDATE SET updated_at=excluded.updated_at, state=excluded.state",
                    (room_id, now, json.dumps(room.to_saved(), separators=(",", ":"))),
                )
            except sqlite3.OperationalError as e:
                self._dirty.add(room_id)        # z. B. kurz gesperrt: beim nächsten Mal wieder versuchen
                print(f"[Persistenz] Raum {room_id} noch nicht gespeichert: {e!r}")
            except Exception as e:
                print(f"[Persistenz] Raum {room_id} nicht gespeichert: {e!r}")

    def forget(self, room_id: str) -> None:
        self._dirty.discard(room_id)
        conn = self._connect()
        if conn is not None:
            try:
                conn.execute("DELETE FROM rooms WHERE room_id = ?", (room_id,))
            except Exception as e:
                print(f"[Persistenz] Raum {room_id} nicht gelöscht: {e!r}")

    def load(self, room_id: str, restore: Callable[[dict], object]) -> Optional[object]:
        """Gespeicherter Raum oder None; `restore(data)` baut ihn (wirft bei unpassenden Daten).

        Erst beim Betreten statt alles beim Start: So teilen sich mehrere Prozesse eine Datei, und jeder hält nur
        seine eigenen Räume (games-server mit GAMES_WORKERS)."""
        conn = self._connect()
        if conn is None:
            return None
        try:
            row = conn.execute("SELECT state FROM rooms WHERE room_id = ? AND updated_at >= ?",
                               (room_id, time.time() - MAX_AGE_SEC)).fetchone()
            if row is None:
                return None
            room = restore(json.loads(row[0]))
            print(f"[Persistenz] Raum {room_id} wiederhergestellt")
            return room
        except sqlite3.OperationalError as e:
            print(f"[Persistenz] Raum {room_id} gerade nicht ladbar: {e!r}")
            return None
        except Exception as e:
            print(f"[Persistenz] Raum {room_id} nicht lesbar, fängt neu an: {e!r}")
            self.forget(room_id)
            return None

    def purge_old(self) -> None:
        """Beim Start: Spielstände wegräumen, die niemand mehr holt."""
        conn = self._connect()
        if conn is not None:
            try:
                conn.execute("DELETE FROM rooms WHERE updated_at < ?", (time.time() - MAX_AGE_SEC,))
            except Exception as e:
                print(f"[Persistenz] Aufräumen fehlgeschlagen: {e!r}")
