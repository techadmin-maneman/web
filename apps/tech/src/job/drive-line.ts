// The line under a job's address: how far it is and how long the drive takes, or that the address has no pin.

import { job as copy } from "../content.ts";

export interface Drive {
  readonly minutes: number | null;
  readonly km: number | null;
}

/** Null where the phone does not know how long the drive takes: the kilometres alone are not said. */
export function driveLine(pinned: boolean, { minutes, km }: Drive): string | null {
  if (!pinned) return copy.noPin;
  return minutes === null ? null : copy.drive(minutes, km);
}
