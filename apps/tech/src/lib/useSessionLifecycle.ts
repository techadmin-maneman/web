// Whether the technician is signed in, and what ends it (../App.tsx says why each case is as it is).
//
// Only the API can say there is a session. With no answer from it the phone works from what it holds; a 401 from any
// call ends the session, whatever screen is showing. An API that answers but cannot say, busy or failing, is asked again
// shortly, and is not taken for no signal.

import { useCallback, useEffect, useRef, useState } from "react";
import { api, DEVICE_REVOKED, onSessionEnded, TECHNICIAN_INACTIVE, type Me } from "../api.ts";
import { go } from "../route.ts";
import { signedOutSos } from "./sos.ts";
import type { Out, SignOut } from "../session.ts";
import { clearing, sameHands, StorageFull } from "../store/db.ts";
import { enrolled, enrolledAt, keepMe, keptMe, startFromKeptClock } from "../store/device.ts";
import { replayInTurn } from "../store/outbox.ts";
import { askToKeep, type Keeping } from "../store/persist.ts";
import { leaveSignedOut, setAsideNoMore, settleSetAside } from "../store/set-aside.ts";
import { isNoOnes, noOnes, settleFirst } from "../store/settled.ts";
import { isSigningOut, signingOut } from "../store/signing-out.ts";

type SessionState =
  | { readonly kind: "checking" }
  /** Signed out, and the phone being cleared. */
  | { readonly kind: "leaving" }
  | { readonly kind: "out"; readonly why: Out }
  | { readonly kind: "in"; readonly me: Me; readonly offline: boolean };

interface Lifecycle {
  readonly state: SessionState;
  /** Whether the phone promised to keep what it holds (../store/persist.ts). */
  readonly keeping: Keeping;
  /** Asks the API whether there is a session, and replays the outbox when there is. */
  readonly check: () => Promise<void>;
  readonly signOut: () => Promise<SignOut>;
}

/** Why the sign-in is showing once a session ends: what ops did, work kept, a session it had, or none. */
function whyOut(code: string | null, hadSession: boolean, workKept: boolean): Out {
  if (code === DEVICE_REVOKED) return "revoked";
  if (workKept) return "work-kept";
  if (code === TECHNICIAN_INACTIVE) return "switched-off";
  return hadSession ? "ended" : "fresh";
}

/**
 * The phone made the technician's who has signed in: what another left on it goes, and only then who they are is kept,
 * so until then the phone still says whose that is. Kept, the next basement opens signed in; with no room, it does not.
 * A phone that will not write, but says what it holds is theirs, goes on as it is.
 */
async function makeTheirs(me: Me, still: () => boolean): Promise<void> {
  const saysSo = await settleSetAside(me.id);
  if (!still()) return;
  try {
    await keepMe(me);
  } catch (error) {
    if (saysSo || error instanceof StorageFull) return;
    throw error;
  }
  await setAsideNoMore(still);
}

/** Who the phone says it is, to open on with no signal: nobody where it cannot say, or has a sign-out to finish. */
async function whoItSays(): Promise<Me | null> {
  await startFromKeptClock().catch(() => undefined);
  return isSigningOut() ? null : keptMe().catch(() => null);
}

/** With no signal: the phone goes on as whoever it says it is. */
async function goOnAs(me: Me, still: () => boolean): Promise<void> {
  await settleSetAside(me.id);
  await setAsideNoMore(still);
}

/** How soon an API that could not say who is signed in is asked again. */
const ASK_AGAIN_MS = 30_000;

/** Asks again shortly each time the API answers and cannot say: `unsaid` is how many times it has. */
function useAskAgain(unsaid: number, check: () => Promise<void>): void {
  useEffect(() => {
    if (unsaid === 0) return;
    const again = setTimeout(() => void check(), ASK_AGAIN_MS);
    return () => {
      clearTimeout(again);
    };
  }, [unsaid, check]);
}

/**
 * Asks the API to end the session, which it alone can: until it has, wiping the phone would only lose what it has not
 * sent. An answer lost on the way may have ended it all the same, so who is signed in is asked once. A 401 to either
 * means it is over.
 */
async function isOver(): Promise<boolean> {
  const answer = await api.logout();
  if (answer.ok || answer.status === 401) return true;
  if (answer.code !== "offline") return false;
  const who = await api.me();
  return !who.ok && who.status === 401;
}

/** `noNetwork` is App's word that nothing can be sent (../session.ts). */
export function useSessionLifecycle(noNetwork: boolean): Lifecycle {
  const [state, setState] = useState<SessionState>({ kind: "checking" });
  const [keeping, setKeeping] = useState<Keeping>("asking");
  // How many times the API has answered and not said who they are, since it last did.
  const [unsaid, setUnsaid] = useState(0);

  /*
   * The session has ended: nothing of ours stays on this phone, but for a
   * switched-off technician's unsent work. The screens go first, so nothing of a
   * client's shows while the wipe runs. Several calls can meet the same 401 at
   * once, and they share the one ending.
   */
  const ending = useRef<Promise<void> | null>(null);
  const who = state.kind === "in" ? state.me.id : null;
  const end = useCallback(
    (code: string | null): Promise<void> => {
      ending.current ??= (async () => {
        // Marked first, so an app closed before the phone is cleared opens on the sign-in all the same.
        signingOut();
        // What was begun for them is theirs no more, and what they left is nobody's until somebody signs in.
        clearing();
        noOnes();
        signedOutSos();
        setState({ kind: who === null ? "checking" : "leaving" });
        // Read before the wipe, since the wipe takes the answer with it.
        const had = (await enrolledAt().catch(() => null)) !== null;
        const workKept = await leaveSignedOut(code, { who });
        setKeeping("asking");
        go("/");
        setState({ kind: "out", why: whyOut(code, had, workKept) });
      })().finally(() => {
        ending.current = null;
      });
      return ending.current;
    },
    [who],
  );

  const signedOut = state.kind === "out";
  useEffect(() => {
    if (signedOut) return;
    return onSessionEnded((code) => void end(code));
  }, [signedOut, end]);

  const check = useCallback(async () => {
    const still = sameHands();
    const answer = await api.me();
    // Signed out while it was asked.
    if (!still()) return;
    if (answer.ok) {
      await settleFirst(() => makeTheirs(answer.body, still)).catch(() => undefined);
      if (!still()) return;
      void enrolled().catch(() => undefined);
      void askToKeep().then(setKeeping, () => undefined);
      setUnsaid(0);
      setState({ kind: "in", me: answer.body, offline: false });
      replayInTurn();
      return;
    }
    // The 401 has already ended the session (`end` above).
    if (answer.status === 401) return;
    // No signal, or the API is having a bad minute: the app opens on what the phone holds.
    const offline = answer.code === "offline";
    if (!offline) setUnsaid((times) => times + 1);
    const kept = isNoOnes() ? await whoItSays() : null;
    if (!still()) return;
    // Whoever is in stays in, as who they are, whatever the phone's store says by now or will not say.
    if (!isNoOnes()) {
      setState((was) => (was.kind === "in" ? { ...was, offline } : was));
      return;
    }
    if (kept === null) {
      setState({ kind: "out", why: "fresh" });
      return;
    }
    await settleFirst(() => goOnAs(kept, still)).catch(() => undefined);
    if (!still()) return;
    void askToKeep().then(setKeeping, () => undefined);
    setState({ kind: "in", me: kept, offline });
  }, []);

  useAskAgain(state.kind === "in" ? unsaid : 0, check);

  useEffect(() => {
    noOnes();
    void check();
  }, [check]);

  const signOut = useCallback(async (): Promise<SignOut> => {
    if (noNetwork) return "still-signed-in";
    if (!(await isOver())) return "not-known";
    await end(null);
    return "signed-out";
  }, [end, noNetwork]);

  return { state, keeping, check, signOut };
}
