// The drive to each visit on the dispatch board (docs/decisions/0384-drives-on-past-days-and-the-console.md), worked out
// as the technician's own app works it out, from what the board has already read of its visits and technicians, and
// where each visit gone by was.

import type { VisitType } from "../../config/visit-types.ts";
import type { Pin } from "../../lib/geo.ts";
import { indiaDate, indiaInstant } from "../../lib/india-time.ts";
import type { Learned } from "../../policy/learned-drives.ts";
import { drivesTo } from "../../policy/next-job.ts";
import { bookedMinutes } from "../booking/occupancy.ts";
import { drivenTo } from "../visits/visit-facts.ts";
import { addressThen, pinOf, rulesByDay, type JobRules } from "./day-drives.ts";

interface DrivenVisit {
  readonly id: string;
  readonly technician_id: string | null;
  readonly window_start: string;
  readonly window_end: string | null;
  readonly type: VisitType | null;
  readonly one_visit: string | null;
  readonly status: string;
  readonly service_minutes: number | null;
  /** Where its drive is measured to. */
  readonly lat: number | null;
  readonly lng: number | null;
}

interface Driver {
  readonly id: string;
  readonly city: string | null;
  /** Where their home is. */
  readonly lat: number | null;
  readonly lng: number | null;
  /** 1 where staff access by place reaches them. */
  readonly reached: number;
}

type LearnedIn = Learned & { readonly city: string };

/** What the board's drives are worked out from, past its own visits and technicians. */
interface DriveFacts {
  readonly rules: JobRules;
  /** What is learned of every city's drives (docs/decisions/0294-learned-drive-times.md). */
  readonly learned: readonly LearnedIn[];
  /** Where each visit before today was, by its ID. */
  readonly wasAt: ReadonlyMap<string, Pin | null>;
}

interface BoardTimes {
  readonly from: string;
  readonly to: string;
  readonly now: Date;
}

/** Where each visit from `from` and before `to` was, of those before today in India. */
async function pastPlaces(db: D1Database, { from, to, now }: BoardTimes): Promise<DriveFacts["wasAt"]> {
  const today = indiaInstant(indiaDate(now), "00:00").toISOString();
  if (from >= today) return new Map();
  const { results } = await db
    .prepare(
      `SELECT a.id, ${drivenTo()} FROM appointments a LEFT JOIN addresses d ON d.id = ${addressThen("a")}
       LEFT JOIN serviceable_pincodes sp ON sp.pincode = a.service_pincode
       WHERE a.deleted_at IS NULL AND a.window_start >= ?1 AND a.window_start < ?2`,
    )
    .bind(from, to < today ? to : today)
    .all<{ id: string; lat: number | null; lng: number | null }>();
  return new Map(results.map((visit) => [visit.id, pinOf(visit)]));
}

/** Those facts for a board's visits from `from` and before `to`. */
export async function driveFacts(db: D1Database, times: BoardTimes, rules: JobRules): Promise<DriveFacts> {
  const [learned, wasAt] = await Promise.all([
    db
      .prepare("SELECT city, day_kind AS dayKind, hour, factor_pct AS factorPct, drives FROM drive_factors")
      .all<LearnedIn>(),
    pastPlaces(db, times),
  ]);
  return { rules, learned: learned.results, wasAt };
}

/** The minutes of the drive to each visit, by its ID, the visits in time order; none for one with no drive. */
export function boardDrives(
  board: { readonly visits: readonly DrivenVisit[]; readonly technicians: readonly Driver[] },
  facts: DriveFacts,
): ReadonlyMap<string, number> {
  const minutes = new Map<string, number>();
  for (const technician of board.technicians) {
    const theirs = board.visits.filter((visit) => visit.technician_id === technician.id);
    const learnedThere = facts.learned.filter((slot) => slot.city === technician.city);
    const rulesOn = rulesByDay(learnedThere, facts.rules);
    // Staff see nothing of a technician outside their cities but the visits in them.
    const home = technician.reached === 1 ? pinOf(technician) : null;
    for (const [date, day] of Map.groupBy(theirs, (visit) => indiaDate(new Date(visit.window_start)))) {
      const jobs = day.map((visit) => {
        const was = facts.wasAt.get(visit.id);
        return {
          startsAt: visit.window_start,
          minutes: bookedMinutes(visit),
          status: visit.status,
          pin: was === undefined ? pinOf(visit) : was,
        };
      });
      drivesTo(jobs, home, rulesOn(date)).forEach((drive, index) => {
        const visit = day[index];
        if (visit !== undefined && drive !== null) minutes.set(visit.id, drive.drive_minutes);
      });
    }
  }
  return minutes;
}
