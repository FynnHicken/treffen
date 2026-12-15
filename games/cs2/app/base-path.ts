// Treffen: Unterpfad, unter dem die App im Hub läuft ("/cs2"), ohne Schrägstrich am Ende.
export const BASE_PATH = import.meta.env.BASE_URL.replace(/\/$/, "");

/** Für fetch(), EventSource und window.location – <Link>, navigate() und redirect() kennen den Unterpfad selbst. */
export function withBasePath(path: string) {
  return path.startsWith("/") ? BASE_PATH + path : path;
}

/** Pfad einer vollständigen URL so, wie ihn die Routen kennen. */
export function stripBasePath(pathname: string) {
  return pathname.startsWith(`${BASE_PATH}/`)
    ? pathname.slice(BASE_PATH.length)
    : pathname;
}
