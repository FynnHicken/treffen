import { icon } from "../icons.js";
import { $, escapeHtml, renderAvatar } from "../ui.js";

let flipTimer = null;
let flipIndex = 0;
let flipPlaying = true;
let flipFps = 3;

export function stopFlipbook() {
  if (flipTimer) {
    clearInterval(flipTimer);
    flipTimer = null;
  }
}

export function renderTextPhase(s) {
  const v = s.view;
  $("textView").classList.remove("hidden");
  $("textRoundTag").textContent =
    s.phase === "imposter_guess" ? "Letzte Chance" : `Schritt ${v.round || 1} / ${v.totalRounds || 1}`;
  $("textTitle").textContent = v.title || "";

  const isGuess = s.phase === "guess";
  $("guessImageWrap").classList.toggle("hidden", !isGuess || !v.image);
  if (isGuess && v.image) $("guessImage").src = v.image;

  $("randomPromptBtn").classList.toggle("hidden", s.phase !== "prompt");
  $("randomPromptBtn").dataset.suggestion = v.suggestion || "";

  const canSubmit = s.phase === "imposter_guess" ? !!v.isImposter : !v.hasSubmitted;
  $("textForm").classList.toggle("hidden", !canSubmit);
  $("textSubmittedBox").classList.toggle("hidden", canSubmit);

  if (s.phase === "imposter_guess") {
    $("textProgress").textContent = v.subtitle || "";
  } else {
    $("textProgress").textContent = `${(v.submittedIds || []).length} / ${v.totalExpected || 0} fertig`;
  }
  $("textForceBtn").classList.toggle("hidden", !s.isHost);
  if (canSubmit) $("textInput").placeholder = v.placeholder || "Deine Antwort…";
}

export function renderVotePhase(s, { state, rerender }) {
  const v = s.view;
  $("voteView").classList.remove("hidden");
  $("voteRoundTag").textContent = `Runde ${v.round} / ${v.totalRounds} · Blindes Ranking`;
  $("voteWord").textContent = v.word;
  $("voteProgress").textContent = `${v.submittedIds.length} / ${v.totalExpected} haben abgestimmt`;
  $("voteForceBtn").classList.toggle("hidden", !s.isHost);

  const grid = $("voteGrid");
  if (!v.hasSubmitted) {
    grid.innerHTML = v.items
      .map((item, idx) => {
        const cur = state.ratings[item.slotId] || 0;
        const stars = [1, 2, 3, 4, 5]
          .map(
            (n) =>
              `<button type="button" class="star-btn ${n <= cur ? "lit" : ""}" data-slot="${item.slotId}" data-stars="${n}" title="${n} Sterne">${icon("star", 18)}</button>`
          )
          .join("");
        return `
          <div class="art-card">
            <img class="art-img" src="${item.image}" alt="Bild #${idx + 1}" />
            <div class="art-body">
              <div class="muted small">Anonymes Bild #${idx + 1}</div>
              <div class="star-row">${stars}</div>
            </div>
          </div>`;
      })
      .join("");

    grid.querySelectorAll(".star-btn").forEach((btn) => {
      btn.onclick = () => {
        state.ratings[btn.dataset.slot] = Number(btn.dataset.stars);
        rerender();
      };
    });
  } else {
    grid.innerHTML = `<div class="card center-card submitted-box"><div class="submitted-badge">${icon("check", 24)}</div><div>Bewertung abgeschickt – warte auf die anderen…</div></div>`;
  }
  $("submitVotesBtn").classList.toggle("hidden", v.hasSubmitted);
}

export function renderPlayerVotePhase(s, send) {
  const v = s.view;
  $("playerVoteView").classList.remove("hidden");
  $("playerVoteTitle").textContent = v.title || "Abstimmung";
  $("playerVoteSubtitle").textContent = v.subtitle || "";
  $("playerVoteProgress").textContent = `${v.submittedIds.length} / ${v.totalExpected} Stimmen`;
  $("playerVoteForceBtn").classList.toggle("hidden", !s.isHost);

  const grid = $("playerVoteGrid");
  if (!v.hasSubmitted) {
    grid.innerHTML = (v.candidates || [])
      .map(
        (c) => `
        <button type="button" class="suspect-card" data-suspect="${c.id}">
          ${renderAvatar(c)}
          <strong>${escapeHtml(c.name)}</strong>
          <span class="badge">Verdächtigen</span>
        </button>`
      )
      .join("");
    grid.querySelectorAll(".suspect-card").forEach((btn) => {
      btn.onclick = () => send({ type: "SUBMIT", suspectId: btn.dataset.suspect });
    });
  } else {
    grid.innerHTML = `<div class="card center-card submitted-box"><div class="submitted-badge">${icon("check", 24)}</div><div>Stimme abgegeben – warte auf die anderen…</div></div>`;
  }
}

function renderChainTabs(v, s, send) {
  $("revealChainTabs").innerHTML = (v.chainOwners || [])
    .map(
      (owner, idx) => `
      <button class="chain-tab ${idx === v.chainIndex ? "active" : ""}" data-idx="${idx}" ${!s.isHost ? "disabled" : ""}>
        ${renderAvatar(owner)} <span>${escapeHtml(owner.name)}</span>
      </button>`
    )
    .join("");
  $("revealChainTabs").querySelectorAll(".chain-tab").forEach((btn) => {
    btn.onclick = () => send({ type: "ACTION", action: "select_chain", chainIndex: Number(btn.dataset.idx) });
  });
}

export function renderRevealPhase(s, send) {
  const v = s.view;
  $("revealView").classList.remove("hidden");
  $("revealTitle").textContent = v.title;
  renderChainTabs(v, s, send);

  $("revealTimeline").innerHTML = (v.items || [])
    .map((item) => {
      const content =
        item.kind === "draw"
          ? `<img class="reveal-item-img" src="${item.image}" alt="${escapeHtml(item.label)}" />`
          : `<div class="reveal-item-text">„${escapeHtml(item.text)}“</div>`;
      return `
        <div class="reveal-item">
          <div class="reveal-item-head">
            ${renderAvatar(item.author)}
            <div>
              <strong>${escapeHtml(item.author.name)}</strong>
              <div class="muted small">${escapeHtml(item.label)}</div>
            </div>
          </div>
          ${content}
        </div>`;
    })
    .join("");

  $("revealPrevBtn").classList.toggle("hidden", !s.isHost || !v.hasPrev);
  $("revealNextBtn").classList.toggle("hidden", !s.isHost || !v.hasNext);
  $("revealLobbyBtn").classList.toggle("hidden", !s.isHost || v.hasNext);
}

export function renderCompositeRevealPhase(s, send) {
  const v = s.view;
  $("revealView").classList.remove("hidden");
  $("revealTitle").textContent = v.title;
  renderChainTabs(v, s, send);

  $("revealTimeline").innerHTML = `
    <div class="composite-stack">
      ${(v.parts || [])
        .map(
          (p) => `
          <div class="composite-slice">
            <img src="${p.image}" alt="${escapeHtml(p.section)}" />
            <div class="composite-tag">
              ${renderAvatar(p.author)}
              <span><strong>${escapeHtml(p.section)}</strong> · ${escapeHtml(p.author.name)}</span>
            </div>
          </div>`
        )
        .join("")}
    </div>`;

  $("revealPrevBtn").classList.toggle("hidden", !s.isHost || !v.hasPrev);
  $("revealNextBtn").classList.toggle("hidden", !s.isHost || !v.hasNext);
  $("revealLobbyBtn").classList.toggle("hidden", !s.isHost || v.hasNext);
}

export function renderFlipbookRevealPhase(s, send) {
  const v = s.view;
  $("revealView").classList.remove("hidden");
  $("revealTitle").textContent = v.title;
  renderChainTabs(v, s, send);

  const frames = v.frames || [];
  if (!frames.length) {
    $("revealTimeline").innerHTML = `<div class="card muted">Keine Frames vorhanden.</div>`;
    return;
  }

  flipIndex = 0;
  flipPlaying = true;
  $("revealTimeline").innerHTML = `
    <div class="card flipbook-player">
      <div class="flipbook-stage">
        <img id="flipImg" src="${frames[0].image}" alt="Animation" />
      </div>
      <div class="flipbook-bar">
        <div id="flipAuthor" class="author-left"></div>
        <div class="row-actions">
          <button type="button" id="flipToggleBtn" class="btn btn-ghost btn-sm">${icon("pause", 15)} Pause</button>
          <label class="small muted">Tempo: <input id="flipFpsInput" type="range" min="1" max="8" value="${flipFps}" /></label>
        </div>
      </div>
    </div>`;

  const updateFrame = () => {
    const f = frames[flipIndex % frames.length];
    const img = $("flipImg");
    const auth = $("flipAuthor");
    if (!img || !auth) {
      stopFlipbook();
      return;
    }
    img.src = f.image;
    auth.innerHTML = `${renderAvatar(f.author)} <span>Frame ${f.frame}/${frames.length} · ${escapeHtml(f.author.name)}</span>`;
  };

  const restartLoop = () => {
    stopFlipbook();
    if (!flipPlaying) return;
    flipTimer = setInterval(() => {
      flipIndex = (flipIndex + 1) % frames.length;
      updateFrame();
    }, Math.round(1000 / flipFps));
  };

  updateFrame();
  restartLoop();

  $("flipToggleBtn").onclick = () => {
    flipPlaying = !flipPlaying;
    $("flipToggleBtn").innerHTML = flipPlaying ? `${icon("pause", 15)} Pause` : `${icon("play", 15)} Abspielen`;
    restartLoop();
  };
  $("flipFpsInput").oninput = (e) => {
    flipFps = Number(e.target.value) || 3;
    restartLoop();
  };

  $("revealPrevBtn").classList.toggle("hidden", !s.isHost || !v.hasPrev);
  $("revealNextBtn").classList.toggle("hidden", !s.isHost || !v.hasNext);
  $("revealLobbyBtn").classList.toggle("hidden", !s.isHost || v.hasNext);
}

export function renderPodiumPhase(s) {
  const v = s.view;
  $("podiumView").classList.remove("hidden");
  $("podiumRoundTag").textContent = `Runde ${v.round} / ${v.totalRounds}`;
  $("podiumWord").textContent = v.word;

  const teamScores = v.teamScores || {};
  const teamEntries = Object.entries(teamScores).sort((a, b) => b[1] - a[1]);
  const teamEl = $("podiumTeams");
  teamEl.classList.toggle("hidden", teamEntries.length === 0);
  if (teamEntries.length > 0) {
    teamEl.innerHTML = teamEntries
      .map(([name, pts], idx) => {
        const cls = name.includes("Blau") ? "blue" : "coral";
        return `<div class="team-card ${cls}"><span>${idx === 0 ? icon("trophy", 20) + " " : ""}${escapeHtml(name)}</span><span>${pts} Punkte</span></div>`;
      })
      .join("");
  }

  const hasEntries = (v.entries || []).length > 0;
  $("podiumGrid").classList.toggle("hidden", !hasEntries);
  if (hasEntries) {
    $("podiumGrid").innerHTML = v.entries
      .map(
        (entry, idx) => `
        <div class="art-card">
          <img class="art-img" src="${entry.image}" alt="Bild von ${escapeHtml(entry.player.name)}" />
          <div class="art-body">
            <div class="author-row">
              <div class="author-left">
                <span class="rank-chip r${idx + 1}">#${idx + 1}</span>
                ${renderAvatar(entry.player)}
                <span>${escapeHtml(entry.player.name)}</span>
              </div>
              <span class="badge">${icon("star", 13)} ${entry.avgStars} · +${entry.points} Pkt</span>
            </div>
          </div>
        </div>`
      )
      .join("");
  }

  $("leaderboardList").innerHTML = v.leaderboard
    .map(
      (p, idx) => `
      <div class="lb-row">
        <span class="rank-chip r${idx + 1}">#${idx + 1}</span>
        ${renderAvatar(p)}
        <strong>${escapeHtml(p.name)}</strong>
        ${p.team ? `<span class="badge ${p.team.includes("Blau") ? "team-blue" : "team-coral"}">${escapeHtml(p.team)}</span>` : ""}
        <span class="lb-score">${p.score} Punkte</span>
      </div>`
    )
    .join("");

  const nextBtn = $("podiumNextBtn");
  nextBtn.classList.toggle("hidden", !s.isHost);
  nextBtn.textContent = v.isFinal ? "Zurück zur Lobby" : "Nächste Runde";
}
