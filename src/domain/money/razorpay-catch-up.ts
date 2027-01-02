// What Razorpay's webhook never told us. The webhook is how we hear of a payment; when it stops arriving, a client's
// money would sit in Razorpay with nothing booked and nothing refunded. So the cron asks Razorpay about each payment we
// may have missed:
//
// - a hold paid at Checkout and never confirmed, once its grace has passed and the webhook has had a quarter of an
//   hour more, until three days after it ran out;
// - a hold paid for by a payment link, from an hour after it was made until three days after it ran out; one whose
//   link Razorpay could not say it had made is looked for by its reference, and let go where there is none;
// - a one visit's payment link, from an hour after it was sent until a week after it was made;
// - a one visit's fit to be paid in the app, its order made and unpaid, from a quarter of an hour on, for three days
//   (docs/decisions/0358-the-fit-is-paid-before-it-starts.md). An order let go since is not asked about.
//
// Each is asked about at most once an hour, holds and links taking turns while the run's calls last. A payment found
// is recorded as its webhook would have recorded it, a hold it paid for goes to be booked, or refunded if its time has
// gone, and ops are told once for each payment we had not heard of.

import { fitPaid } from "./fit-approvals.ts";
import type { CallBudget } from "../../lib/call-budget.ts";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../../lib/durations.ts";
import { failureReason, type Logger } from "../../log.ts";
import type { PaymentsProvider } from "../../providers/payments/index.ts";
import { ProviderError } from "../../providers/provider-error.ts";
import type { RazorpayPayment, RazorpayPaymentLink } from "../../providers/payments/razorpay.ts";
import { paymentsTab, type AlertOnce, type ResolveAlert } from "../platform/alerts.ts";
import { recordBookingConsents } from "../privacy/booking-consents.ts";
import { customOrderNumber, customOrderPaid } from "./custom-order-links.ts";
import { linkPaid, tellIfPaidByUpiToo } from "./payment-links-paid.ts";
import { refundIfUnserviced } from "./visit-given-back.ts";
import { refundIfTakenOff } from "./add-on-taken-off.ts";
import { recordPayment } from "./payments.ts";
import { catchUpSettlements, readSettlementFees } from "./razorpay-settlements.ts";
import { ASKS } from "./refunds.ts";
import { graceEnds } from "../booking/hold-stages.ts";
import { letHeldBookingGo, LINK_NOT_MADE, linkNow } from "../booking/held-bookings.ts";
import { cancelUnkept, recordHoldLinkPaid } from "../booking/hold-link.ts";
import { PAYMENT_TAKEN, statusIn } from "../../config/statuses.ts";
import { ALERT_WORDS } from "../../config/alert-words.ts";

/** The job runs each quarter hour; only the hour's first run reads Razorpay's settlements. */
const SETTLEMENTS_READ_BEFORE_MINUTE = 15;

/** Holds asked about in one run at most, and one visit's links the same. */
const CHECKS_PER_PASS = 5;

/** Reading a Checkout order's payments is one call; a link is read first, so two. */
const CALLS_PER_ORDER = 1;
const CALLS_PER_LINK = 2;
/** Looking for a link by its reference. */
const CALLS_PER_SEARCH = 1;

/** How long the webhook has, after a Checkout hold's grace ends, before Razorpay is asked. */
const WEBHOOK_WAIT_MS = 15 * MINUTE_MS;
/** How long after a link is sent before Razorpay is asked about it. */
const LINK_WAIT_MS = HOUR_MS;
/** How long after a hold runs out it is still asked about. */
const HOLD_ASKED_FOR_MS = 3 * DAY_MS;
/** How long after a one visit's link is made it is still asked about. */
const LINK_ASKED_FOR_MS = 7 * DAY_MS;
/** How often one hold or link is asked about. */
const ASKED_EVERY_MS = HOUR_MS;

const REQUEST_ID = "razorpay-catch-up";

/** What follows a payment found, as ops read it: for a hold, and for a one visit's link. */
const BOOKING_FOLLOWS = "It is recorded now, and the visit is booked, or refunded if its time has gone.";
const RECORDED = "It is recorded now as the visit's payment.";
const CUSTOM_ORDER_FOLLOWS = "It is recorded now, and the supplier's order drafted.";
const FIT_PAID_FOR_NOTHING = "It is recorded now, and paid for nothing, as the visit had closed: refund it.";

interface CatchUpDeps {
  readonly payments: PaymentsProvider;
  readonly alertOnce: AlertOnce;
  readonly resolveAlert: ResolveAlert;
  readonly log: Logger;
  readonly hashSalt: string;
  /** Books a hold whose payment is now recorded, or refunds it if the payment came too late; throws when it cannot. */
  readonly book: (holdId: string) => Promise<unknown>;
}

interface HoldToAsk {
  readonly id: string;
  readonly person_id: string;
  readonly razorpay_order_id: string | null;
  /** Razorpay's ID for its payment link; null for a hold paid at Checkout, and where we never heard of the link. */
  readonly payment_link_id: string | null;
  /** What a link we never heard of, if one was made, is under; null where there is none to look for. */
  readonly unheard_reference: string | null;
}

interface LinkToAsk {
  readonly id: string;
  readonly appointment_id: string;
  readonly person_id: string | null;
  readonly razorpay_link_id: string;
}

interface FitToAsk {
  readonly appointment_id: string;
  readonly person_id: string;
  readonly razorpay_order_id: string;
}

interface CustomOrderToAsk {
  readonly id: string;
  readonly number: number;
  readonly person_id: string;
  readonly razorpay_link_id: string;
}

/** A link Razorpay holds as paid, and the payment that paid it. */
interface FoundPaid {
  readonly link: RazorpayPaymentLink;
  readonly payment: RazorpayPayment;
  readonly orderId: string;
}

/** One question for Razorpay: the calls it may take, and asking it, which answers whether a payment was found. */
interface Question {
  /** What is asked about, as ops are told of it: "hold <id>", "link <id>" or "custom order CU-0042". */
  readonly about: string;
  readonly calls: number;
  readonly ask: () => Promise<boolean>;
}

/** Asks Razorpay what its webhook may have missed, as far as the run's calls allow. Answers how many payments it found. */
export async function catchUpWithRazorpay(
  db: D1Database,
  deps: CatchUpDeps,
  budget: CallBudget,
  now: Date,
): Promise<number> {
  // The last week's settlements to the bank, which the webhook may also have missed, then the fee of each kept without
  // one: in the hour's first run, and a failure waits for the next hour rather than ending this run's questions.
  if (now.getUTCMinutes() < SETTLEMENTS_READ_BEFORE_MINUTE && budget.spend(1)) {
    await catchUpSettlements(db, deps.payments, now).catch((error: unknown) => {
      deps.log.warn("razorpay_settlements_unread", { error: failureReason(error, 200) });
    });
    await readSettlementFees(db, deps, budget, now);
  }
  const aboutHolds = (await holdsToAsk(db, now)).map((hold): Question => ({
    about: `hold ${hold.id}`,
    calls: callsForHold(hold),
    ask: () => askAboutHold(db, deps, hold, now),
  }));
  const aboutLinks = (await linksToAsk(db, now)).map((link): Question => ({
    about: `link ${link.id}`,
    calls: CALLS_PER_LINK,
    ask: () => askAboutLink(db, deps, link, now),
  }));
  const aboutCustomOrders = (await customOrdersToAsk(db, now)).map((order): Question => ({
    about: `custom order ${customOrderNumber(order.number)}`,
    calls: CALLS_PER_LINK,
    ask: () => askAboutCustomOrder(db, deps, order, now),
  }));
  const aboutFits = (await fitsToAsk(db, now)).map((fit): Question => ({
    about: `fit ${fit.appointment_id}`,
    calls: CALLS_PER_ORDER,
    ask: () => askAboutFit(db, deps, fit, now),
  }));
  let found = 0;
  for (const question of takingTurns(aboutHolds, aboutLinks, aboutCustomOrders, aboutFits)) {
    if (!budget.spend(question.calls)) return found;
    if (await askedAlone(deps, question)) found += 1;
  }
  return found;
}

/**
 * One question asked on its own: each is marked asked before Razorpay is read, so one that fails waits its hour, and
 * the pass goes on to the rest. Razorpay refusing one (a link it no longer knows) is told to ops once; a failure of
 * Razorpay itself ends the pass, as the next questions would meet it too.
 */
async function askedAlone(deps: CatchUpDeps, question: Question): Promise<boolean> {
  try {
    return await question.ask();
  } catch (error) {
    if (!(error instanceof ProviderError) || !error.refusal) throw error;
    deps.log.warn("razorpay_catch_up_refused", { about: question.about, status: error.status });
    await deps.alertOnce({
      key: `razorpay_catch_up:${question.about}`,
      message: ALERT_WORDS.razorpay_catch_up_refused({ about: question.about, reason: error.said }),
    });
    return false;
  }
}

/** A hold, then a link, then a custom order, and so on, so that no kind takes every call of a run while the rest wait. */
function takingTurns(...kinds: readonly (readonly Question[])[]): Question[] {
  const turns: Question[] = [];
  const longest = Math.max(0, ...kinds.map((kind) => kind.length));
  for (let index = 0; index < longest; index += 1) {
    for (const kind of kinds) {
      const question = kind[index];
      if (question !== undefined) turns.push(question);
    }
  }
  return turns;
}

/** Reading the hold's order or link, and the refund a payment made too late is given back by. */
function callsForHold(hold: HoldToAsk): number {
  if (hold.unheard_reference !== null) return CALLS_PER_SEARCH + CALLS_PER_LINK + ASKS;
  return (hold.payment_link_id === null ? CALLS_PER_ORDER : CALLS_PER_LINK) + ASKS;
}

const before = (now: Date, ms: number) => new Date(now.getTime() - ms).toISOString();

/** Holds never confirmed whose payment Razorpay may hold, those never asked about first, then the least lately asked. */
async function holdsToAsk(db: D1Database, now: Date): Promise<HoldToAsk[]> {
  const { results } = await db
    .prepare(
      `SELECT h.id, h.person_id, h.razorpay_order_id, h.payment_link_id,
         CASE WHEN h.pay_by_link = 1 AND h.payment_link_id IS NULL THEN h.reference END AS unheard_reference
       FROM slot_holds h
       WHERE h.confirmed_at IS NULL AND h.expires_at > ?1
         AND (h.payment_checked_at IS NULL OR h.payment_checked_at <= ?2)
         AND ((h.pay_by_link = 0 AND h.razorpay_order_id IS NOT NULL AND ${graceEnds("h")} <= ?3)
           OR (h.pay_by_link = 1 AND COALESCE(h.payment_link_id, h.reference) IS NOT NULL AND h.created_at <= ?4))
       ORDER BY h.payment_checked_at IS NOT NULL, h.payment_checked_at, h.expires_at
       LIMIT ?5`,
    )
    .bind(
      before(now, HOLD_ASKED_FOR_MS),
      before(now, ASKED_EVERY_MS),
      before(now, WEBHOOK_WAIT_MS),
      before(now, LINK_WAIT_MS),
      CHECKS_PER_PASS,
    )
    .all<HoldToAsk>();
  return results;
}

/** One visit's links sent and unpaid, those never asked about first, then the least lately asked. */
async function linksToAsk(db: D1Database, now: Date): Promise<LinkToAsk[]> {
  const { results } = await db
    .prepare(
      `SELECT l.id, coalesce(l.appointment_id, l.add_on_appointment_id) AS appointment_id, a.person_id,
         l.razorpay_link_id
       FROM payment_links l JOIN appointments a ON (a.id = l.appointment_id OR a.id = l.add_on_appointment_id)
       WHERE l.paid_at IS NULL AND l.created_at > ?1 AND l.razorpay_link_id IS NOT NULL AND l.sent_at <= ?2
         AND (l.payment_checked_at IS NULL OR l.payment_checked_at <= ?3)
       ORDER BY l.payment_checked_at IS NOT NULL, l.payment_checked_at, l.created_at
       LIMIT ?4`,
    )
    .bind(before(now, LINK_ASKED_FOR_MS), before(now, LINK_WAIT_MS), before(now, ASKED_EVERY_MS), CHECKS_PER_PASS)
    .all<LinkToAsk>();
  return results;
}

/** Fits whose order is made and unpaid, those never asked about first, then the least lately asked. */
async function fitsToAsk(db: D1Database, now: Date): Promise<FitToAsk[]> {
  const { results } = await db
    .prepare(
      `SELECT f.appointment_id, a.person_id, f.razorpay_order_id
       FROM fit_approvals f JOIN appointments a ON a.id = f.appointment_id
       WHERE f.state = 'asked' AND f.razorpay_order_id IS NOT NULL AND f.updated_at <= ?1 AND f.updated_at > ?2
         AND (f.caught_up_at IS NULL OR f.caught_up_at <= ?3)
       ORDER BY f.caught_up_at IS NOT NULL, f.caught_up_at, f.updated_at
       LIMIT ?4`,
    )
    .bind(before(now, WEBHOOK_WAIT_MS), before(now, HOLD_ASKED_FOR_MS), before(now, ASKED_EVERY_MS), CHECKS_PER_PASS)
    .all<FitToAsk>();
  return results;
}

/** A fit's order paid: recorded as the webhook would, the fit's approval paid, and ops told of a payment unheard. */
async function askAboutFit(db: D1Database, deps: CatchUpDeps, fit: FitToAsk, now: Date): Promise<boolean> {
  const { appointment_id: appointmentId, razorpay_order_id: orderId } = fit;
  await db
    .prepare("UPDATE fit_approvals SET caught_up_at = ?2 WHERE appointment_id = ?1")
    .bind(appointmentId, now.toISOString())
    .run();
  const captures = await capturesNotHeard(db, deps.payments, orderId);
  const notes = { fit_approval: appointmentId, appointment_id: appointmentId, person_id: fit.person_id };
  for (const payment of captures) {
    await recordPayment({ db, payment: { ...payment, notes }, status: "captured", hashSalt: deps.hashSalt, now });
    const paidAt = new Date(payment.created_at * 1000).toISOString();
    const paid = await fitPaid(db, { appointmentId, orderId, razorpayPaymentId: payment.id, paidAt }, now);
    const next = paid === "paid" ? RECORDED : FIT_PAID_FOR_NOTHING;
    await tellFound(deps, { payment, paidFor: `visit ${appointmentId}`, personId: fit.person_id, next });
  }
  return captures.length > 0;
}

/** Custom orders whose link is sent and unpaid, those never asked about first, then the least lately asked. */
async function customOrdersToAsk(db: D1Database, now: Date): Promise<CustomOrderToAsk[]> {
  const { results } = await db
    .prepare(
      `SELECT k.id, k.number, k.person_id, k.razorpay_link_id FROM custom_orders k INDEXED BY custom_orders_awaiting_payment
       WHERE k.state = 'awaiting_payment' AND k.razorpay_link_id IS NOT NULL
         AND k.link_sent_at > ?1 AND k.link_sent_at <= ?2
         AND (k.payment_checked_at IS NULL OR k.payment_checked_at <= ?3)
       ORDER BY k.payment_checked_at IS NOT NULL, k.payment_checked_at, k.link_sent_at
       LIMIT ?4`,
    )
    .bind(before(now, LINK_ASKED_FOR_MS), before(now, LINK_WAIT_MS), before(now, ASKED_EVERY_MS), CHECKS_PER_PASS)
    .all<CustomOrderToAsk>();
  return results;
}

/** Asks about one custom order's link, marked as asked first; the order is paid, and its supplier's order drafted. */
async function askAboutCustomOrder(
  db: D1Database,
  deps: CatchUpDeps,
  order: CustomOrderToAsk,
  now: Date,
): Promise<boolean> {
  await db
    .prepare("UPDATE custom_orders SET payment_checked_at = ?2 WHERE id = ?1")
    .bind(order.id, now.toISOString())
    .run();
  const paid = await paidLink(deps.payments, order.razorpay_link_id);
  if (paid === null) return false;
  const heard = await heardCaptured(db, paid.payment.id);
  await customOrderPaid(db, { orderId: order.id, payment: paid.payment }, deps, now);
  if (!heard) {
    const paidFor = `custom order ${customOrderNumber(order.number)}`;
    await tellFound(deps, { payment: paid.payment, paidFor, personId: order.person_id, next: CUSTOM_ORDER_FOLLOWS });
  }
  return true;
}

/**
 * Asks about one hold: the payments on its Checkout order, or its payment link. Marked as asked first, so a
 * read that fails waits its hour like any other. True when a payment was found.
 */
async function askAboutHold(db: D1Database, deps: CatchUpDeps, hold: HoldToAsk, now: Date): Promise<boolean> {
  await db
    .prepare("UPDATE slot_holds SET payment_checked_at = ?2 WHERE id = ?1")
    .bind(hold.id, now.toISOString())
    .run();
  const { unheard_reference: reference } = hold;
  if (reference !== null) return askAboutUnheardLink(db, deps, { hold, reference }, now);
  if (hold.payment_link_id !== null) return askAboutHoldLink(db, deps, { hold, linkId: hold.payment_link_id }, now);
  if (hold.razorpay_order_id === null) return false;
  return askAboutCheckout(db, deps, { hold, orderId: hold.razorpay_order_id }, now);
}

/**
 * A link Razorpay could not say it had made, looked for by the hold's reference. Found, it is kept on the hold and asked
 * about as any: the client's next press is given it. One still unpaid under a hold let go since, as by an erasure, is
 * cancelled. With none there, nothing can be paid on the hold, so its time goes back.
 */
async function askAboutUnheardLink(
  db: D1Database,
  deps: CatchUpDeps,
  asked: { readonly hold: HoldToAsk; readonly reference: string },
  now: Date,
): Promise<boolean> {
  const { hold, reference } = asked;
  const link = await deps.payments.findPaymentLink(reference);
  if (link === null) {
    await letHeldBookingGo(db, deps, hold.id, { now, reason: LINK_NOT_MADE, alongside: [], linkAsked: true });
    return false;
  }
  const state = await db
    .prepare("UPDATE slot_holds SET payment_link_id = ?2, payment_link_url = ?3 WHERE id = ?1 RETURNING state")
    .bind(hold.id, link.id, link.shortUrl)
    .first<string>("state");
  if (await askAboutHoldLink(db, deps, { hold, linkId: link.id }, now)) return true;
  // Let go by a press that found the link first, it is shut already.
  const open = state !== "held" && (await linkNow(deps.payments, link.id)) !== "shut";
  if (open) await cancelUnkept(deps, hold.id, link.id);
  return false;
}

/** A Checkout order's captures we never heard of, each recorded as the webhook would have, then the hold sent on. */
async function askAboutCheckout(
  db: D1Database,
  deps: CatchUpDeps,
  asked: { readonly hold: HoldToAsk; readonly orderId: string },
  now: Date,
): Promise<boolean> {
  const { hold, orderId } = asked;
  const captures = await capturesNotHeard(db, deps.payments, orderId);
  if (captures.length === 0) return false;
  const notes = { hold_id: hold.id, person_id: hold.person_id };
  for (const payment of captures) {
    await recordPayment({ db, payment: { ...payment, notes }, status: "captured", hashSalt: deps.hashSalt, now });
    await tellFound(deps, { payment, paidFor: `booking ${hold.id}`, personId: hold.person_id, next: BOOKING_FOLLOWS });
  }
  await sendToBeBooked(deps, hold);
  await recordBookingConsents(db, { holdId: hold.id, requestId: REQUEST_ID, now });
  return true;
}

/**
 * A hold's link, paid: its payment recorded on the hold, which confirms it, as the webhook would have,
 * and the hold sent on. Ops are told only of a payment we had not heard of at all.
 */
async function askAboutHoldLink(
  db: D1Database,
  deps: CatchUpDeps,
  asked: { readonly hold: HoldToAsk; readonly linkId: string },
  now: Date,
): Promise<boolean> {
  const { hold, linkId } = asked;
  const paid = await paidLink(deps.payments, linkId);
  if (paid === null) return false;
  const heard = await heardCaptured(db, paid.payment.id);
  const holdPaid = { hold: { id: hold.id, personId: hold.person_id }, payment: paid.payment, orderId: paid.orderId };
  await recordHoldLinkPaid(db, holdPaid, deps.hashSalt, now);
  if (!heard) {
    const paidFor = `booking ${hold.id}`;
    await tellFound(deps, { payment: paid.payment, paidFor, personId: hold.person_id, next: BOOKING_FOLLOWS });
  }
  await sendToBeBooked(deps, hold);
  return true;
}

/** A one visit's link, paid: its payment recorded as the visit's, and the link marked paid, as the webhook would have. */
async function askAboutLink(db: D1Database, deps: CatchUpDeps, link: LinkToAsk, now: Date): Promise<boolean> {
  await db
    .prepare("UPDATE payment_links SET payment_checked_at = ?2 WHERE id = ?1")
    .bind(link.id, now.toISOString())
    .run();
  const paid = await paidLink(deps.payments, link.razorpay_link_id);
  if (paid === null) return false;
  const heard = await heardCaptured(db, paid.payment.id);
  const visit = await linkPaid(db, { link: paid.link, payment: paid.payment }, deps.hashSalt, now);
  if (visit !== null) await tellIfPaidByUpiToo(db, deps, { visit, link: paid.link, payment: paid.payment });
  await refundIfTakenOff(db, deps, link.id, now);
  await refundIfUnserviced(db, deps, link.appointment_id, now);
  if (!heard) {
    const paidFor = `visit ${link.appointment_id}`;
    await tellFound(deps, { payment: paid.payment, paidFor, personId: link.person_id, next: RECORDED });
  }
  return true;
}

/**
 * Books the hold, or refunds it. One that cannot be is left to ops: a hold whose time had run out is no longer among
 * those the cron books again.
 */
async function sendToBeBooked(deps: CatchUpDeps, hold: HoldToAsk): Promise<void> {
  try {
    await deps.book(hold.id);
  } catch (error) {
    const reason = failureReason(error);
    deps.log.warn("razorpay_catch_up_not_booked", { hold_id: hold.id, reason });
    await deps.alertOnce({
      key: `razorpay_catch_up_not_booked:${hold.id}`,
      message: ALERT_WORDS.razorpay_catch_up_not_booked({ booking: hold.id, reason }),
      link: paymentsTab(hold.person_id),
    });
  }
}

/** The link as Razorpay holds it, with the payment that paid it; null while it is unpaid. */
async function paidLink(payments: PaymentsProvider, linkId: string): Promise<FoundPaid | null> {
  const link = await payments.paymentLink(linkId);
  const orderId = link.order_id ?? null;
  if (link.status !== "paid" || orderId === null) return null;
  const payment = (await payments.orderPayments(orderId)).find((each) => each.status === "captured");
  if (payment === undefined) return null;
  return { link, payment, orderId };
}

/** The order's captured payments that we hold no capture of. */
async function capturesNotHeard(
  db: D1Database,
  payments: PaymentsProvider,
  orderId: string,
): Promise<RazorpayPayment[]> {
  const captured = (await payments.orderPayments(orderId)).filter((payment) => payment.status === "captured");
  const notHeard: RazorpayPayment[] = [];
  for (const payment of captured) {
    if (!(await heardCaptured(db, payment.id))) notHeard.push(payment);
  }
  return notHeard;
}

/** Whether we hold the payment as captured, or refunded since. */
async function heardCaptured(db: D1Database, razorpayPaymentId: string): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 FROM payments
       WHERE razorpay_payment_id = ?1 AND ${statusIn("status", PAYMENT_TAKEN)}`,
    )
    .bind(razorpayPaymentId)
    .first();
  return row !== null;
}

/** Ops, once a payment: it reached us only by asking Razorpay, which says its webhook is not reaching us. */
async function tellFound(
  deps: CatchUpDeps,
  found: {
    readonly payment: RazorpayPayment;
    readonly paidFor: string;
    readonly personId: string | null;
    readonly next: string;
  },
): Promise<void> {
  const { payment, paidFor, personId, next } = found;
  deps.log.warn("razorpay_payment_unheard", { payment_id: payment.id });
  await deps.alertOnce({
    key: `razorpay_payment_unheard:${payment.id}`,
    message: ALERT_WORDS.razorpay_payment_unheard({ next, payment: payment.id, amount: payment.amount, paidFor }),
    ...(personId === null ? {} : { link: paymentsTab(personId) }),
  });
}
