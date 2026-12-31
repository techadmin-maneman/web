// What the system owes back with no other record of it, kept before it is asked for (`refunds_owed`): an add-on taken
// off, a cancelled fit's advance, a visit closed with its work not done. Each is written once ever, sent by the request
// that owes it, and by the cron's cancel_refunds job where that could not
// (docs/decisions/0100-a-refund-is-made-once.md).

import { rupees } from "@maneman/web-kit/money";
import { ALERT_WORDS } from "../../config/alert-words.ts";
import type { CallBudget } from "../../lib/call-budget.ts";
import { HOUR_MS } from "../../lib/durations.ts";
import type { Logger } from "../../log.ts";
import type { PaymentsProvider } from "../../providers/payments/index.ts";
import { queueMessageOnce } from "../messages/queued-messages.ts";
import { letGoSettled } from "../messages/visit-messages.ts";
import { paymentsTab, resolveAlertStatement, type AlertOnce } from "../platform/alerts.ts";
import { RULING_KEY } from "./refund-asks.ts";
import { ASKS, paymentRefundAlert, refundLeftToOps, refundReceipt } from "./refunds.ts";
import { settleDebt, waitingAlert, type Debt, type RefundLeft } from "./system-refunds.ts";

type OwedKind = "add_on" | "add_on_link" | "advance" | "not_fitted";

/** What sending a debt asks: Razorpay, and ops told where it will not. */
export interface OwedDeps {
  readonly payments: PaymentsProvider;
  readonly alertOnce: AlertOnce;
  readonly log: Logger;
}

/**
 * In SQL, writes each debt that `rows` selects at the time ?1, as `id`, `kind`, `payment_id`, `appointment_id`, `what`
 * and `amount`. One written before is left as it is; one with nothing left to send is settled as it is written.
 */
export const owed = (rows: string): string =>
  `INSERT INTO refunds_owed (id, kind, payment_id, appointment_id, what, amount, created_at, settled_at)
   SELECT id, kind, payment_id, appointment_id, what, MAX(amount, 0), ?1, CASE WHEN amount > 0 THEN NULL ELSE ?1 END
   FROM (${rows}) WHERE TRUE
   ON CONFLICT (id) DO NOTHING`;

interface OwedRow {
  readonly id: string;
  readonly kind: OwedKind;
  readonly payment_id: string;
  readonly appointment_id: string;
  readonly what: string;
  readonly amount: number;
  readonly person_id: string;
  readonly erased: number;
  /** Ops hold an alert that Razorpay did not say whether it made this visit's refund. */
  readonly may_be_made: number;
}

/** The debts not yet settled that `where` picks, SQL over the debt `o`, oldest first. */
export const unsettled = (where: string): string =>
  `SELECT o.id, o.kind, o.payment_id, o.appointment_id, o.what, o.amount, a.person_id,
          pe.erased_at IS NOT NULL AS erased,
          EXISTS (SELECT 1 FROM alerts l WHERE l.key = 'fit_refund:' || o.appointment_id AND o.kind = 'not_fitted'
                    AND l.resolved_at IS NULL AND l.unanswered = 1) AS may_be_made
   FROM refunds_owed o JOIN appointments a ON a.id = o.appointment_id JOIN people pe ON pe.id = a.person_id
   WHERE o.settled_at IS NULL AND ${where}
   ORDER BY o.created_at LIMIT ?1`;

/** The debt ?9 is still to be settled. */
const STILL_OWED = "EXISTS (SELECT 1 FROM refunds_owed o WHERE o.id = ?9 AND o.settled_at IS NULL)";

/** An add-on's part of its visit's payment and a visit's own refund have a receipt each; the rest have the payment's. */
function receiptOf(row: OwedRow): string | null {
  if (row.kind === "add_on") return row.id;
  return row.kind === "not_fitted" ? refundReceipt({ kind: "not_fitted", appointmentId: row.appointment_id }) : null;
}

/** The alert ops are told of it by, where Razorpay did not make it. */
function alertKeyOf(row: OwedRow, left: RefundLeft): string {
  if (row.kind === "advance") return paymentRefundAlert(left.outcome, row.payment_id, left.receipt);
  return row.kind === "not_fitted" ? `fit_refund:${row.appointment_id}` : `add_on_refund:${left.receipt}`;
}

/** The client's word that the visit's payment is on its way back, queued once. */
export const toldOfRefund = (
  db: D1Database,
  visit: { readonly appointmentId: string; readonly personId: string },
  now: Date,
): D1PreparedStatement =>
  queueMessageOnce(db, {
    id: crypto.randomUUID(),
    personId: visit.personId,
    kind: "fit_refunded",
    subject: { kind: "appointment", id: visit.appointmentId },
    at: now.toISOString(),
  });

function debtOf(db: D1Database, deps: OwedDeps, row: OwedRow, now: Date): Debt {
  const { id, kind, payment_id: paymentId, appointment_id: appointmentId, amount } = row;
  return {
    ...{ paymentId, key: row.id, amount, receipt: receiptOf(row), askedBefore: row.may_be_made === 1 },
    notes: kind === "advance" ? { payment_id: paymentId, reason: "fit cancelled" } : { appointment_id: appointmentId },
    stillOwed: { sql: STILL_OWED, id },
    settle: () => [db.prepare("UPDATE refunds_owed SET settled_at = ?2 WHERE id = ?1").bind(id, now.toISOString())],
    ...(kind === "not_fitted" ? { sent: toldOfRefund(db, { appointmentId, personId: row.person_id }, now) } : {}),
    tell: async (left) => {
      await deps.alertOnce({
        key: alertKeyOf(row, left),
        ...refundLeftToOps(left.outcome, `${rupees(left.amount)} ${row.what}`, left.razorpayPaymentId, left.amount),
        ...(row.erased === 1 ? {} : { link: paymentsTab(row.person_id) }),
      });
    },
  };
}

/** Each sent in its own try: one that throws, or waits for another refund of its payment, stays owed for the job. */
async function send(db: D1Database, deps: OwedDeps, row: OwedRow, now: Date): Promise<boolean> {
  try {
    const settled = await settleDebt(db, deps.payments, debtOf(db, deps, row, now), now);
    const told = { kind: row.kind, appointment_id: row.appointment_id };
    if (settled.kind === "refunded") deps.log.info("owed_refund_sent", { ...told, amount: settled.amount });
    if (settled.kind === "waits") deps.log.info("owed_refund_waits", told);
    return settled.kind !== "waits";
  } catch (error) {
    deps.log.error("owed_refund_left", { kind: row.kind, appointment_id: row.appointment_id, error });
    return false;
  }
}

/** The most one visit owes at once: a payment, an advance, and its add-ons. */
const OWED_BY_A_VISIT = 20;

/** Sends what the visit owes and has not settled. */
export async function settleOwedOf(db: D1Database, deps: OwedDeps, appointmentId: string, now: Date): Promise<void> {
  const { results } = await db
    .prepare(unsettled("o.appointment_id = ?2"))
    .bind(OWED_BY_A_VISIT, appointmentId)
    .all<OwedRow>();
  for (const row of results) await send(db, deps, row, now);
}

const OWED_PER_PASS = 10;

/** What requests owed and did not settle, sent while the run's budget has the calls. Returns how many were settled. */
export async function settleRefundsOwed(
  db: D1Database,
  deps: OwedDeps & { readonly budget: CallBudget },
  now: Date,
): Promise<number> {
  const { results } = await db.prepare(unsettled("TRUE")).bind(OWED_PER_PASS).all<OwedRow>();
  let settled = 0;
  for (const row of results) {
    if (!deps.budget.spend(ASKS)) break;
    if (await send(db, deps, row, now)) settled += 1;
  }
  return settled;
}

/**
 * Every refund the system owes and has not settled, by the key its debt is asked under (./system-refunds.ts), and the
 * `news` whose message to the client waits for it, where it has one.
 */
const ALL_WAITING = `
  SELECT o.id AS key, o.payment_id, o.amount, REPLACE(o.what, 'visit ' || o.appointment_id, 'a visit') AS what,
         o.created_at, o.appointment_id, NULL AS news
    FROM refunds_owed o WHERE o.settled_at IS NULL
  UNION ALL
  SELECT 'c-' || c.appointment_id, c.payment_id, c.refund_amount, 'for a cancelled visit', c.created_at,
         c.appointment_id, 'cancelled'
    FROM visit_changes c
   WHERE c.kind = 'cancelled' AND c.refund_settled_at IS NULL AND c.refund_amount > 0 AND c.razorpay_refund_id IS NULL
  UNION ALL
  SELECT ${RULING_KEY}, NULL, n.amount, 'for a no-show', n.created_at, n.appointment_id, 'decision'
    FROM no_show_refunds n WHERE n.settled_at IS NULL`;

/**
 * Closes the alert of each debt that no longer waits: one told of as another run settled it, or with no payment left. A
 * payment's on an order let go waits too (./dropped-orders.ts).
 */
async function closeSettled(db: D1Database, now: Date): Promise<void> {
  const { results } = await db
    .prepare(
      `SELECT l.key FROM alerts l
       WHERE l.key >= ?1 AND l.key < ?2 AND l.resolved_at IS NULL
         AND substr(l.key, length(?1) + 1) NOT IN (
           SELECT w.key FROM (${ALL_WAITING}) w
           UNION ALL
           SELECT 'do-' || d.order_id FROM dropped_orders d WHERE d.owed_at IS NOT NULL AND d.settled_at IS NULL)`,
    )
    // Every key that starts so: ";" follows ":".
    .bind("refund_waiting:", "refund_waiting;")
    .all<{ key: string }>();
  if (results.length > 0) await db.batch(results.map(({ key }) => resolveAlertStatement(db, key, now)));
}

/**
 * Finance told, once each, of a refund that has waited longer than an hour; it is still asked for by the job. One whose
 * news the client has not had says so: not of a visit they cancelled themselves, which is no news to them.
 */
export async function tellOfWaitingRefunds(db: D1Database, alertOnce: AlertOnce, now: Date): Promise<number> {
  await closeSettled(db, now);
  await letGoSettled(db, `SELECT w.appointment_id FROM (${ALL_WAITING}) w`, now).run();
  const { results } = await db
    .prepare(
      `SELECT w.key, w.amount, w.what, w.appointment_id, p.razorpay_payment_id, pe.id AS person_id,
         CASE WHEN EXISTS (SELECT 1 FROM outbound_messages m WHERE m.subject_id = w.appointment_id
                             AND m.state = 'waiting' AND m.kind <> 'cancel_confirmation') THEN w.news END AS untold
       FROM (${ALL_WAITING}) w
         JOIN appointments a ON a.id = w.appointment_id
         LEFT JOIN people pe ON pe.id = a.person_id AND pe.erased_at IS NULL
         LEFT JOIN payments p ON p.id = w.payment_id
       WHERE w.created_at <= ?1
         AND NOT EXISTS (SELECT 1 FROM alerts l WHERE l.key = 'refund_waiting:' || w.key AND l.resolved_at IS NULL)
       ORDER BY w.created_at LIMIT ?2`,
    )
    .bind(new Date(now.getTime() - HOUR_MS).toISOString(), OWED_PER_PASS)
    .all<{
      key: string;
      amount: number;
      what: string;
      appointment_id: string;
      razorpay_payment_id: string | null;
      person_id: string | null;
      untold: "cancelled" | "decision" | null;
    }>();
  for (const { key, amount, what, appointment_id: visit, person_id: personId, ...row } of results) {
    await alertOnce({
      key: waitingAlert(key),
      message: ALERT_WORDS.refund_waiting({
        what: `${rupees(amount)} ${what}`,
        payment: row.razorpay_payment_id,
        about: `Visit ${visit}`,
        untold: row.untold,
      }),
      ...(personId === null ? {} : { link: paymentsTab(personId) }),
    });
  }
  return results.length;
}
