// A technician's ask for leave from their phone (migration 0195), which Operations approve or decline on Tasks. An
// approval records the leave as ops record it themselves (./leave.ts), so the board and booking keep off those days
// at once; a decline records nothing but the decision. The technician sees each ask and where it stands.

import type { Rows } from "../../lib/rows.ts";
import { addDays } from "../../lib/india-time.ts";
import type { AuditEntry } from "../platform/audit.ts";
import { LEAVE_MAX_DAYS, recordLeave } from "./leave.ts";
import { leaveTypeOf, type HrLeaveType } from "../../providers/hr/index.ts";

type Row = Rows["leave_requests"];

export interface LeaveRequest {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly note: string | null;
  readonly state: "asked" | "approved" | "declined";
  readonly requested_at: string;
  /** The kind asked for; null for an ask from before kinds. */
  readonly leave_type: HrLeaveType | null;
}

const requestOf = (row: Row): LeaveRequest => ({
  id: row.id,
  from: row.from_date,
  to: row.to_date,
  note: row.note,
  state: row.decision === "approved" || row.decision === "declined" ? row.decision : "asked",
  requested_at: row.requested_at,
  leave_type: leaveTypeOf(row.leave_type),
});

/** The technician's asks still to come or under way, the latest first. */
export async function requestsOf(db: D1Database, technicianId: string, today: string): Promise<LeaveRequest[]> {
  const { results } = await db
    .prepare(
      `SELECT * FROM leave_requests WHERE technician_id = ?1 AND to_date >= ?2
       ORDER BY requested_at DESC, rowid DESC LIMIT 50`,
    )
    .bind(technicianId, today)
    .all<Row>();
  return results.map(requestOf);
}

/** How long an ask ops have approved since is still the same one pressed again, as its answer was lost. */
const SAME_ASK_MS = 10 * 60_000;

/**
 * An ask for leave from today on, as far ahead as leave may be recorded; "bad_dates" for any other. One with the days,
 * kind and note of an ask still with ops, or made just before and approved, is that one: the write itself adds no second
 * row, so two presses at once, or one again after a lost answer, ask once. One like an ask they declined, or whose leave they took off, is new.
 */
export async function requestLeave(
  db: D1Database,
  ask: {
    technicianId: string;
    from: string;
    to: string;
    note: string | null;
    leaveType: HrLeaveType | null;
    today: string;
    now: Date;
  },
): Promise<"asked" | "bad_dates"> {
  if (ask.from < ask.today || ask.to < ask.from || ask.to > addDays(ask.today, LEAVE_MAX_DAYS)) return "bad_dates";
  await db
    .prepare(
      `INSERT INTO leave_requests (id, technician_id, from_date, to_date, note, requested_at, leave_type)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
       WHERE NOT EXISTS (
         SELECT 1 FROM leave_requests
         WHERE technician_id = ?2 AND from_date = ?3 AND to_date = ?4 AND note IS ?5 AND leave_type IS ?7
           AND (decision IS NULL OR (decision = 'approved' AND requested_at >= ?8 AND NOT EXISTS (
             SELECT 1 FROM technician_leave l WHERE l.id = leave_requests.leave_id AND l.cancelled_at IS NOT NULL))))`,
    )
    .bind(
      crypto.randomUUID(),
      ask.technicianId,
      ask.from,
      ask.to,
      ask.note,
      ask.now.toISOString(),
      ask.leaveType,
      new Date(ask.now.getTime() - SAME_ASK_MS).toISOString(),
    )
    .run();
  return "asked";
}

/**
 * Ops' decision on an ask still open: an approval records the leave and names it, a decline only the decision. The ask
 * is claimed first, so two decisions at once record one. "gone" for an ask decided already or never made; "switched_off"
 * for one approved for a technician switched off since, who has no leave to record: it stays open, to be declined.
 */
export async function decideLeaveRequest(
  db: D1Database,
  input: {
    readonly id: string;
    readonly decision: "approved" | "declined";
    /** The kind ops chose on approving, in place of the one asked for. */
    readonly leaveType?: HrLeaveType | undefined;
    readonly staff: string;
    readonly today: string;
    readonly now: Date;
    readonly audit: AuditEntry;
  },
): Promise<"decided" | "gone" | "switched_off"> {
  const at = input.now.toISOString();
  const claimed = await db
    .prepare(
      `UPDATE leave_requests SET decision = ?2, decided_by = ?3, decided_at = ?4 WHERE id = ?1 AND decision IS NULL
       RETURNING *`,
    )
    .bind(input.id, input.decision, input.staff, at)
    .first<Row>();
  if (claimed === null) return "gone";
  if (input.decision === "declined") return "decided";
  const recorded = await recordLeave({
    db,
    leave: {
      technicianId: claimed.technician_id,
      from: claimed.from_date,
      to: claimed.to_date,
      fromTime: null,
      toTime: null,
      note: claimed.note,
      actor: input.staff,
      leaveType: input.leaveType ?? leaveTypeOf(claimed.leave_type),
    },
    today: input.today,
    now: input.now,
    audit: input.audit,
  });
  if (recorded.kind === "no_such_technician") {
    await db
      .prepare("UPDATE leave_requests SET decision = NULL, decided_by = NULL, decided_at = NULL WHERE id = ?1")
      .bind(input.id)
      .run();
    return "switched_off";
  }
  if (recorded.kind === "recorded") {
    await db.prepare("UPDATE leave_requests SET leave_id = ?2 WHERE id = ?1").bind(input.id, recorded.id).run();
  }
  return "decided";
}

/** The leave an approved ask recorded; null for one declined, or not yet decided. */
export const recordedLeaveOf = (db: D1Database, requestId: string): Promise<string | null> =>
  db.prepare("SELECT leave_id FROM leave_requests WHERE id = ?1").bind(requestId).first<string | null>("leave_id");
