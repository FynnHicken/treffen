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
