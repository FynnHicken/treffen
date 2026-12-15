/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { redirect } from "react-router";
import { stripBasePath } from "~/base-path";

export async function removeTrailingSlashes(request: Request) {
  const url = new URL(request.url);
  const pathname = stripBasePath(url.pathname);
  if (pathname.endsWith("/") && pathname !== "/") {
    throw redirect(pathname.slice(0, -1) + url.search);
  }
}
