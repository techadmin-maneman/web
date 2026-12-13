// Whose the work on this phone is, settled before any of it is shown, sent or added to: as a technician signs in
// (./set-aside.ts) or, where the phone's store would not answer then, at the next ask it does.

let settle = (): Promise<void> => Promise.resolve();
let settling: Promise<void> | null = null;

/** Settles it now, and before every later ask until it is done. */
export function settleFirst(work: () => Promise<void>): Promise<void> {
  settle = work;
  settling = null;
  return settled();
}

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
