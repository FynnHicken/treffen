/**
 * Gemeinsame UI-Hilfsfunktionen für alle Skribbol-Views.
 */

// Emojis ausschließlich für Live-Reaktionen
export const REACTIONS = ["👍", "😂", "🔥", "🤯", "❤️", "🎨", "👏", "💀", "😮", "👑"];

export const $ = (id) => document.getElementById(id);

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderAvatar(player, extraClass = "") {
  const initials = (player?.name || "?").slice(0, 2).toUpperCase();
  const bg = player?.color || "#3b82f6";
  if (player?.avatarUrl) {
    return `<span class="avatar ${extraClass}" style="background:${bg}" title="${escapeHtml(player.name)}">
      <img src="${escapeHtml(player.avatarUrl)}" alt="${escapeHtml(player.name)}" onerror="this.remove()" />
    </span>`;
  }
  return `<span class="avatar ${extraClass}" style="background:${bg}" title="${escapeHtml(player?.name || "")}">${escapeHtml(initials)}</span>`;
}

let toastTimer = null;
export function showToast(msg) {
  const el = $("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

export function spawnReaction(emoji, player) {
  const layer = $("reactionLayer");
  if (!layer) return;
  const el = document.createElement("div");
  el.className = "floating-react";
  el.style.left = `${12 + Math.random() * 76}%`;
  el.innerHTML = `${renderAvatar(player)} <span>${emoji}</span>`;
  layer.appendChild(el);
  setTimeout(() => el.remove(), 2300);
}
