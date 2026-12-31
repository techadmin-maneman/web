// A Checkout order let go before it was paid, as a discount code changed the hold's price (./discount-code-holds.ts) or
// the client left the pincode it was held at (src/domain/booking/bookings.ts), and a payment made on it since, in a window where Checkout was still open. It books nothing and is given back whole, once, by the event
// that tells of it, or by the cron's cancel_refunds job where that could not
// (docs/decisions/0100-a-refund-is-made-once.md). Which payment it is goes by Razorpay's order alone, never by the
// payment's notes, which a client can write.

import { rupees } from "@maneman/web-kit/money";
import { ALERT_WORDS } from "../../config/alert-words.ts";
import type { CallBudget } from "../../lib/call-budget.ts";
import { HOUR_MS } from "../../lib/durations.ts";
import type { RazorpayPayment } from "../../providers/payments/razorpay.ts";
import { paymentsTab, type AlertOnce } from "../platform/alerts.ts";
import { ASKS, refundLeftToOps } from "./refunds.ts";
import type { OwedDeps } from "./refunds-owed.ts";
import { settleDebt, waitingAlert, type Debt } from "./system-refunds.ts";

/**
 * Writes down that the hold's order is let go, under the same conditions as the update that takes it off the hold, which
 * comes after this in its batch.
 */
export const orderDropped = (
  db: D1Database,
  hold: { readonly id: string; readonly orderId: string },
  now: Date,
): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO dropped_orders (order_id, hold_id, dropped_at)
       SELECT razorpay_order_id, id, ?3 FROM slot_holds
       WHERE id = ?1 AND razorpay_order_id = ?2 AND state = 'held' AND confirmed_at IS NULL`,
    )
    .bind(hold.id, hold.orderId, now.toISOString());

/** In SQL, the key the debt of the dropped order `d` is asked under. */
const KEY = "'do-' || d.order_id";

const UNSETTLED = "d.owed_at IS NOT NULL AND d.settled_at IS NULL";

interface DroppedRow {
  readonly key: string;
  readonly order_id: string;
  readonly hold_id: string;
  readonly payment_id: string;
  readonly razorpay_payment_id: string;
  /** In paise. */
  readonly amount: number;
  /** Null for a payment of nobody we know, or of a client erased since. */
  readonly person_id: string | null;
}

const ROWS = `SELECT ${KEY} AS key, d.order_id, d.hold_id, d.payment_id, p.razorpay_payment_id, p.amount,
    (SELECT pe.id FROM people pe WHERE pe.id = p.person_id AND pe.erased_at IS NULL) AS person_id
  FROM dropped_orders d JOIN payments p ON p.id = d.payment_id
  WHERE ${UNSETTLED}`;

const REASON = "paid on an order let go before it was paid";
const whatFor = (amount: number): string => `${rupees(amount)} ${REASON}`;

const linkOf = ({ person_id: personId }: DroppedRow) => (personId === null ? {} : { link: paymentsTab(personId) });

function debtOf(db: D1Database, deps: OwedDeps, row: DroppedRow, now: Date): Debt {
  return {
    ...{ paymentId: row.payment_id, key: row.key, amount: row.amount, receipt: null },
    notes: { hold_id: row.hold_id, reason: REASON },
    stillOwed: {
      sql: "EXISTS (SELECT 1 FROM dropped_orders d WHERE d.order_id = ?9 AND d.settled_at IS NULL)",
      id: row.order_id,
    },
    settle: () => [
      db.prepare("UPDATE dropped_orders SET settled_at = ?2 WHERE order_id = ?1").bind(row.order_id, now.toISOString()),
    ],
    tell: async (left) => {
      await deps.alertOnce({
        key: `paid_off_its_order:${row.razorpay_payment_id}`,
        ...refundLeftToOps(left.outcome, whatFor(left.amount), left.razorpayPaymentId, left.amount),
        ...linkOf(row),
      });
    },
  };
}

/** Whether it is settled: one that throws, or waits for another refund of its payment, stays owed for the job. */
async function send(db: D1Database, deps: OwedDeps, row: DroppedRow, now: Date): Promise<boolean> {
  try {
    const settled = await settleDebt(db, deps.payments, debtOf(db, deps, row, now), now);
    deps.log.info("dropped_order_refund", { hold_id: row.hold_id, outcome: settled.kind });
    return settled.kind !== "waits";
  } catch (error) {
    deps.log.error("dropped_order_refund_left", { hold_id: row.hold_id, error });
    return false;
  }
}

/**
 * Whether a captured payment was made on an order let go, which it then owes back and sends. Asked once the payment is
 * kept: one kept while its hold still had the order has confirmed the hold, whose order is not let go after that.
 */
export async function giveBackIfDropped(
  db: D1Database,
  deps: OwedDeps,
  payment: RazorpayPayment,
  now: Date,
): Promise<boolean> {
  if (typeof payment.order_id !== "string") return false;
  await db
    .prepare(
      `UPDATE dropped_orders SET owed_at = ?3, payment_id = (SELECT id FROM payments WHERE razorpay_payment_id = ?2)
       WHERE order_id = ?1 AND payment_id IS NULL`,
    )
    .bind(payment.order_id, payment.id, now.toISOString())
    .run();
  const owed = await db.prepare(`${ROWS} AND d.order_id = ?1`).bind(payment.order_id).first<DroppedRow>();
  if (owed !== null) {
    await send(db, deps, owed, now);
    return true;
  }
  const dropped = await db.prepare("SELECT 1 FROM dropped_orders WHERE order_id = ?1").bind(payment.order_id).first();
  return dropped !== null;
}

const OWED_PER_PASS = 10;

/** What the events owed and did not send, sent while the run's budget has the calls. Returns how many were settled. */
export async function settleDroppedOrders(
  db: D1Database,
  deps: OwedDeps & { readonly budget: CallBudget },
  now: Date,
): Promise<number> {
  const { results } = await db.prepare(`${ROWS} ORDER BY d.owed_at LIMIT ?1`).bind(OWED_PER_PASS).all<DroppedRow>();
  let settled = 0;
  for (const row of results) {
    if (!deps.budget.spend(ASKS)) break;
    if (await send(db, deps, row, now)) settled += 1;
  }
  return settled;
}

/** Finance told, once each, of one that has waited longer than an hour; it is still asked for by the job. */
export async function tellOfWaitingDropped(db: D1Database, alertOnce: AlertOnce, now: Date): Promise<number> {
  const { results } = await db
    .prepare(
      `${ROWS} AND d.owed_at <= ?1
         AND NOT EXISTS (SELECT 1 FROM alerts l WHERE l.key = 'refund_waiting:' || ${KEY} AND l.resolved_at IS NULL)
       ORDER BY d.owed_at LIMIT ?2`,
    )
    .bind(new Date(now.getTime() - HOUR_MS).toISOString(), OWED_PER_PASS)
    .all<DroppedRow>();
  for (const row of results) {
    await alertOnce({
      key: waitingAlert(row.key),
      message: ALERT_WORDS.refund_waiting({
        what: whatFor(row.amount),
        payment: row.razorpay_payment_id,
        about: `Booking ${row.hold_id}`,
        untold: null,
      }),
      ...linkOf(row),
    });
  }
  return results.length;
}
