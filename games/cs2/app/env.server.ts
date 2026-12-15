/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { assert } from "@ianlucas/cs2-lib";
import dotenv from "dotenv";
import { createHmac, randomBytes } from "node:crypto";
import { nonEmptyString } from "./shared/misc";

dotenv.config({
  quiet: true
});

assert(process.env.DATABASE_URL, "DATABASE_URL must be set");
export const DATABASE_URL = process.env.DATABASE_URL;

// Treffen: ohne eigenes SESSION_SECRET aus dem Ticket-Schlüssel ableiten, sonst pro Start zufällig
export const TREFFEN_TICKET_SECRET = (
  process.env.TREFFEN_TICKET_SECRET ?? ""
).trim();
export const TREFFEN_PARTY_SERVER_URL =
  process.env.TREFFEN_PARTY_SERVER_URL || "http://party-server:3001";
export const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  (TREFFEN_TICKET_SECRET !== ""
    ? createHmac("sha256", TREFFEN_TICKET_SECRET)
        .update("cs2-session")
        .digest("hex")
    : randomBytes(32).toString("hex"));

export const {
  ASSETS_BASE_URL,
  CLOUDFLARE_ANALYTICS_TOKEN,
  CS2_CSGO_PATH,
  SENTRY_CLIENT_DSN,
  SENTRY_DSN,
  SOURCE_COMMIT,
  STEAM_API_KEY,
  STEAM_CALLBACK_URL,
  VIEWER_ASSETS_BASE_URL,
  VIEWER_EMBED_URL,
  VIEWER_KEY
} = process.env;

export const SENTRY_ENVIRONMENT =
  nonEmptyString(process.env.SENTRY_ENVIRONMENT) ?? "production";
