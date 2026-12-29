// The technician's SOS in the faked API (./fake-tech.ts), by the rules of src/domain/field/safety.ts: one open at a time,
// with the key of each hold it stands for. A test that sets one may leave its keys out.

import { randomUUID } from "node:crypto";

export interface FakeSos {
  readonly id: string;
  readonly sent_at: string;
  readonly safe: boolean;
  readonly holds?: readonly string[];
}

/** As the API answers it: one ops have not handled. */
export const sosTold = (sos: FakeSos | null) => sos && { handled: false, holds: [], ...sos };

/** Raised by a hold: a key it has already changes nothing, and a new one after "I'm safe" raises it again from now. */
export function sosRaised(sos: FakeSos | null, hold: string): FakeSos {
  const now = { id: sos?.id ?? randomUUID(), sent_at: new Date().toISOString(), safe: false };
  const { holds = [] } = sos ?? {};
  if (sos !== null && holds.includes(hold)) return sos;
  return { ...now, ...(sos?.safe === false ? sos : {}), holds: [...holds, hold] };
}

/** Said safe; null where that was said of another, or before a hold that came since. */
export function sosSafe(sos: FakeSos, said: { sent_at: string; holds: string[] } | null): FakeSos | null {
  const { holds = [] } = sos;
  if (said !== null && (said.sent_at !== sos.sent_at || holds.some((hold) => !said.holds.includes(hold)))) return null;
  return { ...sos, safe: true, holds: [...new Set([...holds, ...(said?.holds ?? [])])] };
}

/** What became of a hold: the SOS open and not said safe, else the one that has its key, else nothing. */
export const sosOf = (sos: FakeSos | null, hold: string | null) =>
  hold === null || sos?.safe === false || (sos?.holds ?? []).includes(hold) ? sosTold(sos) : null;
