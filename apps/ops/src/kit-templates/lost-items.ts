// A sending of items (./SendItems.tsx) whose answer never came, kept for its technician once its drawer has closed, so a
// drawer opened since sends it again under its own ID, and once. Where as much more of each item is on its way to them
// by then, it landed: the next is a second sending, and its question says so of an item sent already.

import type { TechnicianItems } from "./kits-api.ts";

/** A day less an hour: nothing can still be on its way to the API by then. */
const KEPT_FOR_MS = 23 * 60 * 60 * 1000;

interface Sending {
  /** The sending's own ID, by which the API does it once. */
  readonly id: string;
  /** What it sends of each item, in the item's unit. */
  readonly units: ReadonlyMap<string, number>;
}

interface Lost extends Sending {
  /** What was on its way to them as its drawer opened. */
  readonly coming: TechnicianItems["coming"];
  readonly at: number;
}

const LOST = new Map<string, Lost>();

const comingOf = (coming: TechnicianItems["coming"], code: string): number =>
  coming.find((each) => each.code === code)?.quantity ?? 0;

/** Keeps a sending whose answer was lost; the same one lost again is still the first that is looked for. */
export function keepLost(technicianId: string, sending: Sending, coming: TechnicianItems["coming"], at: number): void {
  if (LOST.get(technicianId)?.id !== sending.id) LOST.set(technicianId, { ...sending, coming, at });
}

/** Forgets the sending once it has been answered. */
export function forgetLost(technicianId: string): void {
  LOST.delete(technicianId);
}

/** The ID a drawer opened now sends under, and the items the lost sending took to them, where it landed. */
export function startOf(
  technicianId: string,
  coming: TechnicianItems["coming"],
  now: number,
): { readonly id: string; readonly landed: ReadonlySet<string> } {
  const lost = LOST.get(technicianId);
  const none: ReadonlySet<string> = new Set();
  if (lost === undefined || now - lost.at >= KEPT_FOR_MS) return { id: crypto.randomUUID(), landed: none };
  const isThere = [...lost.units].every(
    ([code, units]) => comingOf(coming, code) >= comingOf(lost.coming, code) + units,
  );
  return isThere ? { id: crypto.randomUUID(), landed: new Set(lost.units.keys()) } : { id: lost.id, landed: none };
}
