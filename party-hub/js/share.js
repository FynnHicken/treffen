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
