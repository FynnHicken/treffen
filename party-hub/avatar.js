// ==========================================================================
// Treffen Avatar System – Körperfarbe + Pfeil-Gesichtsbaukasten + Freihand
// ==========================================================================

const AVATAR_BODY_COLORS = [
    "#ef4444", "#f97316", "#facc15", "#22c55e",
    "#10b981", "#06b6d4", "#3b82f6", "#6366f1",
    "#8b5cf6", "#ec4899", "#f43f5e", "#92400e",
    "#64748b", "#f8fafc"
];

const AVATAR_PEN_COLORS = [
    { color: "#111827", label: "Schwarz" },
    { color: "#ffffff", label: "Weiß" },
    { color: "#ef4444", label: "Rot" },
    { color: "#3b82f6", label: "Blau" },
    { color: "#facc15", label: "Gelb" },
    { color: "#22c55e", label: "Grün" },
    { color: "#ec4899", label: "Pink" },
    { color: "#92400e", label: "Braun" }
];

const AVATAR_BRUSH_SIZES = [
    { size: 5, label: "Dünn", dot: 6 },
    { size: 10, label: "Mittel", dot: 11 },
    { size: 17, label: "Dick", dot: 16 }
];

const AVATAR_DATA_URL_RE = /^data:image\/(png|webp);base64,[A-Za-z0-9+/=]{1,32768}$/;
const AVATAR_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

const FACE_BROW_COUNT = 6;
const FACE_EYE_COUNT = 8;
const FACE_MOUTH_COUNT = 8;

const AE_ICONS = {
    chevL: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>',
    chevR: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>',
    eraser: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/></svg>',
    undo: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>',
    trash: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>',
    shuffle: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg>',
};

function isSafeAvatarDataUrl(val) {
    return typeof val === "string" && AVATAR_DATA_URL_RE.test(val.trim());
}

function sanitizeAvatarColor(val) {
    return typeof val === "string" && AVATAR_COLOR_RE.test(val) ? val : "#3b82f6";
}

function renderDefaultFaceSvg() {
    return `
        <svg class="treffen-avatar-face" viewBox="0 0 100 100" aria-hidden="true">
            <g transform="translate(22, 13) scale(0.56)">
                <circle cx="35" cy="42" r="7" fill="#111827" />
                <circle cx="65" cy="42" r="7" fill="#111827" />
                <circle cx="37" cy="40" r="2.2" fill="#ffffff" />
                <circle cx="67" cy="40" r="2.2" fill="#ffffff" />
                <path d="M33,62 Q50,76 67,62" fill="none" stroke="#111827" stroke-width="6.5" stroke-linecap="round" />
            </g>
        </svg>
    `;
}

function renderHostCrownSvg() {
    return `
        <svg class="treffen-avatar-crown" viewBox="0 0 100 100" aria-hidden="true">
            <g transform="translate(50 15) rotate(-7) scale(0.76) translate(-50 -15)">
                <path d="M27,21 L31,6 L42,14 L50,3 L58,14 L69,6 L73,21 Z"
                      fill="#fbbf24" stroke="#1e293b" stroke-width="4.6" stroke-linejoin="round" />
                <rect x="27" y="19" width="46" height="6" rx="2.5"
                      fill="#f59e0b" stroke="#1e293b" stroke-width="4" />
                <circle cx="50" cy="14" r="2.6" fill="#fef3c7" />
                <circle cx="37" cy="15.5" r="2" fill="#ef4444" />
                <circle cx="63" cy="15.5" r="2" fill="#38bdf8" />
            </g>
        </svg>
    `;
}

function isAvatarFaceUrl(value) {
    return typeof value === "string" && /^\/party-ws\/avatar\/[A-Za-z0-9_-]{1,32}\/[A-Za-z0-9_-]{1,64}\.face\?v=[A-Za-z0-9_-]{1,32}$/.test(value.trim());
}

function renderAvatarHtml(avatarValue, colorValue, extraClass = "", isHost = false) {
    const bodyColor = sanitizeAvatarColor(colorValue);
    // Eigenes Gesicht: data:-Bild. Andere: Adresse vom Party-Server (publicAvatar in server.js)
    const faceHtml = isSafeAvatarDataUrl(avatarValue) || isAvatarFaceUrl(avatarValue)
        ? `<img class="treffen-avatar-face" src="${avatarValue.trim()}" alt="" draggable="false" />`
        : renderDefaultFaceSvg();
    const crownHtml = isHost ? renderHostCrownSvg() : "";

    return `
        <div class="treffen-avatar ${isHost ? "is-host-avatar" : ""} ${extraClass}">
            <svg class="treffen-avatar-body" viewBox="0 0 100 100" aria-hidden="true">
                <path d="M14,104 C14,72 30,62 50,62 C70,62 86,72 86,104 Z" fill="${bodyColor}" stroke="#1e293b" stroke-width="5" stroke-linejoin="round" />
                <circle cx="50" cy="41" r="27" fill="${bodyColor}" stroke="#1e293b" stroke-width="5" />
                <path d="M32,26 A21,21 0 0,1 48,18" fill="none" stroke="rgba(255,255,255,0.4)" stroke-width="3.5" stroke-linecap="round" />
            </svg>
            ${faceHtml}
            ${crownHtml}
        </div>
    `;
}

function drawFacePartsOnContext(ctx, size, browIdx, eyeIdx, mouthIdx) {
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.translate(size * 0.22, size * 0.13);
    const s = (size * 0.56) / 100;
    const ink = "#111827";
    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // 1. Augenbrauen (nicht bei Sonnenbrille)
    if (eyeIdx !== 4) {
        ctx.lineWidth = 4.6 * s;
        if (browIdx === 1) {
            ctx.beginPath();
            ctx.moveTo(24 * s, 26 * s); ctx.lineTo(42 * s, 26 * s);
            ctx.moveTo(58 * s, 26 * s); ctx.lineTo(76 * s, 26 * s);
            ctx.stroke();
        } else if (browIdx === 2) {
            ctx.beginPath();
            ctx.moveTo(24 * s, 23 * s); ctx.lineTo(43 * s, 30 * s);
            ctx.moveTo(76 * s, 23 * s); ctx.lineTo(57 * s, 30 * s);
            ctx.stroke();
        } else if (browIdx === 3) {
            ctx.beginPath();
            ctx.moveTo(24 * s, 28 * s); ctx.lineTo(42 * s, 26 * s);
            ctx.moveTo(58 * s, 23 * s); ctx.quadraticCurveTo(67 * s, 17 * s, 76 * s, 24 * s);
            ctx.stroke();
        } else if (browIdx === 4) {
            ctx.beginPath(); ctx.arc(34 * s, 30 * s, 10 * s, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
            ctx.beginPath(); ctx.arc(66 * s, 30 * s, 10 * s, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
        } else if (browIdx === 5) {
            ctx.lineWidth = 6 * s;
            ctx.beginPath(); ctx.moveTo(22 * s, 26 * s); ctx.lineTo(78 * s, 26 * s); ctx.stroke();
        }
    }

    // 2. Augen
    ctx.lineWidth = 5.2 * s;
    if (eyeIdx === 0) {
        [34, 66].forEach(x => {
            ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(x * s, 43 * s, 6.8 * s, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc((x + 2) * s, 40.5 * s, 2.3 * s, 0, Math.PI * 2); ctx.fill();
        });
    } else if (eyeIdx === 1) {
        [34, 66].forEach(x => {
            ctx.beginPath(); ctx.arc(x * s, 46 * s, 9 * s, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
        });
    } else if (eyeIdx === 2) {
        [34, 66].forEach((x, i) => {
            ctx.fillStyle = "#fff"; ctx.lineWidth = 4 * s;
            ctx.beginPath(); ctx.arc(x * s, 42 * s, 10.5 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.fillStyle = ink;
            ctx.beginPath(); ctx.arc((x + (i === 0 ? 2 : -2)) * s, 43 * s, 4.4 * s, 0, Math.PI * 2); ctx.fill();
        });
    } else if (eyeIdx === 3) {
        ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(34 * s, 43 * s, 6.8 * s, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(36 * s, 40.5 * s, 2.2 * s, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.moveTo(57 * s, 43 * s); ctx.lineTo(75 * s, 43 * s); ctx.stroke();
    } else if (eyeIdx === 4) {
        ctx.fillStyle = ink;
        ctx.fillRect(17 * s, 33 * s, 28 * s, 17 * s);
        ctx.fillRect(55 * s, 33 * s, 28 * s, 17 * s);
        ctx.lineWidth = 5 * s;
        ctx.beginPath(); ctx.moveTo(45 * s, 39 * s); ctx.lineTo(55 * s, 39 * s); ctx.stroke();
        ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.5 * s;
        ctx.beginPath();
        ctx.moveTo(22 * s, 38 * s); ctx.lineTo(30 * s, 38 * s);
        ctx.moveTo(60 * s, 38 * s); ctx.lineTo(68 * s, 38 * s);
        ctx.stroke();
        ctx.strokeStyle = ink;
    } else if (eyeIdx === 5) {
        [34, 66].forEach(x => {
            ctx.beginPath(); ctx.moveTo((x - 9) * s, 43 * s); ctx.lineTo((x + 9) * s, 43 * s); ctx.stroke();
            ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(x * s, 45 * s, 4 * s, 0, Math.PI); ctx.fill();
        });
    } else if (eyeIdx === 6) {
        [34, 66].forEach(x => {
            ctx.beginPath();
            ctx.moveTo(x * s, 34 * s); ctx.lineTo(x * s, 52 * s);
            ctx.moveTo((x - 9) * s, 43 * s); ctx.lineTo((x + 9) * s, 43 * s);
            ctx.stroke();
        });
    } else if (eyeIdx === 7) {
        [34, 66].forEach(x => {
            ctx.beginPath();
            ctx.moveTo((x - 7) * s, 36 * s); ctx.lineTo((x + 7) * s, 50 * s);
            ctx.moveTo((x + 7) * s, 36 * s); ctx.lineTo((x - 7) * s, 50 * s);
            ctx.stroke();
        });
    }

    // 3. Mund
    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    ctx.lineWidth = 5.2 * s;
    if (mouthIdx === 0) {
        ctx.beginPath(); ctx.arc(50 * s, 57 * s, 16 * s, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    } else if (mouthIdx === 1) {
        ctx.fillStyle = "#fff";
        ctx.beginPath(); ctx.arc(50 * s, 60 * s, 16 * s, 0, Math.PI); ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (mouthIdx === 2) {
        ctx.fillStyle = ink;
        ctx.beginPath(); ctx.ellipse(50 * s, 69 * s, 8 * s, 10 * s, 0, 0, Math.PI * 2); ctx.fill();
    } else if (mouthIdx === 3) {
        ctx.beginPath(); ctx.moveTo(35 * s, 68 * s); ctx.quadraticCurveTo(54 * s, 75 * s, 68 * s, 61 * s); ctx.stroke();
    } else if (mouthIdx === 4) {
        ctx.beginPath(); ctx.moveTo(36 * s, 68 * s); ctx.lineTo(64 * s, 68 * s); ctx.stroke();
    } else if (mouthIdx === 5) {
        ctx.beginPath(); ctx.arc(42 * s, 64 * s, 8 * s, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke();
        ctx.beginPath(); ctx.arc(58 * s, 64 * s, 8 * s, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke();
    } else if (mouthIdx === 6) {
        ctx.lineWidth = 7 * s;
        ctx.beginPath();
        ctx.moveTo(28 * s, 67 * s);
        ctx.quadraticCurveTo(39 * s, 58 * s, 50 * s, 65 * s);
        ctx.quadraticCurveTo(61 * s, 58 * s, 72 * s, 67 * s);
        ctx.stroke();
    } else if (mouthIdx === 7) {
        ctx.beginPath(); ctx.moveTo(34 * s, 64 * s); ctx.lineTo(66 * s, 64 * s); ctx.stroke();
        ctx.fillStyle = "#f43f5e";
        ctx.beginPath(); ctx.arc(54 * s, 65 * s, 8 * s, 0, Math.PI); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
}

function drawRandomFaceOnContext(ctx, size) {
    const b = Math.floor(Math.random() * FACE_BROW_COUNT);
    const e = Math.floor(Math.random() * FACE_EYE_COUNT);
    const m = Math.floor(Math.random() * FACE_MOUTH_COUNT);
    drawFacePartsOnContext(ctx, size, b, e, m);
    return { b, e, m };
}

function createAvatarEditor(containerEl, opts = {}) {
    if (!containerEl) return null;

    const INTERNAL_SIZE = 200;
    const MAX_UNDO = 20;

    let bodyColor = sanitizeAvatarColor(opts.initialColor);
    let penColor = AVATAR_PEN_COLORS[0].color;
    let brushSize = AVATAR_BRUSH_SIZES[1].size;
    let browIdx = 1;
    let eyeIdx = 0;
    let mouthIdx = 1;
    let isEraser = false;
    let isDrawing = false;
    let lastPt = null;
    const undoStack = [];

    containerEl.innerHTML = `
        <div class="avatar-editor">
            <div class="avatar-editor-stage-wrap">
                <div class="ae-stage-row">
                    <div class="ae-arrow-col">
                        <button type="button" class="ae-arrow-btn" data-part="brow" data-dir="-1" title="Brauen">${AE_ICONS.chevL}</button>
                        <button type="button" class="ae-arrow-btn" data-part="eye" data-dir="-1" title="Augen">${AE_ICONS.chevL}</button>
                        <button type="button" class="ae-arrow-btn" data-part="mouth" data-dir="-1" title="Mund">${AE_ICONS.chevL}</button>
                    </div>

                    <div class="ae-stage-frame">
                        <button type="button" class="ae-random-fab" title="Zufälliger Avatar">${AE_ICONS.shuffle}</button>
                        <div class="ae-crown-preview" style="display:none;">${renderHostCrownSvg()}</div>
                        <div class="avatar-editor-stage">
                            <svg class="treffen-avatar-body" viewBox="0 0 100 100" aria-hidden="true">
                                <path class="ae-body-path" d="M14,104 C14,72 30,62 50,62 C70,62 86,72 86,104 Z" fill="${bodyColor}" stroke="#1e293b" stroke-width="5" stroke-linejoin="round" />
                                <circle class="ae-head-circle" cx="50" cy="41" r="27" fill="${bodyColor}" stroke="#1e293b" stroke-width="5" />
                                <path d="M32,26 A21,21 0 0,1 48,18" fill="none" stroke="rgba(255,255,255,0.4)" stroke-width="3.5" stroke-linecap="round" />
                            </svg>
                            <canvas class="avatar-draw-canvas" width="${INTERNAL_SIZE}" height="${INTERNAL_SIZE}"></canvas>
                        </div>
                    </div>

                    <div class="ae-arrow-col">
                        <button type="button" class="ae-arrow-btn" data-part="brow" data-dir="1" title="Brauen">${AE_ICONS.chevR}</button>
                        <button type="button" class="ae-arrow-btn" data-part="eye" data-dir="1" title="Augen">${AE_ICONS.chevR}</button>
                        <button type="button" class="ae-arrow-btn" data-part="mouth" data-dir="1" title="Mund">${AE_ICONS.chevR}</button>
                    </div>
                </div>
                <div class="ae-name-preview" style="display:none;"></div>
                <span class="avatar-editor-hint">Pfeile klicken oder direkt aufs Gesicht malen</span>
            </div>

            <div class="avatar-editor-controls">
                <div class="ae-section">
                    <span class="ae-label">Körperfarbe</span>
                    <div class="ae-color-grid"></div>
                </div>

                <div class="ae-section">
                    <span class="ae-label">Stift &amp; Größe</span>
                    <div class="ae-pen-row">
                        <div class="ae-pen-colors"></div>
                        <div class="ae-brush-sizes"></div>
                    </div>
                </div>

                <div class="ae-actions">
                    <button type="button" class="ae-tool-btn ae-eraser-btn" title="Radierer">${AE_ICONS.eraser}<span>Radieren</span></button>
                    <button type="button" class="ae-tool-btn ae-undo-btn" title="Rückgängig">${AE_ICONS.undo}<span>Zurück</span></button>
                    <button type="button" class="ae-tool-btn ae-clear-btn" title="Gesicht leeren">${AE_ICONS.trash}<span>Leeren</span></button>
                </div>
            </div>
        </div>
    `;

    const canvas = containerEl.querySelector(".avatar-draw-canvas");
    const ctx = canvas.getContext("2d");
    const bodyPath = containerEl.querySelector(".ae-body-path");
    const headCircle = containerEl.querySelector(".ae-head-circle");
    const crownPreview = containerEl.querySelector(".ae-crown-preview");
    const namePreview = containerEl.querySelector(".ae-name-preview");
    const colorGrid = containerEl.querySelector(".ae-color-grid");
    const penColorsEl = containerEl.querySelector(".ae-pen-colors");
    const brushSizesEl = containerEl.querySelector(".ae-brush-sizes");
    const eraserBtn = containerEl.querySelector(".ae-eraser-btn");
    const undoBtn = containerEl.querySelector(".ae-undo-btn");
    const clearBtn = containerEl.querySelector(".ae-clear-btn");
    const randomFab = containerEl.querySelector(".ae-random-fab");

    function pushUndo() {
        try {
            undoStack.push(ctx.getImageData(0, 0, INTERNAL_SIZE, INTERNAL_SIZE));
            if (undoStack.length > MAX_UNDO) undoStack.shift();
        } catch (e) {}
    }

    function notifyChange() {
        if (typeof opts.onChange === "function") {
            opts.onChange({ color: bodyColor, avatar: exportFaceDataUrl() });
        }
    }

    function updateBodyColor(newColor) {
        bodyColor = sanitizeAvatarColor(newColor);
        if (bodyPath) bodyPath.setAttribute("fill", bodyColor);
        if (headCircle) headCircle.setAttribute("fill", bodyColor);
        colorGrid.querySelectorAll(".ae-color-swatch").forEach(btn => {
            btn.classList.toggle("selected", btn.dataset.color === bodyColor);
        });
        notifyChange();
    }

    // Kompakte Pfeile für Brauen / Augen / Mund
    containerEl.querySelectorAll(".ae-arrow-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            pushUndo();
            const dir = Number(btn.dataset.dir);
            const part = btn.dataset.part;
            if (part === "brow") browIdx = (browIdx + dir + FACE_BROW_COUNT) % FACE_BROW_COUNT;
            if (part === "eye") eyeIdx = (eyeIdx + dir + FACE_EYE_COUNT) % FACE_EYE_COUNT;
            if (part === "mouth") mouthIdx = (mouthIdx + dir + FACE_MOUTH_COUNT) % FACE_MOUTH_COUNT;
            drawFacePartsOnContext(ctx, INTERNAL_SIZE, browIdx, eyeIdx, mouthIdx);
            notifyChange();
        });
    });

    // Mix / Zufall oben rechts an der Avatar-Ecke
    randomFab.addEventListener("click", () => {
        pushUndo();
        const picked = drawRandomFaceOnContext(ctx, INTERNAL_SIZE);
        browIdx = picked.b;
        eyeIdx = picked.e;
        mouthIdx = picked.m;
        const randomBody = AVATAR_BODY_COLORS[Math.floor(Math.random() * AVATAR_BODY_COLORS.length)];
        updateBodyColor(randomBody);
    });

    // Körperfarben
    AVATAR_BODY_COLORS.forEach(c => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `ae-color-swatch ${c === bodyColor ? "selected" : ""}`;
        btn.dataset.color = c;
        btn.style.background = c;
        btn.title = c;
        btn.addEventListener("click", () => updateBodyColor(c));
        colorGrid.appendChild(btn);
    });

    // Stiftfarben
    AVATAR_PEN_COLORS.forEach(p => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `ae-pen-swatch ${p.color === penColor && !isEraser ? "selected" : ""}`;
        btn.dataset.color = p.color;
        btn.style.background = p.color;
        btn.title = p.label;
        btn.addEventListener("click", () => {
            isEraser = false;
            penColor = p.color;
            eraserBtn.classList.remove("active");
            penColorsEl.querySelectorAll(".ae-pen-swatch").forEach(el => {
                el.classList.toggle("selected", el.dataset.color === penColor);
            });
        });
        penColorsEl.appendChild(btn);
    });

    // Pinselgrößen
    AVATAR_BRUSH_SIZES.forEach(b => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `ae-brush-btn ${b.size === brushSize ? "selected" : ""}`;
        btn.dataset.size = String(b.size);
        btn.title = b.label;
        btn.innerHTML = `<span style="width:${b.dot}px;height:${b.dot}px;"></span>`;
        btn.addEventListener("click", () => {
            brushSize = b.size;
            brushSizesEl.querySelectorAll(".ae-brush-btn").forEach(el => {
                el.classList.toggle("selected", Number(el.dataset.size) === brushSize);
            });
        });
        brushSizesEl.appendChild(btn);
    });

    eraserBtn.addEventListener("click", () => {
        isEraser = !isEraser;
        eraserBtn.classList.toggle("active", isEraser);
        penColorsEl.querySelectorAll(".ae-pen-swatch").forEach(el => {
            el.classList.toggle("selected", !isEraser && el.dataset.color === penColor);
        });
    });

    undoBtn.addEventListener("click", () => {
        if (undoStack.length === 0) return;
        const prev = undoStack.pop();
        ctx.putImageData(prev, 0, 0);
        notifyChange();
    });

    clearBtn.addEventListener("click", () => {
        pushUndo();
        ctx.clearRect(0, 0, INTERNAL_SIZE, INTERNAL_SIZE);
        notifyChange();
    });

    // Freihand-Zeichnen direkt auf dem Charakter
    function getCanvasPoint(e) {
        const rect = canvas.getBoundingClientRect();
        return {
            x: ((e.clientX - rect.left) / rect.width) * INTERNAL_SIZE,
            y: ((e.clientY - rect.top) / rect.height) * INTERNAL_SIZE
        };
    }

    function strokeSegment(from, to) {
        ctx.save();
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.lineWidth = brushSize;
        if (isEraser) {
            ctx.globalCompositeOperation = "destination-out";
            ctx.strokeStyle = "rgba(0,0,0,1)";
        } else {
            ctx.globalCompositeOperation = "source-over";
            ctx.strokeStyle = penColor;
        }
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.stroke();
        ctx.restore();
    }

    canvas.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        canvas.setPointerCapture(e.pointerId);
        pushUndo();
        isDrawing = true;
        lastPt = getCanvasPoint(e);
        strokeSegment(lastPt, { x: lastPt.x + 0.01, y: lastPt.y + 0.01 });
    });

    canvas.addEventListener("pointermove", (e) => {
        if (!isDrawing) return;
        e.preventDefault();
        const pt = getCanvasPoint(e);
        strokeSegment(lastPt, pt);
        lastPt = pt;
    });

    function finishStroke() {
        if (!isDrawing) return;
        isDrawing = false;
        lastPt = null;
        notifyChange();
    }

    canvas.addEventListener("pointerup", finishStroke);
    canvas.addEventListener("pointercancel", finishStroke);

    // Initiales Gesicht
    if (isSafeAvatarDataUrl(opts.initialFace)) {
        const img = new Image();
        img.onload = () => {
            ctx.clearRect(0, 0, INTERNAL_SIZE, INTERNAL_SIZE);
            ctx.drawImage(img, 0, 0, INTERNAL_SIZE, INTERNAL_SIZE);
        };
        img.src = opts.initialFace.trim();
    } else {
        const picked = drawRandomFaceOnContext(ctx, INTERNAL_SIZE);
        browIdx = picked.b;
        eyeIdx = picked.e;
        mouthIdx = picked.m;
    }

    function exportFaceDataUrl() {
        let url = canvas.toDataURL("image/png");
        if (url.length > 32000) url = canvas.toDataURL("image/webp", 0.9);
        if (url.length > 32000) {
            const out = document.createElement("canvas");
            out.width = 140;
            out.height = 140;
            out.getContext("2d").drawImage(canvas, 0, 0, 140, 140);
            url = out.toDataURL("image/webp", 0.85);
        }
        return isSafeAvatarDataUrl(url) ? url : "";
    }

    return {
        getColor: () => bodyColor,
        getFaceDataUrl: exportFaceDataUrl,
        setHostCrown: (show) => {
            if (crownPreview) crownPreview.style.display = show ? "block" : "none";
        },
        setPreviewName: (name) => {
            if (!namePreview) return;
            const clean = (name || "").trim();
            namePreview.textContent = clean;
            namePreview.style.display = clean ? "inline-flex" : "none";
        }
    };
}
