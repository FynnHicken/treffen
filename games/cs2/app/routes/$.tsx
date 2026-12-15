/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { redirect } from "react-router";
import { stripBasePath } from "~/base-path";
import { middleware } from "~/middleware.server";
import type { Route } from "./+types/$";

export async function loader({ request }: Route.LoaderArgs) {
  await middleware(request);
  const pathname = stripBasePath(new URL(request.url).pathname);
  if (
    pathname.startsWith("/assets") ||
    pathname.startsWith("/translations")
  ) {
    return new Response(null, {
      status: 404,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        "CDN-Cache-Control": "no-store"
      }
    });
  }
  return redirect("/");
}
