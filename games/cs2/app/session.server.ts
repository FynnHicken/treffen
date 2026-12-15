/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Session, createCookieSessionStorage } from "react-router";
import { BASE_PATH } from "./base-path";
import { SESSION_SECRET } from "./env.server";

export const sessionStorage = createCookieSessionStorage({
  cookie: {
    name: "_session",
    sameSite: "lax",
    // Treffen: nur für /cs2, und auch ohne HTTPS (NAS im WLAN)
    path: BASE_PATH || "/",
    httpOnly: true,
    secrets: [SESSION_SECRET],
    secure: false,
    maxAge: 2147483647
  }
});

export const { getSession, commitSession, destroySession } = sessionStorage;

export function assignToSession(
  session: Session,
  keyValues: Record<string, string | undefined | null>
) {
  for (const [key, value] of Object.entries(keyValues)) {
    if (value === undefined) {
      session.unset(key);
    } else {
      session.set(key, value);
    }
  }
}
