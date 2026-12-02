# Skribbol – Modulare Zeichen-Engine für Treffen

Skribbol bündelt alle Zeichen- und Party-Malspiele unter einer einzigen, erweiterbaren Engine mit nativer Treffen-Hub-Ticket- und Avatar-Integration.

## Architektur (bewusst modular gehalten)

```
games/skribbol/
├── server/
│   ├── main.py            # FastAPI + WebSocket-Endpunkt (/ws/{room_id})
│   ├── auth.py            # Treffen Hub-Ticket-Prüfung & Avatar-URLs
│   ├── words.py           # Wortlisten (5.200+ deutsche Wörter) & Zufalls-Prompts
│   ├── engine.py          # DrawMode-Basisklasse, DrawRoom, Timer, Live-Sync, Mutatoren
│   └── modes/             # Jeder Spielmodus = 1 eigenständige Datei!
│       ├── classic.py     # Klassisch (Vanilla Skribbl)
│       ├── duo_team.py    # Duo & Team (2+ gleichzeitige Maler, Team-Wertung)
│       ├── imposter.py    # Imposter (reihum 1 Strich, Abstimmung, letzte Chance)
│       ├── draw_battle.py # Draw-Battle (blindes Sterne-Ranking & Podium)
│       ├── stille_post.py # Stille Post (Gartic Phone + Album-Reveal)
│       ├── blur_copy.py   # Blur-Kopie (geblurrte Vorlage + Album-Reveal)
│       ├── klappbild.py   # Klappbild (Kopf/Körper/Beine + Übergangs-Streifen)
│       └── daumenkino.py  # Daumenkino (Onion-Skin + Schleifen-Animation)
└── client/
    ├── theme.css          # Zentrale Design-Tokens (Farben, Schrift, Schatten)
    ├── styles.css         # Layout & Komponenten
    ├── icons.js           # SVG-Icon-Bibliothek (keine Emojis im UI)
    ├── ui.js              # Avatare, Toast, fliegende Reaktionen
    ├── canvas.js          # Wiederverwendbare HTML5-Canvas-Engine (Desktop/Touch/Live/Mutatoren)
    ├── views/
    │   ├── lobby.js       # Lobby + dynamische Einstellungen aus settings_schema
    │   ├── arena.js       # Live-Arena (3-Spalten) & Party-Zeichenbereich
    │   └── phases.js      # Text, Voting, Album-, Klappbild-, Daumenkino-Reveal & Podium
    └── app.js             # Schlanker Koordinator (WebSocket + State-Routing)
```

## Neuen Spielmodus hinzufügen (in 2 Schritten)

1. Neue Datei in `server/modes/mein_modus.py` anlegen, von `DrawMode` erben, `settings_schema` definieren und am Ende `register_mode(MeinModus())` aufrufen.
2. In `server/modes/__init__.py` importieren.

Die Lobby, Einstellungen, Validierung, Timer, Avatare und Chaos-Mutatoren funktionieren **automatisch** – ohne Änderungen an HTML oder `lobby.js`.

## Design / Theme ändern

Alle Farben, Schriftarten, Radien und Hintergründe liegen zentral in `client/theme.css`.
