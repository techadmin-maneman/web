// The days and cards as the phone last kept or read them, in the app's own memory: what the screens go on showing where
// the phone's store stops answering, at once while it is known to have stopped, for as long as the phone is in the same
// hands.

import { all, get, put, sameHands } from "./db.ts";
import { isFailing } from "./failing.ts";
import type { Records } from "./records.ts";
import { isNoOnes, settled } from "./settled.ts";

type Known = "days" | "cards";

const last: { readonly [S in Known]: Map<string, Records[S]> } = { days: new Map(), cards: new Map() };
let theirs = sameHands();
const refusals = new Set<string>();

/** What is known of a store; nothing once the phone has been cleared. */
function known<S extends Known>(name: S): Map<string, Records[S]> {
  if (!theirs()) {
    last.days.clear();
    last.cards.clear();
    refusals.clear();
    theirs = sameHands();
  }
  return last[name];
}

/** The visits the API has refused this technician: no copy of one is kept or read until the API gives it again. */
export const refused = (): Set<string> => (known("cards"), refusals);

/** Whether the store has stopped answering reads, so what is known is all there is until it answers anything again. */
const unread = (name: Known): boolean => isFailing(`${name} readonly`);

/** Keeps a day or a card, known from now whether or not the store takes it. */
export async function keepKnown<S extends Known>(name: S, key: string, record: Records[S]): Promise<void> {
  const still = sameHands();
  known(name).set(key, record);
  try {
    await put(name, record);
  } finally {
    // Again, over what a read asked before it answered.
    if (still()) known(name).set(key, record);
  }
}

/**
 * The one kept under a key, once it is settled whose the store's is (./settled.ts). What is known is this technician's
 * own, so where that will not be settled it is shown all the same.
 */
export async function oneKnown<S extends Known>(name: S, key: string): Promise<Records[S] | null> {
  const before = known(name).get(key);
  if (before !== undefined && unread(name) && !isNoOnes()) return before;
  try {
    await settled();
    const still = sameHands();
    const record = await get(name, key);
    if (still()) {
      if (record === null) known(name).delete(key);
      else known(name).set(key, record);
    }
    return record;
  } catch (failure) {
    const left = known(name).get(key);
    if (left === undefined || isNoOnes()) throw failure;
    return left;
  }
}

/** Everything a store keeps, as one is read. */
export async function allKnown<S extends Known>(
  name: S,
  keyOf: (record: Records[S]) => string,
): Promise<readonly Records[S][]> {
  const before = [...known(name).values()];
  if (before.length > 0 && unread(name) && !isNoOnes()) return before;
  try {
    await settled();
    const still = sameHands();
    const records = await all(name);
    if (still()) {
      const now = known(name);
      now.clear();
      for (const record of records) now.set(keyOf(record), record);
    }
    return records;
  } catch (failure) {
    const left = [...known(name).values()];
    if (left.length === 0 || isNoOnes()) throw failure;
    return left;
  }
}
