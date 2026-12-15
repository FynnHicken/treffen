# CS2-Inventar (im Hub unter `/cs2/`)

Fremdes Projekt: [ianlucas/cs2-inventory-simulator](https://github.com/ianlucas/cs2-inventory-simulator) (MIT, `License.txt`),
Stand vom 2026-12-03. Für Treffen nur so weit angepasst wie nötig; die Original-README steht unten.

**Angepasst** (im Code mit „Treffen“ markiert):
- **Anmeldung über den Hub statt Steam:** `/cs2/hub#ticket=…` (`app/routes/hub._index.tsx`) → `api.hub-sign-in` prüft das
  Ticket (`app/hub-ticket.server.ts`), übernimmt Namen und kopiert den Avatar. Das Inventar hängt am Browser (Cookie
  `_session`), weil der Hub pro Raum neue Spieler-IDs vergibt. Anderer Browser oder gelöschte Cookies = neues Inventar.
- **Unterpfad `/cs2/`:** `app/base-path.ts` für `fetch` & Co., `vite-hub-base.ts` setzt beim Bauen die Pfade zu `public/` um.
- **Cookie** ohne HTTPS-Zwang, Standardsprache Deutsch, Steam-Knöpfe ausgeblendet, Sentry-Quellkarten entfernt.
- **Hintergrundvideos** neu kodiert (VP9, CRF 44, 66 → 11 MB); bei Updates nicht durch die Originale ersetzen.

**Betrieb:** braucht PostgreSQL und Node 24. Compose: Dienste `cs2` (Port 3010, nur intern) und `cs2-db` (Volume `cs2-db`).
Komplett-Image: `allinone.sh` startet beides, Daten in `/app/party-server/data/cs2` (neben den Hub-Konten).
Skin-Bilder, 3D-Ansicht und Schriften kommen von fremden Servern (Internet nötig).
Einstellungen stehen in der Tabelle `Rule` (`docs/rules.md`), z. B. `appShowCommunity` für die Wochenliga.

**Test:** `party-hub/tests/cs2_via_hub.py`

---

# [inventory.cstrike.app](https://inventory.cstrike.app/)

A Counter-Strike 2 **Inventory Simulator** for the web using TypeScript and Remix.

<img src="https://raw.githubusercontent.com/ianlucas/cs2-inventory-simulator/main/screenshot1.png" alt="Inventory Simulator homepage" title="CS2 Inventory Simulator" />

<img src="https://raw.githubusercontent.com/ianlucas/cs2-inventory-simulator/main/screenshot3.png" alt="Inventory Simulator applying sticker" title="CS2 Inventory Simulator" />

<img src="https://raw.githubusercontent.com/ianlucas/cs2-inventory-simulator/main/screenshot2.png" alt="Inventory Simulator case opening" title="CS2 Inventory Simulator" />

## Features

- **Authentication is optional:** most features work without authentication.
- **Steam authentication:** enables Steam players to sync their inventories.
- **Craft Items:** add items to your inventory, including Weapons, Knives, Gloves, Stickers, Agents, Patches, Music Kits, Graffiti, Collectibles, Cases, Keys, and Tools.
- **Equip Items:** equip items as you would do in-game.
- **Case Opening:** unlock cases by using Cases and their Keys.
- **Item Renaming:** use the Name Tag tool to rename items.
- **Apply/Scrape Stickers:** apply and scrape Stickers items.
- **Apply/Remove Patches:** apply and remove Patches on agents.
- **Storage Units:** organize and store items in Storage Units.
- **API for developers:** fetch a user inventory and equipped items by using HTTP endpoints.
- **Partial support for mobile devices**

## Bugs and Feature Requests

Please be sure to add the following prefixes in the title when opening an issue:

- [BUG] for issues you have found within the core functionality.
- [REQ] for requesting a feature not currently implemented.
- [REQ/RULE] for requesting [a rule](https://github.com/ianlucas/cs2-inventory-simulator/blob/main/docs/rules.md) to be implemented.
- For questions or help, please use the [Discussions tab](https://github.com/ianlucas/cs2-inventory-simulator/discussions).

## Documentation

The documentation is divided into several sections:

- [Self-hosting](https://github.com/ianlucas/cs2-inventory-simulator/blob/main/docs/self-hosting.md)
- [Rules](https://github.com/ianlucas/cs2-inventory-simulator/blob/main/docs/rules.md)
- [API for Developers](https://github.com/ianlucas/cs2-inventory-simulator/blob/main/docs/api.md)
