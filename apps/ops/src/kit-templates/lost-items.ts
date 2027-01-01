// A sending of items (./SendItems.tsx) whose answer never came, kept for its technician once its drawer has closed. A
// drawer opened since sends under the same ID, so the two are never both written, and has the API say where the first
// was: the next is then a second sending, asked about as one.

/** A sending's own ID, by which the API does it once. */
interface Lost {
  readonly id: string;
  /** When it was first sent. */
  readonly at: number;
}

const LOST = new Map<string, Lost>();

/** Keeps a sending whose answer was lost; the same one lost again was still first sent when it was. */
export function keepLost(technicianId: string, lost: Lost): void {
  if (LOST.get(technicianId)?.id !== lost.id) LOST.set(technicianId, lost);
}

/** Forgets the sending once the API has said that it went. */
export function forgetLost(technicianId: string): void {
  LOST.delete(technicianId);
}

/** The sending to them whose answer was lost; null for none. */
export const lostTo = (technicianId: string): Lost | null => LOST.get(technicianId) ?? null;
