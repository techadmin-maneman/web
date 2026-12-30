// What every signed-in screen needs from App: who is signed in, whether the
// phone has signal, and a way to end the session, which wipes everything the
// phone holds (docs/decisions/0029-sessions.md).

import { createContext, useContext, useEffect, useState } from "react";
import { onReach, type Me } from "./api.ts";

/**
 * Why the sign-in is showing: this store never held a session, its session ended, ops revoked the phone, or ops
 * switched the technician off, with or without work of theirs kept on the phone.
 */
export type Out = "fresh" | "ended" | "revoked" | "switched-off" | "work-kept";

/**
 * How a sign-out went. Only the API can end the session. With no network nothing is sent, so it stays open, and the
 * phone keeps everything it holds rather than wipe itself and come back signed in the moment the signal does. One sent
 * that nothing says the end of is not known: it never says they are signed in where it does not know.
 */
export type SignOut = "signed-out" | "still-signed-in" | "not-known";

export interface Session {
  readonly me: Me;
  readonly offline: boolean;
  /** The phone says it has no network, so nothing can be sent (`useNoNetwork`, which App alone holds). */
  readonly noNetwork: boolean;
  /** The phone would not promise to keep the outbox, so unsent work can be evicted (./store/persist.ts). */
  readonly atRisk: boolean;
  readonly signOut: () => Promise<SignOut>;
}

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (session === null) throw new Error("useSession is for screens inside the signed-in app");
  return session;
}

/**
 * Whether the phone can reach us. The phone's own word is a hint: it knows
 * whether there is a network, not whether anything answers on it. So every
 * call to the API corrects it, either way, but a photograph that did not go up
 * (./api.ts). It starts from the phone's word, `noNetwork`.
 */
export function useOnline(noNetwork: boolean): boolean {
  const [online, setOnline] = useState(!noNetwork);
  useEffect(() => {
    const up = () => {
      setOnline(true);
    };
    const down = () => {
      setOnline(false);
    };
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    const stopHearing = onReach(setOnline);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
      stopHearing();
    };
  }, []);
  return online;
}

/** How often a phone that says it has no network is asked again. */
const LOOK_AGAIN_MS = 3_000;

/**
 * Whether the phone itself says it has no network, which is what greys a button. A call that went unanswered does not: on
 * a slow network nothing might ever wake the button again. An iPhone does not always tell a page that it found a network,
 * so it is asked, as the app comes to the front and every few seconds; and any call answered settles it until the phone
 * loses its network again. App holds the one there is, from before the first call: a part drawn later would miss the
 * answers that settled it.
 */
export function useNoNetwork(): boolean {
  const [none, setNone] = useState(() => !navigator.onLine);
  useEffect(() => {
    const lost = () => {
      setNone(true);
    };
    const look = () => {
      if (navigator.onLine) setNone(false);
    };
    const stopHearing = onReach((reached) => {
      if (reached) setNone(false);
    });
    window.addEventListener("offline", lost);
    window.addEventListener("online", look);
    window.addEventListener("pageshow", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      stopHearing();
      window.removeEventListener("offline", lost);
      window.removeEventListener("online", look);
      window.removeEventListener("pageshow", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, []);
  useEffect(() => {
    if (!none) return undefined;
    const again = setInterval(() => {
      if (navigator.onLine) setNone(false);
    }, LOOK_AGAIN_MS);
    return () => {
      clearInterval(again);
    };
  }, [none]);
  return none;
}
