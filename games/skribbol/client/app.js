import { DrawCanvas } from "./canvas.js";
import { icon } from "./icons.js";
import { $, REACTIONS, escapeHtml, renderAvatar, showToast, spawnReaction } from "./ui.js";
import { renderLobby } from "./views/lobby.js";
import { appendChatEntry, renderArena } from "./views/arena.js";
import {
  renderCompositeRevealPhase,
  renderFlipbookRevealPhase,
  renderPlayerVotePhase,
  renderPodiumPhase,
  renderRevealPhase,
  renderTextPhase,
  renderVotePhase,
  stopFlipbook,
} from "./views/phases.js";

const state = {
  ws: null,
  roomId: "",
  name: "",
  key: "",
  ticket: "",
  server: null,
  timerInt: null,
  remainingSec: null,
  currentDrawKey: null,
  ratings: {},
  autoSubmittedKey: null,
};

const canvas = new DrawCanvas($("drawCanvas"), $("canvasOverlayNotice"), {
  onLocalOp: (op) => send({ type: "DRAW_OP", op }),
});

/** Geheimnis dieses Tabs: damit erkennt der Server uns nach einer Unterbrechung wieder. Mitspieler sehen es nie. */
function getOrCreateKey() {
  let key = sessionStorage.getItem("skribbol_key");
  if (!key) {
    key = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
    sessionStorage.setItem("skribbol_key", key);
  }
  return key;
}

function parseLaunchParams() {
  const params = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  return {
    room: (params.get("room") || "").trim().toUpperCase(),
    name: (params.get("name") || sessionStorage.getItem("skribbol_name") || "").trim(),
    ticket: hash.get("ticket") || "",
  };
}

function send(msg) {
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify(msg));
  }
}

function connect() {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const basePath = location.pathname.replace(/\/[^/]*$/, "");
  const ws = new WebSocket(`${proto}//${location.host}${basePath}/ws/${encodeURIComponent(state.roomId)}`);
  state.ws = ws;
  ws.onopen = () => ws.send(JSON.stringify({ type: "JOIN", name: state.name, key: state.key, ticket: state.ticket }));

  ws.onmessage = (ev) => {
    const data = JSON.parse(ev.data);
    if (data.type === "STATE_SYNC") {
      state.server = data;
      renderAll();
    } else if (data.type === "DRAW_OP") {
      canvas.applyRemoteOp(data.op);
    } else if (data.type === "LIVE_REPLAY") {
      canvas.replayOps(data.ops);
    } else if (data.type === "CHAT_MSG") {
      appendChatEntry(data.entry);
    } else if (data.type === "REACTION") {
      spawnReaction(data.emoji, data.player);
    }
  };

  ws.onclose = () => {
    showToast("Verbindung getrennt – verbinde neu…");
    setTimeout(connect, 1800);
  };
}

function startTimerLoop(sec) {
  if (state.timerInt) clearInterval(state.timerInt);
  const pill = $("timerPill");
  if (sec === null || sec === undefined) {
    pill.classList.add("hidden");
    state.remainingSec = null;
    return;
  }
  state.remainingSec = sec;
  const tick = () => {
    pill.classList.remove("hidden");
    $("timerText").textContent = `${state.remainingSec}s`;
    pill.classList.toggle("urgent", state.remainingSec <= 10);
    if (
      state.remainingSec <= 1 &&
      state.server?.phase === "draw" &&
      !state.server?.view?.hasSubmitted &&
      state.autoSubmittedKey !== state.currentDrawKey
    ) {
      state.autoSubmittedKey = state.currentDrawKey;
      send({ type: "SUBMIT", image: canvas.exportDataUrl() });
    }
  };
  tick();
  state.timerInt = setInterval(() => {
    if (state.remainingSec > 0) {
      state.remainingSec--;
      tick();
    }
  }, 1000);
}

function hideAllViews() {
  stopFlipbook();
  ["joinView", "lobbyView", "textView", "arenaView", "voteView", "playerVoteView", "revealView", "podiumView"].forEach((id) =>
    $(id).classList.add("hidden")
  );
}

const PHASE_LABELS = {
  lobby: "Lobby",
  choose_word: "Wortauswahl",
  live_draw: "Live-Malen",
  turn_end: "Rundenende",
  prompt: "Ausdenken",
  draw: "Malen",
  guess: "Raten",
  vote: "Blindes Ranking",
  vote_player: "Imposter wählen",
  imposter_guess: "Letzte Chance",
  reveal: "Album-Reveal",
  reveal_composite: "Klappbild-Reveal",
  reveal_flipbook: "Daumenkino",
  podium: "Siegerpodium",
};

function renderAll() {
  const s = state.server;
  if (!s) return;

  $("roomBadge").textContent = `Raum: ${s.roomId}`;
  $("engineVersionBadge").textContent = `Engine ${s.engineVersion}`;
  $("backLobbyBtn").classList.toggle("hidden", !s.isHost || s.phase === "lobby");

  const modeObj = s.modes.find((m) => m.id === s.modeId);
  $("phaseBanner").textContent = `${modeObj ? modeObj.name + " · " : ""}${PHASE_LABELS[s.phase] || s.phase}`;
  startTimerLoop(s.remainingSec);

  const hintBar = $("wordHintBar");
  if (s.phase === "live_draw" && s.view?.displayWord) {
    hintBar.textContent = s.view.displayWord;
    hintBar.classList.remove("hidden");
  } else {
    hintBar.classList.add("hidden");
  }

  const teamScores = s.view?.teamScores || {};
  const teamKeys = Object.keys(teamScores);
  const teamBar = $("teamScoreBar");
  if (teamKeys.length > 0 && s.phase !== "lobby") {
    teamBar.classList.remove("hidden");
    teamBar.innerHTML = teamKeys
      .map((name) => `<span class="team-pill ${name.includes("Blau") ? "blue" : "coral"}">${escapeHtml(name)}: ${teamScores[name]}</span>`)
      .join("");
  } else {
    teamBar.classList.add("hidden");
  }

  const isLivePhase = s.phase === "choose_word" || s.phase === "live_draw" || s.phase === "turn_end";
  $("playerStrip").classList.toggle("hidden", isLivePhase);
  if (!isLivePhase) {
    const submittedSet = new Set(s.view?.submittedIds || []);
    $("playerStrip").innerHTML = s.players
      .map((p) => renderAvatar(p, [submittedSet.has(p.id) ? "done" : "", !p.connected ? "offline" : ""].join(" ")))
      .join("");
  }

  hideAllViews();

  if (s.phase === "lobby") renderLobby(s, send);
  else if (s.phase === "prompt" || s.phase === "guess" || s.phase === "imposter_guess") renderTextPhase(s);
  else if (isLivePhase || s.phase === "draw") renderArena(s, isLivePhase, { state, canvas, send });
  else if (s.phase === "vote") renderVotePhase(s, { state, rerender: () => renderAll() });
  else if (s.phase === "vote_player") renderPlayerVotePhase(s, send);
  else if (s.phase === "reveal") renderRevealPhase(s, send);
  else if (s.phase === "reveal_composite") renderCompositeRevealPhase(s, send);
  else if (s.phase === "reveal_flipbook") renderFlipbookRevealPhase(s, send);
  else if (s.phase === "podium") renderPodiumPhase(s);
}

function setupStaticEvents() {
  $("brandIcon").innerHTML = icon("pencil", 20);
  $("timerIcon").innerHTML = icon("clock", 16);
  $("backLobbyIcon").innerHTML = icon("home", 15);
  $("startGameIcon").innerHTML = icon("play", 17);
  $("textSubmittedIcon").innerHTML = icon("check", 24);
  $("toolPen").innerHTML = icon("pencil", 17);
  $("toolEraser").innerHTML = icon("eraser", 17);
  $("toolFill").innerHTML = icon("bucket", 17);
  $("undoBtn").innerHTML = icon("undo", 17);
  $("redoBtn").innerHTML = icon("redo", 17);
  $("clearBtn").innerHTML = icon("trash", 17);
  $("chatSendBtn").innerHTML = icon("send", 16);

  const reactHtml = REACTIONS.map((e) => `<button type="button" class="react-btn" data-emoji="${e}">${e}</button>`).join("");
  ["revealReactions", "liveReactions"].forEach((id) => {
    const el = $(id);
    if (!el) return;
    el.innerHTML = reactHtml;
    el.querySelectorAll(".react-btn").forEach((btn) => {
      btn.onclick = () => send({ type: "REACT", emoji: btn.dataset.emoji });
    });
  });

  $("joinForm").onsubmit = (e) => {
    e.preventDefault();
    state.name = $("joinName").value.trim() || "Gast";
    state.roomId = $("joinRoom").value.trim().toUpperCase() || "DEMO";
    sessionStorage.setItem("skribbol_name", state.name);
    $("joinView").classList.add("hidden");
    connect();
  };

  $("startGameBtn").onclick = () => {
    state.ratings = {};
    state.currentDrawKey = null;
    send({ type: "START_GAME" });
  };
  $("backLobbyBtn").onclick = () => send({ type: "ACTION", action: "back_to_lobby" });

  $("randomPromptBtn").onclick = () => {
    $("textInput").value = $("randomPromptBtn").dataset.suggestion || "Ein Pinguin auf einem Skateboard";
  };

  $("textForm").onsubmit = (e) => {
    e.preventDefault();
    const text = $("textInput").value.trim();
    if (!text) return;
    send({ type: "SUBMIT", text });
    $("textInput").value = "";
  };
  $("textForceBtn").onclick = () => send({ type: "ACTION", action: "force_next" });

  $("chatForm").onsubmit = (e) => {
    e.preventDefault();
    const text = $("chatInput").value.trim();
    if (!text) return;
    send({ type: "CHAT", text });
    $("chatInput").value = "";
  };

  document.querySelectorAll(".tool-btn[data-tool]").forEach((btn) => {
    btn.onclick = () => {
      canvas.setTool(btn.dataset.tool);
      document.querySelectorAll(".tool-btn[data-tool]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
    };
  });
  document.querySelectorAll(".size-btn").forEach((btn) => {
    btn.onclick = () => {
      canvas.setSize(Number(btn.dataset.size));
      document.querySelectorAll(".size-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
    };
  });
  $("undoBtn").onclick = () => canvas.undo();
  $("redoBtn").onclick = () => canvas.redo();
  $("clearBtn").onclick = () => canvas.clear(true);

  $("submitDrawBtn").onclick = () => send({ type: "SUBMIT", image: canvas.exportDataUrl() });
  $("drawForceBtn").onclick = () => send({ type: "ACTION", action: "force_next" });
  $("chooseForceBtn").onclick = () => send({ type: "ACTION", action: "force_next" });
  $("turnEndForceBtn").onclick = () => send({ type: "ACTION", action: "force_next" });

  $("submitVotesBtn").onclick = () => send({ type: "SUBMIT", ratings: state.ratings });
  $("voteForceBtn").onclick = () => send({ type: "ACTION", action: "force_next" });
  $("playerVoteForceBtn").onclick = () => send({ type: "ACTION", action: "force_next" });

  $("revealPrevBtn").onclick = () => send({ type: "ACTION", action: "reveal_prev" });
  $("revealNextBtn").onclick = () => send({ type: "ACTION", action: "reveal_next" });
  $("revealLobbyBtn").onclick = () => send({ type: "ACTION", action: "back_to_lobby" });

  $("podiumNextBtn").onclick = () => {
    state.ratings = {};
    state.currentDrawKey = null;
    send({ type: "ACTION", action: "next_round" });
  };
}

setupStaticEvents();
state.key = getOrCreateKey();
const launch = parseLaunchParams();
if (launch.room && launch.name) {
  state.roomId = launch.room;
  state.name = launch.name;
  state.ticket = launch.ticket;
  connect();
} else {
  $("joinName").value = launch.name || "";
  $("joinRoom").value = launch.room || "DEMO";
  $("joinView").classList.remove("hidden");
}
