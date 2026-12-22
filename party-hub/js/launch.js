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
    const modalEl = document.getElementById("gameModal");

    if (iconEl) iconEl.innerText = game.icon;
    if (titleEl) titleEl.innerText = game.title;
    if (metaEl) metaEl.innerText = `👥 ${game.minPlayers}–${game.maxPlayers} Spieler`;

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
    if (game.fromCatalog) {
        // Spiele aus games/*/game.json: alle nehmen Raum, Name und Ticket gleich entgegen
        return `${game.embedUrl}?room=${encodeURIComponent(ROOM_CODE)}&name=${encodeURIComponent(userName)}${gameTicketFragment()}`;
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
    } else if (game.id === "meme") {
        return `/meme/?room=${encodeURIComponent(ROOM_CODE)}&name=${encodeURIComponent(userName)}`;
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

    if (game.embedUrl) {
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
