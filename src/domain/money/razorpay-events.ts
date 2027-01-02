// A Razorpay event applied (docs/decisions/0044-payments-mirror.md): the payment or refund kept, the hold it paid for
// booked, the payment link it paid for settled, and ops told of what nothing here can settle. The webhook takes the
// event and queues it (src/routes/hooks/razorpay.ts); its consumer applies it here (src/queues/razorpay.ts). Razorpay
// delivers at least once and not in order, so every step is safe to apply twice.

import { refundIfUnserviced } from "./visit-given-back.ts";
import { z } from "zod";
import { ALERT_WORDS } from "../../config/alert-words.ts";
import type { Logger } from "../../log.ts";
import type { PaymentsProvider } from "../../providers/payments/index.ts";
import type { TaskExitHow } from "../../policy/tasks.ts";
import {
  RazorpayPaymentLinkSchema,
  RazorpayPaymentSchema,
  RazorpayRefundSchema,
  type RazorpayPayment,
  type RazorpayPaymentLink,
  type RazorpayRefund,
  RazorpaySettlementSchema,
} from "../../providers/payments/razorpay.ts";
import { bookPaidHold } from "../booking/book-paid-hold.ts";
import { bookingHoldRow, holdOfLink, type LinkHold } from "../booking/booked-hold.ts";
import { recordHoldLinkPaid } from "../booking/hold-link.ts";
import { paymentsTab, type AlertOnce } from "../platform/alerts.ts";
import { recordBookingConsents } from "../privacy/booking-consents.ts";
import { advanceOfLink } from "./advance-links.ts";
import { advancePaid } from "./advance-paid.ts";
import { customOrderOfLink, customOrderPaid } from "./custom-order-links.ts";
import { fitOfNotes, fitOfOrder, fitPaid } from "./fit-approvals.ts";
import { refundIfTakenOff } from "./add-on-taken-off.ts";
import { giveBackIfDropped } from "./dropped-orders.ts";
import { cancelLinkPaidElsewhere, linkPaid, personOfLink, tellIfPaidByUpiToo } from "./payment-links-paid.ts";
import {
  keptRefund,
  otherCaptureOf,
  paymentStatusOf,
  recordPayment,
  recordRefund,
  recordRefundedPayment,
} from "./payments.ts";
import { keepSettlement } from "./razorpay-settlements.ts";

/** An event as Razorpay sends it: its name, its time in Unix seconds, and the entities it carries. */
export const RazorpayEventSchema = z.object({
  event: z.string(),
  // Only dates a failed refund, so an event is taken without it.
  created_at: z.number().optional().catch(undefined),
  payload: z
    .object({
      payment: z.object({ entity: z.looseObject({ id: z.string() }) }).optional(),
      refund: z.object({ entity: z.looseObject({ id: z.string() }) }).optional(),
      payment_link: z.object({ entity: z.looseObject({ id: z.string() }) }).optional(),
      settlement: z.object({ entity: z.looseObject({ id: z.string() }) }).optional(),
    })
    .optional(),
});
export type RazorpayEvent = z.infer<typeof RazorpayEventSchema>;

/**
 * The event claimed by its ID, in one statement, so of two deliveries at once only one is queued: whether this one
 * claimed it.
 */
export async function claimEvent(
  db: D1Database,
  event: { readonly id: string; readonly name: string; readonly at: Date },
) {
  const claimed = await db
    .prepare(
      `INSERT INTO razorpay_events (event_id, event, received_at) VALUES (?1, ?2, ?3) ON CONFLICT DO NOTHING
       RETURNING event_id`,
    )
    .bind(event.id, event.name.slice(0, 60), event.at.toISOString())
    .first();
  return claimed !== null;
}

/** A claim let go, as when its queue would not take the event, so Razorpay's next delivery claims it again. */
export async function releaseEvent(db: D1Database, eventId: string): Promise<void> {
  await db.prepare("DELETE FROM razorpay_events WHERE event_id = ?1").bind(eventId).run();
}

/** What an event is applied with. */
export interface EventBasis {
  readonly db: D1Database;
  readonly payments: PaymentsProvider;
  readonly alertOnce: AlertOnce;
  readonly log: Logger;
  readonly now: Date;
  /** The salt a payer's number is hashed with. */
  readonly hashSalt: string;
  /** The webhook's request, which the consents a payment gives are recorded under. */
  readonly requestId: string;
  /** Queues a message about a visit once its row is written. */
  readonly notify: (messageId: string) => Promise<unknown>;
  /** Reads a client's tasks before the event's writes, and gives what records those it cleared, by the client. */
  readonly clearing?: (personId: string, how: TaskExitHow) => Promise<() => Promise<void>>;
}

const NOTHING = () => Promise.resolve();

/** What records the tasks the event clears of the client it is about; nothing where it is about nobody of ours. */
async function tasksBefore(basis: EventBasis, personOf: () => Promise<string | null>, how: TaskExitHow) {
  if (basis.clearing === undefined) return NOTHING;
  const person = await personOf();
  return person === null ? NOTHING : basis.clearing(person, how);
}

/** Applied, or a refund of a payment not yet kept, whose event does not carry it: tried again once it is. */
export type Applied = "applied" | "not_ready";

/**
 * The link a client paid for a visit ops booked: the payment is kept on the hold the link was for, which confirms it,
 * and the hold is booked, as a payment at Checkout is. A payment Razorpay names no order for is kept as the client's,
 * and ops are told once to book or refund it.
 */
async function holdLinkPaid(
  basis: EventBasis,
  paid: { readonly hold: LinkHold; readonly link: RazorpayPaymentLink; readonly payment: RazorpayPayment },
): Promise<void> {
  const { hold, link, payment } = paid;
  const { db, hashSalt, now } = basis;
  const orderId = payment.order_id ?? link.order_id ?? null;
  if (orderId === null) {
    const notes = { hold_id: hold.id, person_id: hold.personId };
    await recordPayment({ db, payment: { ...payment, notes }, status: "captured", hashSalt, now });
    basis.log.warn("razorpay_hook_hold_link_without_order", { hold_id: hold.id });
    await basis.alertOnce({
      key: `hold_link_without_order:${hold.id}`,
      message: ALERT_WORDS.hold_link_without_order({ booking: hold.id, payment: payment.id }),
      link: paymentsTab(hold.personId),
    });
    return;
  }
  const recordExits = await tasksBefore(basis, () => Promise.resolve(hold.personId), "visit_booked");
  await recordHoldLinkPaid(db, { hold, payment, orderId }, hashSalt, now);
  await bookPaidHold(basis, hold.id);
  await recordExits();
  basis.log.info("razorpay_hook_hold_link_paid", { hold_id: hold.id });
}

/** A payment link paid: a custom order's, an advance's, a visit ops booked's, or a one visit's. */
async function linkEvent(basis: EventBasis, link: RazorpayPaymentLink, payment: RazorpayPayment): Promise<void> {
  const { db, hashSalt, now, log } = basis;
  const hold = await holdOfLink(db, { razorpayLinkId: link.id, reference: link.reference_id ?? null });
  if (hold !== null) return holdLinkPaid(basis, { hold, link, payment });
  const customOrder = await customOrderOfLink(db, link);
  if (customOrder !== null) {
    await customOrderPaid(db, { orderId: customOrder, payment }, basis, now);
    log.info("razorpay_hook_custom_order_paid", { custom_order_id: customOrder });
    return;
  }
  const advance = await advanceOfLink(db, link);
  if (advance !== null) {
    await advancePaid(db, { advanceId: advance, payment }, basis, now);
    log.info("razorpay_hook_advance_paid", { advance_link_id: advance });
    return;
  }
  const recordExits = await tasksBefore(basis, () => personOfLink(db, link), "payment_recorded");
  const visit = await linkPaid(db, { link, payment }, hashSalt, now);
  await recordExits();
  log.info("razorpay_hook_link_paid", { ours: visit !== null });
  if (visit === null) return;
  await tellIfPaidByUpiToo(db, basis, { visit, link, payment });
  await cancelLinkPaidElsewhere(basis, { visit, razorpayLinkId: link.id }, now);
  await refundIfTakenOff(db, basis, visit.addOn === null ? null : visit.linkId, now);
  await refundIfUnserviced(db, basis, visit.appointmentId, now);
}

/**
 * Ops, once, of a refund Razorpay failed: the client was told their money is on its way back. The client's app says the
 * refund is being redone, and the Tasks board lists the payment until as much is sent as failed, or Finance close it
 * for less. The sum to send is the board's alone, as a sum named here stands still while others fail or are sent.
 * Nothing is said where nothing of the payment is left to send by the time we hear.
 */
async function tellIfFailed(basis: EventBasis, razorpayRefundId: string): Promise<void> {
  const kept = await keptRefund(basis.db, razorpayRefundId);
  if (kept?.status !== "failed" || kept.stillToSend <= 0) return;
  await basis.alertOnce({
    key: `refund_failed:${razorpayRefundId}`,
    message: ALERT_WORDS.refund_failed({
      refund: razorpayRefundId,
      payment: kept.paymentId,
      amount: kept.amount,
      hasClient: kept.personId !== null,
    }),
    ...(kept.personId === null ? {} : { link: paymentsTab(kept.personId) }),
  });
}

/** Ops, once, of a second payment captured on one order, which nothing here refunds by itself. */
async function tellIfPaidTwice(basis: EventBasis, payment: RazorpayPayment): Promise<void> {
  const other = await otherCaptureOf(basis.db, payment);
  if (other === null) return;
  const personId = await basis.db
    .prepare("SELECT person_id FROM payments WHERE razorpay_payment_id = ?1")
    .bind(payment.id)
    .first<string | null>("person_id");
  await basis.alertOnce({
    key: `second_capture:${payment.id}`,
    message: ALERT_WORDS.second_capture({
      order: String(payment.order_id),
      payment: payment.id,
      amount: payment.amount,
      other,
    }),
    ...(personId === null ? {} : { link: paymentsTab(personId) }),
  });
}

/**
 * Ops, of a payment whose notes name a hold that has another order, its own not known to be let go (./dropped-orders.ts).
 * Nothing refunds it by itself, as a client can write the notes, so ops look first: they refund it, or book the visit.
 */
async function tellIfPaidOffItsOrder(basis: EventBasis, payment: RazorpayPayment, holdId: string): Promise<void> {
  if (typeof payment.order_id !== "string") return;
  const hold = await basis.db
    // A hold ops sent a payment link for takes its order from the link's paid event, which may come after this one.
    .prepare("SELECT person_id, razorpay_order_id FROM slot_holds WHERE id = ?1 AND pay_by_link = 0")
    .bind(holdId)
    .first<{ person_id: string; razorpay_order_id: string | null }>();
  if (hold === null || hold.razorpay_order_id === payment.order_id) return;
  await basis.alertOnce({
    key: `paid_off_its_order:${payment.id}`,
    message: ALERT_WORDS.paid_off_its_order({
      payment: payment.id,
      amount: payment.amount,
      order: payment.order_id,
      booking: holdId,
    }),
    link: paymentsTab(hold.person_id),
  });
}

/** The hold a payment was for, from the notes our order gave it. */
function holdOfNotes(notes: RazorpayPayment["notes"]): string | null {
  if (notes === null || notes === undefined || Array.isArray(notes)) return null;
  const holdId = notes.hold_id;
  return typeof holdId === "string" && /^[0-9a-f-]{36}$/.test(holdId) ? holdId : null;
}

/**
 * A capture on a fit's order pays its approval, and the fit may start
 * (docs/decisions/0358-the-fit-is-paid-before-it-starts.md); one on an order let go since, as the hair system or the
 * code changed, is for ops to give back.
 */
async function paidForFit(basis: EventBasis, payment: RazorpayPayment): Promise<void> {
  if (typeof payment.order_id !== "string") return;
  const appointmentId = (await fitOfOrder(basis.db, payment.order_id)) ?? fitOfNotes(payment.notes);
  if (appointmentId === null) return;
  const paidAt = new Date(payment.created_at * 1000).toISOString();
  const paid = { appointmentId, orderId: payment.order_id, razorpayPaymentId: payment.id, paidAt };
  if ((await fitPaid(basis.db, paid, basis.now)) === "paid") return;
  await basis.alertOnce({
    key: `fit_paid_off_order:${payment.id}`,
    message: ALERT_WORDS.fit_paid_off_order({ visit: appointmentId, payment: payment.id }),
  });
}

/** A payment's event: the payment kept, and a capture for a hold books it and records its consents. */
async function paymentEvent(basis: EventBasis, event: string, payment: RazorpayPayment): Promise<void> {
  const { db, hashSalt, now, requestId } = basis;
  const status = paymentStatusOf(event, payment);
  const holdId = holdOfNotes(payment.notes);
  // Only the capture books it: order.paid says the same of the same payment, and the cron books a paid hold that is
  // still waiting (docs/decisions/0068-a-paid-hold-is-kept.md).
  const books = event === "payment.captured" && holdId !== null;
  const personOf = async () => (holdId === null ? null : ((await bookingHoldRow(db, holdId))?.person_id ?? null));
  const recordExits = books ? await tasksBefore(basis, personOf, "visit_booked") : NOTHING;
  if (status !== null) await recordPayment({ db, payment, status, hashSalt, now });
  if (status === "captured") await tellIfPaidTwice(basis, payment);
  if (status === "captured" && (await giveBackIfDropped(db, basis, payment, now))) return;
  if (status === "captured") await paidForFit(basis, payment);
  if (holdId === null) return;
  if (books) await bookPaidHold(basis, holdId);
  await recordExits();
  if (status !== "captured") return;
  await tellIfPaidOffItsOrder(basis, payment, holdId);
  // Paid for, the booking gives the photograph consents its pay step showed.
  await recordBookingConsents(db, { holdId, requestId, now });
}

/**
 * A refund event kept against its payment. A payment we never heard of is kept from the event first, without booking
 * anything for it, and ops are told. Not ready where the event does not carry that payment.
 */
async function refundEvent(
  basis: EventBasis,
  refund: RazorpayRefund,
  paymentEntity: unknown,
  eventAt: number | undefined,
): Promise<Applied> {
  const { db, now } = basis;
  if (await recordRefund(db, refund, now, eventAt)) {
    await tellIfFailed(basis, refund.id);
    return "applied";
  }
  if (paymentEntity === undefined) return "not_ready";
  const payment = RazorpayPaymentSchema.parse(paymentEntity);
  if (payment.id !== refund.payment_id) return "not_ready";

  const personId = await recordRefundedPayment(db, payment, basis.hashSalt, now);
  await recordRefund(db, refund, now, eventAt);
  await tellIfFailed(basis, refund.id);
  await basis.alertOnce({
    key: `razorpay_refund_unheard:${payment.id}`,
    message: ALERT_WORDS.razorpay_refund_unheard({ payment: payment.id, refund: refund.id }),
    ...(personId === null ? {} : { link: paymentsTab(personId) }),
  });
  return "applied";
}

/**
 * Applies the event. An entity not of Razorpay's shape throws, so the event is tried again; one of an event nothing
 * here follows is applied as nothing.
 */
export async function applyRazorpayEvent(
  basis: EventBasis,
  { event, payload, created_at: eventAt }: RazorpayEvent,
): Promise<Applied> {
  if (event === "payment_link.paid" && payload?.payment_link !== undefined && payload.payment !== undefined) {
    const link = RazorpayPaymentLinkSchema.parse(payload.payment_link.entity);
    await linkEvent(basis, link, RazorpayPaymentSchema.parse(payload.payment.entity));
    return "applied";
  }
  if (payload?.payment !== undefined && !event.startsWith("refund.")) {
    await paymentEvent(basis, event, RazorpayPaymentSchema.parse(payload.payment.entity));
    return "applied";
  }
  if (payload?.refund !== undefined) {
    return refundEvent(basis, RazorpayRefundSchema.parse(payload.refund.entity), payload.payment?.entity, eventAt);
  }
  // Razorpay's payout to the bank, which the Books pass records (docs/decisions/0261-razorpay-money-in-books.md).
  if (payload?.settlement !== undefined) {
    await keepSettlement(basis.db, RazorpaySettlementSchema.parse(payload.settlement.entity), basis.now);
    return "applied";
  }
  basis.log.info("razorpay_hook_ignored", { event: event.slice(0, 40) });
  return "applied";
}
