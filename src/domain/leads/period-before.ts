// The days a cohort's figures are set against: the same number of them, just before those chosen. The earlier people are
// counted as they stood that many days ago, so both had as long to book.

import { DAY_MS } from "../../lib/durations.ts";
import { addDays, indiaDate, type Days } from "../../lib/india-time.ts";

export interface PeriodBefore {
  readonly from: string;
  readonly to: string;
  /** The moment its people are counted at, and India's day of it. */
  readonly stoodAt: string;
  readonly stoodOn: string;
}

/** The period before `chosen`; null where an end is open, or no day of it has come yet. */
export function periodBefore(chosen: Days, now: Date): PeriodBefore | null {
  const { from, to } = chosen;
  if (from === undefined || to === undefined) return null;
  const today = indiaDate(now);
  const last = to > today ? today : to;
  if (from > last) return null;
  const days = (Date.parse(last) - Date.parse(from)) / DAY_MS + 1;
  const stoodAt = new Date(now.getTime() - days * DAY_MS);
  return {
    from: addDays(from, -days),
    to: addDays(from, -1),
    stoodAt: stoodAt.toISOString(),
    stoodOn: indiaDate(stoodAt),
  };
}
