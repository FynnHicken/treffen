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
