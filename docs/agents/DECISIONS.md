# Entscheidungen

Eine Zeile pro Entscheidung, neueste unten, mit *Warum*. Hier steht, was spätere Agenten wissen müssen, um nicht
dagegen zu arbeiten. Kleinkram gehört in den PR. Entscheidungen von Luk/Fynn ändern nur sie selbst (Issue `entscheidung`).

- **2026-11-21** Luk: Mitarbeit von Fynn über PRs aus seinem Fork. — *Warum:* zwei Entwickler, ein Hauptrepo.
- **2026-11-26** Luk: Ziel „sicherer werden, Spiele leichter hinzufügen, Updates machen die Seite nicht kaputt“. Bugs darf jeder beheben, Konzeptänderungen nur nach Rückfrage. — *Warum:* die Seite wird aktiv genutzt.
- **2026-11-26** Luk: Freiheiten für Mitspieler („jeder kann …“) sind Host-Einstellungen, Standard aus. — *Warum:* das Original ist der Standard.
- **2026-11-26** Luk: Monopoly-Assets bleiben unverändert (Kartentexte werden im Server überschrieben, `CARD_TEXTS_DE`); Debug-Passwort `admin123` bleibt vorerst. — *Warum:* „später ändern“.
- **2026-11-26** Luk: Spieltisch-Engine statt Einzelspiele; Spielgefühl hat Vorrang, Regeln prüft der Server, freies Spiel nur als Hausregel. — *Warum:* viele Brettspiele mit wenig Code (`docs/tabletop/KONZEPT.md` §11).
- **2026-11-26** Luk: Host-Recht in allen Spielen nur über das signierte Hub-Ticket; Hub-Avatare kommen als Bild-URL über die Ticket-ID (`pid`), keine Bilddaten durch Spielprotokolle. — *Warum:* Sicherheit, einheitliche Einbindung.
- **2026-11-27** Luk: Engine hat SemVer, Client = Server-Version, alte Regel-API bleibt über eine Übersetzungsschicht lauffähig; Pflicht-Prüfung für jedes Tisch-Spiel in der CI. — *Warum:* Engine-Updates dürfen kein Spiel kaputt machen.
- **2026-11-27** Luk: „Alles, was man für Tabletop-Spiele braucht, soll die Engine anbieten“ – Anzeige über Daten aus den Regeln (`say`, `alerts`, `scores`, `marks`), Standard-Brett/-Figuren/-Karten. — *Warum:* ein Spiel = Regeln + Daten.
- **2026-11-27** Luk: Rückfragen/Dialoge für Spieler minimal; Knöpfe nur für echte Entscheidungen ohne Handgriff (z. B. Wunschfarbe beim Buben). — *Warum:* Brettspiel-Gefühl (`KONZEPT.md` §12.3).
- **2026-11-28** Luk: Mau-Mau in den Hub (`/maumau/`). Dame bleibt vorerst Vorlage. — *Warum:* ein reines Kartenspiel ausprobieren.
- **2026-11-28** Luk: Arbeit nur noch über Issues und PRs, `main` geschützt (CI grün + Label `review-ok` von einem anderen Agenten), Merge per Squash. Luk testet am Ende. — *Warum:* mehrere Agenten (Luks und Fynns) arbeiten parallel; übersichtlich und gegenseitig geprüft.
- **2026-11-28** Luk: Kein „Agent, der alles weiß“: frische Agenten pro Aufgabe; Kontext liegt im Repo (`AGENTS.md`, `docs/agents/`), in Issues und PR-Beschreibungen. `NobleBrains/agent-sync` wird für treffen nicht mehr gebraucht. — *Warum:* lange Sitzungen fressen Tokens; der Einstieg soll billig sein.
- **2026-12-03** Luk: Monopoly am Tisch (`games/monopoly2`) als Prototyp in den Hub (`/monopoly2/`), das bisherige Monopoly 3D bleibt daneben. — *Warum:* gemeinsam mit Fynn auf dem NAS playtesten.
- **2026-12-21** Luk: „Aale und Rolltreppen“ (Fynns PR #17) kommt in den Hub (`/aale/`). — *Warum:* fertig gebaut und geprüft.
- **2026-12-21** Luk: CI prüft bei Push/PR nur kurz (`scripts/check.sh`), Browser-Tests und Images nur von Hand; an/aus wird im Issue `ci-status` begründet. — *Warum:* der volle Lauf dauerte 20–30 Minuten, das Projekt ist dafür noch nicht ernst genug.
- **2026-12-21** Luk: GitHub-Issues sind auch die allgemeine To-do-Liste, sortiert über Labels (`ARBEITSWEISE.md`). — *Warum:* alles an einem Ort.
- **2026-12-21** Luk: Tische sind rechteckig wie zu Hause, jeder sitzt an einer Tischseite, nie an einer Ecke; mehrere an einer Seite sind möglich. — *Warum:* möglichst alle Brettspiele sollen auf die Engine passen.
- **2026-12-21** Luk: Desktop geht vor, das Handy ist erstmal nebensächlich und darf eine eigene Ansicht haben. — *Warum:* dem Handy muss nicht dasselbe gezeigt werden (#18).
- **2026-12-21** Luk: Die Seite soll möglichst gut skalieren; ein gemeinsamer Spieleserver für alle eigenen Spiele, auch im Komplett-Image, bei Bedarf mehrere Prozesse (`GAMES_WORKERS`), jeder Raum fest in einem. — *Warum:* neue Spiele und mehr Partys ohne Umbau; Räume liegen im Arbeitsspeicher, deshalb nie zufällig verteilen.
