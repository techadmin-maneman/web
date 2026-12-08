// What the drives of a technician's days are worked out from: their home's pin, the pace their city's drives are
// learned at (docs/decisions/0294-learned-drive-times.md), and where a visit gone by was. The technician's day
// (src/domain/field/tech-jobs.ts) and past week (src/domain/field/past-jobs.ts) read it for one technician, and the
// dispatch board (./board-drives.ts) for all.

import type { Pin } from "../../lib/geo.ts";
import type { DriveEstimate } from "../../policy/drive-estimate.ts";
import { dayKindOf, paceOf, type DriveLearning, type DriveTimes, type Learned } from "../../policy/learned-drives.ts";
import type { DriveRules } from "../../policy/next-job.ts";
import type { BookingRules } from "../../policy/start-times.ts";
import type { OpsInputs } from "../platform/ops-settings.ts";

/** What the day's drives are reckoned with: the booking and drive rules, and whether and how drive times are learned. */
export interface JobRules {
  readonly booking: BookingRules;
  readonly drive: DriveEstimate;
  readonly times: DriveTimes;
  readonly learning: DriveLearning;
}

/** Those rules, as ops set them. */
export const driveRulesOf = (
  inputs: Pick<OpsInputs, "bookingRules" | "driveEstimate" | "driveTimes" | "driveLearning">,
): JobRules => ({
  booking: inputs.bookingRules,
  drive: inputs.driveEstimate,
  times: inputs.driveTimes,
  learning: inputs.driveLearning,
});

interface Driving {
  /** The technician's home; null where it has no pin. */
  readonly home: Pin | null;
  /** The rules a day's drives are worked out by, at the pace learned of that kind of day. */
  readonly rulesOn: RulesOn;
}

type RulesOn = (date: string) => DriveRules;

/** Where an address is, or nowhere without both parts of its pin. */
export const pinOf = (place: { readonly lat: number | null; readonly lng: number | null }): Pin | null =>
  place.lat === null || place.lng === null ? null : { lat: place.lat, lng: place.lng };

/**
 * The ID of the address the client of a visit gone by lived at then, as SQL over the visit's alias. Never the one they
 * live at now: the drives to it would tell a technician roughly where a client who has moved away lives.
 */
export const addressThen = (visit: string): string =>
  `(SELECT had.id FROM addresses had
    WHERE had.person_id = ${visit}.person_id AND had.created_at <= ${visit}.window_start
      AND (had.replaced_at IS NULL OR had.replaced_at > ${visit}.window_start)
    ORDER BY had.created_at DESC LIMIT 1)`;

/** The rules each day's drives in a city are worked out by, from what is learned of the city's drives. */
export function rulesByDay(learned: readonly Learned[], rules: JobRules): RulesOn {
  const learning = { use: rules.times.use, minDrives: rules.learning.min_drives };
  return (date) => ({ ...rules, pace: paceOf(learned, { dayKind: dayKindOf(date), ...learning }) });
}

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
  return { home: home === null ? null : pinOf(home), rulesOn: rulesByDay(learned.results, rules) };
}
