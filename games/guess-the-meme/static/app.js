(() => {
    const params = new URLSearchParams(window.location.search);
    const ROOM = (params.get("room") || "DEMO").trim().toUpperCase();
    const NAME = (params.get("name") || "Gast").trim();
    // Signiertes Hub-Ticket aus dem Fragment: nur daraus kommt das Host-Recht
    const TICKET = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("ticket") || "";
    const KEY = browserKey();

    let myId = "";
    let state = null;
    let ws = null;
    let inspectPlayerId = null;
    let soundEnabled = true;
    let lastPhase = null;
    let lastCardId = null;
    let stealTimerInterval = null;
    let toastTimer = null;

    /** Geheimnis dieses Tabs: damit erkennt der Server uns nach dem Neuladen wieder. Mitspieler bekommen es nie zu sehen. */
    function browserKey() {
        const slot = `treffen_meme_key_${ROOM}`;
        try {
            const old = sessionStorage.getItem(slot);
            if (old) return old;
        } catch { /* Speicher gesperrt: dann eben nur bis zum Neuladen */ }
        const key = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
        try { sessionStorage.setItem(slot, key); } catch { /* s. o. */ }
        return key;
    }

    // ---------- Minimal WebAudio SFX ----------
    let audioCtx = null;
    function getAudio() {
        if (!soundEnabled) return null;
        if (!audioCtx) {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (Ctx) audioCtx = new Ctx();
        }
        if (audioCtx && audioCtx.state === "suspended") {
            audioCtx.resume().catch(() => {});
        }
        return audioCtx;
    }

    function playTone(freq, dur = 0.12, type = "triangle", vol = 0.14, delay = 0) {
        const ctx = getAudio();
        if (!ctx) return;
        const now = ctx.currentTime + delay;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(vol, now + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + dur + 0.02);
    }

    const sfx = {
        click: () => playTone(520, 0.06, "sine", 0.1),
        correct: () => {
            playTone(523.25, 0.12, "triangle", 0.14, 0);
            playTone(659.25, 0.12, "triangle", 0.14, 0.09);
            playTone(783.99, 0.22, "triangle", 0.16, 0.18);
        },
        steal: () => {
            playTone(587.33, 0.1, "sawtooth", 0.09, 0);
            playTone(880, 0.2, "triangle", 0.14, 0.1);
        },
        wrong: () => {
            playTone(260, 0.16, "sawtooth", 0.1, 0);
            playTone(195, 0.26, "sawtooth", 0.1, 0.14);
        },
        win: () => {
            [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => playTone(f, 0.22, "triangle", 0.16, i * 0.1));
        },
    };

    // ---------- DOM Refs ----------
    const $ = (id) => document.getElementById(id);
    const roomInfo = $("roomInfo");
    const soundToggle = $("soundToggle");
    const lobbyBackBtn = $("lobbyBackBtn");
    const toastEl = $("toast");
    const reactionsLayer = $("reactionsLayer");

    const lobbyView = $("lobbyView");
    const gameView = $("gameView");
    const finishedView = $("finishedView");

    const lobbyPlayerCount = $("lobbyPlayerCount");
    const lobbyRoomBadge = $("lobbyRoomBadge");
    const lobbyPlayers = $("lobbyPlayers");
    const hostHint = $("hostHint");
    const startGameBtn = $("startGameBtn");
    const waitingHostMsg = $("waitingHostMsg");

    const playerStrip = $("playerStrip");
    const turnBanner = $("turnBanner");
    const stealTimerWrap = $("stealTimerWrap");
    const stealTimerBar = $("stealTimerBar");
    const memeCardWrap = $("memeCardWrap");
    const stageActions = $("stageActions");
    const timelineTitle = $("timelineTitle");
    const timelineTrack = $("timelineTrack");
    const resetInspectBtn = $("resetInspectBtn");

    const winnerTitle = $("winnerTitle");
    const winnerSub = $("winnerSub");
    const finalRanking = $("finalRanking");
    const winnerTimeline = $("winnerTimeline");
    const playAgainBtn = $("playAgainBtn");
    const backLobbyEndBtn = $("backLobbyEndBtn");

    function showToast(msg) {
        toastEl.textContent = msg;
        toastEl.classList.remove("hidden");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 3000);
    }

    function esc(str) {
        return String(str ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function send(payload) {
        if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(payload));
        }
    }

    // ---------- WebSocket Connection ----------
    function connect() {
        const proto = location.protocol === "https:" ? "wss:" : "ws:";
        const basePath = location.pathname.replace(/\/[^/]*$/, "");
        const url = `${proto}//${location.host}${basePath}/ws?room=${encodeURIComponent(ROOM)}`;
        roomInfo.textContent = `Raum ${ROOM} · verbinde…`;

        ws = new WebSocket(url);
        ws.onopen = () => {
            send({ action: "join", name: NAME, key: KEY, ticket: TICKET });
            roomInfo.textContent = `Raum ${ROOM}`;
        };
        ws.onmessage = (ev) => {
            let msg;
            try { msg = JSON.parse(ev.data); } catch { return; }
            if (msg.type === "welcome") {
                myId = msg.playerId;
                onState(msg.state);
            } else if (msg.type === "state") {
                onState(msg.state);
            } else if (msg.type === "notice") {
                showToast(msg.message);
            } else if (msg.type === "error") {
                showToast(msg.message || "Aktion nicht möglich");
            } else if (msg.type === "reaction") {
                spawnReaction(msg.emoji, msg.playerName);
            }
        };
        ws.onclose = () => {
            roomInfo.textContent = `Raum ${ROOM} · Neuverbindung…`;
            setTimeout(connect, 1800);
        };
    }

    function spawnReaction(emoji, playerName) {
        const el = document.createElement("div");
        el.className = "floating-react";
        el.style.left = `${14 + Math.random() * 72}%`;
        el.innerHTML = `<span class="fr-emoji">${esc(emoji)}</span><span class="fr-name">${esc(playerName)}</span>`;
        reactionsLayer.appendChild(el);
        setTimeout(() => el.remove(), 2200);
    }

    // ---------- State Handling ----------
    function onState(next) {
        const prevPhase = lastPhase;
        const prevCard = lastCardId;
        state = next;
        lastPhase = state.phase;
        lastCardId = state.currentCard?.id || null;

        // Sound cues on transitions
        if (prevPhase && prevPhase !== state.phase) {
            if (state.phase === "reveal" && state.lastResult) {
                if (state.lastResult.stolen) sfx.steal();
                else if (state.lastResult.correct) sfx.correct();
                else sfx.wrong();
            } else if (state.phase === "finished") {
                sfx.win();
            } else if (state.phase === "steal") {
                sfx.steal();
            }
        } else if (prevCard && lastCardId && prevCard !== lastCardId) {
            sfx.click();
        }

        // Reset inspect on new turn
        if (prevPhase !== state.phase && state.phase === "placing") {
            inspectPlayerId = null;
        }

        render();
    }

    function me() {
        return state?.players.find((p) => p.id === myId) || null;
    }

    function isHost() {
        return state && state.hostId === myId;
    }

    function render() {
        if (!state) return;
        const host = isHost();
        lobbyBackBtn.classList.toggle("hidden", !host || state.phase === "lobby");

        lobbyView.classList.toggle("hidden", state.phase !== "lobby");
        gameView.classList.toggle("hidden", !["placing", "steal", "reveal"].includes(state.phase));
        finishedView.classList.toggle("hidden", state.phase !== "finished");

        if (state.phase === "lobby") renderLobby();
        else if (state.phase === "finished") renderFinished();
        else renderGame();
    }

    // ---------- LOBBY RENDER ----------
    function renderLobby() {
        const host = isHost();
        lobbyRoomBadge.textContent = `Raum ${state.roomCode}`;
        lobbyPlayerCount.textContent = String(state.players.filter((p) => p.connected).length);
        hostHint.textContent = host ? "Du bist Host 👑" : state.hostId ? "Host stellt Regeln ein" : "Warte auf den Host…";

        lobbyPlayers.innerHTML = state.players.map((p) => `
            <div class="lobby-player ${p.connected ? "" : "offline"}">
                <span class="avatar-dot" style="background:${esc(p.color)}"></span>
                <span>${esc(p.name)}${p.id === state.hostId ? " 👑" : ""}${p.id === myId ? " (Du)" : ""}</span>
            </div>
        `).join("");

        syncSegGroup("settingTarget", String(state.settings.targetCards), host, (v) => {
            send({ action: "update_settings", settings: { targetCards: Number(v) } });
        });
        syncSegGroup("settingEra", String(state.settings.era), host, (v) => {
            send({ action: "update_settings", settings: { era: v } });
        });
        syncSegGroup("settingSteal", String(state.settings.allowSteal), host, (v) => {
            send({ action: "update_settings", settings: { allowSteal: v === "true" } });
        });

        startGameBtn.classList.toggle("hidden", !host);
        waitingHostMsg.classList.toggle("hidden", host);
    }

    function syncSegGroup(id, activeVal, editable, onChange) {
        const group = $(id);
        group.querySelectorAll("button").forEach((btn) => {
            btn.classList.toggle("active", btn.dataset.val === activeVal);
            btn.disabled = !editable;
            btn.onclick = editable ? () => { sfx.click(); onChange(btn.dataset.val); } : null;
        });
    }

    // ---------- GAME RENDER ----------
    function renderGame() {
        const active = state.players.find((p) => p.id === state.activePlayerId);
        const myTurn = state.activePlayerId === myId;
        const myPlayer = me();
        const target = state.settings.targetCards;

        roomInfo.textContent = `Raum ${state.roomCode} · Runde ${state.roundNumber} · Ziel: ${target} Karten`;

        // 1. Player Strip
        playerStrip.innerHTML = state.players.map((p) => {
            const isAct = p.id === state.activePlayerId;
            const isInsp = inspectPlayerId === p.id;
            return `
                <div class="player-chip ${isAct ? "active-turn" : ""} ${isInsp ? "inspected" : ""} ${p.connected ? "" : "offline"}" data-pid="${esc(p.id)}">
                    <span class="avatar-dot" style="background:${esc(p.color)}"></span>
                    <span class="pc-name">${esc(p.name)}${p.id === myId ? " (Du)" : ""}</span>
                    <span class="pc-stats">
                        <span class="pc-cards">${p.cardCount}/${target}</span>
                        ${state.settings.allowSteal ? `<span class="pc-tokens">🪙${p.tokens}</span>` : ""}
                    </span>
                </div>
            `;
        }).join("");

        playerStrip.querySelectorAll(".player-chip").forEach((el) => {
            el.onclick = () => {
                const pid = el.dataset.pid;
                inspectPlayerId = pid === state.activePlayerId ? null : pid;
                sfx.click();
                renderGame();
            };
        });

        // 2. Turn Banner & Steal Timer
        clearInterval(stealTimerInterval);
        stealTimerWrap.classList.add("hidden");
        turnBanner.className = "turn-banner";

        if (state.phase === "placing") {
            if (myTurn) {
                turnBanner.classList.add("my-turn");
                turnBanner.textContent = "🎯 Du bist dran! Tippe unten auf die richtige Lücke in deiner Timeline.";
            } else if (active && !active.connected) {
                turnBanner.textContent = `💤 ${active.name} ist gerade weg – gleich geht es ohne weiter…`;
            } else {
                turnBanner.textContent = `⏳ ${active?.name || "Spieler"} ordnet das Meme ein…`;
            }
        } else if (state.phase === "steal") {
            turnBanner.classList.add("steal-phase");
            const canISteal = !myTurn && myPlayer && myPlayer.tokens > 0 && !state.steals.some((s) => s.playerId === myId);
            if (myTurn) {
                turnBanner.textContent = "⚡ Dazwischenfunken-Phase! Mitspieler können deine Einordnung anzweifeln…";
            } else if (canISteal) {
                turnBanner.textContent = `⚡ Glaubst du, ${active?.name} liegt falsch? Tippe auf eine andere Lücke (1 🪙) oder klicke Passt!`;
            } else {
                turnBanner.textContent = "⚡ Warte auf die anderen Spieler…";
            }
            startStealProgress(state.stealRemainingMs);
        } else if (state.phase === "reveal" && state.lastResult) {
            const r = state.lastResult;
            if (r.correct) {
                turnBanner.classList.add("reveal-win");
                turnBanner.textContent = `🎉 Richtig! ${r.activePlayerName} behält das Meme (${r.card.year})${r.bonusToken ? " + 1 Bonus-Token 🪙!" : "!"}`;
            } else if (r.stolen) {
                turnBanner.classList.add("reveal-steal");
                turnBanner.textContent = `⚡ GEKLAUT! ${r.winnerName} lag richtig (${r.card.year}) und schnappt sich die Karte!`;
            } else {
                turnBanner.classList.add("reveal-fail");
                turnBanner.textContent = `❌ Knapp daneben! Das Meme war aus ${r.card.year}.`;
            }
        }

        // 3. Active Meme Card
        const card = state.phase === "reveal" && state.lastResult ? state.lastResult.card : state.currentCard;
        renderMemeCard(card, state.phase === "reveal");

        // 4. Stage Actions
        stageActions.innerHTML = "";
        if (state.phase === "placing" && myTurn && state.settings.allowSteal && myPlayer && myPlayer.tokens > 0) {
            const skipBtn = document.createElement("button");
            skipBtn.className = "secondary-btn";
            skipBtn.textContent = `⏭️ Meme überspringen (1 🪙)`;
            skipBtn.onclick = () => { sfx.click(); send({ action: "skip_card" }); };
            stageActions.appendChild(skipBtn);
        } else if (state.phase === "steal" && !myTurn && !state.stealPassed.includes(myId)) {
            const passBtn = document.createElement("button");
            passBtn.className = "secondary-btn";
            passBtn.textContent = "✅ Passt (nicht dazwischenfunken)";
            passBtn.onclick = () => { sfx.click(); send({ action: "pass_steal" }); };
            stageActions.appendChild(passBtn);
        } else if (state.phase === "reveal" && (myTurn || isHost())) {
            const nextBtn = document.createElement("button");
            nextBtn.className = "primary-btn";
            nextBtn.textContent = "➡️ Nächster Zug";
            nextBtn.onclick = () => { sfx.click(); send({ action: "next_turn" }); };
            stageActions.appendChild(nextBtn);
        }

        // 5. Timeline
        renderTimeline();
    }

    function startStealProgress(remainingMs) {
        const total = 10000;
        const end = Date.now() + remainingMs;
        stealTimerWrap.classList.remove("hidden");
        const tick = () => {
            const left = Math.max(0, end - Date.now());
            stealTimerBar.style.width = `${Math.min(100, (left / total) * 100)}%`;
            if (left <= 0) clearInterval(stealTimerInterval);
        };
        tick();
        stealTimerInterval = setInterval(tick, 100);
    }

    function renderMemeCard(card, revealed) {
        if (!card) {
            memeCardWrap.innerHTML = "";
            return;
        }
        const accent = card.accent || "#f5b942";
        const mediaHtml = card.image
            ? `<img src="${esc(card.image)}" alt="${esc(card.title)}" referrerpolicy="no-referrer" onerror="this.insertAdjacentHTML('afterend','<div class=\\'meme-poster-emoji\\'>${esc(card.emoji || "🃏")}</div>');this.remove()">`
            : `<div class="meme-poster-emoji">${esc(card.emoji || "🃏")}</div>`;

        memeCardWrap.innerHTML = `
            <article class="meme-card" style="--card-accent:${esc(accent)}">
                <div class="meme-media">
                    ${mediaHtml}
                    <span class="meme-cat-badge">${esc(card.category || "Meme")}</span>
                    <span class="meme-year-badge ${revealed ? "revealed" : ""}">${revealed ? esc(card.year) : "????"}</span>
                </div>
                <div class="meme-body">
                    <h2 class="meme-title">${esc(card.title)}</h2>
                    <p class="meme-hint">${esc(card.hint)}</p>
                    ${revealed && card.fact ? `<div class="meme-fact">💡 ${esc(card.fact)}</div>` : ""}
                </div>
            </article>
        `;
    }

    function slotLabel(timeline, slot) {
        if (!timeline.length) return "Hier ablegen";
        if (slot === 0) return `Vor ${timeline[0].year}`;
        if (slot === timeline.length) return `Nach ${timeline[timeline.length - 1].year}`;
        const a = timeline[slot - 1].year;
        const b = timeline[slot].year;
        return a === b ? `${a}` : `${a} – ${b}`;
    }

    function renderTimeline() {
        const active = state.players.find((p) => p.id === state.activePlayerId);
        const shown = (inspectPlayerId && state.players.find((p) => p.id === inspectPlayerId)) || active;
        if (!shown) return;

        const inspectingOther = inspectPlayerId && inspectPlayerId !== state.activePlayerId;
        resetInspectBtn.classList.toggle("hidden", !inspectingOther);

        timelineTitle.textContent = shown.id === myId
            ? `Deine Timeline (${shown.cardCount}/${state.settings.targetCards})`
            : `Timeline von ${shown.name} (${shown.cardCount}/${state.settings.targetCards})`;

        const myTurn = state.activePlayerId === myId;
        const myPlayer = me();
        const showPlaceSlots = !inspectingOther && state.phase === "placing" && myTurn;
        const canISteal = !inspectingOther && state.phase === "steal" && !myTurn && myPlayer && myPlayer.tokens > 0 && !state.steals.some((s) => s.playerId === myId);
        const showStealMarkers = !inspectingOther && state.phase === "steal";
        const newlyAddedId = (state.phase === "reveal" && state.lastResult && state.lastResult.winnerId === shown.id)
            ? state.lastResult.card.id
            : null;

        const tl = shown.timeline;
        const parts = [];

        for (let i = 0; i <= tl.length; i++) {
            // Slot vor Karte i
            if (showPlaceSlots) {
                parts.push(`
                    <button class="tl-slot" data-place-slot="${i}">
                        <span class="tl-slot-plus">+</span>
                        <span class="tl-slot-label">${esc(slotLabel(tl, i))}</span>
                    </button>
                `);
            } else if (showStealMarkers) {
                const stealHere = state.steals.find((s) => s.slot === i);
                if (state.placedSlot === i) {
                    parts.push(`
                        <div class="tl-marker">
                            <span>📍</span>
                            <span>${esc(active.name)}</span>
                            <span class="tl-slot-label">${esc(slotLabel(tl, i))}</span>
                        </div>
                    `);
                } else if (stealHere) {
                    parts.push(`
                        <div class="tl-marker steal-marker" style="border-color:${esc(stealHere.color)}">
                            <span>⚡</span>
                            <span>${esc(stealHere.playerName)}</span>
                        </div>
                    `);
                } else if (canISteal) {
                    parts.push(`
                        <button class="tl-slot steal-slot" data-steal-slot="${i}">
                            <span class="tl-slot-plus">⚡</span>
                            <span class="tl-slot-label">Klauen<br>${esc(slotLabel(tl, i))}</span>
                        </button>
                    `);
                }
            }

            // Karte i
            if (i < tl.length) {
                const c = tl[i];
                const isNew = c.id === newlyAddedId;
                const thumb = c.image
                    ? `<img src="${esc(c.image)}" alt="${esc(c.title)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.insertAdjacentHTML('afterend','<span class=\\'tl-emoji\\'>${esc(c.emoji || "🃏")}</span>');this.remove()">`
                    : `<span class="tl-emoji">${esc(c.emoji || "🃏")}</span>`;
                parts.push(`
                    <div class="tl-card ${isNew ? "newly-added" : ""}" style="--card-accent:${esc(c.accent || "#6366f1")}">
                        <div class="tl-year">${esc(c.year)}</div>
                        <div class="tl-thumb">${thumb}</div>
                        <div class="tl-name">${esc(c.title)}</div>
                    </div>
                `);
            }
        }

        timelineTrack.innerHTML = parts.join("");

        timelineTrack.querySelectorAll("[data-place-slot]").forEach((btn) => {
            btn.onclick = () => {
                sfx.click();
                send({ action: "place_card", slot: Number(btn.dataset.placeSlot) });
            };
        });
        timelineTrack.querySelectorAll("[data-steal-slot]").forEach((btn) => {
            btn.onclick = () => {
                sfx.steal();
                send({ action: "steal_card", slot: Number(btn.dataset.stealSlot) });
            };
        });
    }

    // ---------- FINISHED RENDER ----------
    function renderFinished() {
        const winner = state.players.find((p) => p.id === state.winnerId) || state.players[0];
        const sorted = [...state.players].sort((a, b) => b.cardCount - a.cardCount);

        winnerTitle.textContent = `${winner?.name || "Spieler"} gewinnt!`;
        winnerSub.textContent = `Hat als Erstes ${winner?.cardCount || 0} Memes richtig eingeordnet.`;

        finalRanking.innerHTML = sorted.map((p, idx) => `
            <div class="rank-row ${idx === 0 ? "first" : ""}">
                <span>${idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `${idx + 1}.`} ${esc(p.name)}</span>
                <span>${p.cardCount} Karten</span>
            </div>
        `).join("");

        winnerTimeline.innerHTML = (winner?.timeline || []).map((c) => {
            const thumb = c.image
                ? `<img src="${esc(c.image)}" alt="${esc(c.title)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.insertAdjacentHTML('afterend','<span class=\\'tl-emoji\\'>${esc(c.emoji || "🃏")}</span>');this.remove()">`
                : `<span class="tl-emoji">${esc(c.emoji || "🃏")}</span>`;
            return `
                <div class="tl-card" style="--card-accent:${esc(c.accent || "#6366f1")}">
                    <div class="tl-year">${esc(c.year)}</div>
                    <div class="tl-thumb">${thumb}</div>
                    <div class="tl-name">${esc(c.title)}</div>
                </div>
            `;
        }).join("");

        const host = isHost();
        playAgainBtn.classList.toggle("hidden", !host);
        backLobbyEndBtn.classList.toggle("hidden", !host);
    }

    // ---------- UI Events ----------
    soundToggle.onclick = () => {
        soundEnabled = !soundEnabled;
        soundToggle.textContent = soundEnabled ? "🔊" : "🔇";
        if (soundEnabled) sfx.click();
    };

    lobbyBackBtn.onclick = () => {
        sfx.click();
        send({ action: "back_to_lobby" });
    };

    startGameBtn.onclick = () => {
        sfx.click();
        send({ action: "start_game" });
    };

    playAgainBtn.onclick = () => {
        sfx.click();
        send({ action: "play_again" });
    };

    backLobbyEndBtn.onclick = () => {
        sfx.click();
        send({ action: "back_to_lobby" });
    };

    resetInspectBtn.onclick = () => {
        inspectPlayerId = null;
        sfx.click();
        renderGame();
    };

    $("reactBar").querySelectorAll("button").forEach((btn) => {
        btn.onclick = () => {
            sfx.click();
            send({ action: "react", emoji: btn.dataset.emoji });
        };
    });

    connect();
})();
