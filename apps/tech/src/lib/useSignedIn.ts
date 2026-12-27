// The part of the app a signed-in phone draws (../SignedIn.tsx), which the sign-in does not wait for. It is fetched behind
// the sign-in once that has drawn, so it is there when the code is right, and kept once it is here. It is no lazy screen:
// React holds one back for a third of a second after drawing the wait for it, each time the app is opened.

import { loadOrReload } from "@maneman/web-kit/load-or-reload";
import { useEffect, useState } from "react";

type SignedIn = typeof import("../SignedIn.tsx").SignedIn;

let kept: SignedIn | null = null;

async function fetchSignedIn(): Promise<SignedIn> {
  kept ??= (await import("../SignedIn.tsx")).SignedIn;
  return kept;
}

/** The sign-in's fonts and first drawing come before this. */
const AFTER_THE_SIGN_IN_MS = 1000;

/** Fetches the part behind the sign-in. One that cannot be fetched now is fetched once somebody is signed in. */
export function useFetchedAhead(atSignIn: boolean): void {
  useEffect(() => {
    if (!atSignIn) return undefined;
    const ahead = setTimeout(() => {
      fetchSignedIn().catch(() => undefined);
    }, AFTER_THE_SIGN_IN_MS);
    return () => {
      clearTimeout(ahead);
    };
  }, [atSignIn]);
}

/**
 * The part, or null until it is here. One that will not load is thrown, for the error boundary to say: where an SOS holds
 * the page too, which loads again once that is over.
 */
export function useSignedIn(): SignedIn | null {
  const [part, setPart] = useState<{ readonly here: SignedIn | null; readonly error?: Error }>({ here: kept });
  useEffect(() => {
    if (part.here !== null) return;
    const saysStuck = () => {
      setPart({ here: null, error: new Error("The signed-in part did not load") });
      return () => undefined;
    };
    loadOrReload(fetchSignedIn, saysStuck).then(
      (here) => {
        setPart({ here });
      },
      (error: unknown) => {
        setPart({ here: null, error: error instanceof Error ? error : new Error(String(error)) });
      },
    );
  }, [part.here]);
  if (part.error !== undefined) throw part.error;
  return part.here;
}
