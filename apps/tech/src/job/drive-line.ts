// The line under a job's address: how far it is and how long the drive takes, or that the address has no pin to be
// measured from.

import { job as copy } from "../content.ts";

/** The drive to a job, as the day's list the phone keeps has it; null for a part it does not know. */
export interface Drive {
  readonly minutes: number | null;
  readonly km: number | null;
}

/** Null where the phone does not know how long the drive takes: the kilometres alone are not said. */
export function driveLine(pinned: boolean, { minutes, km }: Drive): string | null {
  if (!pinned) return copy.noPin;
  return minutes === null ? null : copy.drive(minutes, km);
}
