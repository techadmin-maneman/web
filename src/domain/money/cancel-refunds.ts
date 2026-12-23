// The refund a cancel gives back, the client's own or ops' (docs/decisions/0046-moving-and-cancelling.md). The
// request that cancels the visit asks for it; one that request could not settle is asked for again by the cron's
// cancel_refunds job. Both ask under the cancel's own receipt, so Razorpay makes it once
// (docs/decisions/0100-a-refund-is-made-once.md).

import type { CallBudget } from "../../lib/call-budget.ts";
import type { Logger } from "../../log.ts";
import type { PaymentsProvider } from "../../providers/payments/index.ts";
import { refundTold } from "../messages/visit-messages.ts";
import { paymentsTab, type AlertOnce } from "../platform/alerts.ts";
import { ASKS, refundLeftToOps, refundReceipt } from "./refunds.ts";
import { settleDebt, type Debt } from "./system-refunds.ts";
import { rupees } from "@maneman/web-kit/money";

export interface RefundDeps {
  readonly payments: PaymentsProvider;
  readonly alertOnce: AlertOnce;
}

/** Who cancelled, as a refund's note and ops' alert name them. */
export type Canceller = "the client" | "ops";

/** A cancel's refund still to be asked of Razorpay. */
export interface OwedRefund {
  readonly changeId: string;
  readonly cancelledBy: Canceller;
  readonly appointmentId: string;
  readonly personId: string;
  readonly paymentId: string;
  /** In paise. */
  readonly amount: number;
}

/**
 * The refund asked for in the request that cancelled the visit: true once settled. On a failure, or where another
 * refund of the payment is being sent, it is left owed, for the cron's cancel_refunds job.
 */
export async function refundAtOnce({
  db,
  deps,
  owed,
  now,
  log,
}: {
  db: D1Database;
  deps: RefundDeps;
  owed: OwedRefund;
  now: Date;
  log: Logger;
}): Promise<boolean> {
  try {
    return await settleRefund({ db, deps, owed, now, log });
  } catch (error) {
    log.error("cancel_refund_owed", { appointment_id: owed.appointmentId, error });
    return false;
  }
}

/** The cancel ?9's refund is still to be settled. */
const STILL_OWED = `EXISTS (SELECT 1 FROM visit_changes c
  WHERE c.id = ?9 AND c.refund_settled_at IS NULL AND c.razorpay_refund_id IS NULL)`;

/**
 * Asks Razorpay for the refund, then marks it settled; false where another refund of the payment is being sent, and it
 * stays owed. One Razorpay refuses, or will not say it made, is left to ops, who are told first.
 */
async function settleRefund({
  db,
  deps,
  owed,
  now,
  log,
}: {
  db: D1Database;
  deps: RefundDeps;
  owed: OwedRefund;
  now: Date;
  log: Logger;
}): Promise<boolean> {
  const receipt = refundReceipt({ kind: "cancel", appointmentId: owed.appointmentId });
  const debt: Debt = {
    ...{ paymentId: owed.paymentId, key: receipt, amount: owed.amount, receipt },
    notes: { appointment_id: owed.appointmentId, reason: `cancelled by ${owed.cancelledBy}` },
    stillOwed: { sql: STILL_OWED, id: owed.changeId },
    settle: (refundId) => [
      db
        .prepare(
          `UPDATE visit_changes SET razorpay_refund_id = COALESCE(?1, razorpay_refund_id), refund_settled_at = ?2
           WHERE id = ?3`,
        )
        .bind(refundId, now.toISOString(), owed.changeId),
      refundTold(db, owed.appointmentId, ["cancel_confirmation", "visit_cancelled"], now),
    ],
    tell: async ({ outcome, amount, razorpayPaymentId, error }) => {
      log.error("cancel_refund_failed", { appointment_id: owed.appointmentId, outcome, error });
      const what = `${rupees(amount)} for visit ${owed.appointmentId}, cancelled by ${owed.cancelledBy}`;
      // Keyed on the visit, so ops are told once and a second refund by hand is not asked for.
      await deps.alertOnce({
        key: `cancel_refund_failed:${owed.appointmentId}`,
        ...refundLeftToOps(outcome, what, razorpayPaymentId, amount),
        link: paymentsTab(owed.personId),
      });
    },
  };
  return (await settleDebt(db, deps.payments, debt, now)).kind !== "waits";
}

const OWED_PER_PASS = 10;

/**
 * Cancels whose refund the request that cancelled them did not settle, oldest first, each asked for again and settled as
 * the request would have, while the run's budget has the calls a refund can make; one that throws, or still waits, is
 * left for the next run. Returns how many were settled.
 */
export async function settleOwedRefunds(
  db: D1Database,
  deps: RefundDeps & { readonly budget: CallBudget; readonly log: Logger },
  now: Date,
): Promise<number> {
  let settled = 0;
  for (const owed of await owedRefunds(db)) {
    if (!deps.budget.spend(ASKS)) break;
    if (await refundAtOnce({ db, deps, owed, now, log: deps.log })) settled += 1;
  }
  return settled;
}

/**
 * Refunds owed by cancels the request did not settle, of visits that are cancelled. One with a refund ID was refunded
 * by a Worker that did not yet mark refunds settled.
 */
async function owedRefunds(db: D1Database): Promise<OwedRefund[]> {
  const { results } = await db
    .prepare(
      `SELECT c.id, c.appointment_id, c.person_id, c.refund_amount, c.cancelled_by, c.payment_id
       FROM visit_changes c
         JOIN payments p ON p.id = c.payment_id
         JOIN appointments a ON a.id = c.appointment_id
       WHERE c.kind = 'cancelled' AND c.refund_settled_at IS NULL
         AND c.refund_amount > 0 AND c.razorpay_refund_id IS NULL AND a.status = 'cancelled'
       ORDER BY c.created_at LIMIT ?1`,
    )
    .bind(OWED_PER_PASS)
    .all<{
      id: string;
      appointment_id: string;
      person_id: string;
      refund_amount: number;
      cancelled_by: string | null;
      payment_id: string;
    }>();
  return results.map((row) => ({
    changeId: row.id,
    cancelledBy: row.cancelled_by === null ? "the client" : "ops",
    appointmentId: row.appointment_id,
    personId: row.person_id,
    paymentId: row.payment_id,
    amount: row.refund_amount,
  }));
}
