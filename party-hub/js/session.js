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
        qrImg.src = qrDataUrl(shareUrl);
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
