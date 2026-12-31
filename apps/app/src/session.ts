// What every signed-in page needs from App: who is signed in, whether what it
// shows is the last update the phone kept (the offline state), a way to
// fetch Home again after a change, such as a booking, and a way to log out.

import { createContext, useContext } from "react";
import type { Me } from "./api.ts";

interface Session {
  readonly me: Me;
  readonly offline: boolean;
  readonly refresh: () => void;
  /** Home fetched again, for a page that waits for it: true if the answer came fresh from the API. */
  readonly reread: () => Promise<boolean>;
  /** Signs them out on this phone at once, whatever the API says. */
  readonly logOut: () => void;
}

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (session === null) throw new Error("useSession is for pages inside the signed-in app");
  return session;
}
