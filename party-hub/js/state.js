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
/** QR-Code als Bildadresse, im Browser erzeugt (vendor/qrcode.js): geht ohne Internet, und kein Dritter sieht den Raumcode. */
const _qrCache = new Map();
function qrDataUrl(text) {
    if (!_qrCache.has(text)) {
        const qr = qrcode(0, "M");
        qr.addData(text);
        qr.make();
        _qrCache.set(text, qr.createDataURL(6, 0));
    }
    return _qrCache.get(text);
}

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
    // Spiele mit eigenem Dienst. Die Spieltisch-Spiele (und Skribbol) kommen aus games/*/game.json
    // über /api/games dazu (loadGameCatalog), neues Spiel = Ordner mit game.json (Issue #6).
    games: {
        skribbol: {
            id: "skribbol",
            order: 20,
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
            order: 30,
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
            order: 40,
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
            order: 50,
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
            order: 60,
            title: "Monopoly 3D",
            icon: "🎩",
            minPlayers: 2,
            maxPlayers: 8,
            desc: "Der legendäre Brettspiel-Klassiker in 3D mit deutscher 2012 ROM-Ausstattung, Straßenhandel, Häuserbau und Computergegnern!",
            cover: "assets/cover_monopolio.jpg",
            minutes: 60,
            embedUrl: "/monopoly/"
        },
        meme: {
            id: "meme",
            order: 70,
            title: "Guess the Meme",
            icon: "🃏",
            minPlayers: 1,
            maxPlayers: 12,
            desc: "Hitster-Prinzip für Internetkultur (1996–2025): Ordne ikonische Memes von Rickroll bis Tung Tung Tung Sahur chronologisch in deine Timeline ein – inkl. Dazwischenfunken-Tokens!",
            cover: "assets/cover_meme.jpg",
            minutes: 15,
            embedUrl: "/meme/"
        },
        cs2: {
            id: "cs2",
            order: 900,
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
    votes: {},           // gameId -> Stimmen (vom Server)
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
