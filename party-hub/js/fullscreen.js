// ==========================================================================
// Vollbild-Modus (Fullscreen API auf Desktop/Android/iPad + PWA-Hinweis iPhone)
// ==========================================================================
function isStandalonePwa() {
    return (
        window.navigator.standalone === true ||
        (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches)
    );
}

function getFullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
}

function updateFullscreenButtons() {
    const standalone = isStandalonePwa();
    const active = Boolean(getFullscreenElement());
    document.querySelectorAll("[data-fullscreen-btn]").forEach(btn => {
        if (standalone) {
            btn.style.display = "none";
            return;
        }
        const enterIcon = btn.querySelector(".fs-icon-enter");
        const exitIcon = btn.querySelector(".fs-icon-exit");
        if (enterIcon) enterIcon.style.display = active ? "none" : "";
        if (exitIcon) exitIcon.style.display = active ? "" : "none";
        btn.classList.toggle("is-fullscreen", active);
        const label = active ? "Vollbild beenden" : "Vollbild aktivieren";
        btn.title = label;
        btn.setAttribute("aria-label", label);
    });
}

window.toggleTreffenFullscreen = function () {
    if (isStandalonePwa()) return;

    if (getFullscreenElement()) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (exit) {
            Promise.resolve(exit.call(document)).catch(() => {});
        }
        return;
    }

    const root = document.documentElement;
    const req = root.requestFullscreen || root.webkitRequestFullscreen;
    const enabled = document.fullscreenEnabled !== false && document.webkitFullscreenEnabled !== false;

    if (req && enabled) {
        try {
            const res = req.call(root);
            if (res && typeof res.catch === "function") {
                res.catch(() => {
                    showToast("Für Vollbild am iPhone: Teilen → „Zum Home-Bildschirm“", 4500);
                });
            }
        } catch (e) {
            showToast("Für Vollbild am iPhone: Teilen → „Zum Home-Bildschirm“", 4500);
        }
    } else {
        showToast("Für Vollbild am iPhone: Teilen → „Zum Home-Bildschirm“", 4500);
    }
};

document.addEventListener("fullscreenchange", updateFullscreenButtons);
document.addEventListener("webkitfullscreenchange", updateFullscreenButtons);
if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", updateFullscreenButtons);
} else {
    updateFullscreenButtons();
}
