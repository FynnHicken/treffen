// Treffen: Die App läuft im Hub unter /cs2/ statt im Wurzelverzeichnis. React Router und Vite kennen den
// Unterpfad selbst; nur die fest eingetragenen Pfade zu Dateien aus public/ setzt dieses Plugin beim Bauen um.
// So bleiben die rund 50 Stellen im Originalcode unverändert und Updates lassen sich leicht übernehmen.
import type { Plugin } from "vite";

export const HUB_BASE = "/cs2/";

const PUBLIC_PATH =
  /(["'`(])\/(images|sounds|videos|scripts|translations)\/|(["'`])\/(favicon\.ico|app\.webmanifest)(?=["'`])/g;

export function hubBase(): Plugin {
  return {
    name: "treffen-hub-base",
    enforce: "pre",
    transform(code, id) {
      const file = id.split("?")[0];
      if (!/\/app\/.*\.tsx?$/.test(file) || /\.test\.tsx?$/.test(file)) {
        return;
      }
      const out = code.replace(PUBLIC_PATH, (_, q1, dir, q2, name) =>
        dir ? `${q1}${HUB_BASE}${dir}/` : `${q2}${HUB_BASE}${name}`
      );
      return out === code ? undefined : { code: out, map: null };
    }
  };
}
