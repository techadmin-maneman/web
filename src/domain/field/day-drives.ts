// What the drives of a technician's days are worked out from: their home's pin, and the pace their city's drives are
// learned at (docs/decisions/0294-learned-drive-times.md). The day's list (./tech-jobs.ts) and a past week
// (./past-jobs.ts) read the same.

import type { Pin } from "../../lib/geo.ts";
import type { DriveEstimate } from "../../policy/drive-estimate.ts";
import { dayKindOf, paceOf, type DriveLearning, type DriveTimes, type Learned } from "../../policy/learned-drives.ts";
import type { DriveRules } from "../../policy/next-job.ts";
import type { BookingRules } from "../../policy/start-times.ts";

/** What the day's drives are reckoned with: the booking and drive rules, and whether and how drive times are learned. */
export interface JobRules {
  readonly booking: BookingRules;
  readonly drive: DriveEstimate;
  readonly times: DriveTimes;
  readonly learning: DriveLearning;
}

interface Driving {
  /** The technician's home; null where it has no pin. */
  readonly home: Pin | null;
  /** The rules a day's drives are worked out by, at the pace learned of that kind of day. */
  readonly rulesOn: (date: string) => DriveRules;
}

/** Where an address is, or nowhere without both parts of its pin. */
export const pinOf = (place: { readonly lat: number | null; readonly lng: number | null }): Pin | null =>
  place.lat === null || place.lng === null ? null : { lat: place.lat, lng: place.lng };

export async function drivingOf(db: D1Database, technicianId: string, rules: JobRules): Promise<Driving> {
  const [home, learned] = await Promise.all([
    db
      .prepare("SELECT home_lat AS lat, home_lng AS lng FROM technicians WHERE id = ?1")
      .bind(technicianId)
      .first<{ lat: number | null; lng: number | null }>(),
    db
      .prepare(
        `SELECT day_kind AS dayKind, hour, factor_pct AS factorPct, drives FROM drive_factors
         WHERE city = (SELECT city FROM technicians WHERE id = ?1)`,
      )
      .bind(technicianId)
      .all<Learned>(),
  ]);
  const learning = { use: rules.times.use, minDrives: rules.learning.min_drives };
  return {
    home: home === null ? null : pinOf(home),
    rulesOn: (date) => ({ ...rules, pace: paceOf(learned.results, { dayKind: dayKindOf(date), ...learning }) }),
  };
}
