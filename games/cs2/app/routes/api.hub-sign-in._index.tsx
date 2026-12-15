// Treffen: Anmeldung mit dem Ticket aus dem Hub (statt Steam).
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { api, parseJsonBody } from "~/api.server";
import { getUserIdFromRequest } from "~/auth.server";
import { fetchHubAvatar, verifyHubTicket } from "~/hub-ticket.server";
import { middleware } from "~/middleware.server";
import { existsUser, upsertUser } from "~/models/user.server";
import { methodNotAllowed, unauthorized } from "~/responses.server";
import { commitSession, getSession } from "~/session.server";
import type { Route } from "./+types/api.hub-sign-in._index";

export const action = api(async ({ request }: Route.ActionArgs) => {
  await middleware(request);
  if (request.method !== "POST") {
    throw methodNotAllowed;
  }
  const { ticket } = z
    .object({ ticket: z.string().max(2048) })
    .parse(await parseJsonBody(request));
  const hubUser = verifyHubTicket(ticket);
  if (hubUser === undefined) {
    throw unauthorized;
  }
  // Im Hub hat jeder pro Raum eine neue ID. Das Inventar hängt deshalb am Browser (Sitzungs-Cookie):
  // Wer schon eins hat, behält es und bekommt nur Namen und Avatar von heute.
  const currentId = await getUserIdFromRequest(request);
  const userId = await upsertUser({
    avatar: { medium: await fetchHubAvatar(hubUser.room, hubUser.pid) },
    nickname: hubUser.name,
    steamID:
      currentId !== undefined && (await existsUser(currentId))
        ? currentId
        : `hub-${randomUUID()}`
  });
  const session = await getSession(request.headers.get("cookie"));
  session.set("userId", userId);
  return Response.json(
    { ok: true },
    { headers: { "Set-Cookie": await commitSession(session) } }
  );
});

export { loader } from "./api.$";
