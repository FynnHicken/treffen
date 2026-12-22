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
