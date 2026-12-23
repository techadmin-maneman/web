// A refund, made once however often it is asked for (docs/decisions/0100-a-refund-is-made-once.md). Each carries a
// receipt that no other refund of its payment carries, and Razorpay refuses a second refund under a receipt, so a
// refund whose answer never came can be asked for again without paying the client twice.

import type { PaymentsProvider, RefundAsked } from "../../providers/payments/index.ts";
import { PaymentUnanswered } from "../../providers/provider-error.ts";
import { ALERT_WORDS } from "../../config/alert-words.ts";
import { paidOutsideRazorpay } from "../../policy/upi.ts";
import type { RaisedAlert } from "../platform/alerts.ts";
import { askHeardOf } from "./refund-asks.ts";

/** The most calls a refund makes: asked once, and once more at once when the first gave no answer. */
export const ASKS = 2;

/** What a refund is for: each has one receipt, so each is made once. */
type RefundFor =
  | { readonly kind: "hold"; readonly holdId: string }
  | { readonly kind: "cancel"; readonly appointmentId: string }
  | {
      readonly kind: "no_show";
      readonly why: "waived" | "charged" | "refunded on dispute";
      readonly appointmentId: string;
    }
  /**
   * All that is left of a payment, and how many refunds of it are held by then: Razorpay takes a receipt once, a refund
   * it took and failed later included, so the next has another.
   */
  | { readonly kind: "payment"; readonly paymentId: string; readonly held?: number }
  /** Part of a payment refunded by ops, under the key the console's drawer made once, when it opened. */
  | { readonly kind: "payment_part"; readonly key: string }
  /** A custom order refunded in full (./custom-order-refunds.ts). */
  | { readonly kind: "custom_order"; readonly orderId: string }
  /** A one visit's fit paid for before it started, then decided against (./fit-approvals.ts). */
  | { readonly kind: "not_fitted"; readonly appointmentId: string }
  /** An add-on paid for with its visit at booking, taken off it (./add-on-taken-off.ts): a hash of visit and add-on. */
  | { readonly kind: "add_on"; readonly key: string };

const NO_SHOW_RECEIPTS = { waived: "nw", charged: "nc", "refunded on dispute": "nd" } as const;

const ADD_ON_RECEIPT = "ao";

/**
 * What the refund under the receipt gave back, as `refunds.gave_back` keeps it, told by the receipt's first letters. An
 * add-on's and a dispute's are each owed for themselves; every other is worked out from what is left of the payment,
 * so it makes good one that failed before it (./payment-refunds.ts).
 */
export function gaveBack(receipt: string | null | undefined): "add_on" | "dispute" | "other" {
  if (receipt?.startsWith(`${ADD_ON_RECEIPT}-`) === true) return "add_on";
  if (receipt?.startsWith(`${NO_SHOW_RECEIPTS["refunded on dispute"]}-`) === true) return "dispute";
  return "other";
}

/** The refund's receipt: a letter or two for what it is for, then its ID, within the 40 characters a receipt takes. */
export function refundReceipt(refund: RefundFor): string {
  switch (refund.kind) {
    case "hold":
      return `h-${refund.holdId}`;
    case "cancel":
      return `c-${refund.appointmentId}`;
    case "no_show":
      return `${NO_SHOW_RECEIPTS[refund.why]}-${refund.appointmentId}`;
    case "payment":
      return `p${refund.held ? String(refund.held) : ""}-${refund.paymentId}`;
    case "payment_part":
      return `pp-${refund.key}`;
    case "custom_order":
      return `co-${refund.orderId}`;
    case "not_fitted":
      return `nf-${refund.appointmentId}`;
    case "add_on":
      return `${ADD_ON_RECEIPT}-${refund.key}`;
  }
}

export type RefundOutcome =
  /** Made now, or by an earlier ask under the same receipt, whose refund ID we do not have. */
  | { readonly kind: "refunded"; readonly refundId: string | null }
  | { readonly kind: "refused"; readonly error: unknown }
  /** Razorpay did not say, so the refund may have been made; asking again under its receipt stays safe. */
  | { readonly kind: "unanswered"; readonly error: unknown };

/** Where a refund Razorpay takes is written down, and when. */
export interface RefundRecord {
  readonly db: D1Database;
  readonly now: Date;
}

/**
 * A refund Razorpay took, kept as on its way from that moment, so what is left of the payment counts it before its
 * webhook lands; the webhook then finds the row by its refund ID and moves it on (recordRefund, ./payments.ts). Where
 * the webhook came first, its row only learns what the refund was for.
 */
async function recordAsked(record: RefundRecord, razorpayPaymentId: string, refundId: string, asked: RefundAsked) {
  const at = record.now.toISOString();
  const refund = record.db
    .prepare(
      `INSERT INTO refunds (id, payment_id, razorpay_refund_id, amount, status, created_at, updated_at, gave_back)
       SELECT ?1, p.id, ?2, ?3, 'created', ?4, ?4, ?6 FROM payments p WHERE p.razorpay_payment_id = ?5
       ON CONFLICT (razorpay_refund_id) DO UPDATE SET gave_back = excluded.gave_back`,
    )
    .bind(crypto.randomUUID(), refundId, asked.amount, at, razorpayPaymentId, gaveBack(asked.receipt));
  await record.db.batch([refund, askHeardOf(record.db, razorpayPaymentId, asked.receipt, at)]);
}

/** Razorpay made the refund, and writing it down failed. */
export class RefundNotKept extends Error {
  override readonly name = "RefundNotKept";
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
  }
}

/**
 * Asks for a refund, and asks once more at once if Razorpay gave no answer. A refusal after no answer is not taken
 * as one, since Razorpay may refuse a payment already refunded before it reads the receipt. Nor is one when the
 * refund was `askedBefore`, by a request whose outcome is not known.
 *
 * A refund Razorpay made is written down after its answer, outside the asking: should that write fail, a
 * RefundNotKept goes up, never read as Razorpay refusing a refund it made, and the refund stays owed to be asked for again
 * under the same receipt, which Razorpay answers with the refund already made.
 */
export async function askRefund(
  payments: PaymentsProvider,
  paymentId: string,
  refund: RefundAsked,
  options: { readonly askedBefore?: boolean; readonly record: RefundRecord },
): Promise<RefundOutcome> {
  // Never through Razorpay: it holds no such payment. Ops refund it by UPI from the bank, as the refusal's alert says.
  if (paidOutsideRazorpay(paymentId)) return { kind: "refused", error: new Error("paid by UPI: refund it by UPI") };
  const made = await askRazorpay(payments, paymentId, refund, options.askedBefore ?? false);
  if (made.kind === "refunded" && made.refundId !== null) {
    try {
      await recordAsked(options.record, paymentId, made.refundId, refund);
    } catch (error) {
      throw new RefundNotKept(error);
    }
  }
  return made;
}

/** Razorpay's answer to the refund, asked once more at once when the first gave none. */
async function askRazorpay(
  payments: PaymentsProvider,
  paymentId: string,
  refund: RefundAsked,
  askedBefore: boolean,
): Promise<RefundOutcome> {
  let unanswered = askedBefore;
  let lastError: unknown = null;
  for (let asked = 0; asked < ASKS; asked += 1) {
    try {
      return { kind: "refunded", refundId: (await payments.refund(paymentId, refund)).id };
    } catch (error) {
      lastError = error;
      if (!(error instanceof PaymentUnanswered) && !unanswered) return { kind: "refused", error };
      unanswered = true;
    }
  }
  return { kind: "unanswered", error: lastError };
}

/**
 * The alert of a payment's refund Razorpay did not make. One it never answered has an alert of its own, by its receipt:
 * it may have been made, and a later refund of the same payment refused would otherwise be told in its place.
 */
export const paymentRefundAlert = (outcome: "refused" | "unanswered", paymentId: string, receipt: string): string =>
  `payment_refund:${paymentId}${outcome === "unanswered" ? `:${receipt}` : ""}`;

/**
 * What ops are told to do with a refund Razorpay did not make, or would not say it made, for the alert raised of it.
 * `what` is the amount and the visit, as "Rs. 500 for visit …".
 */
export function refundLeftToOps(
  outcome: "refused" | "unanswered",
  what: string,
  paymentId: string,
  amount: number,
): Pick<RaisedAlert, "message" | "unanswered"> {
  return {
    message: ALERT_WORDS.refund_left({ outcome, what, payment: paymentId, amount }),
    unanswered: outcome === "unanswered",
  };
}
