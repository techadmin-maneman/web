// The key a proved number is measured under in PostHog, kept in this browser for the pages after (./usage.ts), and let
// go at a Decline on the cookie bar (./analytics.ts).

export const KEY_KEPT = "mm-usage-key";

export function keptKey(): string | null {
  try {
    return localStorage.getItem(KEY_KEPT);
  } catch {
    return null;
  }
}

export function keep(key: string | null): void {
  try {
    if (key === null) localStorage.removeItem(KEY_KEPT);
    else localStorage.setItem(KEY_KEPT, key);
  } catch {
    // Storage refused, as in a private window: the key lasts this page alone.
  }
}
