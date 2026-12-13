// Whose the work on this phone is, settled before any of it is shown, sent or added to: as a technician signs in
// (./set-aside.ts) or, where the phone's store would not answer then, at the next ask it does. Until someone has, it is
// nobody's.

import { all, get } from "./db.ts";

let settle = (): Promise<void> => Promise.resolve();
let settling: Promise<void> | null = null;
let signedIn = true;

/** Settles it now, and before every later ask until it is done. */
export function settleFirst(work: () => Promise<unknown>): Promise<void> {
  signedIn = true;
  settle = () => work().then(() => undefined);
  settling = null;
  return settled();
}

/** From here nobody is signed in: what is on the phone is not read, sent or added to until somebody is. */
export function noOnes(): void {
  signedIn = false;
  settle = () => Promise.reject(new Error("nobody is signed in on this phone"));
  settling = null;
}

export const isNoOnes = (): boolean => !signedIn;

/** Once it is settled; it fails while the store will not let it be, so nothing that may be another's is read. */
export function settled(): Promise<void> {
  if (settling !== null) return settling;
  const attempt = settle();
  settling = attempt;
  // Tried again at the next ask, unless someone else has signed in since.
  attempt.catch(() => {
    if (settling === attempt) settling = null;
  });
  return attempt;
}

/** What was asked before the phone was cleared for someone else is not kept after it (./db.ts, sameHands). */
export function stillFor(theirs: () => boolean): void {
  if (!theirs()) throw new Error("the phone was cleared before this could be kept");
}

/** What a store holds of theirs, once it is settled that it is. */
export const allOfTheirs: typeof all = async (name) => {
  await settled();
  return all(name);
};

/** What a store holds of theirs under a key, once it is settled that it is. */
export const oneOfTheirs: typeof get = async (name, key) => {
  await settled();
  return get(name, key);
};
