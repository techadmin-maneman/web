// A refund the system owes, sent under the same claim as one from the console's drawer (./refund-asks.ts), so one waits
// for another of its payment (docs/decisions/0100-a-refund-is-made-once.md). One that waits stays owed, and the cron's
// cancel_refunds job asks again.

import type { PaymentsProvider } from "../../providers/payments/index.ts";
import { resolveAlertStatement } from "../platform/alerts.ts";
import {
  anotherUnanswered,
  beforeAsking,
  claimForSystem,
  endRefundAsk,
  mayBeMade,
  type BeforeAsking,
  type SystemAsk,
} from "./refund-asks.ts";
import { askRefund, refundReceipt, type RefundOutcome } from "./refunds.ts";

/** Money the system owes back, and how it is settled once it is sent or left to Finance. */
export interface Debt {
  readonly paymentId: string;
  readonly key: string;
  /** In paise; what is left of the payment where that is less. */
  readonly amount: number;
  /** Its own receipt; null for the payment's, as all that is left goes under. */
  readonly receipt: string | null;
  readonly notes: Readonly<Record<string, string>>;
  readonly stillOwed: SystemAsk["stillOwed"];
  /** It was asked for before asks were kept, and may have been made. */
  readonly askedBefore?: boolean;
  /** Settles it, and lets go what waited on that. */
  readonly settle: (refundId: string | null) => readonly D1PreparedStatement[];
  /** Written with it once all it owes is on its way back, by it or before it. */
  readonly sent?: D1PreparedStatement;
  /** Finance told of one Razorpay did not make, before it is settled. */
  readonly tell: (left: RefundLeft) => Promise<void>;
}

export interface RefundLeft {
  readonly outcome: "refused" | "unanswered";
  readonly amount: number;
  readonly receipt: string;
  readonly razorpayPaymentId: string;
  readonly error: unknown;
}

export type Settled =
  | { readonly kind: "refunded"; readonly amount: number }
  /** Nothing is left of the payment to send. */
  | { readonly kind: "nothing_left" }
  | { readonly kind: "left_to_finance"; readonly left: RefundLeft }
  /** Another refund of the payment is or may be on its way: still owed. */
  | { readonly kind: "waits" };

/** The alert of a debt that has waited too long, by the debt's key: over once it is sent or left to Finance. */
export const waitingAlert = (key: string): string => `refund_waiting:${key}`;

/**
 * Asks for the refund under the payment's claim; null, with nothing asked, where another refund of it is or may be on
 * its way. `ended` lets the payment go, to be written with what the caller keeps of the answer: none where Razorpay
 * gave no answer, or made it by an earlier ask, as the payment is then held until its webhook is likely in.
 */
export async function askWhereFree(
  db: D1Database,
  payments: PaymentsProvider,
  ask: SystemAsk & { readonly before: BeforeAsking; readonly notes: Debt["notes"]; readonly askedBefore?: boolean },
  now: Date,
): Promise<{ readonly outcome: RefundOutcome; readonly ended: readonly D1PreparedStatement[] } | null> {
  const { paymentId, key, amount, receipt, notes, before } = ask;
  // Read before the claim, whose own ask has no answer yet.
  const askedBefore =
    ask.askedBefore === true ||
    (before.receipt !== null && before.answer === null) ||
    (await mayBeMade(db, paymentId, receipt));
  if (!(await claimForSystem(db, ask, now))) return null;
  const outcome = await askRefund(
    payments,
    before.razorpay_payment_id,
    { amount, receipt, notes },
    { askedBefore, record: { db, now } },
  );
  if (outcome.kind === "unanswered") return { outcome, ended: [] };
  if (outcome.kind === "refunded") {
    return { outcome, ended: outcome.refundId === null ? [] : [endRefundAsk(db, { key, at: now, answer: "made" })] };
  }
  const ended = [endRefundAsk(db, { key, at: now, answer: "refused" })];
  // Read as the answer comes: another ask may have gone unanswered meanwhile, and be why this one was refused.
  return (await anotherUnanswered(db, paymentId, key))
    ? { outcome: { kind: "unanswered", error: outcome.error }, ended }
    : { outcome, ended };
}

/** Whether a refund of the payment, of the sum the debt's last ask was for, has failed since it was asked. */
const failedSince = async (db: D1Database, paymentId: string, last: BeforeAsking): Promise<boolean> =>
  (await db
    .prepare(
      `SELECT 1 FROM refunds
       WHERE payment_id = ?1 AND status = 'failed' AND amount = ?2 AND updated_at >= ?3 LIMIT 1`,
    )
    .bind(paymentId, last.asked, last.asked_at)
    .first()) !== null;

/**
 * Sends what is owed and settles it. The ask ends in the batch that settles the debt, after Finance are told, so no
 * other run asks for one that is theirs. One with no answer is not ended: it holds the payment until its webhook is
 * likely in.
 */
export async function settleDebt(db: D1Database, payments: PaymentsProvider, debt: Debt, now: Date): Promise<Settled> {
  const before = await beforeAsking(db, debt.paymentId, debt.key);
  const amount = before === null ? 0 : Math.min(debt.amount, before.amount - before.sent);
  const over = resolveAlertStatement(db, waitingAlert(debt.key), now);
  const sent = debt.sent === undefined ? [] : [debt.sent];
  // Made by an earlier ask of this debt, whose webhook has said so.
  if (before === null || before.answer === "made" || amount <= 0) {
    // One made and since failed is not on its way.
    const onItsWay = before === null || amount <= 0 || !(await failedSince(db, debt.paymentId, before));
    await db.batch([...debt.settle(null), over, ...(onItsWay ? sent : [])]);
    return before?.answer === "made"
      ? { kind: "refunded", amount: before.asked ?? debt.amount }
      : { kind: "nothing_left" };
  }
  // One cut off is asked again under the receipt it had, as it may have been made.
  const cutOff = before.receipt !== null && before.answer === null;
  const receipt =
    debt.receipt ??
    (cutOff ? before.receipt : refundReceipt({ kind: "payment", paymentId: debt.paymentId, held: before.held }));
  const { paymentId, key, stillOwed, notes, askedBefore } = debt;
  const ask = { paymentId, key, amount, receipt, before, stillOwed, notes, ...(askedBefore ? { askedBefore } : {}) };
  const asked = await askWhereFree(db, payments, ask, now);
  if (asked === null) return { kind: "waits" };

  const { outcome, ended } = asked;
  if (outcome.kind === "refunded") {
    await db.batch([...ended, ...debt.settle(outcome.refundId), over, ...sent]);
    return { kind: "refunded", amount };
  }
  const left: RefundLeft = {
    outcome: outcome.kind,
    ...{ amount, receipt, razorpayPaymentId: before.razorpay_payment_id, error: outcome.error },
  };
  await debt.tell(left);
  await db.batch([...ended, ...debt.settle(null), over]);
  return { kind: "left_to_finance", left };
}
