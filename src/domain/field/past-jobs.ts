// A technician's own past week on Schedule (docs/decisions/0298-past-weeks-on-schedule.md): each job's time, length,
// kind and how it closed, and the minutes of the drive to it, and nothing of its client. A job's card relocks the day
// after its visit (src/policy/job-visibility.ts), so paging back through the weeks must give no name, number, address
// or area.

import { tierOf, type VisitType } from "../../config/visit-types.ts";
import { addDays, indiaDate, indiaInstant } from "../../lib/india-time.ts";
import { isOneOf } from "../../lib/one-of.ts";
import { drivesTo } from "../../policy/next-job.ts";
import { bookedMinutes } from "../booking/occupancy.ts";
import { drivenTo } from "../visits/visit-facts.ts";
import type { AppointmentStatus } from "../visits/visit-status.ts";
import { addressThen, drivingOf, pinOf, type JobRules } from "../dispatch/day-drives.ts";
import { SHOWN, startsAndOutcomesOn, stateOf, type JobState } from "./tech-jobs.ts";

interface PastJob {
  readonly id: string;
  readonly starts_at: string;
  /** How long the visit was booked for. */
  readonly minutes: number;
  readonly type: VisitType | null;
  readonly one_visit: boolean;
  readonly status: AppointmentStatus;
  /** When it began and how it closed, as the day's list says it. */
  readonly progress: JobState;
  /** The drive to it by our estimate, as the day's list gives it; null for the first of a day from a home with no pin. */
  readonly drive_minutes: number | null;
}

export interface PastDay {
  readonly date: string;
  readonly jobs: PastJob[];
}

interface PastRow {
  readonly id: string;
  readonly window_start: string;
  readonly window_end: string | null;
  readonly type: VisitType | null;
  readonly one_visit: string | null;
  readonly status: AppointmentStatus;
  readonly service_minutes: number | null;
  readonly lat: number | null;
  readonly lng: number | null;
}

/** The seven days from `from`, India's, each with the jobs that were the technician's, in time order. */
export async function pastWeek(
  db: D1Database,
  week: { readonly technicianId: string; readonly from: string; readonly rules: JobRules },
): Promise<PastDay[]> {
  const start = indiaInstant(week.from, "00:00").toISOString();
  const end = indiaInstant(addDays(week.from, 7), "00:00").toISOString();
  const [rows, landed, driving] = await Promise.all([
    db
      .prepare(
        `SELECT a.id, a.window_start, a.window_end, a.type, a.one_visit, a.status, s.minutes AS service_minutes,
           ${drivenTo()}
         FROM appointments a
         LEFT JOIN addresses d ON d.id = ${addressThen("a")}
         LEFT JOIN serviceable_pincodes sp ON sp.pincode = a.service_pincode
         LEFT JOIN services s ON s.kind = a.type AND s.tier = ${tierOf("a.tier")}
         WHERE a.technician_id = ?1 AND a.deleted_at IS NULL AND a.technician_draft = 0
           AND a.window_start >= ?2 AND a.window_start < ?3
         ORDER BY a.window_start`,
      )
      .bind(week.technicianId, start, end)
      .all<PastRow>(),
    startsAndOutcomesOn(db, week.technicianId, start, end),
    drivingOf(db, week.technicianId, week.rules),
  ]);
  const shown = rows.results
    .filter((row) => isOneOf(SHOWN, row.status))
    .map((row) => ({ ...row, minutes: bookedMinutes({ ...row, type: row.type ?? "service" }) }));
  return Array.from({ length: 7 }, (_, at) => {
    const date = addDays(week.from, at);
    const day = shown.filter((row) => indiaDate(new Date(row.window_start)) === date);
    const drives = drivesTo(
      day.map((row) => ({ startsAt: row.window_start, minutes: row.minutes, status: row.status, pin: pinOf(row) })),
      driving.home,
      driving.rulesOn(date),
    );
    const jobs = day.map((row, index) => ({
      id: row.id,
      starts_at: new Date(row.window_start).toISOString(),
      minutes: row.minutes,
      type: row.type,
      one_visit: row.one_visit !== null,
      status: row.status,
      progress: stateOf(landed.get(row.id) ?? []),
      drive_minutes: drives[index]?.drive_minutes ?? null,
    }));
    return { date, jobs };
  });
}
