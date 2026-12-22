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
