// The name this browser signs in under (docs/decisions/0029-sessions.md): random, of nobody, and kept in a cookie, so the
// API can end a session opened here whose answer never came. The page gives it before a code is sent; once somebody is in,
// the API keeps it where no page can read it, and what is written over it then changes nothing.

const NAME = "__Host-mm_browser";
const KEPT_S = 400 * 24 * 60 * 60;

/** Names the browser where no name is seen: at once, so two windows cannot each wait to give one. */
export function nameBrowser(): void {
  if (document.cookie.includes(`${NAME}=`)) return;
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const name = btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
  document.cookie = `${NAME}=${name}; Path=/; Secure; SameSite=Lax; Max-Age=${String(KEPT_S)}`;
}
