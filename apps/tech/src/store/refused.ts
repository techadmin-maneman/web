// Which visits the API has refused this technician, as another's or gone: no copy of one is kept, read or drawn until the
// API gives it again. ../api.ts hears every answer and tells it here; ./jobs.ts lets the copies go. Kept in the open app
// alone, since once the copies are gone nothing of the visit is left to hold back.
//
// Answers are put in order by when each call was sent. Two that crossed settle nothing between them: whoever tells of
// one is answered false, and asks the visit's card.

import { sameHands } from "./db.ts";

/** A call as it was sent: whose hands the phone was in, and how much had been heard of visits by then. */
export interface Mark {
  readonly theirs: () => boolean;
  readonly heard: number;
}

let heard = 0;
const refusedAt = new Map<string, number>();
const givenAt = new Map<string, number>();
/** The visits whose card is still to be asked, for want of signal. */
const owed = new Set<string>();
let givenBack = 0;
let now: ReadonlySet<string> = new Set();
let theirs = sameHands();
const listeners = new Set<() => void>();

/** Tells every page what is refused now; again once the copies have gone, for what is read from the phone. */
export function tellRefused(): void {
  now = new Set(refusedAt.keys());
  for (const listener of listeners) listener();
}

/** Nothing heard under one technician is known of under the next. */
function settleHands(): void {
  if (theirs()) return;
  theirs = sameHands();
  refusedAt.clear();
  givenAt.clear();
  owed.clear();
  now = new Set();
}

export function onRefused(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function refusedNow(): ReadonlySet<string> {
  settleHands();
  return now;
}

/** How many times a refused visit has been given back, for a page that read it as gone to read it again. */
export const givenBackCount = (): number => givenBack;

export const isRefused = (id: string): boolean => refusedNow().has(id);

export function notRefused<V extends { readonly id: string }>(
  visits: readonly V[],
  refused: ReadonlySet<string> = refusedNow(),
): readonly V[] {
  return refused.size === 0 ? visits : visits.filter(({ id }) => !refused.has(id));
}

export function visitsOwed(): Set<string> {
  settleHands();
  return owed;
}

export function markNow(): Mark {
  settleHands();
  return { theirs: sameHands(), heard };
}

/** The API refused the visit; false where it was given by an answer that crossed this one. */
export function refuse(id: string, mark: Mark): boolean {
  settleHands();
  if ((givenAt.get(id) ?? 0) > mark.heard) return false;
  refusedAt.set(id, ++heard);
  tellRefused();
  return true;
}

/** The API gave the visit; false where it stays refused, by an answer that crossed this one. */
export function give(id: string, mark: Mark): boolean {
  settleHands();
  givenAt.set(id, ++heard);
  const at = refusedAt.get(id);
  if (at === undefined) return true;
  if (at > mark.heard) return false;
  refusedAt.delete(id);
  givenBack += 1;
  tellRefused();
  return true;
}
