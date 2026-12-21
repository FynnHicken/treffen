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
