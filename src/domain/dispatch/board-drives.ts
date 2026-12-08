// The drive to each visit on the dispatch board (docs/decisions/0384-drives-on-past-days-and-the-console.md), worked out
// as the technician's own app works it out, from what the board has already read of its visits and technicians.

import type { VisitType } from "../../config/visit-types.ts";
import { indiaDate } from "../../lib/india-time.ts";
import type { Learned } from "../../policy/learned-drives.ts";
import { drivesTo } from "../../policy/next-job.ts";
import { bookedMinutes } from "../booking/occupancy.ts";
import { pinOf, rulesByDay, type JobRules } from "./day-drives.ts";

interface DrivenVisit {
  readonly id: string;
  readonly technician_id: string | null;
  readonly window_start: string;
  readonly window_end: string | null;
  readonly type: VisitType | null;
  readonly one_visit: string | null;
  readonly status: string;
  readonly service_minutes: number | null;
  /** Where its client's address is. */
  readonly lat: number | null;
  readonly lng: number | null;
}

interface Driver {
  readonly id: string;
  readonly city: string | null;
  /** Where their home is. */
  readonly lat: number | null;
  readonly lng: number | null;
}

type LearnedIn = Learned & { readonly city: string };

/** What is learned of every city's drives (docs/decisions/0294-learned-drive-times.md). */
export async function learnedDrives(db: D1Database): Promise<LearnedIn[]> {
  const { results } = await db
    .prepare("SELECT city, day_kind AS dayKind, hour, factor_pct AS factorPct, drives FROM drive_factors")
    .all<LearnedIn>();
  return results;
}

/** The minutes of the drive to each visit, by its ID, the visits in time order; none for one with no drive. */
export function boardDrives(
  board: {
    readonly visits: readonly DrivenVisit[];
    readonly technicians: readonly Driver[];
    readonly learned: readonly LearnedIn[];
  },
  rules: JobRules,
): ReadonlyMap<string, number> {
  const minutes = new Map<string, number>();
  for (const technician of board.technicians) {
    const theirs = board.visits.filter((visit) => visit.technician_id === technician.id);
    const learnedThere = board.learned.filter((slot) => slot.city === technician.city);
    const rulesOn = rulesByDay(learnedThere, rules);
    for (const [date, day] of Map.groupBy(theirs, (visit) => indiaDate(new Date(visit.window_start)))) {
      const jobs = day.map((visit) => ({
        startsAt: visit.window_start,
        minutes: bookedMinutes(visit),
        status: visit.status,
        pin: pinOf(visit),
      }));
      drivesTo(jobs, pinOf(technician), rulesOn(date)).forEach((drive, index) => {
        const visit = day[index];
        if (visit !== undefined && drive !== null) minutes.set(visit.id, drive.drive_minutes);
      });
    }
  }
  return minutes;
}
