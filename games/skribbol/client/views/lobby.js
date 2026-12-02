import { icon } from "../icons.js";
import { $, escapeHtml, renderAvatar } from "../ui.js";

/**
 * Rendert die Lobby inkl. dynamischer Einstellungen aus `mode.settingsSchema`.
 * Neue Spielmodi mit eigenen Einstellungen brauchen hier keinen Code mehr!
 */
export function renderLobby(s, send) {
  $("lobbyView").classList.remove("hidden");
  $("playerCount").textContent = String(s.players.length);

  // Modus-Karten
  $("modeList").innerHTML = s.modes
    .map(
      (m) => `
      <button class="mode-card ${m.id === s.modeId ? "active" : ""}" data-mode="${m.id}" ${!s.isHost ? "disabled" : ""}>
        <div class="mode-card-head">
          ${icon(m.icon, 20)}
          <span class="mode-name">${escapeHtml(m.name)}</span>
        </div>
        <div class="mode-desc">${escapeHtml(m.description)}</div>
      </button>`
    )
    .join("");

  $("modeList").querySelectorAll(".mode-card").forEach((btn) => {
    btn.onclick = () => {
      if (!s.isHost) return;
      send({ type: "UPDATE_SETTINGS", modeId: btn.dataset.mode });
    };
  });

  // Dynamische Modus-Einstellungen aus settingsSchema
  const activeMode = s.modes.find((m) => m.id === s.modeId) || s.modes[0];
  const schema = activeMode?.settingsSchema || [];
  const settingsEl = $("dynamicSettings");
  settingsEl.innerHTML = schema
    .map((spec) => {
      const val = s.settings[spec.key] ?? spec.default;
      if (spec.type === "bool") {
        return `
          <label class="setting-box checkbox-box">
            <input type="checkbox" data-setting="${spec.key}" ${val ? "checked" : ""} ${!s.isHost ? "disabled" : ""} />
            <span>${escapeHtml(spec.label)}</span>
          </label>`;
      }
      const suffix = spec.suffix || "";
      return `
        <label class="setting-box">
          <span>${escapeHtml(spec.label)}: <strong data-setting-val="${spec.key}">${val}${suffix}</strong></span>
          <input type="range" data-setting="${spec.key}" data-suffix="${suffix}"
                 min="${spec.min}" max="${spec.max}" step="${spec.step || 1}" value="${val}"
                 ${!s.isHost ? "disabled" : ""} />
        </label>`;
    })
    .join("");

  settingsEl.querySelectorAll("input[data-setting]").forEach((inp) => {
    const key = inp.dataset.setting;
    if (inp.type === "checkbox") {
      inp.onchange = () => send({ type: "UPDATE_SETTINGS", [key]: inp.checked });
    } else {
      inp.oninput = () => {
        const lbl = settingsEl.querySelector(`[data-setting-val="${key}"]`);
        if (lbl) lbl.textContent = `${inp.value}${inp.dataset.suffix || ""}`;
      };
      inp.onchange = () => send({ type: "UPDATE_SETTINGS", [key]: Number(inp.value) });
    }
  });

  // Chaos-Mutatoren
  const activeMuts = new Set(s.settings.mutators || []);
  $("mutatorList").innerHTML = s.mutatorsSpec
    .map(
      (m) => `
      <button class="mutator-chip ${activeMuts.has(m.id) ? "active" : ""}" data-mut="${m.id}" title="${escapeHtml(m.hint)}" ${!s.isHost ? "disabled" : ""}>
        ${icon(m.icon, 15)}<span>${escapeHtml(m.label)}</span>
      </button>`
    )
    .join("");

  $("mutatorList").querySelectorAll(".mutator-chip").forEach((btn) => {
    btn.onclick = () => {
      if (!s.isHost) return;
      const next = new Set(s.settings.mutators || []);
      if (next.has(btn.dataset.mut)) next.delete(btn.dataset.mut);
      else next.add(btn.dataset.mut);
      send({ type: "UPDATE_SETTINGS", mutators: [...next] });
    };
  });

  // Spielerliste
  $("lobbyPlayers").innerHTML = s.players
    .map(
      (p) => `
      <div class="lobby-player-row">
        ${renderAvatar(p, !p.connected ? "offline" : "")}
        <span class="name">${escapeHtml(p.name)} ${p.id === s.selfId ? "(Du)" : ""}</span>
        ${p.isHost ? `<span class="badge host">${icon("crown", 13)} Host</span>` : ""}
      </div>`
    )
    .join("");

  $("startGameBtn").classList.toggle("hidden", !s.isHost);
  $("waitHostHint").classList.toggle("hidden", s.isHost);
}
