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
        statusEl.textContent = `⏳ Starte ${targetName}-Update…`;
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
        showToast(`🚀 Update auf ${targetName} gestartet!`);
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
