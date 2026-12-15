// Treffen: Einstieg aus dem Hub, /cs2/hub#ticket=… – meldet an und öffnet dann das Inventar.
// Das Ticket steht im Fragment, damit es in keinem Server-Log landet.
import { withBasePath } from "~/base-path";

export function loader() {
  const home = JSON.stringify(withBasePath("/"));
  const signIn = JSON.stringify(withBasePath("/api/hub-sign-in"));
  const next = JSON.stringify(withBasePath("/api/action/preferences"));
  return new Response(
    `<!doctype html><html lang="de"><meta charset="utf-8"><title>CS2-Inventar</title>
<body style="background:#292524"><script>
(async () => {
  const ticket = new URLSearchParams(location.hash.slice(1)).get("ticket");
  let ok = false;
  if (ticket) {
    try {
      ok = (await fetch(${signIn}, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket })
      })).ok;
    } catch {}
  }
  location.replace(ok ? ${next} : ${home});
})();
</script></body></html>`,
    {
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "text/html; charset=utf-8"
      }
    }
  );
}
