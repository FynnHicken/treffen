// Welche Spiel-IDs der Hub kennt (für Abstimmung, Start, Einstellungen).
//
// Fest eingetragen sind nur die Spiele, die nicht über den gemeinsamen Spieleserver laufen.
// Die Spieltisch-Spiele kommen aus dessen Liste (`/api/games`, aus games/*/game.json):
// neues Spiel = Ordner mit game.json, hier ändert sich nichts (Issue #6).

const ID_RE = /^[a-z0-9_]{1,32}$/;

// Spiele mit eigenem Dienst (nicht im gemeinsamen Spieleserver)
export const STATIC_GAME_IDS = ['skribbol', 'uno', 'codenames', 'price_guess', 'monopoly', 'meme', 'cs2'];
// Falls die Liste (noch) nicht erreichbar ist: der Stand, der vor game.json fest eingetragen war
export const FALLBACK_SERVER_GAME_IDS = ['skribbol_v2', 'mensch', 'schach', 'maumau', 'monopoly2', 'aale'];

/** IDs aus einer Antwort von /api/games, nur gültige und höchstens 200. */
export function idsFromCatalog(body) {
    const games = body && Array.isArray(body.games) ? body.games : [];
    return games
        .map(g => (g && typeof g.id === 'string' ? g.id : ''))
        .filter(id => ID_RE.test(id))
        .slice(0, 200);
}

export function createGameRegistry({ url = '', fetchImpl = globalThis.fetch, log = console } = {}) {
    let serverIds = [...FALLBACK_SERVER_GAME_IDS];
    let loaded = false;
    let timer = null;

    const registry = {
        isKnown(id) {
            return typeof id === 'string' && (STATIC_GAME_IDS.includes(id) || serverIds.includes(id));
        },
        ids() {
            return [...STATIC_GAME_IDS, ...serverIds.filter(id => !STATIC_GAME_IDS.includes(id))];
        },
        get loaded() { return loaded; },

        /** Holt die Liste einmal. true bei Erfolg; bei Fehlern bleibt die alte Liste. */
        async refresh() {
            if (!url || typeof fetchImpl !== 'function') return false;
            try {
                const res = await fetchImpl(url, { signal: AbortSignal.timeout(5000) });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const ids = idsFromCatalog(await res.json());
                if (ids.length === 0) throw new Error('leere Spieleliste');
                const added = ids.filter(id => !serverIds.includes(id));
                serverIds = ids;
                if (!loaded || added.length) log.log(`[games] Spieleliste geladen: ${ids.join(', ')}`);
                loaded = true;
                return true;
            } catch (e) {
                log.warn(`[games] Spieleliste von ${url} nicht erreichbar (${e.message}), nutze ${loaded ? 'letzten Stand' : 'feste Liste'}`);
                return false;
            }
        },

        /** Lädt sofort, dann alle 30 s bis es klappt, danach alle 5 min. */
        start() {
            if (!url) return;
            const tick = async () => {
                await registry.refresh();
                timer = setTimeout(tick, loaded ? 5 * 60_000 : 30_000);
                timer.unref?.();
            };
            tick();
        },
        stop() { if (timer) clearTimeout(timer); timer = null; }
    };
    return registry;
}
