// Treffen: Der Party-Server signiert pro Person ein Ticket {v, room, pid, name, host, exp} mit
// TREFFEN_TICKET_SECRET (party-server/server.js). Format: base64url(JSON) + "." + base64url(HMAC-SHA256).
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { TREFFEN_PARTY_SERVER_URL, TREFFEN_TICKET_SECRET } from "./env.server";
import { logError } from "./shared/monitoring";

const MAX_AVATAR_BYTES = 65_536;

const ticketShape = z.object({
  exp: z.number(),
  name: z.string(),
  pid: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  room: z.string().regex(/^[A-Za-z0-9_-]{1,32}$/)
});

export function verifyHubTicket(ticket: string) {
  const [body, signature, ...rest] = ticket.split(".");
  if (TREFFEN_TICKET_SECRET === "" || !body || !signature || rest.length > 0) {
    return undefined;
  }
  const expected = createHmac("sha256", TREFFEN_TICKET_SECRET)
    .update(body)
    .digest();
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return undefined;
  }
  try {
    const data = ticketShape.parse(
      JSON.parse(Buffer.from(body, "base64url").toString("utf8"))
    );
    return data.exp * 1000 > Date.now() ? data : undefined;
  } catch {
    return undefined;
  }
}

const FALLBACK_AVATAR = toDataUrl(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="50" fill="#6366f1"/></svg>'
);

function toDataUrl(svg: string) {
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

/** Der Hub kennt den Avatar nur, solange der Raum besteht – deshalb als Kopie speichern. */
export async function fetchHubAvatar(room: string, pid: string) {
  try {
    const response = await fetch(
      `${TREFFEN_PARTY_SERVER_URL}/avatar/${room}/${pid}.svg`,
      { signal: AbortSignal.timeout(3000) }
    );
    const svg = response.ok ? await response.text() : "";
    if (svg.startsWith("<svg") && svg.length <= MAX_AVATAR_BYTES) {
      return toDataUrl(svg);
    }
  } catch (error) {
    logError("Failed to fetch hub avatar.", { error });
  }
  return FALLBACK_AVATAR;
}
