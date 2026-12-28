// The Timeline's lines of the work and its money (./timeline.ts): each visit booked, moved, cancelled and done, what was
// paid and given back, and each custom order.

import { PAYMENT_TAKEN, statusIn } from "../../config/statuses.ts";
import type { VisitType } from "../../config/visit-types.ts";
import { recordsOfSql } from "../../lib/second-numbers.ts";
import { fitsSql } from "../clients/fitted.ts";
import type { RefundReason } from "../money/custom-order-refunds.ts";
import {
  CLIENT,
  newest,
  NO_STAGE,
  NOBODY,
  ON_A_CALL,
  rowsOf,
  staff,
  technician,
  type TimelineBy,
  type TimelineLine,
} from "./lines.ts";

/** When a visit was to start before it was first moved, by the client or by us; null for one never moved. */
const FIRST_START = `(SELECT was_start FROM (
      SELECT c.was_start, c.created_at FROM visit_changes c WHERE c.appointment_id = a.id AND c.kind = 'moved'
      UNION ALL
      SELECT d.was_start, d.created_at FROM dispatch_moves d WHERE d.appointment_id = a.id AND d.was_start <> d.now_start)
    ORDER BY created_at LIMIT 1)`;

/** Each visit as it was booked and as it ended, and whether it is the one that first fitted them. */
const VISITS = `SELECT a.id, a.type, a.status, a.window_start, COALESCE(a.first_seen_at, a.synced_at) AS booked_at,
    COALESCE(${FIRST_START}, a.window_start) AS booked_for,
    (SELECT b.actor FROM audit_log b JOIN slot_holds h ON h.id = json_extract(b.detail, '$.hold_id')
      WHERE b.subject_kind = 'person' AND b.subject_id IN ${recordsOfSql("?1")} AND b.action = 'visit.book'
        AND h.appointment_id = a.id ORDER BY b.at LIMIT 1) AS booked_by,
    (SELECT h.booked_from FROM slot_holds h WHERE h.appointment_id = a.id ORDER BY h.created_at LIMIT 1) AS booked_from,
    EXISTS (SELECT 1 FROM slot_holds h WHERE h.appointment_id = a.id AND h.call_id IS NOT NULL
      AND h.moves_appointment_id IS NULL AND h.state = 'booked') AS booked_on_call,
    o.ended_at, o.outcome, o.closed_by, o.close_reason,
    (SELECT t.name FROM technicians t WHERE t.id = a.technician_id) AS technician,
    EXISTS (SELECT 1 FROM no_show_cases n WHERE n.appointment_id = a.id AND n.closed_at IS NOT NULL) AS not_home,
    a.id IS (SELECT f.id FROM appointments f WHERE f.person_id = ?1 AND ${fitsSql("f")}
      ORDER BY f.window_start LIMIT 1) AS fitted
  FROM appointments a LEFT JOIN visit_outcomes o ON o.appointment_id = a.id
  WHERE a.person_id = ?1 AND a.deleted_at IS NULL AND a.window_start IS NOT NULL ${newest("a.window_start")}`;

interface VisitRow {
  readonly id: string;
  readonly type: VisitType;
  readonly status: string;
  readonly window_start: string;
  readonly booked_at: string;
  readonly booked_for: string;
  readonly booked_by: string | null;
  readonly booked_from: string | null;
  readonly booked_on_call: number;
  readonly ended_at: string | null;
  readonly outcome: string | null;
  /** Staff who closed it by hand, and why. */
  readonly closed_by: string | null;
  readonly close_reason: string | null;
  readonly technician: string | null;
  readonly not_home: number;
  readonly fitted: number;
}

/** How a visit ended; null while it has not, or was cancelled. */
function endOf(row: VisitRow): "done" | "partial" | "not_home" | "ended" | null {
  if (row.status === "completed") return row.outcome === "partial" ? "partial" : "done";
  if (row.status !== "terminated") return null;
  return row.not_home === 1 ? "not_home" : "ended";
}

/** Ours with no entry of who, as a fit a technician books at the door, is by nobody we can name. */
function bookedBy({ booked_by: by, booked_from: from, booked_on_call: onCall }: VisitRow): TimelineBy {
  if (onCall === 1) return ON_A_CALL;
  if (by !== null) return staff(by);
  return from === "ops" ? NOBODY : CLIENT;
}

function linesOfVisit(row: VisitRow): TimelineLine[] {
  const visit = { kind: "visit" as const, visit_id: row.id, type: row.type, was_start: null, text: null };
  const booked: TimelineLine = {
    ...visit,
    id: `booked ${row.id}`,
    at: row.booked_at,
    by: bookedBy(row),
    event: "booked",
    start: row.booked_for,
  };
  const end = endOf(row);
  if (end === null) return [booked];
  // One that kept no time of its own is dated by its start.
  const at = row.ended_at ?? row.window_start;
  const by = row.closed_by === null ? technician(row.technician) : staff(row.closed_by);
  const over: TimelineLine = {
    ...{ ...visit, id: `ended ${row.id}`, at, by },
    ...{ event: end, start: row.window_start, text: row.close_reason },
  };
  if (row.fitted === 0) return [booked, over];
  return [booked, over, { ...NO_STAGE, id: `fitted ${row.id}`, at, by, kind: "stage", event: "fitted" }];
}

/** The client's own moves and every cancel, and the moves ops made of the start, not of the technician alone. */
const CHANGES = `SELECT c.id, c.created_at AS at, a.id AS visit_id, a.type, iif(c.kind = 'moved', 'moved', 'cancelled') AS event,
    c.was_start, c.now_start, c.cancelled_by AS "by", c.cancel_reason AS text,
    EXISTS (SELECT 1 FROM slot_holds h WHERE h.id = c.hold_id AND h.call_id IS NOT NULL) AS on_call
  FROM visit_changes c JOIN appointments a ON a.id = c.appointment_id WHERE c.person_id = ?1
  UNION ALL
  SELECT d.id, d.created_at, a.id, a.type, 'moved', d.was_start, d.now_start, d.actor, NULL, 0
  FROM dispatch_moves d JOIN appointments a ON a.id = d.appointment_id
  WHERE a.person_id = ?1 AND d.was_start <> d.now_start ${newest("2")}`;

interface ChangeRow {
  readonly id: string;
  readonly at: string;
  readonly visit_id: string;
  readonly type: VisitType;
  readonly event: "moved" | "cancelled";
  readonly was_start: string;
  readonly now_start: string | null;
  readonly by: string | null;
  readonly text: string | null;
  readonly on_call: number;
}

const changedBy = ({ by, on_call: onCall }: ChangeRow): TimelineBy => {
  if (onCall === 1) return ON_A_CALL;
  return by === null ? CLIENT : staff(by);
};

export async function visitLines(db: D1Database, personId: string): Promise<TimelineLine[]> {
  const [visits, changes] = await Promise.all([
    rowsOf<VisitRow>(db, VISITS, personId),
    rowsOf<ChangeRow>(db, CHANGES, personId),
  ]);
  return [
    ...visits.flatMap(linesOfVisit),
    ...changes.map((row) => ({
      ...{ id: row.id, at: row.at, visit_id: row.visit_id, type: row.type, event: row.event, text: row.text },
      ...{ kind: "visit" as const, by: changedBy(row) },
      ...{ start: row.now_start ?? row.was_start, was_start: row.now_start === null ? null : row.was_start },
    })),
  ];
}

/** How far a refund and the entry of its asking may stand apart: Razorpay's word of it can be written first. */
const ASKED_WITHIN_MINUTES = 15;

/** The custom order a payment p was for, as k. */
const ITS_ORDER = "custom_orders k ON k.person_id = p.person_id AND k.razorpay_payment_id = p.razorpay_payment_id";

/**
 * Payments taken and refunds made, a custom order's among them; a refund ops asked for says who and why, from the entry
 * of its amount written with it, an ask Razorpay gave no answer to among them: in the words typed on Payments, or by
 * its order's own reason. One of a visit called off has no such entry.
 */
const PAYMENTS = `SELECT p.id, COALESCE(p.captured_at, p.created_at) AS at, 'paid' AS event, p.amount, p.method, p.reference,
    p.kind = 'late_fee' AS late_fee, COALESCE(a.type, h.type) AS visit_type, NULL AS "by", NULL AS text,
    k.number AS "order", NULL AS order_refunded
  FROM payments p LEFT JOIN appointments a ON a.id = p.appointment_id AND a.deleted_at IS NULL
    LEFT JOIN slot_holds h ON h.razorpay_order_id = p.razorpay_order_id LEFT JOIN ${ITS_ORDER}
  WHERE p.person_id = ?1 AND ${statusIn("p.status", PAYMENT_TAKEN)}
  UNION ALL
  SELECT r.id, r.created_at, 'refunded', r.amount, p.method, p.reference, 0, a.type,
    asked.actor, iif(json_extract(asked.detail, '$.payment') IS NOT NULL, json_extract(asked.detail, '$.reason'), NULL),
    k.number, iif(json_extract(asked.detail, '$.payment') IS NOT NULL, NULL,
      COALESCE(k.refund_reason, json_extract(asked.detail, '$.reason')))
  FROM refunds r JOIN payments p ON p.id = r.payment_id
    LEFT JOIN appointments a ON a.id = p.appointment_id AND a.deleted_at IS NULL LEFT JOIN ${ITS_ORDER}
    LEFT JOIN audit_log asked ON asked.id = (SELECT b.id FROM audit_log b WHERE b.subject_kind = 'client'
      AND b.subject_id IN ${recordsOfSql("?1")} AND json_extract(b.detail, '$.amount') = r.amount
      AND b.action IN ('payment.refund', 'custom_order.refund', 'payment.refund_unanswered')
      AND (json_extract(b.detail, '$.payment') = p.id OR json_extract(b.detail, '$.custom_order') = k.id)
      AND abs(julianday(b.at) - julianday(r.created_at)) * 1440 <= ${String(ASKED_WITHIN_MINUTES)}
      ORDER BY abs(julianday(b.at) - julianday(r.created_at)) LIMIT 1)
  WHERE p.person_id = ?1 AND r.status <> 'failed' ${newest("2")}`;

interface PaymentRow {
  readonly id: string;
  readonly at: string;
  readonly event: "paid" | "refunded";
  readonly amount: number;
  readonly method: string | null;
  readonly reference: string | null;
  readonly late_fee: number;
  readonly visit_type: VisitType | null;
  readonly by: string | null;
  readonly text: string | null;
  readonly order: number | null;
  readonly order_refunded: RefundReason | null;
}

export async function paymentLines(db: D1Database, personId: string): Promise<TimelineLine[]> {
  const rows = await rowsOf<PaymentRow>(db, PAYMENTS, personId);
  return rows.map((row) => ({
    ...{ ...row, kind: "payment" as const, late_fee: row.late_fee === 1 },
    by: row.event === "paid" ? CLIENT : staff(row.by),
  }));
}

/** A custom order placed, and cancelled before it was paid, its product by the name it is sold under. Its money is above. */
const ORDERS = `SELECT o.id, o.number, COALESCE(s.name, o.product) AS product, o.base_width_in, o.base_length_in, o.raised_by, o.raised_at,
    gone.at AS cancelled_at, gone.actor AS cancelled_by
  FROM custom_orders o LEFT JOIN services s ON s.kind = 'first_fit' AND s.tier = o.product
    LEFT JOIN audit_log gone ON gone.subject_kind = 'custom_order' AND gone.subject_id = o.id
    AND gone.action = 'custom_order.cancel'
  WHERE o.person_id = ?1 ${newest("o.raised_at")}`;

interface OrderRow {
  readonly id: string;
  readonly number: number;
  readonly product: string;
  readonly base_width_in: number;
  readonly base_length_in: number;
  readonly raised_by: string;
  readonly raised_at: string;
  readonly cancelled_at: string | null;
  readonly cancelled_by: string | null;
}

function linesOfOrder(row: OrderRow): TimelineLine[] {
  const steps = [
    ["placed", row.raised_at, staff(row.raised_by)],
    ["cancelled", row.cancelled_at, staff(row.cancelled_by)],
  ] as const;
  return steps.flatMap(([event, at, by]) =>
    at === null
      ? []
      : [
          {
            ...{ id: `${event} ${row.id}`, at, by, kind: "order" as const, event, number: row.number },
            ...{ product: row.product, width_in: row.base_width_in, length_in: row.base_length_in },
          },
        ],
  );
}

export async function orderLines(db: D1Database, personId: string): Promise<TimelineLine[]> {
  return (await rowsOf<OrderRow>(db, ORDERS, personId)).flatMap(linesOfOrder);
}
