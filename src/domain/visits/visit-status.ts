// A visit's status, and the steps that move it on. A step only moves a visit forward, never back and never out of a
// closed status, and each move is one guarded UPDATE that callers put in the same batch as the fact that caused it.

import { VISIT_LIVE, VISIT_NOT_BEGUN } from "../../config/statuses.ts";
import { minutesBetween } from "../../lib/durations.ts";
import { CANNOT_SERVICE } from "../../policy/in-job-steps.ts";
import { piecesLanded } from "./visit-begun.ts";

/** The six statuses a visit may be in, under the names FSM gave them, which the rows and the apps still hold. */
export const APPOINTMENT_STATUSES = [
  "scheduled",
  "dispatched",
  "in_progress",
  "completed",
  "cancelled",
  "terminated",
] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

/** What each status means, which its name does not always say: `dispatched` is not a step of dispatch's. */
const MEANINGS: Readonly<Record<AppointmentStatus, string>> = {
  scheduled: "booked, its technician not yet at the door",
  dispatched: "its technician checked in at the door",
  in_progress: "its technician began the work",
  completed: "done",
  cancelled: "called off before it began",
  terminated: "ended before it was done: partly done, or a no-show, which its outcome tells apart",
};

/** Each status with its meaning, as the API documents a visit's status. */
export const STATUS_MEANINGS = APPOINTMENT_STATUSES.map((status) => `${status}: ${MEANINGS[status]}`).join("; ");

/** How a closed visit ended: done, partly done with the technician's reason, or not at all, the client not home. */
export const VISIT_OUTCOMES = ["done", "partial", "no_show"] as const;
export type VisitOutcome = (typeof VISIT_OUTCOMES)[number];

export type Step = "check_in" | "start" | "done" | "partial" | "no_show" | "cancel";

const NOT_STARTED: readonly AppointmentStatus[] = VISIT_NOT_BEGUN;
const OPEN: readonly AppointmentStatus[] = VISIT_LIVE;

/**
 * The statuses a visit may be in for this step to apply, and where it goes. A visit can be closed from any open status,
 * since ops close by hand a job whose phone was lost before it sent anything. A visit already started can only be
 * closed as done or partial: a no-show or a cancel would say the work never happened.
 */
export const STEPS: Readonly<Record<Step, { from: readonly AppointmentStatus[]; to: AppointmentStatus }>> = {
  check_in: { from: ["scheduled"], to: "dispatched" },
  start: { from: NOT_STARTED, to: "in_progress" },
  done: { from: OPEN, to: "completed" },
  partial: { from: OPEN, to: "terminated" },
  no_show: { from: NOT_STARTED, to: "terminated" },
  cancel: { from: NOT_STARTED, to: "cancelled" },
};

/** A visit to move only while no piece step has landed since its caller counted `pieces` of them. */
interface CountedVisit {
  readonly id: string;
  readonly pieces: number;
}

/**
 * One guarded UPDATE: changes nothing unless the visit, by its ID, is in an allowed status and, where its piece steps
 * were counted, no more have landed. Its `meta.changes` says which.
 */
export function moveVisit(db: D1Database, visit: string | CountedVisit, step: Step, at: string): D1PreparedStatement {
  const { from, to } = STEPS[step];
  const { id, pieces } = typeof visit === "string" ? { id: visit, pieces: null } : visit;
  return db
    .prepare(
      `UPDATE appointments SET status = ?2, synced_at = ?3
       WHERE id = ?1 AND deleted_at IS NULL AND status IN (SELECT value FROM json_each(?4))
         AND (?5 IS NULL OR ${piecesLanded("?1")} = ?5)`,
    )
    .bind(id, to, at, JSON.stringify(from), pieces);
}

/** When the job started and ended. A no-show was never started. */
interface VisitTimes {
  readonly startedAt: string | null;
  readonly endedAt: string | null;
}

const CLOSED_AS: Readonly<Record<VisitOutcome, AppointmentStatus>> = {
  done: "completed",
  partial: "terminated",
  no_show: "terminated",
};

/** Ops closing a visit by hand, for work whose phone was lost before it sent anything: who, and why, as they typed it. */
export interface ClosedByHand {
  readonly by: string;
  readonly reason: string;
}

/**
 * The visits row a closed job becomes, from the job's own event times, or the times ops give when they close it by
 * hand. It is written only once the visit has been moved to its outcome's status, so in a batch after a refused move it
 * writes nothing, and a second close keeps the first.
 */
export function closeVisit({
  db,
  appointmentId,
  outcome,
  times,
  partialReason,
  notFittedReason = null,
  lostReason = null,
  goingAhead = null,
  pickedTier = null,
  at,
  byHand = null,
}: {
  db: D1Database;
  appointmentId: string;
  outcome: VisitOutcome;
  times: VisitTimes;
  partialReason: string | null;
  /** A fit closed with "Can't fit today", why (docs/decisions/0270-the-design-checks-api-side.md). */
  notFittedReason?: string | null;
  /** After a consultation, why the client is not going ahead with a fit (docs/decisions/0149-lost-reasons.md). */
  lostReason?: string | null;
  /** After a consultation, whether the client said they are going ahead with a fit; null where not asked. */
  goingAhead?: boolean | null;
  /** After a consultation going ahead, the hair system the client picked from Options, by its tier (ADR 0247). */
  pickedTier?: string | null;
  at: string;
  byHand?: ClosedByHand | null;
}): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO visit_outcomes (id, appointment_id, started_at, ended_at, duration_minutes, outcome, partial_reason,
         updated_at, closed_by, close_reason, lost_reason, going_ahead, picked_tier, not_fitted_reason)
       SELECT ?1, id, ?3, ?4, ?5, ?6, ?7, ?8, ?10, ?11, ?12, ?13, ?14, ?15 FROM appointments
       WHERE id = ?2 AND deleted_at IS NULL AND status = ?9
         AND NOT EXISTS (SELECT 1 FROM visit_outcomes WHERE appointment_id = ?2)`,
    )
    .bind(
      crypto.randomUUID(),
      appointmentId,
      times.startedAt,
      times.endedAt,
      durationOf(times),
      outcome,
      partialReason,
      at,
      CLOSED_AS[outcome],
      byHand?.by ?? null,
      byHand?.reason ?? null,
      lostReason,
      goingAhead === null ? null : Number(goingAhead),
      pickedTier,
      notFittedReason,
    );
}

export function durationOf(times: VisitTimes): number | null {
  if (times.startedAt === null || times.endedAt === null) return null;
  return minutesBetween(times.startedAt, times.endedAt);
}

/** How the visit closed, as its record holds it, and whether as a patch too worn to service; null while it has not. */
export async function closedAs(
  db: D1Database,
  appointmentId: string,
): Promise<{ readonly outcome: VisitOutcome; readonly unserviced: boolean } | null> {
  const row = await db
    .prepare("SELECT outcome, partial_reason FROM visit_outcomes WHERE appointment_id = ?1")
    .bind(appointmentId)
    .first<{ outcome: VisitOutcome; partial_reason: string | null }>();
  return row === null ? null : { outcome: row.outcome, unserviced: row.partial_reason === CANNOT_SERVICE };
}

/** A visit closed before its outcome: why a fit was not fitted, by its code, or a patch too worn to service. */
export interface EarlyClose {
  readonly notFitted: string | null;
  readonly unserviced: boolean;
}

/** How each of these visits closed early did, where the phone said. */
export async function earlyClosesOf(
  db: D1Database,
  appointmentIds: readonly string[],
): Promise<Map<string, EarlyClose>> {
  if (appointmentIds.length === 0) return new Map();
  const { results } = await db
    .prepare(
      `SELECT appointment_id, not_fitted_reason, partial_reason IS '${CANNOT_SERVICE}' AS unserviced FROM visit_outcomes
       WHERE (not_fitted_reason IS NOT NULL OR partial_reason = '${CANNOT_SERVICE}')
         AND appointment_id IN (SELECT value FROM json_each(?1))`,
    )
    .bind(JSON.stringify(appointmentIds))
    .all<{ appointment_id: string; not_fitted_reason: string | null; unserviced: number }>();
  return new Map(
    results.map((row) => [row.appointment_id, { notFitted: row.not_fitted_reason, unserviced: row.unserviced === 1 }]),
  );
}
