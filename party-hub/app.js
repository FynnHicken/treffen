// ==========================================================================
// Party-Hub State, Dynamic Multi-Tab Presence & Data
// ==========================================================================

// Generate a clean 6-character alphanumeric party code (avoiding ambiguous characters 0, O, 1, I)
function generatePartyCode(len = 6) {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code = "";
    for (let i = 0; i < len; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
}

// Read room code from URL ?room=... or ?code=...
const urlParams = new URLSearchParams(window.location.search);
let rawCode = (urlParams.get("room") || urlParams.get("code") || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 32);

// Note: If no room code is provided in URL, ROOM_CODE is empty ("") so the user lands on the Welcome screen.
const ROOM_CODE = rawCode;

const GLOBAL_PROFILE_KEY = "partyhub_global_profile";

function getGlobalProfile() {
    try {
        const raw = localStorage.getItem(GLOBAL_PROFILE_KEY);
        if (raw) return JSON.parse(raw);
    } catch (e) {}
    return null;
}

function saveGlobalProfile(profile) {
    if (!profile) return;
    const clean = {
        name: profile.name || "Gast",
        avatar: isSafeAvatarDataUrl(profile.avatar) ? profile.avatar : "",
        color: sanitizeAvatarColor(profile.color)
    };
    try {
        localStorage.setItem(GLOBAL_PROFILE_KEY, JSON.stringify(clean));
    } catch (e) {}
    if (typeof syncAuthProfileIfLoggedIn === "function") {
        syncAuthProfileIfLoggedIn(clean);
    }
}

function getStorageKeyPlayers(code = ROOM_CODE) { return `partyhub_roster_${code}`; }
function getStorageKeyUser(code = ROOM_CODE) { return `partyhub_user_${code}`; }
function getStorageKeyJoined(code = ROOM_CODE) { return `partyhub_joined_${code}`; }
function getStorageKeyVotes(code = ROOM_CODE) { return `partyhub_votes_${code}`; }

const STORAGE_KEY_PLAYERS = `partyhub_roster_${ROOM_CODE}`;
const STORAGE_KEY_USER = `partyhub_user_${ROOM_CODE}`;
const STORAGE_KEY_JOINED = `partyhub_joined_${ROOM_CODE}`;
const STORAGE_KEY_VOTES = `partyhub_votes_${ROOM_CODE}`;

// Native cross-tab broadcast bus (fallback for same-device multi-tab)
const channel = (typeof BroadcastChannel !== "undefined" && ROOM_CODE) ? new BroadcastChannel(`partyhub_bus_${ROOM_CODE}`) : null;

// ==========================================================================
// Real-Time Multi-Device WebSocket Client
// ==========================================================================
let socket = null;
let socketReconnectTimer = null;
let socketConnected = false;

function initWebSocket() {
    if (!ROOM_CODE) return;
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
        return;
    }

    const wsProto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsHost = window.location.host;
    const wsUrl = `${wsProto}//${wsHost}/party-ws?room=${encodeURIComponent(ROOM_CODE)}`;

    try {
        socket = new WebSocket(wsUrl);

        socket.onopen = () => {
            console.log("⚡ Live WebSocket connected for room:", ROOM_CODE);
            socketConnected = true;
            updateConnectionStatus(true);

            if (partyState.currentUser) {
                sendSocketMessage({
                    type: "JOIN",
                    room: ROOM_CODE,
                    user: partyState.currentUser
                });
            }
        };

        socket.onmessage = (event) => {
            try {
                const data = JSON.parse(event.data);
                handleServerMessage(data);
            } catch (err) {
                console.error("Failed to parse WebSocket message:", err);
            }
        };

        socket.onclose = () => {
            socketConnected = false;
            updateConnectionStatus(false);
            clearTimeout(socketReconnectTimer);
            socketReconnectTimer = setTimeout(initWebSocket, 2000);
        };

        socket.onerror = (err) => {
            socketConnected = false;
            updateConnectionStatus(false);
        };
    } catch (e) {
        socketReconnectTimer = setTimeout(initWebSocket, 2500);
    }
}

function updateConnectionStatus(connected) {
    const el = document.getElementById("liveIndicator");
    if (!el) return;
    if (connected) {
        el.className = "live-dot-badge";
        el.title = "Live mit allen Geräten verbunden";
    } else {
        el.className = "live-dot-badge disconnected";
        el.title = "Verbindung wird wiederhergestellt...";
    }
}

// Spielernamen, Avatare, Farben und Raumcodes kommen von anderen Clients –
// vor jeder Ausgabe per innerHTML escapen.
function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function safeColor(value) {
    return /^#[0-9a-fA-F]{3,8}$/.test(value || "") ? value : "#6366f1";
}

// Zufälliges Geheimnis pro Browser: bindet die eigene Spieler-ID serverseitig,
// damit niemand anderes mit derselben ID (z. B. der Host-ID) beitreten kann.
const CLIENT_SECRET_KEY = "treffen_client_secret";
function getClientSecret() {
    try {
        let secret = localStorage.getItem(CLIENT_SECRET_KEY);
        if (!secret) {
            const bytes = new Uint8Array(24);
            crypto.getRandomValues(bytes);
            secret = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
            localStorage.setItem(CLIENT_SECRET_KEY, secret);
        }
        return secret;
    } catch (e) {
        if (!window.__treffenSecret) {
            window.__treffenSecret = Math.random().toString(36).slice(2) + Date.now().toString(36);
        }
        return window.__treffenSecret;
    }
}

function sendSocketMessage(msg) {
    if (socket && socket.readyState === WebSocket.OPEN) {
        try {
            if (msg && msg.type === "JOIN") {
                msg = { ...msg, secret: getClientSecret() };
            }
            socket.send(JSON.stringify(msg));
        } catch (e) {
            console.error("WebSocket send error:", e);
        }
    }
}

function broadcast(msg) {
    if (channel) {
        try {
            channel.postMessage(msg);
        } catch (e) {
            console.error("Broadcast error:", e);
        }
    }
    sendSocketMessage(msg);
}

const partyState = {
    roomCode: ROOM_CODE,
    isHost: false,
    currentUser: null,
    players: [],
    games: {
        skribbol_v2: {
            id: "skribbol_v2",
            title: "Skribbol",
            icon: "",
            minPlayers: 1,
            maxPlayers: 12,
            desc: "Zeichnen und Raten neu gedacht: Klassisch, Duo & Team-Malen auf einer Leinwand, Draw-Battle mit blindem Ranking, Stille Post und Blur-Kopie.",
            cover: "assets/cover_skribbol.jpg",
            minutes: 15,
            embedUrl: "/skribbol/"
        },
        skribbol: {
            id: "skribbol",
            title: "skribbl (Legacy)",
            legacy: true,
            icon: "",
            minPlayers: 2,
            maxPlayers: 12,
            desc: "Klassische Open-Source-Version (wird bald durch Skribbol abgelöst).",
            cover: "assets/cover_skribbol.jpg",
            minutes: 15,
            embedUrl: "/skribbl/"
        },
        uno: {
            id: "uno",
            title: "UNO",
            legacy: true,
            icon: "",
            minPlayers: 2,
            maxPlayers: 8,
            desc: "Der fiese Kartenklassiker ohne Werbung. Ziehe 4, Aussetzen und Farbwünsche sorgen für beste Schadenfreude.",
            cover: "assets/cover_sunos.jpg",
            minutes: 10,
            embedUrl: "/uno/"
        },
        codenames: {
            id: "codenames",
            title: "Codenames",
            legacy: true,
            icon: "",
            minPlayers: 2,
            maxPlayers: 12,
            desc: "Zwei Geheimdienstchefs geben geheime Ein-Wort-Hinweise. Welches Agenten-Team entschlüsselt zuerst alle eigenen Wörter?",
            cover: "",
            minutes: 20,
            embedUrl: "/codenames/"
        },
        price_guess: {
            id: "price_guess",
            title: "Guess The Price",
            icon: "🏷️",
            minPlayers: 1,
            maxPlayers: 12,
            desc: "Errate die Preise von echten Produkten! Klassischer Schätzmodus, Höher oder Niedriger (This or That) und Echtzeit-Mehrspieler mit Freunden.",
            cover: "assets/cover_price.jpg",
            minutes: 10,
            embedUrl: "/price-guess/"
        },
        monopoly: {
            id: "monopoly",
            title: "Monopoly 3D",
            icon: "🎩",
            minPlayers: 2,
            maxPlayers: 8,
            desc: "Der legendäre Brettspiel-Klassiker in 3D mit deutscher 2012 ROM-Ausstattung, Straßenhandel, Häuserbau und Computergegnern!",
            cover: "assets/cover_monopolio.jpg",
            minutes: 60,
            embedUrl: "/monopoly/"
        },
        mensch: {
            id: "mensch",
            title: "Mensch ärgere dich nicht",
            icon: "🎲",
            minPlayers: 1,
            maxPlayers: 8,
            desc: "Der Klassiker am 3D-Spieltisch: Becher schütteln, Figuren ziehen, rauswerfen. Bis 4 auf dem Kreuz, ab 5 wächst das Brett von selbst zum Stern für 6 oder 8. Freie Plätze übernehmen Computer.",
            cover: "assets/cover_mensch.jpg",
            minutes: 30,
            spectators: true, // mehr Gäste als Plätze → schauen zu
            embedUrl: "/mensch/"
        },
        schach: {
            id: "schach",
            title: "Schach",
            icon: "♟️",
            minPlayers: 1,
            maxPlayers: 4,
            desc: "Am 3D-Spieltisch aus Holz: Figuren greifen und setzen. Klassisch zu zweit oder gegen Stockfish (5 Stufen) – oder zu viert als Teamschach, Tandem mit zwei Brettern oder Vierschach auf dem Kreuzbrett.",
            cover: "assets/cover_schach.jpg",
            minutes: 20,
            spectators: true,
            embedUrl: "/schach/"
        },
        maumau: {
            id: "maumau",
            title: "Mau-Mau",
            icon: "🂡",
            minPlayers: 1,
            maxPlayers: 6,
            desc: "Das Kartenspiel am 3D-Tisch: Karten aus der Hand auf die Ablage ziehen, Stapel antippen zum Ziehen. 7 = zwei ziehen, 8 = aussetzen, Bube wünscht eine Farbe. Freie Plätze übernehmen Computer.",
            cover: "assets/cover_maumau.jpg",
            minutes: 15,
            spectators: true,
            embedUrl: "/maumau/"
        },
        meme: {
            id: "meme",
            title: "Guess the Meme",
            icon: "🃏",
            minPlayers: 1,
            maxPlayers: 12,
            desc: "Hitster-Prinzip für Internetkultur (1996–2025): Ordne ikonische Memes von Rickroll bis Tung Tung Tung Sahur chronologisch in deine Timeline ein – inkl. Dazwischenfunken-Tokens!",
            cover: "assets/cover_meme.jpg",
            minutes: 15,
            embedUrl: "/meme/"
        },
        monopoly2: {
            id: "monopoly2",
            title: "Monopoly am Tisch",
            icon: "🏠",
            minPlayers: 1,
            maxPlayers: 4,
            desc: "Prototyp: Monopoly wie am echten Tisch. Becher schütteln, mit Geldscheinen zahlen, Miete selbst einfordern, Karten zum Handeln hinschieben. Noch ohne Häuser, Ereigniskarten und Gefängnis. Am besten am Rechner, freie Plätze übernehmen Computer.",
            cover: "assets/cover_monopoly2.jpg",
            minutes: 30,
            spectators: true,
            embedUrl: "/monopoly2/"
        },
        aale: {
            id: "aale",
            title: "Aale und Rolltreppen",
            icon: "🐍",
            minPlayers: 1,
            maxPlayers: 6,
            desc: "Leiterspiel unter Wasser am 3D-Tisch: würfeln, Figur antippen und losschwimmen. Rolltreppen fahren hoch, Aale ziehen runter. Wer zuerst genau auf Feld 100 landet, gewinnt. Freie Plätze übernehmen Computer.",
            cover: "assets/cover_aale.jpg",
            minutes: 15,
            spectators: true,
            embedUrl: "/aale/"
        },
        cs2: {
            id: "cs2",
            title: "CS2-Inventar",
            icon: "🔫",
            minPlayers: 1,
            maxPlayers: 12,
            desc: "Counter-Strike-Kisten öffnen, Skins und Messer zusammenstellen, Sticker kleben und Loadouts bauen. Jeder hat sein eigenes Inventar, besonders seltene Funde sehen alle.",
            cover: "assets/cover_cs2.jpg",
            minutes: 15,
            embedUrl: "/cs2/"
        }
    },
    isVotingActive: false,
    votes: {
        skribbol_v2: 0,
        skribbol: 0,
        uno: 0,
        codenames: 0,
        price_guess: 0,
        monopoly: 0,
        mensch: 0,
        schach: 0,
        maumau: 0,
        meme: 0,
        monopoly2: 0,
        aale: 0,
        cs2: 0
    },
    userVotedGame: null,
    selectedGameId: null, // was die Bühne zeigt (nur lokal)
    activeGame: null,     // { gameId, lobbyId } vom Server, solange ein Spiel läuft
    history: [],          // gestartete Spiele des Raums (vom Server), für „Heute gespielt“
    hubSettings: { anyoneCanVote: false },
    activeModalGameId: null,
    currentLobbyId: null,
    skribblSettings: {
        mode: "classic",
        language: "german",
        rounds: "3",
        drawingTime: "80",
        customWords: ""
    }
};

let welcomeAvatarEditor = null;
let profileAvatarEditor = null;

// ==========================================================================
// Welcome Overlay & Entry Management
// ==========================================================================

function showWelcomeOverlay(opts = {}) {
    const overlay = document.getElementById("welcomeOverlay");
    if (!overlay) return;

    const mode = opts.mode || (ROOM_CODE ? "direct" : "choice");
    const nameInput = document.getElementById("welcomeNicknameInput");
    const picker = document.getElementById("welcomeAvatarPicker");
    const titleEl = document.getElementById("welcomeTitle");
    const subtitleEl = document.getElementById("welcomeSubtitle");
    const directBadge = document.getElementById("welcomeDirectBadge");
    const directCodeDisplay = document.getElementById("welcomeDirectCodeDisplay");
    const choiceActions = document.getElementById("welcomeChoiceActions");
    const directActions = document.getElementById("welcomeDirectActions");

    // Load existing global profile or choose random body color
    const globalProfile = getGlobalProfile();
    const chosenName = globalProfile ? globalProfile.name : "";
    const chosenFace = globalProfile && isSafeAvatarDataUrl(globalProfile.avatar) ? globalProfile.avatar : "";
    const chosenColor = globalProfile && globalProfile.color
        ? sanitizeAvatarColor(globalProfile.color)
        : AVATAR_BODY_COLORS[Math.floor(Math.random() * AVATAR_BODY_COLORS.length)];

    if (nameInput) {
        nameInput.value = chosenName || "";
        setTimeout(() => nameInput.focus(), 150);
    }

    if (picker) {
        const glowEl = document.getElementById("welcomeStudioGlow");
        if (glowEl) glowEl.style.setProperty("--studio-glow-color", chosenColor);
        welcomeAvatarEditor = createAvatarEditor(picker, {
            initialColor: chosenColor,
            initialFace: chosenFace,
            onChange: ({ color }) => {
                if (glowEl && color) glowEl.style.setProperty("--studio-glow-color", color);
            }
        });
        if (welcomeAvatarEditor) {
            welcomeAvatarEditor.setPreviewName(nameInput ? nameInput.value : "");
            if (nameInput && !nameInput._previewBound) {
                nameInput._previewBound = true;
                nameInput.addEventListener("input", () => {
                    if (welcomeAvatarEditor) welcomeAvatarEditor.setPreviewName(nameInput.value);
                });
            }
            const createBtn = document.getElementById("btnWelcomeCreate");
            if (createBtn && !createBtn._crownBound) {
                createBtn._crownBound = true;
                createBtn.addEventListener("mouseenter", () => welcomeAvatarEditor && welcomeAvatarEditor.setHostCrown(true));
                createBtn.addEventListener("mouseleave", () => welcomeAvatarEditor && welcomeAvatarEditor.setHostCrown(false));
                createBtn.addEventListener("focus", () => welcomeAvatarEditor && welcomeAvatarEditor.setHostCrown(true));
                createBtn.addEventListener("blur", () => welcomeAvatarEditor && welcomeAvatarEditor.setHostCrown(false));
            }
        }
    }

    if (mode === "direct" && ROOM_CODE) {
        if (titleEl) titleEl.innerText = "Party beitreten";
        if (subtitleEl) subtitleEl.innerText = "Wähle deinen Namen & Avatar, um der Party beizutreten:";
        if (directBadge) {
            directBadge.style.display = "inline-flex";
            if (directCodeDisplay) directCodeDisplay.innerText = ROOM_CODE;
        }
        if (choiceActions) choiceActions.style.display = "none";
        if (directActions) directActions.style.display = "flex";
    } else {
        if (titleEl) titleEl.innerText = "Willkommen bei Treffen!";
        if (subtitleEl) subtitleEl.innerText = "Wähle deinen Namen & Avatar für den gemeinsamen Spieleabend:";
        if (directBadge) directBadge.style.display = "none";
        if (choiceActions) choiceActions.style.display = "flex";
        if (directActions) directActions.style.display = "none";
    }

    overlay.style.display = "flex";
    refreshOpenRooms();
    startOpenRoomsPolling();
}

function hideWelcomeOverlay() {
    const overlay = document.getElementById("welcomeOverlay");
    if (overlay) overlay.style.display = "none";
    stopOpenRoomsPolling();
}

let openRoomsPollTimer = null;
let expiryAnimTimer = null;
let currentRoomExpiresAt = null;
let currentRoomTtlMs = 60000;

function startOpenRoomsPolling() {
    stopOpenRoomsPolling();
    openRoomsPollTimer = setInterval(refreshOpenRooms, 3000);
    ensureExpiryAnimTimer();
}

function stopOpenRoomsPolling() {
    if (openRoomsPollTimer) {
        clearInterval(openRoomsPollTimer);
        openRoomsPollTimer = null;
    }
}

function ensureExpiryAnimTimer() {
    if (!expiryAnimTimer) {
        expiryAnimTimer = setInterval(updateExpiryAnimations, 150);
    }
}

function updateExpiryAnimations() {
    const now = Date.now();
    let hasActiveCountdown = false;
    // 1. Update open room cards in modals
    const bars = document.querySelectorAll(".room-expiry-bar");
    bars.forEach(bar => {
        const expAt = parseInt(bar.getAttribute("data-expires-at") || "0", 10);
        const ttl = parseInt(bar.getAttribute("data-ttl") || "60000", 10);
        if (!expAt) return;
        hasActiveCountdown = true;
        const remMs = Math.max(0, expAt - now);
        const pct = Math.max(0, Math.min(100, (remMs / ttl) * 100));
        bar.style.width = `${pct}%`;
        bar.style.background = remMs <= 15000 ? "#ef4444" : (remMs <= 30000 ? "#f59e0b" : "#22c55e");
        const secEl = bar.closest(".open-room-card")?.querySelector(".room-expiry-sec");
        if (secEl) {
            secEl.innerText = `⏳ ${Math.ceil(remMs / 1000)}s`;
            secEl.style.color = remMs <= 15000 ? "#ef4444" : "#f59e0b";
        }
    });

    // 2. Update active room solo banner (erst in den letzten 30s einblenden, damit kein Stress entsteht)
    const banner = document.getElementById("soloRoomExpiryBanner");
    if (banner) {
        if (currentRoomExpiresAt && partyState.players.length <= 1) {
            hasActiveCountdown = true;
            const remMs = Math.max(0, currentRoomExpiresAt - now);
            if (remMs <= 30000) {
                const pct = Math.max(0, Math.min(100, (remMs / 30000) * 100));
                banner.style.display = "flex";
                const secSpan = document.getElementById("soloRoomExpirySec");
                if (secSpan) secSpan.innerText = `${Math.ceil(remMs / 1000)}s`;
                const barEl = document.getElementById("soloRoomExpiryBar");
                if (barEl) barEl.style.width = `${pct}%`;
            } else {
                banner.style.display = "none";
            }
        } else {
            banner.style.display = "none";
        }
    }

    // Timer anhalten, wenn kein Countdown sichtbar ist
    if (!hasActiveCountdown && expiryAnimTimer) {
        clearInterval(expiryAnimTimer);
        expiryAnimTimer = null;
    }
}

window.extendRoomTtl = function() {
    currentRoomExpiresAt = Date.now() + 60000;
    sendSocketMessage({ type: "EXTEND_ROOM_TTL", room: ROOM_CODE });
    updateExpiryAnimations();
    showToast("🔄 Raum-Timer auf 60 Sekunden zurückgesetzt!");
};

let _lastActivitySentAt = 0;
function reportSoloUserActivity() {
    if (document.visibilityState !== "visible") return;
    if (!ROOM_CODE || !partyState.players || partyState.players.length > 1 || partyState.activeGame) return;
    const now = Date.now();
    if (now - _lastActivitySentAt < 5000) return;
    _lastActivitySentAt = now;
    if (currentRoomExpiresAt) {
        currentRoomExpiresAt = now + currentRoomTtlMs;
        updateExpiryAnimations();
    }
    sendSocketMessage({ type: "USER_ACTIVITY", room: ROOM_CODE });
}
["pointerdown", "keydown", "mousemove", "touchstart"].forEach(evt => {
    window.addEventListener(evt, reportSoloUserActivity, { passive: true });
});

window.refreshOpenRooms = async function() {
    const containers = [
        document.getElementById("welcomeOpenRoomsList"),
        document.getElementById("codeModalOpenRoomsList")
    ].filter(Boolean);
    if (containers.length === 0) return;

    try {
        const res = await fetch("/party-ws/rooms", { cache: "no-store" });
        const data = await res.json();
        const rooms = Array.isArray(data.rooms) ? data.rooms : [];
        const now = Date.now();

        const html = rooms.length === 0
            ? `<div style="font-size: 0.84rem; color: var(--ink-light); text-align: center; padding: 10px; border: 1px dashed rgba(148,163,184,0.35); border-radius: 10px;">Aktuell keine offenen Räume – erstelle einfach eine neue Party!</div>`
            : rooms.map(r => {
                const hasExpiry = typeof r.remainingMs === "number" && r.remainingMs > 0;
                const ttl = r.ttlTotalMs || r.ttlMs || 60000;
                const targetTs = hasExpiry ? (now + r.remainingMs) : 0;
                const remSec = hasExpiry ? Math.ceil(r.remainingMs / 1000) : 0;
                const pct = hasExpiry ? Math.max(0, Math.min(100, (r.remainingMs / ttl) * 100)) : 100;
                const playersText = (r.players || []).map(p => `<span class="open-room-player-chip">${renderAvatarHtml(p.avatar, p.color, "treffen-avatar-xs")} ${escapeHtml(p.name)}</span>`).join("");
                const expiryBadge = hasExpiry
                    ? `<span class="room-expiry-sec" style="font-size: 0.74rem; font-weight: 800; color: #f59e0b; background: rgba(245,158,11,0.14); padding: 2px 6px; border-radius: 6px;">⏳ ${remSec}s</span>`
                    : "";
                const expiryBar = hasExpiry
                    ? `<div style="width: 100%; height: 4px; background: rgba(0,0,0,0.12); border-radius: 2px; overflow: hidden; margin-top: 4px;">
                           <div class="room-expiry-bar" data-expires-at="${targetTs}" data-ttl="${ttl}" style="width: ${pct}%; height: 100%; background: #22c55e; transition: width 0.15s linear;"></div>
                       </div>`
                    : "";
                return `
                    <div class="open-room-card" style="display: flex; flex-direction: column; padding: 8px 10px; border-radius: 10px; border: var(--ink-border); background: var(--bg-surface);">
                        <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                            <div style="display: flex; flex-direction: column; gap: 2px;">
                                <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                                    <strong style="font-family: monospace; font-size: 0.95rem; letter-spacing: 0.08em;">#${escapeHtml(r.code)}</strong>
                                    <span class="open-room-host-chip" style="font-size: 0.78rem; color: var(--ink-light); display: inline-flex; align-items: center; gap: 4px;">${renderAvatarHtml(r.hostAvatar, r.hostColor, "treffen-avatar-xs", true)} ${escapeHtml(r.hostName || 'Host')}</span>
                                    ${expiryBadge}
                                </div>
                                <span style="font-size: 0.75rem; color: var(--ink-light); display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">👥 ${Number(r.playerCount) || 0} Spieler: ${playersText}</span>
                            </div>
                            <button type="button" class="action-btn-sm" data-room-code="${escapeHtml(r.code)}" onclick="quickJoinOpenRoom(this.dataset.roomCode)" style="padding: 6px 12px; font-size: 0.82rem;">Beitreten →</button>
                        </div>
                        ${expiryBar}
                    </div>
                `;
            }).join("");

        containers.forEach(c => { c.innerHTML = html; });
        ensureExpiryAnimTimer();
    } catch (e) {
        // Ignore transient network errors
    }
};

window.quickJoinOpenRoom = function(code) {
    if (!code) return;
    const codeInput = document.getElementById("welcomeCodeInput");
    if (codeInput) codeInput.value = code;
    const joinInput = document.getElementById("joinCodeInput");
    if (joinInput) joinInput.value = code;

    const welcomeOverlay = document.getElementById("welcomeOverlay");
    if (welcomeOverlay && welcomeOverlay.style.display !== "none") {
        handleWelcomeJoinParty();
    } else {
        handleCodeSubmit();
    }
};

window.handleQuickViewCatalog = function() {
    if (ROOM_CODE) {
        hideWelcomeOverlay();
        const grid = document.getElementById("gamesGrid");
        if (grid) grid.scrollIntoView({ behavior: "smooth" });
        return;
    }
    handleWelcomeCreateParty();
};

window.switchToWelcomeChoiceMode = function() {
    showWelcomeOverlay({ mode: "choice" });
};

window.handleWelcomeCreateParty = function() {
    const nameInput = document.getElementById("welcomeNicknameInput");
    const nickname = (nameInput && nameInput.value.trim()) ? nameInput.value.trim() : "Host";
    const avatar = welcomeAvatarEditor ? welcomeAvatarEditor.getFaceDataUrl() : "";
    const color = welcomeAvatarEditor ? welcomeAvatarEditor.getColor() : "#6366f1";

    const profile = { name: nickname, avatar, color };
    saveGlobalProfile(profile);

    const newCode = generatePartyCode(6);

    const newUser = {
        id: "p_" + Date.now().toString(36) + "_" + Math.random().toString(36).substring(2, 6),
        name: nickname,
        avatar: avatar,
        color: color,
        isHost: true,
        isCreator: true,
        status: "Bereit",
        isReady: true,
        joinedAt: Date.now(),
        lastSeen: Date.now()
    };

    try {
        sessionStorage.setItem(`partyhub_user_${newCode}`, JSON.stringify(newUser));
        sessionStorage.setItem(`partyhub_joined_${newCode}`, "true");
        sessionStorage.setItem("partyhub_auto_join", "true");
        sessionStorage.setItem("partyhub_as_host", "true");
    } catch (e) {}

    const targetUrl = new URL(window.location.origin + window.location.pathname);
    targetUrl.searchParams.set("room", newCode);
    window.location.href = targetUrl.toString();
};

window.handleWelcomeJoinParty = function(e) {
    if (e) e.preventDefault();

    const nameInput = document.getElementById("welcomeNicknameInput");
    const nickname = (nameInput && nameInput.value.trim()) ? nameInput.value.trim() : "Gast";
    const avatar = welcomeAvatarEditor ? welcomeAvatarEditor.getFaceDataUrl() : "";
    const color = welcomeAvatarEditor ? welcomeAvatarEditor.getColor() : "#6366f1";

    const codeInput = document.getElementById("welcomeCodeInput");
    const rawInputCode = (codeInput ? codeInput.value : "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 32);

    if (!rawInputCode) {
        showToast("Bitte gib einen gültigen Party-Code ein! ⚠️");
        if (codeInput) codeInput.focus();
        return;
    }

    const profile = { name: nickname, avatar, color };
    saveGlobalProfile(profile);

    const newUser = {
        id: "p_" + Date.now().toString(36) + "_" + Math.random().toString(36).substring(2, 6),
        name: nickname,
        avatar: avatar,
        color: color,
        isHost: false,
        isCreator: false,
        status: "Bereit",
        isReady: true,
        joinedAt: Date.now(),
        lastSeen: Date.now()
    };

    try {
        sessionStorage.setItem(`partyhub_user_${rawInputCode}`, JSON.stringify(newUser));
        sessionStorage.setItem(`partyhub_joined_${rawInputCode}`, "true");
        sessionStorage.setItem("partyhub_auto_join", "true");
        sessionStorage.removeItem("partyhub_as_host");
    } catch (e) {}

    const targetUrl = new URL(window.location.origin + window.location.pathname);
    targetUrl.searchParams.set("room", rawInputCode);
    window.location.href = targetUrl.toString();
};

window.handleWelcomeDirectJoin = function() {
    if (!ROOM_CODE) {
        handleWelcomeCreateParty();
        return;
    }

    const nameInput = document.getElementById("welcomeNicknameInput");
    const nickname = (nameInput && nameInput.value.trim()) ? nameInput.value.trim() : "Gast";
    const avatar = welcomeAvatarEditor ? welcomeAvatarEditor.getFaceDataUrl() : "";
    const color = welcomeAvatarEditor ? welcomeAvatarEditor.getColor() : "#6366f1";

    const profile = { name: nickname, avatar, color };
    saveGlobalProfile(profile);

    const asHost = sessionStorage.getItem("partyhub_as_host") === "true";

    const newUser = {
        id: "p_" + Date.now().toString(36) + "_" + Math.random().toString(36).substring(2, 6),
        name: nickname,
        avatar: avatar,
        color: color,
        isHost: asHost,
        isCreator: asHost,
        status: "Bereit",
        isReady: true,
        joinedAt: Date.now(),
        lastSeen: Date.now()
    };

    try {
        sessionStorage.setItem(STORAGE_KEY_USER, JSON.stringify(newUser));
        sessionStorage.setItem(STORAGE_KEY_JOINED, "true");
        sessionStorage.setItem("partyhub_auto_join", "true");
    } catch (err) {}

    partyState.currentUser = newUser;
    partyState.isHost = newUser.isHost;

    hideWelcomeOverlay();

    updateHeaderUserBadge();
    syncPresence();

    initWebSocket();
    sendSocketMessage({
        type: "JOIN",
        room: ROOM_CODE,
        user: newUser
    });

    showToast(`Willkommen bei Treffen, ${newUser.name}! 🎉`);
};

// Aliases for compatibility
function showJoinModal() {
    showWelcomeOverlay({ mode: ROOM_CODE ? "direct" : "choice" });
}

window.handleJoinSubmit = function(e) {
    handleWelcomeDirectJoin();
};

// ==========================================================================
// Multi-Tab Presence & Session Management
// ==========================================================================

function initUserSession() {
    if (!ROOM_CODE) {
        showWelcomeOverlay({ mode: "choice" });
        return;
    }

    // Room info in UI
    const hudRoomCode = document.getElementById("hudRoomCode");
    if (hudRoomCode) hudRoomCode.innerText = ROOM_CODE;

    const shareModalCode = document.getElementById("shareModalCodeDisplay");
    if (shareModalCode) shareModalCode.innerText = ROOM_CODE;

    const qrFallbackText = document.getElementById("qrFallbackText");
    if (qrFallbackText) qrFallbackText.innerText = ROOM_CODE;

    const shareUrl = `${window.location.origin}${window.location.pathname}?room=${ROOM_CODE}`;
    const shareUrlInput = document.getElementById("shareUrlInput");
    if (shareUrlInput) {
        shareUrlInput.value = shareUrl;
    }

    const qrImg = document.getElementById("qrCodeImg");
    if (qrImg) {
        qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(shareUrl)}`;
        qrImg.onload = () => {
            qrImg.style.display = "block";
            if (qrFallbackText) qrFallbackText.style.display = "none";
        };
        qrImg.onerror = () => {
            qrImg.style.display = "none";
            if (qrFallbackText) qrFallbackText.style.display = "block";
        };
    }

    const isJoined = sessionStorage.getItem(STORAGE_KEY_JOINED) === "true";
    const autoJoin = sessionStorage.getItem("partyhub_auto_join") === "true";
    let savedUser = null;
    try {
        const stored = sessionStorage.getItem(STORAGE_KEY_USER);
        if (stored) savedUser = JSON.parse(stored);
    } catch (e) {}

    // Auto-join from global profile if joining another room
    if (!savedUser && (isJoined || autoJoin)) {
        const globalProfile = getGlobalProfile();
        if (globalProfile && globalProfile.name) {
            const asHost = sessionStorage.getItem("partyhub_as_host") === "true";

            savedUser = {
                id: "p_" + Date.now().toString(36) + "_" + Math.random().toString(36).substring(2, 6),
                name: globalProfile.name,
                avatar: isSafeAvatarDataUrl(globalProfile.avatar) ? globalProfile.avatar : "",
                color: sanitizeAvatarColor(globalProfile.color),
                isHost: asHost,
                isCreator: asHost,
                status: "Bereit",
                isReady: true,
                joinedAt: Date.now(),
                lastSeen: Date.now()
            };
            try {
                sessionStorage.setItem(STORAGE_KEY_USER, JSON.stringify(savedUser));
                sessionStorage.setItem(STORAGE_KEY_JOINED, "true");
            } catch (e) {}
        }
    }

    if (savedUser && (isJoined || autoJoin)) {
        partyState.currentUser = savedUser;
        partyState.isHost = savedUser.isHost;
        hideWelcomeOverlay();
        updateHeaderUserBadge();
        updateHostPermissionsUI();
        syncPresence();
        sessionStorage.removeItem("partyhub_auto_join");
        sessionStorage.removeItem("partyhub_as_host");
    } else {
        // Direct room entry -> show welcome direct modal
        showWelcomeOverlay({ mode: "direct", roomCode: ROOM_CODE });
        updateHostPermissionsUI();
        syncPresence();
    }
}

function getRosterFromStorage() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY_PLAYERS);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        const now = Date.now();
        const active = {};
        // Prune players that haven't sent a heartbeat in 5 seconds
        for (const [id, p] of Object.entries(parsed)) {
            if (p && now - (p.lastSeen || 0) < 5000) {
                active[id] = p;
            }
        }
        return active;
    } catch (e) {
        return {};
    }
}

function sendHeartbeat() {
    const isJoined = sessionStorage.getItem(STORAGE_KEY_JOINED) === "true";
    if (!partyState.currentUser || !isJoined) return;
    partyState.currentUser.lastSeen = Date.now();
    if (socketConnected) {
        sendSocketMessage({
            type: "HEARTBEAT",
            room: ROOM_CODE,
            playerId: partyState.currentUser.id
        });
    } else {
        syncPresence();
    }
}

function syncPresence() {
    const isJoined = sessionStorage.getItem(STORAGE_KEY_JOINED) === "true";

    if (partyState.currentUser && isJoined) {
        partyState.currentUser.lastSeen = Date.now();

        if (socketConnected) {
            sendSocketMessage({
                type: "HEARTBEAT",
                room: ROOM_CODE,
                playerId: partyState.currentUser.id
            });
        } else {
            // Nur als Fallback vor WS-Verbindung lokal merken
            let roster = getRosterFromStorage();
            roster[partyState.currentUser.id] = partyState.currentUser;
            try {
                localStorage.setItem(STORAGE_KEY_PLAYERS, JSON.stringify(roster));
            } catch (e) {}

            // Never promote a guest to isHost locally before WebSocket connects;
            // party-server is authoritative for host assignment via ROSTER_SYNC.
            if (!partyState.players || partyState.players.length === 0) {
                partyState.players = Object.values(roster).sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
            }
        }

        updateHeaderUserBadge();
    }

    renderPlayerRoster();

    if (partyState.activeModalGameId) {
        renderModalReadiness();
    }
}

function updateHeaderUserBadge() {
    if (!partyState.currentUser) return;
    const avatarEl = document.getElementById("userAvatar");
    const nameEl = document.getElementById("userNameDisplay");
    const roleEl = document.getElementById("userRoleDisplay");

    if (avatarEl) avatarEl.innerHTML = renderAvatarHtml(partyState.currentUser.avatar, partyState.currentUser.color, "", !!partyState.isHost);
    if (nameEl) nameEl.innerText = partyState.currentUser.name;
    if (roleEl) {
        if (partyState.currentUser.isHost) {
            roleEl.innerText = "Party-Host";
            roleEl.className = "user-role host";
        } else {
            roleEl.innerText = "Mitspieler";
            roleEl.className = "user-role";
        }
    }
}

function renderPlayerRoster() {
    // Die Spielerliste ist jetzt eine Kachel (tiles.js); updateHostPermissionsUI zeichnet die Kacheln neu
    updateHostPermissionsUI();
}

window.transferHostTo = function(targetPlayerId, targetName) {
    if (!partyState.isHost) {
        showToast("⚠️ Nur der aktuelle Party-Host kann die Rolle übergeben.");
        return;
    }
    if (!targetPlayerId || (partyState.currentUser && targetPlayerId === partyState.currentUser.id)) {
        return;
    }

    const displayName = targetName || "diesen Mitspieler";
    const confirmed = window.confirm(`Möchtest du die Party-Leader-Rolle (👑) wirklich an "${displayName}" übergeben?`);
    if (!confirmed) return;

    // Send via WebSocket to server (server broadcasts HOST_TRANSFERRED to all devices/tabs)
    sendSocketMessage({
        type: "TRANSFER_HOST",
        room: ROOM_CODE,
        targetPlayerId: targetPlayerId,
        targetName: displayName
    });

    // Optimistically update local state
    if (partyState.currentUser) {
        partyState.currentUser.isHost = false;
        try {
            sessionStorage.setItem(STORAGE_KEY_USER, JSON.stringify(partyState.currentUser));
        } catch (e) {}
    }
    partyState.isHost = false;

    let roster = getRosterFromStorage();
    if (partyState.currentUser && roster[partyState.currentUser.id]) {
        roster[partyState.currentUser.id].isHost = false;
    }
    if (roster[targetPlayerId]) {
        roster[targetPlayerId].isHost = true;
    }
    try {
        localStorage.setItem(STORAGE_KEY_PLAYERS, JSON.stringify(roster));
    } catch (e) {}

    partyState.players.forEach(p => {
        p.isHost = (p.id === targetPlayerId);
    });

    updateHeaderUserBadge();
    renderPlayerRoster();
    updateHostPermissionsUI();
    if (partyState.activeModalGameId) {
        renderModalReadiness();
        if (partyState.activeModalGameId === "skribbol") {
            applySkribblSettingsUI();
        }
    }

    showToast(`👑 Du hast die Party-Leitung an ${displayName} übergeben.`);
};

function canToggleVoting() {
    return !!partyState.isHost || !!(partyState.hubSettings && partyState.hubSettings.anyoneCanVote);
}

// Texte zu den Raum-Einstellungen. Schlüssel müssen in HUB_SETTINGS_SCHEMA (party-server/server.js) stehen.
const HUB_SETTING_LABELS = {
    anyoneCanVote: {
        title: "🗳️ Jeder kann Abstimmungen starten",
        desc: "Aus: Nur der Host startet und beendet Abstimmungen. Abstimmen dürfen immer alle."
    }
};

function renderHubSettings() {
    const list = document.getElementById("hubSettingsList");
    if (!list) return;
    const isHost = !!partyState.isHost;
    list.innerHTML = Object.entries(HUB_SETTING_LABELS).map(([key, label]) => `
        <label class="hub-setting-row">
            <span>
                <strong>${escapeHtml(label.title)}</strong>
                <small>${escapeHtml(label.desc)}</small>
            </span>
            <input type="checkbox" data-hub-setting="${escapeHtml(key)}" ${partyState.hubSettings[key] ? "checked" : ""} ${isHost ? "" : "disabled"}>
        </label>
    `).join("");
    list.querySelectorAll("input[data-hub-setting]").forEach(input => {
        input.addEventListener("change", () => {
            if (!partyState.isHost) return;
            const key = input.dataset.hubSetting;
            partyState.hubSettings[key] = input.checked;
            sendSocketMessage({ type: "HUB_SETTINGS_UPDATE", settings: { [key]: input.checked } });
            applyHubSettingsUI();
        });
    });
}

function applyHubSettingsUI() {
    const settingsBtn = document.getElementById("hubSettingsBtn");
    if (settingsBtn) settingsBtn.style.display = partyState.isHost ? "" : "none";
    const modal = document.getElementById("hubSettingsModal");
    if (modal && modal.style.display !== "none") {
        if (partyState.isHost) renderHubSettings(); else modal.style.display = "none";
    }
}

let _treffenUpdateState = null;
let _treffenUpdateAutoChecked = false;

function renderTreffenUpdaterUI(state) {
    const verEl = document.getElementById("hubUpdaterVersion");
    const selEl = document.getElementById("hubUpdateChannel");
    const statusEl = document.getElementById("hubUpdaterStatus");
    const applyBtn = document.getElementById("hubApplyUpdateBtn");
    const settingsBtn = document.getElementById("hubSettingsBtn");
    if (!state) return;

    if (settingsBtn) {
        settingsBtn.classList.toggle("has-update", Boolean(partyState.isHost && state.has_update));
    }
    if (verEl) {
        const runtimeLabel = state.runtime === "fly" ? "Fly.io" : (state.runtime === "unraid" ? "Unraid" : "Docker");
        const shaPart = state.installed_short ? ` · ${state.installed_short}` : "";
        verEl.textContent = `v${state.installed_version || "1.0.0"}${shaPart} (${runtimeLabel})`;
    }
    if (selEl && Array.isArray(state.channels)) {
        selEl.innerHTML = state.channels.map(c =>
            `<option value="${escapeHtml(c.id)}">${escapeHtml(c.label)}</option>`
        ).join("");
        if (state.channel && state.channel.id) selEl.value = state.channel.id;
        selEl.disabled = Boolean(state.locked_by_env);
    }
    if (statusEl) {
        statusEl.className = "hub-updater-status";
        if (state.error) {
            statusEl.classList.add("is-err");
            statusEl.textContent = `⚠️ Update-Prüfung fehlgeschlagen: ${state.error}`;
        } else if (state.update_in_progress) {
            statusEl.classList.add("is-update");
            statusEl.textContent = "⏳ Update läuft auf dem Server – Container startet gleich neu…";
        } else if (state.has_update) {
            statusEl.classList.add("is-update");
            const dateStr = state.latest_date ? new Date(state.latest_date).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }) : "";
            statusEl.innerHTML =
                `<strong>🆕 Update verfügbar (${escapeHtml(state.latest_short)})</strong><br>` +
                `${escapeHtml(state.latest_message || "Neuer Stand auf GitHub")}` +
                `${dateStr ? ` <span class="muted">(${escapeHtml(dateStr)})</span>` : ""}` +
                (!state.can_apply_webhook ? `<br><span class="muted">${state.runtime === "fly" ? "Auf Fly.io für 1-Klick-Update TREFFEN_GITHUB_DEPLOY_TOKEN setzen." : "Für 1-Klick-Update auf Unraid TREFFEN_UPDATE_WEBHOOK_URL setzen."}</span>` : "");
        } else if (!state.installed_sha) {
            statusEl.innerHTML =
                `Stand auf GitHub (${escapeHtml(state.channel?.branch || "main")}): <strong>${escapeHtml(state.latest_short || "–")}</strong><br>` +
                `<span class="muted">${escapeHtml(state.latest_message || "")}</span>`;
        } else {
            statusEl.classList.add("is-ok");
            statusEl.innerHTML =
                `✅ Aktuell (${escapeHtml(state.latest_short)})<br>` +
                `<span class="muted">${escapeHtml(state.latest_message || "")}</span>`;
        }
    }
    if (applyBtn) {
        const showApply = Boolean(state.can_apply_webhook && !state.update_in_progress);
        applyBtn.style.display = showApply ? "inline-flex" : "none";
        if (showApply) {
            applyBtn.disabled = false;
            applyBtn.textContent = state.has_update ? "⬇️ Update installieren" : "🔄 Branch installieren";
        }
    }
}

window.checkTreffenUpdate = async function(force = false) {
    const btn = document.getElementById("hubCheckUpdateBtn");
    const statusEl = document.getElementById("hubUpdaterStatus");
    if (btn && force) btn.disabled = true;
    if (statusEl && force) statusEl.textContent = "🔍 Prüfe GitHub…";
    try {
        const resp = await fetch(`/party-ws/update/status${force ? "?force=1" : ""}`);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        _treffenUpdateState = await resp.json();
        renderTreffenUpdaterUI(_treffenUpdateState);
    } catch (err) {
        if (statusEl) {
            statusEl.className = "hub-updater-status is-err";
            statusEl.textContent = `⚠️ Update-Status nicht erreichbar (${err?.message || err})`;
        }
    } finally {
        if (btn) btn.disabled = false;
    }
};

window.changeTreffenUpdateChannel = async function(channelId) {
    const statusEl = document.getElementById("hubUpdaterStatus");
    if (statusEl) statusEl.textContent = "🔄 Wechsle Update-Kanal…";
    try {
        const resp = await fetch("/party-ws/update/channel", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                ...(partyState.gameTicket ? { "Authorization": `Bearer ${partyState.gameTicket}` } : {})
            },
            body: JSON.stringify({ channel: channelId, ticket: partyState.gameTicket || "" })
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
        _treffenUpdateState = data;
        renderTreffenUpdaterUI(data);
        showToast(`Update-Kanal: ${data.channel?.label || channelId}`);
    } catch (err) {
        showToast(`⚠️ ${err?.message || err}`);
        if (_treffenUpdateState) renderTreffenUpdaterUI(_treffenUpdateState);
    }
};

window.applyTreffenUpdate = async function() {
    const applyBtn = document.getElementById("hubApplyUpdateBtn");
    const statusEl = document.getElementById("hubUpdaterStatus");
    const targetName = _treffenUpdateState?.runtime === "fly" ? "Fly.io" : "Unraid";
    if (applyBtn) applyBtn.disabled = true;
    if (statusEl) {
        statusEl.className = "hub-updater-status is-update";
        statusEl.textContent = "⏳ Starte Update…";
    }
    try {
        const channelId = _treffenUpdateState?.channel?.id || "";
        const resp = await fetch("/party-ws/update/apply", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                ...(partyState.gameTicket ? { "Authorization": `Bearer ${partyState.gameTicket}` } : {})
            },
            body: JSON.stringify({ channel: channelId, ticket: partyState.gameTicket || "" })
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
        showToast("🚀 Update gestartet!");
        if (statusEl) statusEl.textContent = `⏳ ${data.message}`;
        if (applyBtn) applyBtn.style.display = "none";
    } catch (err) {
        showToast(`⚠️ ${err?.message || err}`);
        if (applyBtn) applyBtn.disabled = false;
        if (_treffenUpdateState) renderTreffenUpdaterUI(_treffenUpdateState);
    }
};

window.openHubSettingsModal = function() {
    if (!partyState.isHost) return;
    renderHubSettings();
    if (_treffenUpdateState) renderTreffenUpdaterUI(_treffenUpdateState);
    checkTreffenUpdate(false);
    const modal = document.getElementById("hubSettingsModal");
    if (modal) modal.style.display = "flex";
};

window.closeHubSettingsModal = function() {
    const modal = document.getElementById("hubSettingsModal");
    if (modal) modal.style.display = "none";
};

function updateHostPermissionsUI() {
    const isHost = !!partyState.isHost;
    applyHubSettingsUI();
    if (isHost && !_treffenUpdateAutoChecked) {
        _treffenUpdateAutoChecked = true;
        checkTreffenUpdate(false);
    }

    renderHubTiles();

    // Spiel-Fenster (Bereit-Prüfung), falls offen
    const launchBtn = document.getElementById("launchGameBtn");
    const nonHostWait = document.getElementById("modalNonHostWait");
    const nonHostWaitText = document.getElementById("modalNonHostWaitText");

    if (launchBtn && nonHostWait) {
        if (isHost) {
            launchBtn.style.display = "inline-flex";
            nonHostWait.style.display = "none";
            const game = partyState.games[partyState.activeModalGameId];
            const title = game ? game.title : "Spiel";
            launchBtn.innerText = `🚀 ${title} starten`;
            launchBtn.disabled = false;
        } else {
            launchBtn.style.display = "none";
            nonHostWait.style.display = "inline-flex";
            const hostPlayer = partyState.players.find(p => p.isHost);
            const hostName = hostPlayer ? hostPlayer.name : "Host";
            if (nonHostWaitText) {
                nonHostWaitText.innerText = `Warten auf Start durch Host (${hostName})...`;
            }
        }
    }

    // 4. Update Skribbl settings UI state
    if (partyState.activeModalGameId === "skribbol") {
        applySkribblSettingsUI();
    }
}

// ==========================================================================
// Skribbl Settings Real-Time Sync (Leader Controls, Guests Read-Only)
// ==========================================================================

window.handleSkribblSettingChange = function() {
    if (!partyState.isHost) {
        applySkribblSettingsUI();
        return;
    }

    const modeEl = document.getElementById("skribbl-opt-mode");
    const langEl = document.getElementById("skribbl-opt-language");
    const roundsEl = document.getElementById("skribbl-opt-rounds");
    const timeEl = document.getElementById("skribbl-opt-drawing-time");
    const customWordsEl = document.getElementById("skribbl-opt-custom-words");

    partyState.skribblSettings = {
        mode: modeEl ? modeEl.value : "classic",
        language: langEl ? langEl.value : "german",
        rounds: roundsEl ? roundsEl.value : "3",
        drawingTime: timeEl ? timeEl.value : "80",
        customWords: customWordsEl ? customWordsEl.value : ""
    };

    broadcast({
        type: "GAME_SETTINGS_UPDATE",
        gameId: "skribbol",
        settings: partyState.skribblSettings
    });
};

function applySkribblSettingsUI() {
    const isHost = !!partyState.isHost;
    const settings = partyState.skribblSettings || {
        mode: "classic",
        language: "german",
        rounds: "3",
        drawingTime: "80",
        customWords: ""
    };

    const modeEl = document.getElementById("skribbl-opt-mode");
    const langEl = document.getElementById("skribbl-opt-language");
    const roundsEl = document.getElementById("skribbl-opt-rounds");
    const timeEl = document.getElementById("skribbl-opt-drawing-time");
    const customWordsEl = document.getElementById("skribbl-opt-custom-words");
    const badgeEl = document.getElementById("skribblSettingsBadge");

    if (modeEl && settings.mode !== undefined) modeEl.value = settings.mode;
    if (langEl && settings.language !== undefined) langEl.value = settings.language;
    if (roundsEl && settings.rounds !== undefined) roundsEl.value = settings.rounds;
    if (timeEl && settings.drawingTime !== undefined) timeEl.value = settings.drawingTime;
    if (customWordsEl && settings.customWords !== undefined) {
        if (document.activeElement !== customWordsEl) {
            customWordsEl.value = settings.customWords;
        }
    }

    const inputs = [modeEl, langEl, roundsEl, timeEl, customWordsEl];
    inputs.forEach(input => {
        if (!input) return;
        if (isHost) {
            input.disabled = false;
            input.classList.remove("is-disabled");
        } else {
            input.disabled = true;
            input.classList.add("is-disabled");
        }
    });

    if (badgeEl) {
        if (isHost) {
            badgeEl.className = "settings-role-badge";
            badgeEl.innerText = "👑 Du bist Party-Host (Regeln anpassbar)";
        } else {
            badgeEl.className = "settings-role-badge guest";
            const hostPlayer = partyState.players.find(p => p.isHost);
            const hostName = hostPlayer ? hostPlayer.name : "Host";
            badgeEl.innerText = `👑 Host bestimmt Regeln (${hostName})`;
        }
    }
}

// ==========================================================================
// Profile Modal (Change Name & Avatar)
// ==========================================================================

window.openProfileModal = function() {
    const modal = document.getElementById("profileModal");
    const nameInput = document.getElementById("profileNameInput");
    const picker = document.getElementById("profileAvatarPicker");
    if (!modal || !partyState.currentUser) return;

    if (nameInput) nameInput.value = partyState.currentUser.name;

    if (picker) {
        profileAvatarEditor = createAvatarEditor(picker, {
            initialColor: partyState.currentUser.color,
            initialFace: partyState.currentUser.avatar
        });
        if (profileAvatarEditor) {
            profileAvatarEditor.setHostCrown(!!partyState.isHost);
        }
    }

    modal.style.display = "flex";
};

window.closeProfileModal = function() {
    const modal = document.getElementById("profileModal");
    if (modal) modal.style.display = "none";
};

window.saveProfileModal = function() {
    if (!partyState.currentUser) return;
    const nameInput = document.getElementById("profileNameInput");
    const newName = nameInput ? nameInput.value.trim() : "";
    if (newName) {
        partyState.currentUser.name = newName;
    }
    if (profileAvatarEditor) {
        partyState.currentUser.avatar = profileAvatarEditor.getFaceDataUrl();
        partyState.currentUser.color = profileAvatarEditor.getColor();
    }

    try {
        sessionStorage.setItem(STORAGE_KEY_USER, JSON.stringify(partyState.currentUser));
    } catch (e) {}
    saveGlobalProfile(partyState.currentUser);

    syncPresence();
    sendSocketMessage({
        type: "UPDATE_USER",
        room: ROOM_CODE,
        user: partyState.currentUser
    });

    closeProfileModal();
    showToast(`Profil gespeichert: ${partyState.currentUser.name}`);
};

// ==========================================================================
// Cross-Tab Broadcast Listener
// ==========================================================================

// ==========================================================================
// Central Real-Time Message Handler (WebSocket & BroadcastChannel)
// ==========================================================================

function handleServerMessage(data) {
    if (!data || !data.type) return;

    switch (data.type) {
        case "ROOM_TTL_SYNC":
            if (typeof data.remainingMs === "number" && data.remainingMs > 0) {
                currentRoomExpiresAt = Date.now() + data.remainingMs;
                currentRoomTtlMs = data.ttlTotalMs || data.ttlMs || 60000;
                ensureExpiryAnimTimer();
            } else {
                currentRoomExpiresAt = null;
            }
            updateExpiryAnimations();
            break;

        case "ROSTER_SYNC":
            if (typeof data.remainingMs === "number" && data.remainingMs > 0) {
                currentRoomExpiresAt = Date.now() + data.remainingMs;
                currentRoomTtlMs = data.ttlTotalMs || data.ttlMs || 60000;
                ensureExpiryAnimTimer();
            } else {
                currentRoomExpiresAt = null;
            }
            updateExpiryAnimations();

            if (data.hubSettings && typeof data.hubSettings === "object") {
                partyState.hubSettings = { ...partyState.hubSettings, ...data.hubSettings };
            }

            partyState.activeGame = (data.activeGame && data.activeGame.gameId) ? data.activeGame : null;
            if (!partyState.activeGame) {
                partyState.manuallyExitedGameKey = null;
            }
            if (Array.isArray(data.history)) partyState.history = data.history;

            // Signiertes Spiel-Ticket (Host-Nachweis für Spiele wie Monopoly), kommt pro Person
            if (typeof data.gameTicket === "string") partyState.gameTicket = data.gameTicket;

            if (Array.isArray(data.players)) {
                // Update players from real-time server
                partyState.players = data.players;

                // Sync current user state if we are already in the room
                if (partyState.currentUser) {
                    const serverMe = data.players.find(p => p.id === partyState.currentUser.id);
                    if (serverMe) {
                        partyState.currentUser.isHost = !!serverMe.isHost;
                        partyState.isHost = partyState.currentUser.isHost;
                        try {
                            sessionStorage.setItem(STORAGE_KEY_USER, JSON.stringify(partyState.currentUser));
                        } catch (e) {}
                    } else if (sessionStorage.getItem(STORAGE_KEY_JOINED) === "true") {
                        // Resend join if server restarted
                        sendSocketMessage({
                            type: "JOIN",
                            room: ROOM_CODE,
                            user: partyState.currentUser
                        });
                    }
                }

                if (data.votes) {
                    partyState.votes = data.votes;
                }
                if (data.isVotingActive !== undefined) {
                    partyState.isVotingActive = !!data.isVotingActive;
                }
                if (data.gameSettings && data.gameSettings.skribbol) {
                    partyState.skribblSettings = {
                        ...partyState.skribblSettings,
                        ...data.gameSettings.skribbol
                    };
                }

                updateHeaderUserBadge();
                renderPlayerRoster();
                applyVoteStateUI();
                updateHostPermissionsUI();

                if (partyState.activeModalGameId) {
                    renderModalReadiness();
                    if (partyState.activeModalGameId === "skribbol") {
                        applySkribblSettingsUI();
                    }
                }

                if (data.activeGame && data.activeGame.gameId) {
                    if (data.activeGame.lobbyId) {
                        partyState.currentLobbyId = data.activeGame.lobbyId;
                    }
                    const overlay = document.getElementById("activeGameOverlay");
                    const isOverlayActive = overlay && overlay.classList.contains("active");
                    const iframe = document.getElementById("gameIframe");

                    const activeKey = `${data.activeGame.gameId}:${data.activeGame.lobbyId || ""}`;
                    if (isOverlayActive && iframe && data.activeGame.gameId === "skribbol" && data.activeGame.lobbyId) {
                        const expectedLobbyPath = `/skribbl/lobby/${data.activeGame.lobbyId}`;
                        if (!iframe.src.includes(expectedLobbyPath)) {
                            console.log("Updating iframe src to active Skribbl lobby:", expectedLobbyPath);
                            const userName = partyState.currentUser ? partyState.currentUser.name : "Gast";
                            const skribblSession = getSkribblUserSession();
                            iframe.src = `${expectedLobbyPath}?username=${encodeURIComponent(userName)}&usersession=${skribblSession}${gameTicketFragment()}`;
                        }
                    } else if (
                        !isOverlayActive &&
                        sessionStorage.getItem(STORAGE_KEY_JOINED) === "true" &&
                        partyState.manuallyExitedGameKey !== activeKey &&
                        _launchingGameKey !== activeKey
                    ) {
                        const game = partyState.games[data.activeGame.gameId];
                        if (game) {
                            executeCountdownAndLaunch(game, data.activeGame.lobbyId);
                        }
                    }
                }
            }
            break;

        case "JOIN_REJECTED":
            // ID gehört serverseitig einem anderen Browser-Secret (z. B. Website-Daten gelöscht) →
            // still eine neue ID nehmen und erneut beitreten, statt unsichtbar im Raum zu hängen
            if (partyState.currentUser && !partyState._rejoinedOnce) {
                partyState._rejoinedOnce = true;
                partyState.currentUser.id = "p_" + Date.now().toString(36) + "_" + Math.random().toString(36).substring(2, 6);
                partyState.currentUser.isHost = false;
                partyState.currentUser.isCreator = false;
                try { sessionStorage.setItem(STORAGE_KEY_USER, JSON.stringify(partyState.currentUser)); } catch (e) {}
                sendSocketMessage({ type: "JOIN", room: ROOM_CODE, user: partyState.currentUser });
            } else {
                showToast("⚠️ Beitritt abgelehnt – bitte Seite neu laden.");
            }
            break;

        case "ROOM_EXPIRED":
            currentRoomExpiresAt = null;
            showToast(data.message || "⏳ Raum wurde nach 60s Inaktivität geschlossen.");
            try {
                sessionStorage.removeItem(STORAGE_KEY_JOINED);
                sessionStorage.removeItem(STORAGE_KEY_USER);
            } catch (e) {}
            if (socket) {
                try { socket.onclose = null; socket.close(); } catch (e) {}
                socket = null;
            }
            setTimeout(() => {
                window.location.href = window.location.origin + window.location.pathname;
            }, 900);
            break;

        case "GAME_SETTINGS_SYNC":
        case "GAME_SETTINGS_UPDATE":
            if (data.gameId === "skribbol" && data.settings) {
                partyState.skribblSettings = {
                    ...partyState.skribblSettings,
                    ...data.settings
                };
                if (partyState.activeModalGameId === "skribbol") {
                    applySkribblSettingsUI();
                }
            }
            break;

        case "PRESENCE_PING":
        case "PLAYER_LEFT":
            if (data.name) {
                showToast(`👋 ${data.name} hat die Party verlassen.`);
            }
            syncPresence();
            break;

        case "OPEN_GAME_MODAL":
            if (data.gameId && partyState.games[data.gameId]) {
                if (data.lobbyId) {
                    partyState.currentLobbyId = data.lobbyId;
                }
                showModalUI(data.gameId);
                if (data.initiatedBy && partyState.currentUser && data.initiatedBy !== partyState.currentUser.name) {
                    showToast(`🔔 ${data.initiatedBy} lädt zu ${partyState.games[data.gameId].title} ein!`);
                }
            }
            break;

        case "CLOSE_GAME_MODAL":
            const modal = document.getElementById("gameModal");
            if (modal) modal.style.display = "none";
            partyState.activeModalGameId = null;
            break;

        case "SLOT_SPIN_START":
            handleServerSlotSpin(data);
            break;

        case "SLOT_MODAL_SYNC":
            if (data.action === "open") {
                openSlotMachineModal(false);
            } else if (data.action === "close") {
                closeSlotMachineModal(false);
            }
            break;

        case "READY_STATE_CHANGED":
            if (data.playerId) {
                const p = partyState.players.find(x => x.id === data.playerId);
                if (p) p.isReady = data.isReady;
                renderModalReadiness();
            }
            break;

        case "LAUNCH_GAME":
            if (data.gameId && partyState.games[data.gameId]) {
                partyState.manuallyExitedGameKey = null;
                if (data.lobbyId) {
                    partyState.currentLobbyId = data.lobbyId;
                }
                executeCountdownAndLaunch(partyState.games[data.gameId], data.lobbyId);
            }
            break;

        case "EXIT_GAME":
            doExitGameView();
            break;

        case "VOTE_UPDATE":
            partyState.votes = data.votes || partyState.votes;
            if (data.isVotingActive !== undefined) {
                partyState.isVotingActive = !!data.isVotingActive;
            }
            if (!partyState.isVotingActive) partyState.userVotedGame = null;
            if (data.denied) showToast("🔒 Nur der Host kann Abstimmungen starten oder beenden.");
            saveVotesToStorage();
            applyVoteStateUI();
            break;

        case "HOST_TRANSFERRED":
        case "TRANSFER_HOST":
            if (data.newHostId) {
                const isNewHostMe = partyState.currentUser && partyState.currentUser.id === data.newHostId;
                if (partyState.currentUser) {
                    partyState.currentUser.isHost = isNewHostMe;
                    try {
                        sessionStorage.setItem(STORAGE_KEY_USER, JSON.stringify(partyState.currentUser));
                    } catch (e) {}
                }
                partyState.isHost = isNewHostMe;

                let roster = getRosterFromStorage();
                Object.values(roster).forEach(p => {
                    p.isHost = (p.id === data.newHostId);
                });
                try {
                    localStorage.setItem(STORAGE_KEY_PLAYERS, JSON.stringify(roster));
                } catch (e) {}

                partyState.players.forEach(p => {
                    p.isHost = (p.id === data.newHostId);
                });

                updateHeaderUserBadge();
                renderPlayerRoster();
                updateHostPermissionsUI();
                if (partyState.activeModalGameId) {
                    renderModalReadiness();
                    if (partyState.activeModalGameId === "skribbol") {
                        applySkribblSettingsUI();
                    }
                }

                if (isNewHostMe) {
                    showToast(`👑 Du bist jetzt der neue Party-Leader! 🎉`);
                } else {
                    const newHostName = data.newHostName || "Ein Mitspieler";
                    showToast(`👑 ${newHostName} ist jetzt Party-Leader.`);
                }
            }
            break;
    }
}

function setupChannelListener() {
    if (!channel) return;
    channel.onmessage = (event) => {
        handleServerMessage(event.data);
    };
}

// Clean up on tab close
window.addEventListener("beforeunload", () => {
    if (!partyState.currentUser) return;
    try {
        const raw = localStorage.getItem(STORAGE_KEY_PLAYERS);
        if (raw) {
            const roster = JSON.parse(raw);
            delete roster[partyState.currentUser.id];
            localStorage.setItem(STORAGE_KEY_PLAYERS, JSON.stringify(roster));
        }
    } catch (e) {}
});

// ==========================================================================
// DOM Initialization & Setup
// ==========================================================================

document.addEventListener("DOMContentLoaded", () => {
    initUserSession();
    if (ROOM_CODE) {
        initWebSocket();
        syncPresence();
        setupChannelListener();
        loadVotesFromStorage();
        renderHubTiles();
        // Heartbeat alle 5 s (ohne unnötigen Lobby-Re-Render bei aktiver WS-Verbindung)
        setInterval(sendHeartbeat, 5000);
    }
    setupEventListeners();
    initThemeSystem();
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

// ==========================================================================
// Helpers: Deterministic & Random UUIDs and Skribbl Lobby API
// ==========================================================================

function generateUUID() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function(c) {
        const r = Math.random() * 16 | 0;
        const v = c === "x" ? r : (r & 0x3 | 0x8);
        return v.toString(16);
    });
}

async function createSkribblLobby(lobbyId, hostName, settings = {}) {
    const s = settings || {};
    const params = new URLSearchParams({
        lobby_id: lobbyId,
        username: hostName || "Party-Host",
        language: s.language || "german",
        drawing_time: String(s.drawingTime || "80"),
        rounds: String(s.rounds || "3"),
        max_players: "12",
        custom_words: s.customWords || "",
        custom_words_per_turn: "1",
        clients_per_ip_limit: "24",
        words_per_turn: "3",
        word_select_mode: s.mode || "classic",
        score_calculation: "chill"
    });

    const endpoints = ['/skribbl/v1/lobby', '/v1/lobby'];
    for (const ep of endpoints) {
        try {
            const res = await fetch(ep, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: params.toString()
            });
            if (res.ok) {
                console.log(`Skribbl lobby created successfully via ${ep}:`, lobbyId);
                return true;
            }
        } catch (e) {
            console.warn(`Skribbl creation attempt failed at ${ep}:`, e);
        }
    }
    return false;
}

// ==========================================================================
// Game Modal & Synchronization Flow (Host Controls & Readiness)
// ==========================================================================

window.openGameModal = function(gameId) {
    ensureCurrentUser();
    if (!partyState.isHost) {
        showToast("⚠️ Nur der Party-Leader kann ein Spiel auswählen!");
        return;
    }
    if (gameId === "skribbol") {
        // Jede Runde bekommt eine neue Lobby: eine alte (leere) Lobby derselben ID
        // übernimmt die neuen Einstellungen nicht und kann gerade vom skribbl-
        // Aufräumlauf gelöscht werden – Gäste landen dann auf einer Fehlerseite.
        partyState.currentLobbyId = generateUUID();
    }
    showModalUI(gameId);
    broadcast({
        type: "OPEN_GAME_MODAL",
        room: ROOM_CODE,
        gameId: gameId,
        lobbyId: partyState.currentLobbyId,
        userId: partyState.currentUser ? partyState.currentUser.id : null,
        initiatedBy: partyState.currentUser ? partyState.currentUser.name : "Party-Host"
    });
};

function showModalUI(gameId) {
    ensureCurrentUser();
    const game = partyState.games[gameId];
    if (!game) return;

    partyState.activeModalGameId = gameId;

    const iconEl = document.getElementById("modalIcon");
    const titleEl = document.getElementById("modalTitle");
    const metaEl = document.getElementById("modalMeta");
    const descEl = document.getElementById("modalDesc");
    const modalEl = document.getElementById("gameModal");

    if (iconEl) iconEl.innerText = game.icon;
    if (titleEl) titleEl.innerText = game.title;
    if (metaEl) metaEl.innerText = `👥 ${game.minPlayers}–${game.maxPlayers} Spieler`;
    if (descEl) descEl.innerText = game.desc;

    // Reset readiness state:
    // Party host is automatically ready. Non-hosts are prompted to click "Ich bin bereit!"
    if (partyState.currentUser) {
        partyState.currentUser.isReady = partyState.isHost ? true : false;
        try {
            sessionStorage.setItem(STORAGE_KEY_USER, JSON.stringify(partyState.currentUser));
        } catch (e) {}
    }

    const btn = document.getElementById("toggleReadyBtn");
    if (btn) {
        if (partyState.currentUser && partyState.currentUser.isReady) {
            btn.className = "ready-toggle-btn ready";
            btn.innerHTML = `<span>✅</span> <span>Ich bin bereit!</span>`;
        } else {
            btn.className = "ready-toggle-btn not-ready";
            btn.innerHTML = `<span>⏳</span> <span>Bereit melden!</span>`;
        }
    }

    const skribblSettingsSection = document.getElementById("skribblSettingsSection");
    if (skribblSettingsSection) {
        if (gameId === "skribbol") {
            skribblSettingsSection.style.display = "flex";
            applySkribblSettingsUI();
        } else {
            skribblSettingsSection.style.display = "none";
        }
    }

    updateHostPermissionsUI();
    syncPresence();
    renderModalReadiness();

    if (modalEl) modalEl.style.display = "flex";
}

window.closeGameModal = function() {
    const modalEl = document.getElementById("gameModal");
    if (modalEl) modalEl.style.display = "none";
    const skribblSettingsSection = document.getElementById("skribblSettingsSection");
    if (skribblSettingsSection) skribblSettingsSection.style.display = "none";
    partyState.activeModalGameId = null;

    // Only host broadcasts CLOSE_GAME_MODAL to all other players
    if (partyState.isHost) {
        broadcast({ type: "CLOSE_GAME_MODAL" });
    }
};

window.renderModalReadiness = function() {
    ensureCurrentUser();
    const miniContainer = document.getElementById("modalMiniAvatars");
    if (!miniContainer) return;
    miniContainer.innerHTML = "";

    let readyCount = 0;
    const currentId = partyState.currentUser ? partyState.currentUser.id : null;
    const isHostMe = !!partyState.isHost;

    partyState.players.forEach(p => {
        const isReady = p.isReady !== false;
        if (isReady) readyCount++;

        const isMe = p.id === currentId;
        const item = document.createElement("div");
        item.className = "mini-player-item";

        let miniHostBtnHtml = '';
        if (isHostMe && !isMe) {
            miniHostBtnHtml = `
                <button class="mini-transfer-host-btn" type="button" title="${escapeHtml(p.name)} zum Party-Leader machen">
                    👑 Leader
                </button>
            `;
        }

        item.innerHTML = `
            <div class="mini-avatar ${isReady ? 'is-ready' : ''}" style="border-color: ${safeColor(p.color)};">
                ${renderAvatarHtml(p.avatar, p.color)}
                <span class="mini-ready-check">${isReady ? '✓' : '…'}</span>
            </div>
            <span class="mini-player-name">${escapeHtml(p.name)} ${isMe ? '(Du)' : ''} ${p.isHost ? '👑' : ''}</span>
            ${miniHostBtnHtml}
        `;

        if (isHostMe && !isMe) {
            const btn = item.querySelector(".mini-transfer-host-btn");
            if (btn) {
                btn.addEventListener("click", (e) => {
                    e.stopPropagation();
                    transferHostTo(p.id, p.name);
                });
            }
        }

        miniContainer.appendChild(item);
    });

    const statusEl = document.getElementById("readinessStatus");
    if (statusEl) {
        statusEl.innerText = `${readyCount} von ${partyState.players.length} bereit`;
    }

    updateHostPermissionsUI();
};

window.toggleMyReadyState = function() {
    if (!partyState.currentUser) return;
    partyState.currentUser.isReady = !partyState.currentUser.isReady;
    try {
        sessionStorage.setItem(STORAGE_KEY_USER, JSON.stringify(partyState.currentUser));
    } catch (e) {}

    const btn = document.getElementById("toggleReadyBtn");
    if (btn) {
        if (partyState.currentUser.isReady) {
            btn.className = "ready-toggle-btn ready";
            btn.innerHTML = `<span>✅</span> <span>Ich bin bereit!</span>`;
        } else {
            btn.className = "ready-toggle-btn not-ready";
            btn.innerHTML = `<span>⏳</span> <span>Bereit melden!</span>`;
        }
    }

    syncPresence();
    broadcast({
        type: "READY_STATE_CHANGED",
        playerId: partyState.currentUser.id,
        isReady: partyState.currentUser.isReady
    });

    renderModalReadiness();
};

window.launchCurrentGame = async function() {
    if (!partyState.isHost) {
        showToast("⚠️ Nur der Party-Leader kann das Spiel starten!");
        return;
    }

    const gameId = partyState.activeModalGameId;
    const game = partyState.games[gameId];
    if (!game) return;

    const launchBtn = document.getElementById("launchGameBtn");
    if (launchBtn) {
        launchBtn.disabled = true;
        launchBtn.innerText = "⏳ Initialisiere Lobby...";
    }

    let lobbyId = null;
    if (gameId === "skribbol") {
        lobbyId = partyState.currentLobbyId || generateUUID();
        partyState.currentLobbyId = lobbyId;
        const hostName = partyState.currentUser ? partyState.currentUser.name : "Party-Host";

        let created = false;
        try {
            created = await createSkribblLobby(lobbyId, hostName, partyState.skribblSettings);
            if (!created) {
                // z. B. ID schon vergeben: einmal mit frischer ID versuchen
                lobbyId = generateUUID();
                partyState.currentLobbyId = lobbyId;
                created = await createSkribblLobby(lobbyId, hostName, partyState.skribblSettings);
            }
        } catch (e) {
            console.error("Error creating Skribbl lobby:", e);
        }
        if (!created) {
            // Nicht alle auf eine skribbl-Fehlerseite schicken
            showToast("⚠️ skribbl-Lobby konnte nicht angelegt werden – bitte nochmal starten.");
            if (launchBtn) {
                launchBtn.disabled = false;
                launchBtn.innerText = `🚀 ${game.title} starten`;
            }
            return;
        }
    }

    partyState.manuallyExitedGameKey = null;
    if (socketConnected) {
        // Server broadcastet LAUNCH_GAME an alle inkl. Host → kein lokaler Doppel-Countdown
        sendSocketMessage({
            type: "LAUNCH_GAME",
            room: ROOM_CODE,
            gameId: gameId,
            lobbyId: lobbyId,
            userId: partyState.currentUser ? partyState.currentUser.id : null
        });
    } else {
        executeCountdownAndLaunch(game, lobbyId);
    }
};

let _launchCountdownTimer = null;
let _launchingGameKey = null;

function executeCountdownAndLaunch(game, lobbyId) {
    if (lobbyId) {
        partyState.currentLobbyId = lobbyId;
    }
    const key = `${game.id}:${lobbyId || partyState.currentLobbyId || ""}`;
    if (_launchCountdownTimer && _launchingGameKey === key) {
        return;
    }
    if (_launchCountdownTimer) {
        clearInterval(_launchCountdownTimer);
        _launchCountdownTimer = null;
    }
    _launchingGameKey = key;

    const gameModal = document.getElementById("gameModal");
    if (gameModal) gameModal.style.display = "none";

    const countdownEl = document.getElementById("countdownOverlay");
    const numEl = document.getElementById("countdownNumber");
    const titleEl = document.getElementById("countdownTitle");
    const iconEl = document.getElementById("countdownIcon");

    iconEl.innerText = game.icon;
    titleEl.innerText = `${game.title} startet...`;

    countdownEl.style.display = "flex";
    let count = 3;
    numEl.innerText = count;

    _launchCountdownTimer = setInterval(() => {
        count--;
        if (count > 0) {
            numEl.innerText = count;
        } else {
            clearInterval(_launchCountdownTimer);
            _launchCountdownTimer = null;
            _launchingGameKey = null;
            countdownEl.style.display = "none";
            startGameView(game, partyState.currentLobbyId);
        }
    }, 800);
}

function getSkribblUserSession() {
    let session = sessionStorage.getItem("skribbl_tab_session");
    if (!session) {
        session = generateUUID();
        try {
            sessionStorage.setItem("skribbl_tab_session", session);
        } catch (e) {}
    }
    return session;
}

/** Signiertes Spiel-Ticket als URL-Fragment (geht nicht an Server/Logs, das Spiel liest es selbst) */
function gameTicketFragment() {
    return partyState.gameTicket ? `#ticket=${encodeURIComponent(partyState.gameTicket)}` : "";
}

function getGameUrl(game, lobbyId) {
    const userName = partyState.currentUser ? partyState.currentUser.name : "Gast";
    if (game.id === "skribbol_v2") {
        return `/skribbol/?room=${encodeURIComponent(ROOM_CODE)}&name=${encodeURIComponent(userName)}${gameTicketFragment()}`;
    } else if (game.id === "skribbol") {
        const id = lobbyId || partyState.currentLobbyId;
        const skribblSession = getSkribblUserSession();
        if (id) {
            return `/skribbl/lobby/${id}?username=${encodeURIComponent(userName)}&usersession=${skribblSession}${gameTicketFragment()}`;
        }
        // Fallback: Never send party guests to /skribbl/ (isolated lobby creation screen)!
        // Use a deterministic room-scoped lobby id so all guests automatically join the party lobby:
        const fallbackRoomLobby = `room-${ROOM_CODE.toLowerCase()}`;
        return `/skribbl/lobby/${fallbackRoomLobby}?username=${encodeURIComponent(userName)}&usersession=${skribblSession}${gameTicketFragment()}`;
    } else if (game.id === "uno") {
        return `/uno/?lobby=${encodeURIComponent(ROOM_CODE)}&name=${encodeURIComponent(userName)}`;
    } else if (game.id === "codenames") {
        return `/codenames/g/${encodeURIComponent(ROOM_CODE)}?name=${encodeURIComponent(userName)}`;
    } else if (game.id === "monopoly") {
        return `/monopoly/?room=${encodeURIComponent(ROOM_CODE)}&name=${encodeURIComponent(userName)}&host=${partyState.isHost ? '1' : '0'}${gameTicketFragment()}`;
    } else if (game.id === "mensch") {
        return `/mensch/?room=${encodeURIComponent(ROOM_CODE)}&name=${encodeURIComponent(userName)}${gameTicketFragment()}`;
    } else if (game.id === "schach") {
        return `/schach/?room=${encodeURIComponent(ROOM_CODE)}&name=${encodeURIComponent(userName)}${gameTicketFragment()}`;
    } else if (game.id === "maumau") {
        return `/maumau/?room=${encodeURIComponent(ROOM_CODE)}&name=${encodeURIComponent(userName)}${gameTicketFragment()}`;
    } else if (game.id === "meme") {
        return `/meme/?room=${encodeURIComponent(ROOM_CODE)}&name=${encodeURIComponent(userName)}`;
    } else if (game.id === "aale") {
        return `/aale/?room=${encodeURIComponent(ROOM_CODE)}&name=${encodeURIComponent(userName)}${gameTicketFragment()}`;
    } else if (game.id === "monopoly2") {
        return `/monopoly2/?room=${encodeURIComponent(ROOM_CODE)}&name=${encodeURIComponent(userName)}${gameTicketFragment()}`;
    } else if (game.id === "cs2") {
        return `/cs2/hub${gameTicketFragment()}`;
    } else if (game.id === "price_guess") {
        return `/price-guess/?room=${encodeURIComponent(ROOM_CODE)}&name=${encodeURIComponent(userName)}${gameTicketFragment()}`;
    }
    return game.embedUrl;
}

function startGameView(game, lobbyId) {
    const overlay = document.getElementById("activeGameOverlay");
    const iframe = document.getElementById("gameIframe");
    const hudTitle = document.getElementById("hudGameTitle");
    const hudIcon = document.getElementById("hudGameIcon");

    hudIcon.innerText = game.icon;
    hudTitle.innerText = game.title;
    const hudStatus = document.getElementById("hudStatus");
    if (hudStatus) hudStatus.innerText = `${partyState.players.length} im Raum`;

    if (game.id === "skribbol_v2" || game.id === "skribbol" || game.id === "uno" || game.id === "codenames" || game.id === "monopoly" || game.id === "mensch" || game.id === "schach" || game.id === "maumau" || game.id === "meme" || game.id === "monopoly2" || game.id === "aale" || game.id === "cs2" || game.id === "price_guess") {
        iframe.src = getGameUrl(game, lobbyId);
    } else {
        iframe.srcdoc = `
            <!DOCTYPE html>
            <html style="background: #111827; color: white; font-family: sans-serif; height: 100%;">
            <body style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; margin: 0; text-align: center;">
                <div style="font-size: 5rem; margin-bottom: 20px;">${game.icon}</div>
                <h1 style="font-size: 2.5rem; margin: 0 0 10px 0;">${game.title}</h1>
                <p style="color: #94a3b8; font-size: 1.2rem; max-width: 500px;">
                    👥 Synchron verbunden mit ${partyState.players.length} Freunden • Spielbereit
                </p>
            </body>
            </html>
        `;
    }

    overlay.classList.add("active");
    renderHubTiles();
}

let _exitConfirmTimer = null;

function resetExitGameButton() {
    const btn = document.getElementById("backToHubBtn");
    if (_exitConfirmTimer) {
        clearTimeout(_exitConfirmTimer);
        _exitConfirmTimer = null;
    }
    if (btn) {
        btn.classList.remove("confirming");
        btn.textContent = "← Zur Lobby";
    }
}

function exitActiveGame() {
    const btn = document.getElementById("backToHubBtn");
    if (btn && !btn.classList.contains("confirming")) {
        btn.classList.add("confirming");
        btn.textContent = partyState.isHost ? "Für alle beenden?" : "Wirklich zur Lobby?";
        _exitConfirmTimer = setTimeout(resetExitGameButton, 3500);
        return;
    }
    resetExitGameButton();
    if (partyState.isHost) {
        broadcast({ type: "EXIT_GAME" });
    }
    doExitGameView();
}

function doExitGameView() {
    resetExitGameButton();
    if (_launchCountdownTimer) {
        clearInterval(_launchCountdownTimer);
        _launchCountdownTimer = null;
        _launchingGameKey = null;
        const countdownEl = document.getElementById("countdownOverlay");
        if (countdownEl) countdownEl.style.display = "none";
    }
    if (partyState.activeGame && partyState.activeGame.gameId) {
        partyState.manuallyExitedGameKey = `${partyState.activeGame.gameId}:${partyState.activeGame.lobbyId || ""}`;
    }
    const overlay = document.getElementById("activeGameOverlay");
    const iframe = document.getElementById("gameIframe");
    overlay.classList.remove("active");
    iframe.src = "about:blank";
    showToast("Zurück in der Lobby!");
    renderHubTiles();
}

// ==========================================================================
// Voting Mode & Democracy Feature (Synchronized Across Tabs)
// ==========================================================================

function loadVotesFromStorage() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY_VOTES);
        if (raw) {
            const data = JSON.parse(raw);
            partyState.votes = data.votes || partyState.votes;
            partyState.isVotingActive = !!data.isVotingActive;
            applyVoteStateUI();
        }
    } catch (e) {}
}

function saveVotesToStorage() {
    try {
        localStorage.setItem(STORAGE_KEY_VOTES, JSON.stringify({
            votes: partyState.votes,
            isVotingActive: partyState.isVotingActive
        }));
    } catch (e) {}
}

function toggleVoteMode() {
    if (!canToggleVoting()) {
        showToast("🔒 Nur der Host kann Abstimmungen starten oder beenden.");
        return;
    }
    partyState.isVotingActive = !partyState.isVotingActive;
    saveVotesToStorage();
    sendSocketMessage({
        type: "VOTE_TOGGLE",
        room: ROOM_CODE,
        isVotingActive: partyState.isVotingActive
    });
    applyVoteStateUI();

    if (partyState.isVotingActive) {
        showToast("🗳️ Abstimmung gestartet! Klicke auf dein Wunschspiel.");
    }
}

function applyVoteStateUI() {
    // Abstimmung ist eine Kachel (tiles.js), Stimmen stehen auf den Spiel-Kacheln
    renderHubTiles();
}

function castVote(gameId) {
    if (partyState.userVotedGame === gameId) {
        partyState.votes[gameId] = Math.max(0, (partyState.votes[gameId] || 0) - 1);
        partyState.userVotedGame = null;
    } else {
        if (partyState.userVotedGame) {
            partyState.votes[partyState.userVotedGame] = Math.max(0, (partyState.votes[partyState.userVotedGame] || 0) - 1);
        }
        partyState.votes[gameId] = (partyState.votes[gameId] || 0) + 1;
        partyState.userVotedGame = gameId;
    }

    saveVotesToStorage();
    if (partyState.currentUser) {
        sendSocketMessage({
            type: "VOTE_CAST",
            room: ROOM_CODE,
            playerId: partyState.currentUser.id,
            gameId: gameId
        });
    }
    applyVoteStateUI();

    showToast(`Stimme erfasst für ${partyState.games[gameId].title}!`);
}

// ==========================================================================
// Roulette (Random Game Picker)
// ==========================================================================

// ==========================================================================
// Slot Machine Engine (Einarmiger Bandit - Synced Game Picker)
// ==========================================================================

const SLOT_GAMES = [
    { id: "uno",         title: "UNO",             icon: "🃏" },
    { id: "skribbol_v2", title: "Skribbol",         icon: "" },
    { id: "skribbol",    title: "skribbl (Legacy)", icon: "" },
    { id: "codenames",   title: "Codenames",       icon: "🕵️‍♂️" },
    { id: "price_guess", title: "Guess The Price", icon: "🏷️" },
    { id: "monopoly",    title: "Monopoly 3D",     icon: "🎩" },
    { id: "mensch",      title: "Mensch ärgere dich nicht", icon: "🎲" },
    { id: "schach",      title: "Schach",          icon: "♟️" },
    { id: "maumau",      title: "Mau-Mau",         icon: "🂡" },
    { id: "meme",        title: "Guess the Meme",  icon: "🃏" },
    { id: "monopoly2",   title: "Monopoly am Tisch", icon: "🏠" },
    { id: "aale",        title: "Aale und Rolltreppen", icon: "🐍" },
    { id: "cs2",         title: "CS2-Inventar",    icon: "🔫" }
];

let isSlotSpinning = false;
let slotCountdownTimer = null;
let slotAudioCtx = null;

function getSlotAudioContext() {
    try {
        if (!slotAudioCtx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (AudioCtx) slotAudioCtx = new AudioCtx();
        }
        if (slotAudioCtx && slotAudioCtx.state === "suspended") {
            slotAudioCtx.resume();
        }
    } catch (e) {}
    return slotAudioCtx;
}

function playSlotSound(type) {
    const ctx = getSlotAudioContext();
    if (!ctx) return;
    try {
        const now = ctx.currentTime;
        if (type === "lever") {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "sine";
            osc.frequency.setValueAtTime(140, now);
            osc.frequency.exponentialRampToValueAtTime(70, now + 0.22);
            gain.gain.setValueAtTime(0.3, now);
            gain.gain.exponentialRampToValueAtTime(0.01, now + 0.22);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.23);
        } else if (type === "tick") {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "triangle";
            osc.frequency.setValueAtTime(480 + Math.random() * 120, now);
            gain.gain.setValueAtTime(0.12, now);
            gain.gain.exponentialRampToValueAtTime(0.005, now + 0.05);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.06);
        } else if (type === "stop") {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "square";
            osc.frequency.setValueAtTime(260, now);
            gain.gain.setValueAtTime(0.2, now);
            gain.gain.exponentialRampToValueAtTime(0.01, now + 0.12);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.13);
        } else if (type === "jackpot") {
            const notes = [261.63, 329.63, 392.00, 523.25, 659.25, 783.99];
            notes.forEach((freq, idx) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = "triangle";
                osc.frequency.setValueAtTime(freq, now + idx * 0.09);
                gain.gain.setValueAtTime(0.25, now + idx * 0.09);
                gain.gain.exponentialRampToValueAtTime(0.01, now + idx * 0.09 + 0.28);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(now + idx * 0.09);
                osc.stop(now + idx * 0.09 + 0.3);
            });
        }
    } catch (e) {}
}

function initSlotReels() {
    for (let r = 0; r < 3; r++) {
        const strip = document.getElementById(`slotReelStrip${r}`);
        if (!strip) continue;
        strip.innerHTML = "";
        strip.style.transition = "none";
        strip.style.transform = "translateY(0px)";

        // Build a continuous strip of 8 cycles (40 items) so every reel has plenty of items
        for (let cycle = 0; cycle < 8; cycle++) {
            SLOT_GAMES.forEach(game => {
                const item = document.createElement("div");
                item.className = "slot-item";
                item.dataset.gameId = game.id;
                item.innerHTML = `
                    <span class="slot-item-icon">${game.icon}</span>
                    <span class="slot-item-title">${game.title}</span>
                `;
                strip.appendChild(item);
            });
        }
    }
}

window.openSlotMachineModal = function(broadcastIt = true) {
    const modal = document.getElementById("slotModal");
    if (!modal) return;
    initSlotReels();

    const banner = document.getElementById("slotResultBanner");
    if (banner) banner.style.display = "none";

    const spinBtn = document.getElementById("slotSpinActionBtn");
    const subTitle = document.getElementById("slotStatusSubtitle");

    if (spinBtn) {
        if (partyState.isHost) {
            spinBtn.disabled = false;
            spinBtn.innerText = "🕹️ JETZT DREHEN!";
        } else {
            spinBtn.disabled = true;
            spinBtn.innerText = "⏳ Warten auf Host...";
        }
    }

    if (subTitle) {
        subTitle.innerText = partyState.isHost
            ? "Ziehe am Hebel, um das Schicksal des Spieleabends zu entscheiden!"
            : "Der Party-Host zieht am Hebel der Slot Machine...";
    }

    modal.style.display = "flex";

    if (broadcastIt && partyState.isHost) {
        broadcast({
            type: "SLOT_MODAL_SYNC",
            action: "open"
        });
    }
};

window.closeSlotMachineModal = function(broadcastIt = true) {
    if (isSlotSpinning) return;
    const modal = document.getElementById("slotModal");
    if (modal) modal.style.display = "none";
    if (slotCountdownTimer) {
        clearInterval(slotCountdownTimer);
        slotCountdownTimer = null;
    }
    if (broadcastIt && partyState.isHost) {
        broadcast({
            type: "SLOT_MODAL_SYNC",
            action: "close"
        });
    }
};

window.triggerSlotLeverPull = function() {
    if (!partyState.isHost) {
        showToast("⚠️ Nur der Party-Leader kann den Hebel ziehen!");
        return;
    }
    if (isSlotSpinning) return;

    // Pick random target game
    const winningGame = SLOT_GAMES[Math.floor(Math.random() * SLOT_GAMES.length)];
    const spinData = {
        type: "SLOT_SPIN_START",
        winningGameId: winningGame.id,
        spinId: Date.now()
    };

    broadcast(spinData);
    handleServerSlotSpin(spinData);
};

function handleServerSlotSpin(data) {
    if (!data || !data.winningGameId) return;

    const modal = document.getElementById("slotModal");
    if (modal && modal.style.display === "none") {
        modal.style.display = "flex";
    }

    const lever = document.getElementById("slotLeverContainer");
    if (lever) {
        lever.classList.add("pulled");
        playSlotSound("lever");
        setTimeout(() => lever.classList.remove("pulled"), 400);
    }

    const spinBtn = document.getElementById("slotSpinActionBtn");
    if (spinBtn) spinBtn.disabled = true;

    const banner = document.getElementById("slotResultBanner");
    if (banner) banner.style.display = "none";

    isSlotSpinning = true;

    const targetGameId = data.winningGameId;
    const targetIdx = SLOT_GAMES.findIndex(g => g.id === targetGameId);
    const itemHeight = 140;

    // Slot reels timing: Reel 0 stops first, Reel 1 stops next, Reel 2 creates the jackpot!
    const spinDurations = [2000, 2600, 3200];

    // Sound tick interval during spinning
    let tickCount = 0;
    const tickInterval = setInterval(() => {
        if (!isSlotSpinning) {
            clearInterval(tickInterval);
            return;
        }
        playSlotSound("tick");
        tickCount++;
        if (tickCount > 35) clearInterval(tickInterval);
    }, 120);

    for (let r = 0; r < 3; r++) {
        const strip = document.getElementById(`slotReelStrip${r}`);
        if (!strip) continue;

        // Number of full rotations
        const rounds = 2 + r;
        const totalItemsInCycle = SLOT_GAMES.length;
        const stopIndex = (rounds * totalItemsInCycle) + (targetIdx >= 0 ? targetIdx : 0);
        const finalTranslateY = -(stopIndex * itemHeight);

        strip.style.transition = `transform ${spinDurations[r]}ms cubic-bezier(0.2, 0.9, 0.3, 1.02)`;
        strip.style.transform = `translateY(${finalTranslateY}px)`;

        setTimeout(() => {
            playSlotSound("stop");
        }, spinDurations[r]);
    }

    // When the last reel finishes: JACKPOT!
    setTimeout(() => {
        clearInterval(tickInterval);
        isSlotSpinning = false;
        playSlotSound("jackpot");

        const winningGame = SLOT_GAMES.find(g => g.id === targetGameId) || SLOT_GAMES[0];
        const winnerTitleEl = document.getElementById("slotWinnerTitle");
        const countdownEl = document.getElementById("slotWinnerCountdown");

        // Flash/glow all 3 matching reels
        for (let r = 0; r < 3; r++) {
            const strip = document.getElementById(`slotReelStrip${r}`);
            if (strip && strip.children) {
                const rounds = 2 + r;
                const stopIndex = (rounds * SLOT_GAMES.length) + (targetIdx >= 0 ? targetIdx : 0);
                const winningEl = strip.children[stopIndex];
                if (winningEl) {
                    winningEl.style.animation = "pulse 0.8s infinite alternate";
                    winningEl.style.color = "#FF007F";
                }
            }
        }

        if (winnerTitleEl) winnerTitleEl.innerText = `3x MATCH: ${winningGame.icon} ${winningGame.title}!`;
        if (banner) banner.style.display = "block";

        let countdown = 3;
        if (countdownEl) countdownEl.innerText = `Alle 3 Walzen gleich! Spiel startet in ${countdown}...`;

        if (slotCountdownTimer) clearInterval(slotCountdownTimer);
        slotCountdownTimer = setInterval(() => {
            countdown--;
            if (countdown > 0) {
                if (countdownEl) countdownEl.innerText = `Alle 3 Walzen gleich! Spiel startet in ${countdown}...`;
            } else {
                clearInterval(slotCountdownTimer);
                slotCountdownTimer = null;
                const modal = document.getElementById("slotModal");
                if (modal) modal.style.display = "none";

                // Open the picked game modal for all players
                if (partyState.isHost) {
                    openGameModal(targetGameId);
                }
            }
        }, 1000);

        showToast(`🎰 3/3 MATCH! JACKPOT: ${winningGame.title}!`);
    }, spinDurations[2] + 150);
}

// Fallback for legacy calls
window.spinRoulette = function() {
    window.openSlotMachineModal();
};

// ==========================================================================
// Share & Code Modals
// ==========================================================================

window.openShareModal = function() {
    const modal = document.getElementById("shareModal");
    if (modal) modal.style.display = "flex";
};

window.closeShareModal = function() {
    const modal = document.getElementById("shareModal");
    if (modal) modal.style.display = "none";
};

window.openCodeModal = function() {
    const modal = document.getElementById("codeModal");
    if (modal) {
        modal.style.display = "flex";
        refreshOpenRooms();
        startOpenRoomsPolling();
        const input = document.getElementById("joinCodeInput");
        if (input) {
            input.value = "";
            setTimeout(() => input.focus(), 50);
        }
    }
};

window.closeCodeModal = function() {
    const modal = document.getElementById("codeModal");
    if (modal) modal.style.display = "none";
    stopOpenRoomsPolling();
};

window.handleCodeSubmit = function(e) {
    if (e) e.preventDefault();
    const input = document.getElementById("joinCodeInput");
    const code = (input ? input.value : "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 32);
    if (code) {
        if (partyState.currentUser) {
            saveGlobalProfile(partyState.currentUser);
            const newUser = {
                ...partyState.currentUser,
                isHost: false,
                joinedAt: Date.now(),
                lastSeen: Date.now()
            };
            try {
                sessionStorage.setItem(`partyhub_user_${code}`, JSON.stringify(newUser));
                sessionStorage.setItem(`partyhub_joined_${code}`, "true");
            } catch (err) {}
        }
        sessionStorage.setItem("partyhub_auto_join", "true");
        sessionStorage.removeItem("partyhub_as_host");
        const targetUrl = new URL(window.location.origin + window.location.pathname);
        targetUrl.searchParams.set("room", code);
        window.location.href = targetUrl.toString();
    }
};

window.generateNewRoomCode = function() {
    const newCode = generatePartyCode(6);
    if (partyState.currentUser) {
        saveGlobalProfile(partyState.currentUser);
        const newUser = {
            ...partyState.currentUser,
            isHost: true,
            joinedAt: Date.now(),
            lastSeen: Date.now()
        };
        try {
            sessionStorage.setItem(`partyhub_user_${newCode}`, JSON.stringify(newUser));
            sessionStorage.setItem(`partyhub_joined_${newCode}`, "true");
        } catch (err) {}
    }
    sessionStorage.setItem("partyhub_auto_join", "true");
    sessionStorage.setItem("partyhub_as_host", "true");
    const targetUrl = new URL(window.location.origin + window.location.pathname);
    targetUrl.searchParams.set("room", newCode);
    window.location.href = targetUrl.toString();
};

window.copyShareUrl = function() {
    const shareUrl = `${window.location.origin}${window.location.pathname}?room=${ROOM_CODE}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(shareUrl).then(() => {
            showToast(`📋 Code ${ROOM_CODE} & Link kopiert!`);
        }).catch(() => {
            fallbackCopy(shareUrl);
        });
    } else {
        fallbackCopy(shareUrl);
    }
    closeShareModal();
};

function fallbackCopy(text) {
    const input = document.getElementById("shareUrlInput");
    if (input) {
        input.value = text;
        input.select();
        try {
            document.execCommand("copy");
            showToast(`📋 Code ${ROOM_CODE} & Link kopiert!`);
        } catch (e) {
            showToast(`Party-Code: ${ROOM_CODE}`);
        }
    }
}

let _toastTimer = null;
function showToast(msg, durationMs = 2800) {
    const toast = document.getElementById("toast");
    if (!toast) return;
    toast.innerText = msg;
    toast.classList.add("show");
    if (_toastTimer) clearTimeout(_toastTimer);
    _toastTimer = setTimeout(() => {
        toast.classList.remove("show");
        _toastTimer = null;
    }, durationMs);
}

// ==========================================================================
// Vollbild-Modus (Fullscreen API auf Desktop/Android/iPad + PWA-Hinweis iPhone)
// ==========================================================================
function isStandalonePwa() {
    return (
        window.navigator.standalone === true ||
        (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches)
    );
}

function getFullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
}

function updateFullscreenButtons() {
    const standalone = isStandalonePwa();
    const active = Boolean(getFullscreenElement());
    document.querySelectorAll("[data-fullscreen-btn]").forEach(btn => {
        if (standalone) {
            btn.style.display = "none";
            return;
        }
        const enterIcon = btn.querySelector(".fs-icon-enter");
        const exitIcon = btn.querySelector(".fs-icon-exit");
        if (enterIcon) enterIcon.style.display = active ? "none" : "";
        if (exitIcon) exitIcon.style.display = active ? "" : "none";
        btn.classList.toggle("is-fullscreen", active);
        const label = active ? "Vollbild beenden" : "Vollbild aktivieren";
        btn.title = label;
        btn.setAttribute("aria-label", label);
    });
}

window.toggleTreffenFullscreen = function () {
    if (isStandalonePwa()) return;

    if (getFullscreenElement()) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (exit) {
            Promise.resolve(exit.call(document)).catch(() => {});
        }
        return;
    }

    const root = document.documentElement;
    const req = root.requestFullscreen || root.webkitRequestFullscreen;
    const enabled = document.fullscreenEnabled !== false && document.webkitFullscreenEnabled !== false;

    if (req && enabled) {
        try {
            const res = req.call(root);
            if (res && typeof res.catch === "function") {
                res.catch(() => {
                    showToast("Für Vollbild am iPhone: Teilen → „Zum Home-Bildschirm“", 4500);
                });
            }
        } catch (e) {
            showToast("Für Vollbild am iPhone: Teilen → „Zum Home-Bildschirm“", 4500);
        }
    } else {
        showToast("Für Vollbild am iPhone: Teilen → „Zum Home-Bildschirm“", 4500);
    }
};

document.addEventListener("fullscreenchange", updateFullscreenButtons);
document.addEventListener("webkitfullscreenchange", updateFullscreenButtons);
if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", updateFullscreenButtons);
} else {
    updateFullscreenButtons();
}

// ==========================================================================
// Optionales Konto-System (Auth + Profil-Sync) & Admin-Panel
// ==========================================================================
let currentAuthUser = null;
let serverHasAdmin = true;

function formatUptime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (d > 0) return `${d}d ${h}h`;
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m ${s % 60}s`;
}

function applyAuthProfileToLocal(user) {
    if (!user) return;
    const profile = {
        name: user.displayName || user.username,
        avatar: isSafeAvatarDataUrl(user.avatar) ? user.avatar : "",
        color: sanitizeAvatarColor(user.color)
    };
    try {
        localStorage.setItem(GLOBAL_PROFILE_KEY, JSON.stringify(profile));
    } catch (e) {}

    // Welcome-Screen aktualisieren, falls gerade offen
    const nameInput = document.getElementById("welcomeNicknameInput");
    if (nameInput && profile.name) {
        nameInput.value = profile.name;
    }
    const picker = document.getElementById("welcomeAvatarPicker");
    const overlay = document.getElementById("welcomeOverlay");
    if (picker && overlay && overlay.style.display !== "none" && typeof createAvatarEditor === "function") {
        const glowEl = document.getElementById("welcomeStudioGlow");
        if (glowEl) glowEl.style.setProperty("--studio-glow-color", profile.color);
        welcomeAvatarEditor = createAvatarEditor(picker, {
            initialColor: profile.color,
            initialFace: profile.avatar,
            initialName: profile.name,
            onChange: ({ color }) => {
                if (glowEl) glowEl.style.setProperty("--studio-glow-color", color);
            }
        });
    }

    // Aktiven Raum-Spieler ebenfalls aktualisieren, falls bereits in einer Party
    if (partyState.currentUser) {
        partyState.currentUser.name = profile.name;
        if (profile.avatar) partyState.currentUser.avatar = profile.avatar;
        partyState.currentUser.color = profile.color;
        try {
            sessionStorage.setItem(STORAGE_KEY_USER, JSON.stringify(partyState.currentUser));
        } catch (e) {}
        if (typeof syncPresence === "function") syncPresence();
        if (ROOM_CODE && typeof sendSocketMessage === "function") {
            sendSocketMessage({ type: "UPDATE_USER", room: ROOM_CODE, user: partyState.currentUser });
        }
    }
}

function updateAuthUI() {
    const adminBtn = document.getElementById("hubAdminBtn");
    const accountBtn = document.getElementById("hubAccountBtn");
    const welcomeStatus = document.getElementById("welcomeAuthStatus");
    const welcomeActionBtn = document.getElementById("welcomeAuthActionBtn");
    const guestView = document.getElementById("authGuestView");
    const signedInView = document.getElementById("authSignedInView");
    const signedInName = document.getElementById("authSignedInName");
    const signedInRole = document.getElementById("authSignedInRole");
    const signedInPill = document.getElementById("authSignedInPill");
    const openAdminFromAccountBtn = document.getElementById("authOpenAdminFromAccountBtn");
    const firstAdminNotice = document.getElementById("authFirstAdminNotice");

    const isLoggedIn = Boolean(currentAuthUser);
    const isAdmin = Boolean(currentAuthUser && currentAuthUser.role === "admin");

    if (adminBtn) adminBtn.style.display = isAdmin ? "" : "none";
    if (accountBtn) {
        accountBtn.classList.toggle("has-account", isLoggedIn);
        accountBtn.title = isLoggedIn ? `Konto: @${currentAuthUser.username}` : "Konto (optional)";
    }
    if (welcomeStatus) {
        welcomeStatus.textContent = isLoggedIn
            ? `Angemeldet als @${currentAuthUser.username}${isAdmin ? " (Admin)" : ""}`
            : "Gast-Modus (Konto optional)";
    }
    if (welcomeActionBtn) {
        welcomeActionBtn.textContent = isLoggedIn ? "Konto" : "Anmelden";
    }
    if (guestView) guestView.style.display = isLoggedIn ? "none" : "";
    if (signedInView) signedInView.style.display = isLoggedIn ? "" : "none";
    if (firstAdminNotice) firstAdminNotice.style.display = !isLoggedIn && !serverHasAdmin ? "" : "none";

    if (isLoggedIn) {
        if (signedInName) signedInName.textContent = `@${currentAuthUser.username}`;
        if (signedInRole) signedInRole.textContent = isAdmin ? "Administrator auf diesem Host" : "Registrierter Spieler";
        if (signedInPill) {
            signedInPill.textContent = isAdmin ? "ADMIN" : "KONTO";
            signedInPill.classList.toggle("is-admin", isAdmin);
        }
        if (openAdminFromAccountBtn) openAdminFromAccountBtn.style.display = isAdmin ? "" : "none";
    }
}

async function loadAuthSession() {
    try {
        const res = await fetch("/party-ws/auth/me", { credentials: "same-origin", cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        currentAuthUser = data.user || null;
        serverHasAdmin = data.hasAdmin !== false;
        updateAuthUI();
        if (currentAuthUser) {
            applyAuthProfileToLocal(currentAuthUser);
        }
    } catch (e) {
        // Offline / statischer Preview-Server ohne party-server: Gast-Modus bleibt aktiv
    }
}

function syncAuthProfileIfLoggedIn(profile) {
    if (!currentAuthUser || !profile) return;
    fetch("/party-ws/auth/profile", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            displayName: profile.name,
            avatar: profile.avatar,
            color: profile.color
        })
    })
        .then(r => (r.ok ? r.json() : null))
        .then(data => {
            if (data && data.user) currentAuthUser = data.user;
        })
        .catch(() => {});
}

function setAuthError(id, msg) {
    const el = document.getElementById(id);
    if (!el) return;
    if (msg) {
        el.textContent = msg;
        el.style.display = "";
    } else {
        el.textContent = "";
        el.style.display = "none";
    }
}

window.openAuthModal = function (tab = "login") {
    const modal = document.getElementById("authModal");
    if (!modal) return;
    updateAuthUI();
    if (!currentAuthUser) switchAuthTab(tab);
    modal.style.display = "flex";
};

window.closeAuthModal = function () {
    const modal = document.getElementById("authModal");
    if (modal) modal.style.display = "none";
};

window.switchAuthTab = function (tab) {
    const forms = {
        login: document.getElementById("authLoginForm"),
        register: document.getElementById("authRegisterForm"),
        reset: document.getElementById("authResetForm")
    };
    Object.entries(forms).forEach(([k, el]) => {
        if (el) el.style.display = k === tab ? "" : "none";
    });
    document.querySelectorAll("[data-auth-tab]").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.authTab === tab);
    });
    setAuthError("authLoginError", "");
    setAuthError("authRegError", "");
    setAuthError("authResetError", "");
};

function getCurrentDraftProfile() {
    const saved = getGlobalProfile() || {};
    const nameInput = document.getElementById("welcomeNicknameInput");
    const displayName = (nameInput && nameInput.value.trim())
        || (partyState.currentUser && partyState.currentUser.name)
        || saved.name
        || "";
    const avatar = (welcomeAvatarEditor && welcomeAvatarEditor.getFaceDataUrl())
        || (partyState.currentUser && partyState.currentUser.avatar)
        || saved.avatar
        || "";
    const color = (welcomeAvatarEditor && welcomeAvatarEditor.getColor())
        || (partyState.currentUser && partyState.currentUser.color)
        || saved.color
        || "#6366f1";
    return { displayName, avatar, color };
}

window.handleAuthLogin = async function (ev) {
    ev.preventDefault();
    setAuthError("authLoginError", "");
    const username = (document.getElementById("authLoginUser")?.value || "").trim();
    const password = document.getElementById("authLoginPass")?.value || "";
    try {
        const res = await fetch("/party-ws/auth/login", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username, password })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            setAuthError("authLoginError", data.error || "Anmeldung fehlgeschlagen.");
            return;
        }
        currentAuthUser = data.user;
        serverHasAdmin = serverHasAdmin || currentAuthUser.role === "admin";
        applyAuthProfileToLocal(currentAuthUser);
        updateAuthUI();
        closeAuthModal();
        showToast(`Angemeldet als @${currentAuthUser.username}`);
    } catch (e) {
        setAuthError("authLoginError", "Server nicht erreichbar.");
    }
};

window.handleAuthRegister = async function (ev) {
    ev.preventDefault();
    setAuthError("authRegError", "");
    const username = (document.getElementById("authRegUser")?.value || "").trim();
    const password = document.getElementById("authRegPass")?.value || "";
    const draft = getCurrentDraftProfile();
    try {
        const res = await fetch("/party-ws/auth/register", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                username,
                password,
                displayName: draft.displayName || username,
                avatar: draft.avatar,
                color: draft.color
            })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            setAuthError("authRegError", data.error || "Registrierung fehlgeschlagen.");
            return;
        }
        currentAuthUser = data.user;
        serverHasAdmin = serverHasAdmin || currentAuthUser.role === "admin";
        applyAuthProfileToLocal(currentAuthUser);
        updateAuthUI();
        closeAuthModal();
        showToast(
            currentAuthUser.role === "admin"
                ? `Konto @${currentAuthUser.username} erstellt (Admin)`
                : `Konto @${currentAuthUser.username} erstellt`
        );
    } catch (e) {
        setAuthError("authRegError", "Server nicht erreichbar.");
    }
};

window.handleAuthResetPassword = async function (ev) {
    ev.preventDefault();
    setAuthError("authResetError", "");
    const username = (document.getElementById("authResetUser")?.value || "").trim();
    const resetCode = (document.getElementById("authResetCode")?.value || "").trim();
    const newPassword = document.getElementById("authResetPass")?.value || "";
    try {
        const res = await fetch("/party-ws/auth/reset-password", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username, resetCode, newPassword })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            setAuthError("authResetError", data.error || "Zurücksetzen fehlgeschlagen.");
            return;
        }
        currentAuthUser = data.user;
        applyAuthProfileToLocal(currentAuthUser);
        updateAuthUI();
        closeAuthModal();
        showToast(`Passwort aktualisiert – willkommen zurück, @${currentAuthUser.username}`);
    } catch (e) {
        setAuthError("authResetError", "Server nicht erreichbar.");
    }
};

window.handleAuthLogout = async function () {
    try {
        await fetch("/party-ws/auth/logout", { method: "POST", credentials: "same-origin" });
    } catch (e) {}
    currentAuthUser = null;
    updateAuthUI();
    closeAuthModal();
    closeAdminModal();
    showToast("Abgemeldet – du spielst jetzt im Gast-Modus.");
};

// ---------- Admin-Panel ----------
window.openAdminModal = function () {
    if (!currentAuthUser || currentAuthUser.role !== "admin") {
        showToast("Admin-Rechte erforderlich.");
        return;
    }
    const modal = document.getElementById("adminModal");
    if (!modal) return;
    modal.style.display = "flex";
    refreshAdminOverview();
};

window.closeAdminModal = function () {
    const modal = document.getElementById("adminModal");
    if (modal) modal.style.display = "none";
};

window.refreshAdminOverview = async function () {
    const roomsEl = document.getElementById("adminRoomsList");
    const usersEl = document.getElementById("adminUsersList");
    try {
        const res = await fetch("/party-ws/admin/overview", { credentials: "same-origin", cache: "no-store" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showToast(data.error || "Admin-Daten konnten nicht geladen werden.");
            return;
        }
        const sys = data.system || {};
        const mem = sys.memory || {};
        const counts = data.counts || {};

        const hostMeta = document.getElementById("adminModalHostMeta");
        if (hostMeta) {
            hostMeta.textContent = `${sys.hostname || "host"} · ${sys.platform || ""} · ${sys.nodeVersion || ""} · ${sys.cpuCount || "?"} CPUs`;
        }
        const rssEl = document.getElementById("adminStatRss");
        const heapEl = document.getElementById("adminStatHeap");
        const sysMemEl = document.getElementById("adminStatSysMem");
        const sysMemBar = document.getElementById("adminStatSysMemBar");
        const partiesEl = document.getElementById("adminStatParties");
        const gamesEl = document.getElementById("adminStatGames");
        const usersCountEl = document.getElementById("adminStatUsers");
        const uptimeEl = document.getElementById("adminStatUptime");

        if (rssEl) rssEl.textContent = `${mem.rssMb ?? "–"} MB`;
        if (heapEl) heapEl.textContent = `Heap: ${mem.heapUsedMb ?? "–"} / ${mem.heapTotalMb ?? "–"} MB`;
        const memPct = mem.sysTotalMb ? Math.min(100, Math.round((mem.sysUsedMb / mem.sysTotalMb) * 100)) : 0;
        if (sysMemEl) sysMemEl.textContent = `${mem.sysUsedMb ?? "–"} / ${mem.sysTotalMb ?? "–"} MB (${memPct}%)`;
        if (sysMemBar) sysMemBar.style.width = `${memPct}%`;
        if (partiesEl) partiesEl.textContent = `${counts.activeRooms ?? 0} / ${counts.connectedPlayers ?? 0} Spieler`;
        if (gamesEl) gamesEl.textContent = `Laufende Spiele: ${counts.activeGames ?? 0} · WS: ${counts.wsClients ?? 0}`;
        if (usersCountEl) usersCountEl.textContent = `${counts.users ?? 0} (${counts.admins ?? 0} Admin)`;
        if (uptimeEl) uptimeEl.textContent = `Uptime: ${formatUptime(sys.uptimeSec)}`;

        if (roomsEl) {
            const list = data.rooms || [];
            if (list.length === 0) {
                roomsEl.innerHTML = `<div class="admin-empty">Aktuell keine offenen Partys.</div>`;
            } else {
                roomsEl.innerHTML = list.map(r => `
                    <div class="admin-row">
                        <div class="admin-row-main">
                            <strong>${escapeHtml(r.code)}</strong>
                            <span class="admin-row-sub">Host: ${escapeHtml(r.hostName)} · ${Number(r.playerCount) || 0} Spieler${r.activeGame ? ` · Spiel: ${escapeHtml(r.activeGame)}` : ""}</span>
                        </div>
                        <button type="button" class="btn-outline small admin-danger-btn" onclick="adminCloseRoom('${escapeHtml(r.code)}')">Schließen</button>
                    </div>
                `).join("");
            }
        }

        if (usersEl) {
            const list = data.users || [];
            if (list.length === 0) {
                usersEl.innerHTML = `<div class="admin-empty">Noch keine Accounts registriert.</div>`;
            } else {
                usersEl.innerHTML = list.map(u => {
                    const isSelf = currentAuthUser && currentAuthUser.id === u.id;
                    const nextRole = u.role === "admin" ? "user" : "admin";
                    const roleBtnLabel = u.role === "admin" ? "Admin entziehen" : "Zum Admin";
                    return `
                        <div class="admin-row">
                            <div class="admin-row-main">
                                <strong>@${escapeHtml(u.username)}</strong>
                                <span class="admin-badge ${u.role === "admin" ? "is-admin" : ""}">${u.role === "admin" ? "ADMIN" : "USER"}</span>
                                <span class="admin-row-sub">${escapeHtml(u.displayName)}</span>
                            </div>
                            <div class="admin-row-actions">
                                <button type="button" class="btn-outline small" onclick="adminCreateResetCode('${escapeHtml(u.id)}')">Reset-Code</button>
                                ${isSelf ? "" : `<button type="button" class="btn-outline small" onclick="adminToggleUserRole('${escapeHtml(u.id)}', '${nextRole}')">${roleBtnLabel}</button>`}
                            </div>
                        </div>
                    `;
                }).join("");
            }
        }
    } catch (e) {
        showToast("Admin-Server nicht erreichbar.");
    }
};

window.adminToggleUserRole = async function (userId, role) {
    try {
        const res = await fetch("/party-ws/admin/users/role", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userId, role })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showToast(data.error || "Rolle konnte nicht geändert werden.");
            return;
        }
        showToast(`Rolle von @${data.user.username} aktualisiert: ${data.user.role}`);
        refreshAdminOverview();
    } catch (e) {
        showToast("Fehler beim Ändern der Rolle.");
    }
};

window.adminCreateResetCode = async function (userId) {
    try {
        const res = await fetch("/party-ws/admin/users/reset-code", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userId })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showToast(data.error || "Reset-Code fehlgeschlagen.");
            return;
        }
        const banner = document.getElementById("adminResetCodeBanner");
        if (banner) {
            banner.innerHTML = `Einmal-Reset-Code für <strong>@${escapeHtml(data.username)}</strong> (15 Min. gültig): <code>${escapeHtml(data.resetCode)}</code>`;
            banner.style.display = "";
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(data.resetCode).catch(() => {});
        }
        showToast(`Reset-Code für @${data.username} erstellt & kopiert`);
    } catch (e) {
        showToast("Fehler beim Erstellen des Reset-Codes.");
    }
};

window.adminCloseRoom = async function (code) {
    try {
        const res = await fetch("/party-ws/admin/rooms/close", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showToast(data.error || "Raum konnte nicht geschlossen werden.");
            return;
        }
        showToast(`Party ${code} geschlossen.`);
        refreshAdminOverview();
    } catch (e) {
        showToast("Fehler beim Schließen der Party.");
    }
};

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", loadAuthSession);
} else {
    loadAuthSession();
}
