// A technician's leave, recorded by ops in the console (ADR 0062). The clash check reads it with the claims, so a job
// on a day off is refused, never only discouraged. Leave over jobs already booked moves none of them: each waits on the
// Tasks board until ops move it.

import type { VisitType } from "../../config/visit-types.ts";
import { addDays, indiaDateSql, indiaInstant, indiaTimeSql } from "../../lib/india-time.ts";
import { isDayTime } from "../../policy/start-times.ts";
import { auditStatement, type AuditEntry } from "../platform/audit.ts";
import { putBack, type PutBack } from "../platform/put-back.ts";
import { statusIn, VISIT_NOT_BEGUN } from "../../config/statuses.ts";
import type { HrLeaveType } from "../../providers/hr/index.ts";

/**
 * One period, both ends inclusive, as ops recorded it: whole days, or between two times of one day
 * (docs/decisions/0210-booking-by-start-time.md).
 */
interface LeavePeriod {
  readonly id: string;
  readonly technician_id: string;
  readonly from: string;
  readonly to: string;
  readonly from_time: string | null;
  readonly to_time: string | null;
  readonly note: string | null;
}

/** How far ahead leave may be recorded, so a typed year cannot empty the board. */
export const LEAVE_MAX_DAYS = 365;

interface NewLeave {
  readonly technicianId: string;
  readonly from: string;
  readonly to: string;
  /** Between two times of one day, India's clock; both null for whole days. */
  readonly fromTime: string | null;
  readonly toTime: string | null;
  readonly note: string | null;
  /** The Access identity that recorded it (ADR 0031). */
  readonly actor: string;
  /** Its kind, as Frappe HR counts balances; null for none named. */
  readonly leaveType?: HrLeaveType | null;
  /** Recorded from Frappe HR, which holds it already: it waits for nothing. Otherwise it waits to be sent there. */
  readonly fromHr?: boolean;
}

/** A job still booked for a technician on a day they are now away: ops move it. */
interface JobOnLeave {
  readonly appointment_id: string;
  readonly starts_at: string;
  readonly type: VisitType | null;
  /** The client's name; null for one erased. */
  readonly client: string | null;
}

/**
 * Whether technician leave `l` covers appointment `a`: its India day, and for leave over part of a day, its time
 * on it. The leave the board draws and the Tasks board reads, as the clash check reads it.
 */
export const LEAVE_ON_THE_DAY = `l.technician_id = a.technician_id AND l.cancelled_at IS NULL
  AND l.from_date <= ${indiaDateSql("a.window_start")} AND l.to_date >= ${indiaDateSql("a.window_start")}
  AND (l.from_time IS NULL OR (${indiaTimeSql("a.window_start")} < l.to_time
    AND ${indiaTimeSql("COALESCE(a.window_end, a.window_start)")} > l.from_time))`;

/**
 * The technician's jobs still booked on the days from `from` to `to`, soonest first; for leave over part of a day,
 * those whose time on it the leave covers.
 */
async function jobsOnLeave(
  db: D1Database,
  input: { technicianId: string; from: string; to: string; fromTime: string | null; toTime: string | null },
): Promise<JobOnLeave[]> {
  const { results } = await db
    .prepare(
      `SELECT a.id AS appointment_id, a.window_start AS starts_at, a.window_end AS ends_at, a.type, p.name AS client
       FROM appointments a LEFT JOIN people p ON p.id = a.person_id AND p.erased_at IS NULL
       WHERE a.technician_id = ?1 AND a.deleted_at IS NULL AND ${statusIn("a.status", VISIT_NOT_BEGUN)}
         AND ${indiaDateSql("a.window_start")} BETWEEN ?2 AND ?3
       ORDER BY a.window_start`,
    )
    .bind(input.technicianId, input.from, input.to)
    .all<JobOnLeave & { ends_at: string | null }>();
  const { fromTime, toTime } = input;
  const covered =
    fromTime === null || toTime === null
      ? results
      : results.filter(
          (job) =>
            new Date(job.starts_at) < indiaInstant(input.from, toTime) &&
            new Date(job.ends_at ?? job.starts_at) > indiaInstant(input.from, fromTime),
        );
  return covered.map(({ ends_at: _ends, ...job }) => job);
}

type LeaveOutcome =
  | {
      readonly kind: "recorded";
      readonly id: string;
      /** The jobs already booked on those days, which the leave does not move: ops do. */
      readonly jobs: JobOnLeave[];
    }
  | { readonly kind: "no_such_technician" }
  /** The dates are the wrong way round, or reach further ahead than LEAVE_MAX_DAYS. */
  | { readonly kind: "bad_dates" }
  /** Times for more than one day, only one of the two, off the quarter hour, or the wrong way round. */
  | { readonly kind: "bad_times" };

/** Whether leave's times are none, or two of one day the right way round. */
function timesHold(leave: NewLeave): boolean {
  if (leave.fromTime === null && leave.toTime === null) return true;
  if (leave.fromTime === null || leave.toTime === null || leave.from !== leave.to) return false;
  return isDayTime(leave.fromTime) && isDayTime(leave.toTime) && leave.toTime > leave.fromTime;
}

/** Leave overlapping the days from `from` to `to`, clipped to nothing: the board clips it itself. */
export async function leaveBetween(db: D1Database, from: string, to: string): Promise<LeavePeriod[]> {
  const { results } = await db
    .prepare(
      `SELECT id, technician_id, from_date AS "from", to_date AS "to", from_time, to_time, note FROM technician_leave
       WHERE cancelled_at IS NULL AND from_date <= ?2 AND to_date >= ?1
       ORDER BY from_date, technician_id`,
    )
    .bind(from, to)
    .all<LeavePeriod>();
  return results;
}

/** Every technician's leave that has not ended before `from`, for the Technicians screen. */
export async function leaveFrom(db: D1Database, from: string): Promise<LeavePeriod[]> {
  const { results } = await db
    .prepare(
      `SELECT id, technician_id, from_date AS "from", to_date AS "to", from_time, to_time, note FROM technician_leave
       WHERE cancelled_at IS NULL AND to_date >= ?1
       ORDER BY from_date, technician_id`,
    )
    .bind(from)
    .all<LeavePeriod>();
  return results;
}

/** A period that has not ended, with the jobs still booked on its days. */
interface StandingLeave extends LeavePeriod {
  readonly jobs: JobOnLeave[];
}

/**
 * One technician's leave that has not ended before `today`, soonest first, each with the jobs still booked on its
 * days from today on: what the technician's page lists, however long after the leave was recorded.
 */
export async function standingLeave(db: D1Database, technicianId: string, today: string): Promise<StandingLeave[]> {
  const { results } = await db
    .prepare(
      `SELECT id, technician_id, from_date AS "from", to_date AS "to", from_time, to_time, note FROM technician_leave
       WHERE technician_id = ?1 AND cancelled_at IS NULL AND to_date >= ?2
       ORDER BY from_date, created_at`,
    )
    .bind(technicianId, today)
    .all<LeavePeriod>();
  return Promise.all(
    results.map(async (period) => {
      const from = period.from < today ? today : period.from;
      const jobs = await jobsOnLeave(db, {
        technicianId,
        from,
        to: period.to,
        fromTime: period.from_time,
        toTime: period.to_time,
      });
      return { ...period, jobs };
    }),
  );
}

/**
 * Records leave, with its audit entry in the same batch (src/domain/platform/audit.ts). Days already recorded are left as
 * they are rather than refused: two overlapping periods keep the technician away on the same days, and ops should not
 * have to unpick their own entries to add a day.
 */
export async function recordLeave({
  db,
  leave,
  today,
  now,
  audit,
}: {
  db: D1Database;
  leave: NewLeave;
  today: string;
  now: Date;
  audit: AuditEntry;
}): Promise<LeaveOutcome> {
  if (leave.to < leave.from || leave.to > addDays(today, LEAVE_MAX_DAYS)) return { kind: "bad_dates" };
  if (!timesHold(leave)) return { kind: "bad_times" };

  const technician = await db
    .prepare("SELECT id FROM technicians WHERE id = ?1 AND active = 1")
    .bind(leave.technicianId)
    .first<{ id: string }>();
  if (technician === null) return { kind: "no_such_technician" };

  const id = crypto.randomUUID();
  await db.batch([
    db
      .prepare(
        `INSERT INTO technician_leave (id, technician_id, from_date, to_date, from_time, to_time, note, actor, created_at,
           leave_type, hr_queued_at, hr_synced_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`,
      )
      .bind(
        id,
        leave.technicianId,
        leave.from,
        leave.to,
        leave.fromTime,
        leave.toTime,
        leave.note,
        leave.actor,
        now.toISOString(),
        leave.leaveType ?? null,
        leave.fromHr === true ? null : now.toISOString(),
        leave.fromHr === true ? now.toISOString() : null,
      ),
    auditStatement(db, audit, now),
  ]);
  const jobs = await jobsOnLeave(db, {
    technicianId: leave.technicianId,
    from: leave.from,
    to: leave.to,
    fromTime: leave.fromTime,
    toTime: leave.toTime,
  });
  return { kind: "recorded", id, jobs };
}

/**
 * Takes leave back, with its audit entry in the same batch. False when there is
 * no such uncancelled period of that technician's.
 */
export async function cancelLeave(
  db: D1Database,
  input: { technicianId: string; leaveId: string; actor: string; audit: AuditEntry },
  now: Date,
): Promise<boolean> {
  const standing = await db
    .prepare("SELECT 1 FROM technician_leave WHERE id = ?1 AND technician_id = ?2 AND cancelled_at IS NULL")
    .bind(input.leaveId, input.technicianId)
    .first();
  if (standing === null) return false;
  await db.batch([
    db
      .prepare(
        `UPDATE technician_leave SET cancelled_at = ?3, cancelled_by = ?4, hr_queued_at = ?3, hr_synced_at = NULL,
           hr_error = NULL
         WHERE id = ?1 AND technician_id = ?2 AND cancelled_at IS NULL`,
      )
      .bind(input.leaveId, input.technicianId, now.toISOString(), input.actor),
    auditStatement(db, input.audit, now),
  ]);
  return true;
}

/** Leave taken back put back, and queued for Frappe HR again; not for a technician switched off since. */
export const restoreLeave = (
  db: D1Database,
  input: { readonly technicianId: string; readonly leaveId: string; readonly audit: AuditEntry },
  now: Date,
): Promise<PutBack> => {
  const off = "id = ?1 AND technician_id = ?2 AND cancelled_at IS NOT NULL";
  return putBack(db, {
    update: db
      .prepare(
        `UPDATE technician_leave SET cancelled_at = NULL, cancelled_by = NULL, hr_queued_at = ?3, hr_synced_at = NULL,
           hr_error = NULL, hr_tried_at = NULL
         WHERE ${off} AND EXISTS (SELECT 1 FROM technicians WHERE id = ?2 AND active = 1)`,
      )
      .bind(input.leaveId, input.technicianId, now.toISOString()),
    takenOff: db.prepare(`SELECT 1 FROM technician_leave WHERE ${off}`).bind(input.leaveId, input.technicianId),
    entry: input.audit,
    now,
  });
};
