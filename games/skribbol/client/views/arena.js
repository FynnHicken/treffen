import { icon } from "../icons.js";
import { $, escapeHtml, renderAvatar } from "../ui.js";

function renderPalette(canvas, colors) {
  const pal = $("colorPalette");
  pal.innerHTML = colors
    .map(
      (c) =>
        `<button class="swatch ${c === canvas.color ? "active" : ""}" data-color="${c}" style="background:${c}" title="${c}"></button>`
    )
    .join("");
  pal.querySelectorAll(".swatch").forEach((btn) => {
    btn.onclick = () => {
      canvas.setColor(btn.dataset.color);
      pal.querySelectorAll(".swatch").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      document.querySelectorAll(".tool-btn[data-tool]").forEach((t) => {
        t.classList.toggle("active", t.dataset.tool === "pen");
      });
    };
  });
}

export function chatEntryHtml(entry) {
  const cls = entry.kind || "chat";
  const author = entry.author ? `<span class="chat-author">${escapeHtml(entry.author.name)}:</span>` : "";
  return `<div class="chat-msg ${cls}">${author}${escapeHtml(entry.text)}</div>`;
}

export function appendChatEntry(entry) {
  if (!entry) return;
  const box = $("chatMessages");
  box.insertAdjacentHTML("beforeend", chatEntryHtml(entry));
  box.scrollTop = box.scrollHeight;
}

function renderChatList(entries) {
  const box = $("chatMessages");
  box.innerHTML = (entries || []).map(chatEntryHtml).join("");
  box.scrollTop = box.scrollHeight;
}

/**
 * Rendert sowohl die 3-Spalten-Live-Arena (Klassisch, Duo & Team, Imposter)
 * als auch den Party-Zeichenbereich (Draw-Battle, Stille Post, Blur-Kopie, Klappbild, Daumenkino).
 */
export function renderArena(s, isLivePhase, { state, canvas, send }) {
  const v = s.view;
  $("arenaView").classList.remove("hidden");

  const grid = $("arenaGrid");
  grid.classList.toggle("is-live", isLivePhase);
  grid.classList.toggle("has-ref", !isLivePhase && !!v.referenceImage);

  $("partyDrawHeader").classList.toggle("hidden", isLivePhase);
  $("livePlayerSidebar").classList.toggle("hidden", !isLivePhase);
  $("chatSidebar").classList.toggle("hidden", !isLivePhase);
  $("liveReactionRow").classList.toggle("hidden", !isLivePhase);

  $("chooseOverlay").classList.toggle("hidden", s.phase !== "choose_word");
  $("turnEndOverlay").classList.toggle("hidden", s.phase !== "turn_end");

  // Guides: Onion-Skin (Daumenkino) & Seam-Strip (Klappbild)
  const onionEl = $("onionSkinOverlay");
  const seamEl = $("seamStripOverlay");
  if (!isLivePhase && v.onionSkinImage) {
    onionEl.src = v.onionSkinImage;
    onionEl.classList.remove("hidden");
  } else {
    onionEl.classList.add("hidden");
  }
  if (!isLivePhase && v.seamImage) {
    seamEl.style.backgroundImage = `url("${v.seamImage}")`;
    seamEl.classList.remove("hidden");
  } else {
    seamEl.classList.add("hidden");
  }

  if (isLivePhase) {
    const drawers = new Set(v.drawerIds || []);
    const guessed = new Set(v.guessedIds || []);
    const sorted = [...s.players].sort((a, b) => b.score - a.score);
    $("livePlayerList").innerHTML = sorted
      .map((p, idx) => {
        const isD = drawers.has(p.id);
        const isG = guessed.has(p.id);
        const teamBadge = p.team
          ? `<span class="badge ${p.team.includes("Blau") ? "team-blue" : "team-coral"}">${p.team.includes("Blau") ? "Blau" : "Koralle"}</span>`
          : "";
        return `
          <div class="live-player-row ${isD ? "is-drawer" : ""} ${isG ? "is-guessed" : ""}">
            <span class="live-rank">#${idx + 1}</span>
            ${renderAvatar(p, !p.connected ? "offline" : "")}
            <div class="live-player-info">
              <div class="live-player-name">${escapeHtml(p.name)} ${p.id === s.selfId ? "(Du)" : ""}</div>
              <div class="live-player-sub">
                <span>${p.score} Pkt</span>
                ${teamBadge}
                ${isD ? `<span class="badge drawer">${icon("pencil", 11)} Malt</span>` : ""}
                ${isG ? `<span class="badge guessed">${icon("check", 11)}</span>` : ""}
              </div>
            </div>
          </div>`;
      })
      .join("");

    renderChatList(s.chat);
    $("chatInput").placeholder = v.isDrawer
      ? "Chatten (Wort nicht verraten)…"
      : v.hasGuessed
      ? "Du hast es schon erraten!"
      : "Wort raten oder chatten…";

    if (s.phase === "choose_word") {
      const names = (v.drawerNames || []).join(" & ");
      $("chooseSub").textContent = `Runde ${v.round} / ${v.totalRounds}`;
      if (v.isChooser) {
        $("chooseTitle").textContent = "Wähle ein Wort zum Malen";
        $("wordChoices").innerHTML = (v.choices || [])
          .map((w) => `<button type="button" class="word-choice-btn" data-word="${escapeHtml(w)}">${escapeHtml(w)}</button>`)
          .join("");
        $("wordChoices").querySelectorAll(".word-choice-btn").forEach((btn) => {
          btn.onclick = () => send({ type: "SUBMIT", word: btn.dataset.word });
        });
      } else {
        $("chooseTitle").textContent = `${names} wählt gerade ein Wort…`;
        $("wordChoices").innerHTML = "";
      }
      $("chooseForceBtn").classList.toggle("hidden", !s.isHost);
      canvas.setLocked(true);
    } else if (s.phase === "live_draw") {
      // Imposter behält das gemeinsame Bild über alle Strich-Runden hinweg!
      const isContinuous = !!v.singleStrokeTurn;
      const drawKey = isContinuous
        ? `live-imposter:${s.modeId}`
        : `live:${s.modeId}:${v.round}:${(v.drawerIds || []).join(",")}:${v.wordLength}`;
      if (state.currentDrawKey !== drawKey) {
        state.currentDrawKey = drawKey;
        canvas.reset(v.mutators || [], true);
        const colors = canvas.getActivePalette();
        canvas.setColor(colors[0]);
        renderPalette(canvas, colors);
      } else if (isContinuous) {
        // Neuer Zug im Imposter-Modus: Ein-Strich-Flag zurücksetzen, Bild behalten!
        canvas.mutators = new Set(v.mutators || []);
        canvas.oneStrokeUsed = false;
      }
      canvas.setLocked(!v.isDrawer);
      $("canvasToolbar").classList.toggle("hidden", !v.isDrawer);
      $("submitDrawBtn").classList.add("hidden");
      $("drawForceBtn").classList.toggle("hidden", !s.isHost);
      $("undoBtn").classList.add("hidden");
      $("redoBtn").classList.add("hidden");
      $("clearBtn").classList.toggle("hidden", isContinuous);
    } else if (s.phase === "turn_end") {
      $("turnEndWord").textContent = v.word || "";
      $("turnEndGains").innerHTML = (v.gains || []).length
        ? v.gains
            .map(
              (g) => `
              <div class="gain-row">
                <span class="author-left">${renderAvatar(g.player)}<span>${escapeHtml(g.player.name)}</span></span>
                <span class="gain-pts">+${g.points} Pkt</span>
              </div>`
            )
            .join("")
        : `<div class="muted small">Niemand hat das Wort erraten.</div>`;
      $("turnEndForceBtn").classList.toggle("hidden", !s.isHost);
      canvas.setLocked(true);
    }
    $("refPanel").classList.add("hidden");
  } else {
    // Party-Draw Phase
    $("drawRoundTag").textContent = `Runde ${v.round} / ${v.totalRounds}`;
    $("drawPrompt").textContent = v.prompt ? v.prompt : "Nachmalen";
    $("drawSubtitle").textContent = v.subtitle || "";
    $("drawProgress").textContent = `${v.submittedIds.length} / ${v.totalExpected} abgegeben`;

    const specMap = Object.fromEntries(s.mutatorsSpec.map((m) => [m.id, m]));
    $("activeMutatorBadges").innerHTML = (v.mutators || [])
      .map((id) => specMap[id])
      .filter(Boolean)
      .map((m) => `<span class="badge">${icon(m.icon, 13)} ${escapeHtml(m.label)}</span>`)
      .join("");

    if (v.referenceImage) {
      $("refPanel").classList.remove("hidden");
      $("refImg").src = v.referenceImage;
      $("refImg").style.filter = v.blurPx ? `blur(${v.blurPx}px)` : "none";
    } else {
      $("refPanel").classList.add("hidden");
    }

    const drawKey = `party:${s.modeId}:${v.round}:${v.prompt || "ref"}`;
    if (state.currentDrawKey !== drawKey) {
      state.currentDrawKey = drawKey;
      state.autoSubmittedKey = null;
      canvas.reset(v.mutators || [], false);
      const colors = canvas.getActivePalette();
      canvas.setColor(colors[0]);
      renderPalette(canvas, colors);
    }

    $("canvasToolbar").classList.remove("hidden");
    $("undoBtn").classList.remove("hidden");
    $("redoBtn").classList.remove("hidden");
    $("clearBtn").classList.remove("hidden");
    $("submitDrawBtn").classList.remove("hidden");

    if (v.hasSubmitted) {
      canvas.setLocked(true, "Bild abgegeben – warte auf die anderen…");
    } else if (!canvas.oneStrokeUsed) {
      canvas.setLocked(false);
    }
    $("submitDrawBtn").disabled = v.hasSubmitted;
    $("submitDrawBtn").textContent = v.hasSubmitted ? "Abgegeben" : "Fertig abgeben";
    $("drawForceBtn").classList.toggle("hidden", !s.isHost);
  }
}
