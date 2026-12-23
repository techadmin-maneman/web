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
  type SystemAsk,
} from "./refund-asks.ts";
import { askRefund, refundReceipt } from "./refunds.ts";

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
  readonly settle: (refundId: string | null) => D1PreparedStatement;
  /** Written with it once the payment is on its way back whole, or nothing was left to send. */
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
    await db.batch([debt.settle(null), over, ...sent]);
    return before?.answer === "made" ? { kind: "refunded", amount: debt.amount } : { kind: "nothing_left" };
  }
  // One cut off is asked again under the receipt it had, as it may have been made.
  const cutOff = before.receipt !== null && before.answer === null;
  const receipt =
    debt.receipt ??
    (cutOff ? before.receipt : refundReceipt({ kind: "payment", paymentId: debt.paymentId, held: before.held }));
  const { paymentId, key, stillOwed } = debt;
  // Read before the claim, whose own ask has no answer yet.
  const askedBefore = cutOff || debt.askedBefore === true || (await mayBeMade(db, paymentId, receipt));
  if (!(await claimForSystem(db, { paymentId, key, amount, receipt, before, stillOwed }, now)))
    return { kind: "waits" };

  const outcome = await askRefund(
    payments,
    before.razorpay_payment_id,
    { amount, receipt, notes: debt.notes },
    { askedBefore, record: { db, now } },
  );
  const refundId = outcome.kind === "refunded" ? outcome.refundId : null;
  if (outcome.kind === "refunded") {
    const ended = refundId === null ? [] : [endRefundAsk(db, { key, at: now, answer: "made" })];
    await db.batch([...ended, debt.settle(refundId), over, ...sent]);
    return { kind: "refunded", amount };
  }
  // Read as the answer comes: another ask may have gone unanswered meanwhile.
  const doubted = outcome.kind === "unanswered" || (await anotherUnanswered(db, paymentId, key));
  const left: RefundLeft = {
    outcome: doubted ? "unanswered" : "refused",
    ...{ amount, receipt, razorpayPaymentId: before.razorpay_payment_id, error: outcome.error },
  };
  await debt.tell(left);
  const ended = outcome.kind === "refused" ? [endRefundAsk(db, { key, at: now, answer: "refused" })] : [];
  await db.batch([...ended, debt.settle(null), over]);
  return { kind: "left_to_finance", left };
}
