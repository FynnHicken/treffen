// ==========================================================================
// Spieleliste vom gemeinsamen Spieleserver (games/*/game.json, Issue #6)
// ==========================================================================

/** Bringt Spiele in die Reihenfolge aus `order` (dann Titel). */
function sortGames(games) {
    const list = Object.values(games).sort((a, b) => ((a.order ?? 500) - (b.order ?? 500)) || a.title.localeCompare(b.title, "de"));
    return Object.fromEntries(list.map(g => [g.id, g]));
}

/** Holt /api/games und nimmt die Spiele in partyState.games auf. Fehler: Hub läuft mit den festen Spielen weiter. */
async function loadGameCatalog() {
    try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 4000);
        const res = await fetch("/api/games", { cache: "no-store", signal: ctrl.signal });
        clearTimeout(timer);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = await res.json();
        const games = { ...partyState.games };
        for (const g of (body && Array.isArray(body.games) ? body.games : [])) {
            if (!g || typeof g.id !== "string" || !/^[a-z0-9_]{1,32}$/.test(g.id)) continue;
            if (typeof g.path !== "string" || !/^\/[a-z0-9_-]{1,32}\/$/.test(g.path)) continue;
            games[g.id] = {
                id: g.id,
                order: Number.isInteger(g.order) ? g.order : 500,
                title: String(g.title || g.id),
                icon: String(g.icon || ""),
                minPlayers: Number(g.minPlayers) || 1,
                maxPlayers: Number(g.maxPlayers) || 8,
                desc: String(g.desc || ""),
                cover: String(g.cover || ""),
                minutes: Number(g.minutes) || 15,
                spectators: !!g.spectators,
                embedUrl: g.path,
                fromCatalog: true
            };
        }
        partyState.games = sortGames(games);
    } catch (e) {
        console.warn("[hub] Spieleliste nicht erreichbar, nur feste Spiele:", e);
        partyState.games = sortGames(partyState.games);
    }
    SLOT_GAMES = buildSlotGames();
}

// ==========================================================================
// DOM Initialization & Setup
// ==========================================================================

document.addEventListener("DOMContentLoaded", async () => {
    initUserSession();
    setupEventListeners();
    initThemeSystem();
    // Erst die Spieleliste, sonst kennt der Hub ein laufendes Spiel aus dem ersten Server-Stand nicht
    await loadGameCatalog();
    if (ROOM_CODE) {
        initWebSocket();
        syncPresence();
        setupChannelListener();
        loadVotesFromStorage();
        renderHubTiles();
        // Heartbeat alle 5 s (ohne unnötigen Lobby-Re-Render bei aktiver WS-Verbindung)
        setInterval(sendHeartbeat, 5000);
    }
});

function setupEventListeners() {
    const hubSettingsBtn = document.getElementById("hubSettingsBtn");
    if (hubSettingsBtn) hubSettingsBtn.addEventListener("click", window.openHubSettingsModal);
    const backToHubBtn = document.getElementById("backToHubBtn");
    if (backToHubBtn) backToHubBtn.addEventListener("click", exitActiveGame);

    // User profile badge click
    const userBadge = document.getElementById("currentUserBadge");
    if (userBadge) {
        userBadge.addEventListener("click", openProfileModal);
    }
}

// Festes Design (Arcade-Kacheln). themes.css liefert die Farben für die Fenster.
function initThemeSystem() {
    document.documentElement.setAttribute("data-theme", "cyber-arcade");
}

// ==========================================================================
function ensureCurrentUser() {
    if (!partyState.currentUser) {
        let saved = null;
        try {
            const stored = sessionStorage.getItem(STORAGE_KEY_USER);
            if (stored) saved = JSON.parse(stored);
        } catch (e) {}

        if (!saved) {
            try {
                const storedLocal = localStorage.getItem(STORAGE_KEY_USER);
                if (storedLocal) saved = JSON.parse(storedLocal);
            } catch (e) {}
        }

        if (saved) {
            partyState.currentUser = saved;
            partyState.isHost = saved.isHost;
        } else {
            partyState.currentUser = {
                id: "p_" + Date.now().toString(36) + "_" + Math.random().toString(36).substring(2, 6),
                name: "Spieler",
                avatar: "",
                color: "#6366f1",
                isHost: true,
                status: "Bereit",
                isReady: true,
                joinedAt: Date.now(),
                lastSeen: Date.now()
            };
            partyState.isHost = true;
            try {
                sessionStorage.setItem(STORAGE_KEY_USER, JSON.stringify(partyState.currentUser));
                sessionStorage.setItem(STORAGE_KEY_JOINED, "true");
            } catch (e) {}
        }
    }
}
