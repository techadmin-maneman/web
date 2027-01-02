// The words of the alerts about money: refunds and payments, Marketing's figures, the fit paid for before it starts,
// payment links and invoices. They are part of ALERT_WORDS (./alert-words.ts), held to the same rules.

import { rupees } from "@maneman/web-kit/money";

/** A refund Razorpay would not make, or would not say it made, for ops to settle by hand. */
interface RefundLeft {
  readonly outcome: "refused" | "unanswered";
  /** The amount and what it was for, as "Rs. 500 for visit …". */
  readonly what: string;
  readonly payment: string;
  readonly amount: number;
}

/** Why a visit's invoice is held as a draft in Books. */
export type DraftHeld = "price_differs" | "price_unknown" | "credit_missing";

/** Which figures Marketing could not read, and the answer that came instead. */
type MarketingUnread = { readonly error: string } & (
  { readonly figures: "visits" } | { readonly figures: "places" | "ads"; readonly platform: string }
);

/** " with custom orders CU-0042 and CU-0043"; nothing for none. */
const withOrders = (orders: readonly string[]): string =>
  orders.length === 0 ? "" : ` with custom order${orders.length === 1 ? "" : "s"} ${orders.join(" and ")}`;

export const MONEY_ALERT_WORDS = {
  // Refunds and payments.
  refund_left: (a: RefundLeft) =>
    a.outcome === "refused"
      ? `Refund payment ${a.payment} by hand in Razorpay, once: Razorpay refused the refund of ${a.what}.`
      : `Look at payment ${a.payment} in Razorpay first: Razorpay did not say whether it made the refund of ` +
        `${a.what}. Refund it by hand only if no refund of ${rupees(a.amount)} is there.`,
  /** A refund we owe and have not sent for an hour, still sent by itself once it can be: `what` with no ID in it. */
  refund_waiting: (a: {
    readonly what: string;
    readonly payment: string | null;
    /** The visit or the booking it is of, with its ID: "Visit …". */
    readonly about: string;
    /** The news whose message to the client waits for it too: ops cancelled their visit, or ruled on their no-show. */
    readonly untold: "cancelled" | "decision" | null;
  }) =>
    `Do not refund ${a.payment === null ? "" : `payment ${a.payment} `}by hand: the refund of ${a.what} has ` +
    (a.untold === "cancelled"
      ? "waited over an hour, and the client has not been told the visit is cancelled. It is tried again every 15 minutes. "
      : "waited over an hour, and is tried again every 15 minutes. ") +
    `Tell the developer if this is still open tomorrow. ` +
    `${a.untold === "decision" ? "The client has not been told the decision. " : ""}${a.about}.`,
  hold_refund_failed: (a: {
    readonly outcome: "refused" | "unanswered";
    readonly booking: string;
    readonly payment: string;
    readonly amount: number;
  }) =>
    a.outcome === "refused"
      ? `Refund payment ${a.payment} of ${rupees(a.amount)} from Razorpay's dashboard: Razorpay refused it. ` +
        `Booking ${a.booking}.`
      : `Look at payment ${a.payment} in Razorpay's dashboard first: Razorpay did not say whether it refunded its ` +
        `${rupees(a.amount)}. Refund it there only if no refund of ${rupees(a.amount)} shows. Booking ${a.booking}.`,
  /** No task lists a payment with no client, so there ops are sent to Razorpay itself. */
  refund_failed: (a: {
    readonly refund: string;
    readonly payment: string;
    readonly amount: number;
    readonly hasClient: boolean;
  }) =>
    (a.hasClient
      ? `Send what Payment to refund in Tasks says is left, from Razorpay's dashboard: Razorpay failed a refund of ` +
        `${rupees(a.amount)}. The client's app says it is being redone. `
      : `Look at the payment's refunds in Razorpay's dashboard, and send again what failed: Razorpay failed a refund of ` +
        `${rupees(a.amount)}, and no task lists a payment with no client. `) +
    `Refund ${a.refund} of payment ${a.payment}.`,
  second_capture: (a: {
    readonly order: string;
    readonly payment: string;
    readonly amount: number;
    readonly other: string;
  }) =>
    `Refund payment ${a.payment} of ${rupees(a.amount)} from Razorpay's dashboard: order ${a.order} was paid twice, ` +
    `after ${a.other}.`,
  paid_off_its_order: (a: {
    readonly payment: string;
    readonly amount: number;
    readonly order: string;
    readonly booking: string;
  }) =>
    `Refund payment ${a.payment} of ${rupees(a.amount)} from Razorpay's dashboard, or book the visit for the client: ` +
    `it was made on order ${a.order}, which booking ${a.booking} left when a discount code changed its price.`,
  hold_link_without_order: (a: { readonly booking: string; readonly payment: string }) =>
    `Book the visit for the client, or refund payment ${a.payment} in Razorpay's dashboard: they paid booking ` +
    `${a.booking}'s link, but Razorpay named no order for it, so nothing was booked.`,
  razorpay_catch_up_not_booked: (a: { readonly booking: string; readonly reason: string }) =>
    `Book the visit for the client, or refund the payment in Razorpay's dashboard: booking ${a.booking} is paid ` +
    `for, and could be neither booked nor refunded (${a.reason}).`,
  razorpay_catch_up_refused: (a: { readonly about: string; readonly reason: string }) =>
    `Look up ${a.about} in Razorpay's dashboard: Razorpay refused our question about it (${a.reason}), so the ` +
    `hourly catch-up passes it by until it is put right.`,
  ad_spend_unread: (a: { readonly account: string; readonly error: string }) =>
    `Import ${a.account}'s ad spend by CSV if this stays open: the ad account has given no figures for six hours. ` +
    `It is asked again every hour (${a.error}).`,
  /** Figures for Marketing not read for six hours: the site's visits, or an ad platform's ads or where they ran. */
  marketing_unread: (a: MarketingUnread) => {
    const platform = "platform" in a ? a.platform : "";
    const figures = {
      visits: "the site's visits from GA4",
      places: `where ${platform}'s ads ran`,
      ads: `${platform}'s ads`,
    }[a.figures];
    return `Marketing shows ${figures} as last read: they have not come for six hours (${a.error}).`;
  },
  payout_fee_unread: (a: { readonly payout: string; readonly amount: number; readonly why: string }) =>
    `Record Razorpay's fee on its payout of ${rupees(a.amount)} in Books by hand: its report of the payments in it has ` +
    `not given the fee in two days. Payout ${a.payout} (${a.why}). It is asked for no more.`,
  razorpay_payment_unheard: (a: {
    readonly next: string;
    readonly payment: string;
    readonly amount: number;
    readonly paidFor: string;
  }) =>
    `Check Razorpay's webhook (runbook, "Razorpay's webhook is not arriving"): payment ${a.payment} of ` +
    `${rupees(a.amount)} for ${a.paidFor} reached us only when we asked Razorpay. ${a.next}`,
  razorpay_refund_unheard: (a: { readonly payment: string; readonly refund: string }) =>
    `Check who refunded payment ${a.payment}: Razorpay refunded it (refund ${a.refund}) before we heard it was paid, ` +
    `so no visit was booked. If nobody here did, see the runbook, "Razorpay's webhook is not arriving".`,
  no_show_credit_not_back: (a: { readonly visit: string; readonly why: string }) =>
    `Settle visit ${a.visit}'s credit with the client by hand if they are owed one: its grant expired or was ` +
    `withdrawn, so it could not come back after the no-show ${a.why}. The client is told so.`,
  /** `what` is the payment, or what is left of it: "payment …", "Rs. 500 of payment …". */
  books_unapplied: (a: { readonly what: string; readonly books: string; readonly why: string }) =>
    `Refund ${a.what}, or keep it in Books as the client's credit: it has nothing to be set against (${a.why}). ` +
    `Books payment ${a.books}.`,
  /** A custom order's payment, whose fit's invoice was sent with no line for the order. */
  books_order_left_off: (a: {
    readonly payment: string;
    readonly order: string;
    readonly invoice: string;
    readonly books: string;
  }) =>
    `Invoice custom order ${a.order} in Books by hand, and set its payment ${a.payment} against it: its fit's invoice ` +
    `${a.invoice} was sent without it. Books payment ${a.books}.`,
  /** A payment refunded in part, none of it kept as a charge, which the sync sets against no invoice. */
  books_by_hand: (a: { readonly payment: string; readonly left: number; readonly books: string }) =>
    `Settle payment ${a.payment} in Books by hand: it was refunded in part, so the sync sets the ${rupees(a.left)} ` +
    `left against no invoice. Set it against its invoice, refund it, or keep it as the client's credit. ` +
    `Books payment ${a.books}.`,
  /** A payment the sync cannot record: it has no client of ours, or an erased one, so no customer in Books. */
  books_no_client: (a: {
    readonly payment: string;
    readonly reference: string;
    readonly amount: number;
    readonly refunded: number;
    readonly erased: boolean;
  }) =>
    `Record payment ${a.reference} of ${rupees(a.amount)} in Books by hand: ` +
    `${a.erased ? "its client was erased" : "it has no client"}, so the sync has no customer to record it under. ` +
    (a.refunded === 0 ? "" : `${rupees(a.refunded)} of it was refunded. `) +
    `Payment ${a.payment}.`,
  /** A refund of a payment recorded in Books by hand, which the sync cannot find there. */
  books_refund_no_client: (a: {
    readonly refund: string;
    readonly went: string;
    readonly amount: number;
    readonly payment: string;
  }) =>
    `Record the refund of ${rupees(a.amount)} of payment ${a.payment} in Books by hand, as the payment was: ` +
    `${a.went}. Refund ${a.refund}.`,

  // The fit paid for before it starts (docs/decisions/0358-the-fit-is-paid-before-it-starts.md).
  fit_unpaid: (a: { readonly visit: string; readonly product: string; readonly minutes: number }) =>
    `Call visit ${a.visit}'s technician, or the client: ${a.product} went to the client to approve and pay ` +
    `${String(a.minutes)} minutes ago and is not paid yet.`,
  fit_paid_off_order: (a: { readonly visit: string; readonly payment: string }) =>
    `Refund payment ${a.payment} in full: it was made on visit ${a.visit}'s order after its hair patch or code ` +
    `changed, or the visit closed, so it paid for nothing.`,

  // Payment links.
  payment_link_not_made: (a: {
    readonly visit: string;
    readonly product: string;
    readonly why: "unpriced" | "code_changing";
  }) =>
    a.why === "unpriced"
      ? `Price ${a.product} in the price book, then send the client a payment link from Razorpay's dashboard: the fit ` +
        `has no price for its day. Use the visit's reference, ${a.visit}.`
      : `Send the client a payment link from Razorpay's dashboard for the fit with ${a.product}: a discount code went ` +
        `on or came off each time theirs was written. Use the visit's reference, ${a.visit}.`,
  payment_link_stopped: (a: { readonly visit: string }) =>
    `Send the client a payment link from Razorpay's dashboard, if their Payments tab shows neither a payment nor a ` +
    `link for the visit just closed by hand. The visit's own link may not have been made. Use the visit's reference, ${a.visit}.`,
  payment_link_refused: (a: { readonly visit: string; readonly amount: number; readonly reason: string }) =>
    `Send the client a payment link of ${rupees(a.amount)} from Razorpay's dashboard: Razorpay would not make theirs ` +
    `(${a.reason}). Use the visit's reference, ${a.visit}.`,
  payment_link_failed: (a: { readonly visit: string; readonly times: number; readonly reason: string }) =>
    `Send the client a payment link from Razorpay's dashboard if they are waiting: Razorpay could not be asked for ` +
    `theirs ${String(a.times)} times (${a.reason}). Use the visit's reference, ${a.visit}.`,
  /** The links left open, or that Razorpay could not look for, of a visit paid by UPI or by another link. */
  paid_elsewhere_link: (a: {
    readonly visit: string;
    readonly links: readonly ({ readonly id: string } | { readonly reference: string })[];
    readonly reason: string;
  }) =>
    `Cancel any payment link still open for the visit in Razorpay's dashboard, and refund one payment if the client ` +
    `paid twice, unless one has gone back already: the visit was paid another way, and Razorpay did not confirm that ` +
    `its links are closed (${a.reason}). ` +
    `Links: ${a.links.map((each) => ("id" in each ? each.id : `reference ${each.reference}`)).join(", ")}. ` +
    `Visit ${a.visit}.`,
  paid_link_too: (a: { readonly visit: string; readonly link: string; readonly isPart: boolean }) =>
    (a.isPart
      ? `Refund what the client paid on a payment link, unless it has gone back already: they paid part of the link, ` +
        `and the whole price by UPI. Ask them not to pay the rest, as Razorpay does not cancel a link paid in part. `
      : `Refund one payment, unless one has gone back already: the client paid a payment link as well as by UPI. `) +
    `Payment link ${a.link}. Visit ${a.visit}.`,
  unserviced_link: (a: {
    readonly visit: string;
    readonly link: { readonly id: string } | { readonly reference: string };
    readonly reason: string;
  }) =>
    `Cancel ${"id" in a.link ? `payment link ${a.link.id}` : `the payment link with reference ${a.link.reference}`} ` +
    `in Razorpay's dashboard: visit ${a.visit} couldn't be serviced, so nothing is owed, and the link could not be ` +
    `cancelled here (${a.reason}). One that shows as paid needs nothing: its payment goes back by itself.`,
  erased_link: (a: { readonly link: string; readonly reason: string }) =>
    `Cancel payment link ${a.link} in Razorpay's dashboard: its client was erased, and it would not cancel ` +
    `(${a.reason}).`,
  custom_order_link: (a: { readonly order: string; readonly reason: string }) =>
    `Send custom order ${a.order}'s payment link again from the client's page: it could not be made (${a.reason}).`,
  custom_order_payment_stranded: (a: { readonly payment: string; readonly amount: number; readonly order: string }) =>
    `Refund payment ${a.payment} of ${rupees(a.amount)} from the client's Payments: it came in for custom order ` +
    `${a.order}, which was cancelled or already paid.`,
  custom_order_po_not_drafted: (a: { readonly order: string }) =>
    `Order custom order ${a.order}'s hair patch from Purchasing by hand: it is paid, and its purchase order could not ` +
    "be drafted.",
  custom_order_link_not_cancelled: (a: { readonly order: string; readonly link: string }) =>
    `Cancel payment link ${a.link} in Razorpay's dashboard: custom order ${a.order} is cancelled. If the client ` +
    "pays it first, refund them from their Payments.",

  // Invoices.
  invoice_draft: (a: {
    readonly invoice: string;
    readonly visit: string;
    readonly held: DraftHeld;
    readonly total: number;
    readonly soldFor: number;
    /** The custom orders fitted at the visit, "CU-0042", each a line of its own on the invoice. */
    readonly orders: readonly string[];
  }) =>
    ({
      price_differs: `Correct invoice ${a.invoice} in Books to ${rupees(a.soldFor)}, what the visit was sold for${withOrders(a.orders)}: it totals ${rupees(a.total)}, so it is held as a draft until it matches.`,
      price_unknown: `Check invoice ${a.invoice}'s ${rupees(a.total)} in Books and send it there: nothing here says what the visit was sold for.`,
      credit_missing: `Charge, send or delete draft invoice ${a.invoice} in Books: the visit was booked on a referral credit the client no longer had, so nothing paid for it.`,
    })[a.held] + ` Visit ${a.visit}.`,
  invoice_not_sent: (a: { readonly invoice: string; readonly visit: string }) =>
    `Send invoice ${a.invoice} in Books: Books would not mark it sent, so the client cannot open it. Visit ${a.visit}.`,
  invoice_hand_made: (a: { readonly invoice: string; readonly visit: string }) =>
    `Send invoice ${a.invoice} in Books: it was made there by hand, and is still a draft an hour after the visit. ` +
    `Visit ${a.visit}.`,
  invoice_void: (a: { readonly invoice: string; readonly visit: string }) =>
    `Raise a new invoice in Books if visit ${a.visit} still owes one: invoice ${a.invoice} is void.`,
  invoice_undecided: (a: { readonly visit: string }) =>
    `Find out what was fitted, then bill the visit in Books by hand: it closed as done with no hair patch recorded, ` +
    `so its client was not asked to pay and it is not invoiced. Visit ${a.visit}.`,
  invoice_unpriced: (a: { readonly visit: string }) =>
    `Raise visit ${a.visit}'s invoice in Books by hand: the price book has no price for its day.`,
  invoice_untaxed: (a: { readonly visit: string }) =>
    `Set the price of visit ${a.visit} with its GST in Settings (a first fit's hair patch, a replacement's ` +
    `replacement): the price book has it with none. The visit is invoiced at that GST, at what it was sold for, ` +
    `from the day the price applies.`,
  invoice_refused: (a: { readonly visit: string; readonly said: string }) =>
    `Raise visit ${a.visit}'s invoice in Books by hand, or correct what Books refused: "${a.said}".`,
  invoice_failed: (a: { readonly visit: string; readonly times: number; readonly reason: string }) =>
    `Raise visit ${a.visit}'s invoice in Books by hand if it is wanted now: it failed ${String(a.times)} times ` +
    `(${a.reason}).`,
} as const;
