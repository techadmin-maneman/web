// What every signed-in page needs from App: who is signed in, whether what it
// shows is the last update the phone kept (the offline state), a way to
// fetch Home again after a change, such as a booking, and a way to log out.

import { createContext, useContext } from "react";
import type { Me } from "./api.ts";

interface Session {
  readonly me: Me;
  readonly offline: boolean;
  /** Home fetched again after something the client did: none from before it is drawn from then on. */
  readonly refresh: () => void;
  /** Home fetched again on a timer, which holds back no read still on its way. */
  readonly follow: () => void;
  /** Home fetched again, for a page that waits for it: true if the answer came fresh from the API. */
  readonly reread: () => Promise<boolean>;
  /** A choice Home must not contradict is sent: no Home is drawn until the function given back is called, which reads it again. */
  readonly choosing: () => () => void;
  /** Ends the session, as the API answers: false when the API did not answer, and the client is still in. */
  readonly logOut: () => Promise<boolean>;
}

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (session === null) throw new Error("useSession is for pages inside the signed-in app");
  return session;
}
