// Booking a visit from the console: every kind, for a client ops are talking to, in a window and with a technician
// found by the same availability and clash check the app books by (src/domain/booking/availability.ts). What is paid at booking
// decides what follows (src/policy/pay-by-link.ts): a visit nothing is paid for, free, on a credit, or a consultation
// and fit in one visit, is confirmed and booked at once; a paid visit holds its slot while a Razorpay payment link is
// open, and is booked once the link is paid (src/routes/hooks/razorpay.ts).
//
// Ops book within the days a client may book, from tomorrow to the horizon ops set, and a consultation or a first fit
// only while the client has none still to come. A discount code ops enter comes off the price before GST, as the
// client's own would at the pay step; on a one visit it waits for the payment link, as the site's does.

import { shortDate } from "@maneman/web-kit/dates";
import { HOLD_SECONDS, type BookingWindow } from "../../config/scheduling.ts";
import { onAllowlist, type MessagingSettings } from "../../config/settings.ts";
import type { VisitType } from "../../config/visit-types.ts";
import { queuePayLink, visitPaidFor } from "../money/pay-links.ts";
import { addDays, indiaDate, indiaInstant } from "../../lib/india-time.ts";
import { failureReason, type Logger } from "../../log.ts";
import { amountOff, discounted } from "../../policy/discount-codes.ts";
import { LATE_FEES, type SoldTerms } from "../../policy/moving-a-visit.ts";
import { lastBookableDay } from "../../policy/next-visit.ts";
import { ONE_VISIT_TERMS, ONE_VISIT_WINDOWS } from "../../policy/one-visit.ts";
import { linkOpenUntil, type PaymentLinks } from "../../policy/pay-by-link.ts";
import { takesCredit } from "../../policy/referral-reward.ts";
import { windowTimesOf } from "../../policy/slot-times.ts";
import type { MadeLink, PaymentsProvider } from "../../providers/payments/index.ts";
import type { RazorpayPayment } from "../../providers/payments/razorpay.ts";
import { auditStatement, type AuditActor } from "../platform/audit.ts";
import { spendableCredits } from "../money/credits.ts";
import { checkForOneVisit, codeOnHold } from "../money/discount-code-holds.ts";
import { checkDiscountCode, useStatement } from "../money/discount-code-uses.ts";
import { termsOf } from "../money/discount-codes.ts";
import { typedOnWaitingRequest } from "../money/requested-codes.ts";
import type { OpsInputs } from "../platform/ops-settings.ts";
import { recordPayment, referenceHold } from "../money/payments.ts";
import { lateFeeOn, type Price } from "../money/price-book.ts";
import { currentAddress } from "../clients/profile.ts";
import { heldOnLink } from "./hold-stages.ts";
import { holdSlot, type Hold } from "./hold-slot.ts";
import { liveVisitOf, ONE_AT_A_TIME, replacementOpenOn } from "./availability.ts";
import { bookableService } from "./bookable-service.ts";
import { offeredProducts, type PricedService } from "./services.ts";
import { loadSlotSchedule } from "./slot-times.ts";
import { termsInForce } from "../visits/visit-changes.ts";
import { REMAKE_TERMS, remakeBookedStatement, remakesOwed, type Remake } from "./remakes.ts";
import { packageWanted } from "../clients/client-package.ts";
import { pricedFor } from "./client-prices.ts";
import { asOneVisit } from "./site-visit.ts";
import type { LinkHold } from "./booked-hold.ts";
import { cityOfPerson } from "../cities/cities.ts";
import type { DriveCheck } from "./drive-check.ts";

/** What ops ask for. */
export interface VisitAsked {
  readonly personId: string;
  readonly kind: VisitType;
  /** The service within the kind; left out, the kind's standard one. A first fit names the hair system. */
  readonly tier: string | undefined;
  /** The technician ops chose; left out, whoever is free. Never the one beside the client's visit before or after it. */
  readonly technicianId: string | undefined;
  readonly date: string;
  readonly window: BookingWindow;
  /** The start ops chose, in the window (docs/decisions/0210-booking-by-start-time.md); null for the best in it. */
  readonly startsAt: Date | null;
  /** A consultation and fit in one visit: a first fit, with nothing paid until the client is fitted. */
  readonly oneVisit: boolean;
  readonly code: string | undefined;
  /** What the visit makes good, free: a visit left partly done, or a piece recalled or failed (./remakes.ts). */
  readonly covers: string | undefined;
}

export const PAYS = ["nothing", "credit", "link", "at_visit"] as const;
/** How a visit ops book is paid for: nothing at booking, by a credit, or by a payment link. */
export type Pays = (typeof PAYS)[number];

/** A discount code that applies to the booking: the code, and what it takes off, unknown on a one visit until the link. */
interface AppliedCode {
  readonly id: string;
  readonly amountOff: number | null;
  /** When the client typed it on /book, for the one visit asked for there; null for a code judged now. */
  readonly typedAt: Date | null;
}

/** What a visit is sold as, before its slot is held. */
export interface Sale {
  readonly service: PricedService;
  /** What the hold is sold for: the service's price less the code, or nothing on a one visit. */
  readonly price: Price;
  readonly lateFee: Price | null;
  readonly terms: SoldTerms;
  readonly pays: Pays;
  readonly code: AppliedCode | null;
  readonly covers: Remake | null;
}

/** Why a booking was refused, as the route answers it. */
type Refusal =
  | { readonly code: "invalid_request"; readonly fields: readonly string[] }
  | { readonly code: "not_found" | "already_booked" | "not_bookable" | "no_product" | "code_not_applicable" };

type Refused = { readonly ok: false; readonly refusal: Refusal };

const refused = (refusal: Refusal): Refused => ({ ok: false, refusal });

const isClient = async (db: D1Database, personId: string): Promise<boolean> =>
  (await db.prepare("SELECT 1 FROM people WHERE id = ?1 AND erased_at IS NULL").bind(personId).first()) !== null;

/** The days ops may book on: from tomorrow to the horizon ops set. */
export function bookableRange(now: Date, inputs: Pick<OpsInputs, "nextVisitDays">): { opens: string; last: string } {
  const tomorrow = addDays(indiaDate(now), 1);
  return { opens: tomorrow, last: lastBookableDay(tomorrow, inputs.nextVisitDays) };
}

/**
 * A payment link ops sent for a consultation or first fit of the client's that can still be paid: until its hold's
 * grace is over, since Razorpay may still be taking the payment.
 */
export async function linkStillOpen(db: D1Database, personId: string, kind: VisitType, now: Date): Promise<boolean> {
  // A replacement is one at a time too, once due (ADR 0253).
  if (!ONE_AT_A_TIME.includes(kind) && kind !== "replacement") return false;
  const open = await db
    .prepare(
      `SELECT 1 FROM slot_holds
       WHERE person_id = ?1 AND type = ?2 AND ${heldOnLink("slot_holds", "?3")}
       LIMIT 1`,
    )
    .bind(personId, kind, now.toISOString())
    .first();
  return open !== null;
}

/**
 * A consultation or a first fit still to come, or a link open for one or for a replacement, which a second of its kind
 * would double.
 */
async function alreadyToCome(db: D1Database, asked: VisitAsked, now: Date): Promise<boolean> {
  if ((await liveVisitOf(db, asked.personId, { type: asked.kind, now })) !== null) return true;
  if (await linkStillOpen(db, asked.personId, asked.kind, now)) return true;
  return asked.oneVisit && (await liveVisitOf(db, asked.personId, { type: "consultation", now })) !== null;
}

/** Why no service was found: no hair system on sale that day, for a first fit; else nothing that is booked so. */
async function noServiceRefusal(db: D1Database, asked: VisitAsked): Promise<"no_product" | "not_bookable"> {
  const noProduct = asked.kind === "first_fit" && (await offeredProducts(db, asked.date)).length === 0;
  return noProduct ? "no_product" : "not_bookable";
}

/** Whether a credit pays for it: a service visit, while the client has one to spend. */
export async function paysByCredit(db: D1Database, personId: string, kind: VisitType, now: Date): Promise<boolean> {
  if (!takesCredit(kind, null)) return false;
  return (await spendableCredits(db, personId, now)).visits > 0;
}

/**
 * The code ops typed, if it applies to this booking for this client; null for none typed, false for one refused. The
 * code the client typed on /book for the one visit ops book from their request is honoured as it stood when typed.
 */
async function codeFor(
  db: D1Database,
  asked: VisitAsked,
  booking: { readonly onCredit: boolean; readonly priceExGst: number },
  now: Date,
): Promise<AppliedCode | null | false> {
  if (asked.code === undefined) return null;
  if (asked.oneVisit) {
    const typedAt = await typedOnWaitingRequest(db, asked.personId, asked.code);
    const checked = await checkForOneVisit({
      db,
      text: asked.code,
      personId: asked.personId,
      now,
      typedAt: typedAt ?? now,
    });
    return checked.ok ? { id: checked.codeId, amountOff: null, typedAt } : false;
  }
  const codeBooking = { type: asked.kind, onCredit: booking.onCredit, moves: false };
  const checked = await checkDiscountCode({
    db,
    text: asked.code,
    booking: codeBooking,
    personId: asked.personId,
    now,
  });
  if (!checked.ok) return false;
  return { id: checked.code.id, amountOff: amountOff(termsOf(checked.code), booking.priceExGst), typedAt: null };
}

/** Nothing paid at booking, with the service's GST kept for the record. */
const nothingPaid = (price: Price): Price => ({ amount: 0, amount_ex_gst: 0, gst_percent: price.gst_percent });

/**
 * The remake ops asked to book, owed the client and of the kind asked; false for one not owed, or asked with a one
 * visit or a code, which a remake has no use for.
 */
async function remakeAsked(db: D1Database, asked: VisitAsked): Promise<Remake | false> {
  if (asked.oneVisit || asked.code !== undefined) return false;
  const owed = await remakesOwed(db, asked.personId);
  return owed.find((each) => each.id === asked.covers && each.kind === asked.kind) ?? false;
}

/** A remake: nothing to pay, no late fee, and free to move. */
const remakeSale = (service: PricedService, covers: Remake): Sale => ({
  service,
  price: nothingPaid(service.price),
  lateFee: null,
  terms: REMAKE_TERMS,
  pays: "nothing",
  code: null,
  covers,
});

/** How it is paid: nothing for a one visit or a free one, a credit where one pays, else a link, or UPI offline. */
export function paysFor(oneVisit: boolean, onCredit: boolean, price: Price, online = true): Pays {
  if (oneVisit || price.amount === 0) return "nothing";
  if (onCredit) return "credit";
  return online ? "link" : "at_visit";
}

/** Sold while online payment is off: what would be a link is paid by UPI at the visit, and nothing taken is kept. */
export function atTheVisit(sale: Sale): Sale {
  if (sale.pays !== "link") return sale;
  const terms = { ...sale.terms, lateCharge: "nothing", noShowCharge: "nothing" } as const;
  return { ...sale, pays: "at_visit", lateFee: null, terms };
}

/**
 * What the visit is sold as, or why it cannot be booked: the client, the kind, the day and the service checked, then
 * the credit, the code and the terms in force.
 */
export async function saleFor(
  db: D1Database,
  asked: VisitAsked,
  inputs: OpsInputs,
  now: Date,
): Promise<{ ok: true; sale: Sale } | Refused> {
  if (!(await isClient(db, asked.personId))) return refused({ code: "not_found" });
  if (asked.oneVisit && asked.kind !== "first_fit") return refused({ code: "invalid_request", fields: ["one_visit"] });
  if (asked.oneVisit && !(ONE_VISIT_WINDOWS as readonly BookingWindow[]).includes(asked.window)) {
    return refused({ code: "invalid_request", fields: ["window"] });
  }
  const { opens, last } = bookableRange(now, inputs);
  if (asked.date < opens || asked.date > last) return refused({ code: "not_bookable" });
  if (await alreadyToCome(db, asked, now)) return refused({ code: "already_booked" });
  if (!(await replacementOpenOn(db, { ...asked, now }))) return refused({ code: "not_bookable" });

  const [onPackage, city] = await Promise.all([packageWanted(db, asked), cityOfPerson(db, asked.personId)]);
  const wanted = { kind: asked.kind, tier: asked.tier, on: asked.date, onPackage, city, personId: asked.personId };
  const offered = await bookableService(db, wanted);
  if (offered === null) return refused({ code: await noServiceRefusal(db, asked) });
  const priced = (await pricedFor(db, [offered], { personId: asked.personId, on: asked.date, city }))[0] ?? offered;
  const service = asked.oneVisit ? await asOneVisit(db, priced, { date: asked.date, city }) : priced;
  if (asked.covers !== undefined) {
    const covers = await remakeAsked(db, asked);
    if (covers === false) return refused({ code: "invalid_request", fields: ["covers"] });
    return { ok: true, sale: remakeSale(service, covers) };
  }
  const onCredit = !asked.oneVisit && (await paysByCredit(db, asked.personId, asked.kind, now));
  const code = await codeFor(db, asked, { onCredit, priceExGst: service.price.amount_ex_gst }, now);
  if (code === false) return refused({ code: "code_not_applicable" });

  const price = asked.oneVisit ? nothingPaid(service.price) : discounted(service.price, code?.amountOff ?? 0);
  const lateFeeItem = asked.oneVisit ? undefined : LATE_FEES[asked.kind];
  const lateFee = lateFeeItem === undefined ? null : await lateFeeOn(db, lateFeeItem, asked.date, city);
  const terms = asked.oneVisit ? ONE_VISIT_TERMS : termsInForce(inputs, asked.kind);
  const pays = paysFor(asked.oneVisit, onCredit, price);
  return { ok: true, sale: { service, price, lateFee, terms, pays, code, covers: null } };
}

/** When the window starts on its day, by the times in force then: the earliest the visit can start. */
async function windowStart(db: D1Database, date: string, window: BookingWindow): Promise<Date> {
  const times = windowTimesOf((await loadSlotSchedule(db)).on(date));
  return indiaInstant(date, times[window].start);
}

/** When a paid visit's link closes and its slot is let go; null for a visit too close for a link. */
export async function linkClosesAt(
  db: D1Database,
  asked: VisitAsked,
  now: Date,
  links: PaymentLinks,
): Promise<Date | null> {
  return linkOpenUntil(now, await windowStart(db, asked.date, asked.window), links);
}

/** Who booked it, and the request, for the audit entry written with the hold. */
interface BookedBy {
  readonly actor: AuditActor;
  readonly requestId: string;
}

/** A hold being made for a sale, and who made it. */
interface Booked {
  readonly asked: VisitAsked;
  readonly sale: Sale;
  readonly holdId: string;
  readonly by: BookedBy;
}

/** Ops' entry for the booking: the hold and what it is for, and the code where one was entered. */
function bookingAudit(db: D1Database, booked: Booked, now: Date): D1PreparedStatement {
  const { asked, sale, holdId, by } = booked;
  const detail: Record<string, string> = {
    hold_id: holdId,
    kind: asked.kind,
    tier: sale.service.tier,
    date: asked.date,
    window: asked.window,
    pays: sale.pays,
  };
  if (asked.code !== undefined) detail.code = asked.code.toUpperCase();
  if (sale.covers !== null) {
    detail.covers = sale.covers.id;
    detail.covers_why = sale.covers.why;
  }
  const typedAt = sale.code?.typedAt ?? null;
  if (typedAt !== null) detail.code_typed_at = typedAt.toISOString();
  const entry = {
    surface: "ops",
    actor: by.actor,
    action: "visit.book",
    subject: { kind: "person", id: asked.personId },
    requestId: by.requestId,
    detail,
  } as const;
  return auditStatement(db, entry, now);
}

/** The code's use on the new hold, written only while the code still has a use left for this client. */
function codeUse({
  db,
  asked,
  code,
  holdId,
  by,
  now,
}: {
  db: D1Database;
  asked: VisitAsked;
  code: AppliedCode;
  holdId: string;
  by: BookedBy;
  now: Date;
}) {
  const use = {
    id: crypto.randomUUID(),
    codeId: code.id,
    personId: asked.personId,
    holdId,
    visitId: null,
    amountOff: code.amountOff,
    by: { kind: "ops", actor: by.actor },
    typedAt: code.typedAt ?? now,
  } as const;
  return useStatement(db, use, "new_hold", now);
}

/**
 * Holds the slot for the sale, with ops' entry and the code's use in the same batch: a link's until the link closes,
 * any other's for the usual ten minutes, since it is confirmed straight after. Null when nobody chosen is free.
 */
export async function holdForSale({
  db,
  asked,
  sale,
  hold,
  now,
}: {
  db: D1Database;
  asked: VisitAsked;
  sale: Sale;
  hold: {
    readonly closesAt: Date | null;
    readonly graceSeconds: number;
    readonly by: BookedBy;
    /** Google, to check the drives either side of the start; null where the routes provider is off. */
    readonly drives?: DriveCheck | null;
  };
  now: Date;
}): Promise<Hold | null> {
  const address = await currentAddress(db, asked.personId);
  const holdSeconds =
    hold.closesAt === null ? HOLD_SECONDS : Math.floor((hold.closesAt.getTime() - now.getTime()) / 1000);
  return holdSlot({
    db,
    input: {
      personId: asked.personId,
      service: { type: asked.kind, tier: sale.service.tier, minutes: sale.service.minutes },
      date: asked.date,
      window: asked.window,
      ...(asked.startsAt === null ? {} : { startsAt: asked.startsAt }),
      price: sale.price,
      lateFee: sale.lateFee,
      terms: sale.terms,
      pincode: address?.pincode ?? null,
      useCredit: sale.pays === "credit",
      oneVisit: asked.oneVisit,
      from: "ops",
      payByLink: sale.pays === "link",
      payAtVisit: sale.pays === "at_visit",
      ...(asked.technicianId === undefined ? {} : { technicianId: asked.technicianId }),
      afterHold: (holdId) => [
        ...(sale.code === null ? [] : [codeUse({ db, asked, code: sale.code, holdId, by: hold.by, now })]),
        ...remakeClosing(db, sale, hold.by, now),
        bookingAudit(db, { asked, sale, holdId, by: hold.by }, now),
      ],
    },
    now,
    holdSeconds,
    drives: hold.drives ?? null,
    graceSeconds: hold.graceSeconds,
  });
}

function remakeClosing(db: D1Database, sale: Sale, by: BookedBy, now: Date): D1PreparedStatement[] {
  const closing = sale.covers === null ? null : remakeBookedStatement(db, sale.covers, { actor: by.actor.id, now });
  return closing === null ? [] : [closing];
}

/** Whether the code ops typed stands on the hold: another booking may have taken its last use a moment before. */
export async function codeStillApplies(db: D1Database, asked: VisitAsked, holdId: string): Promise<boolean> {
  if (asked.code === undefined) return true;
  return (await codeOnHold(db, holdId)) !== null;
}

/** What the client reads on Razorpay's page: "Mane Man Natural · Fri 25 Sep, morning", as Checkout writes it. */
const linkDescription = (sale: Sale, asked: VisitAsked) =>
  `${sale.service.name} · ${shortDate(asked.date)}, ${asked.window}`;

/** The link Razorpay made under the hold, if a try whose answer never came made one; null where none or unknown. */
async function linkMadeBefore(payments: PaymentsProvider, reference: string): Promise<MadeLink | null> {
  try {
    return await payments.findPaymentLink(reference);
  } catch {
    return null;
  }
}

/** The hold's link's reference, "MM-7KQ3-9F2D", which its payment then takes: given it now, or kept from a try before. */
async function holdReference(db: D1Database, holdId: string, now: Date): Promise<string> {
  const [, kept] = await db.batch<{ reference: string | null }>([
    referenceHold(db, holdId, now),
    db.prepare("SELECT reference FROM slot_holds WHERE id = ?1").bind(holdId),
  ]);
  return kept?.results[0]?.reference ?? holdId;
}

/**
 * Asks Razorpay for the hold's payment link, closing as the hold does, and keeps it on the hold. Razorpay texts it to
 * a client whose number is on the allowlist, which in production is every client; the answer says whether it did, so
 * ops are never told a link went that did not. Null when Razorpay made none that can be found, and the hold is then
 * the caller's to let go.
 */
export async function sendHoldLink(
  db: D1Database,
  deps: { readonly payments: PaymentsProvider; readonly log: Logger; readonly messagingSettings: MessagingSettings },
  held: { readonly hold: Hold; readonly asked: VisitAsked; readonly sale: Sale; readonly closesAt: Date },
  now: Date,
): Promise<(MadeLink & { readonly texted: boolean }) | null> {
  const { hold, asked, sale, closesAt } = held;
  const client = await db
    .prepare("SELECT name, mobile_e164 FROM people WHERE id = ?1")
    .bind(asked.personId)
    .first<{ name: string; mobile_e164: string }>();
  const reference = await holdReference(db, hold.id, now);
  const contact = client?.mobile_e164 ?? "";
  const notify = onAllowlist(deps.messagingSettings, contact);
  let made: MadeLink | null;
  try {
    made = await deps.payments.createPaymentLink({
      amount: sale.price.amount,
      reference,
      description: linkDescription(sale, asked),
      customer: { name: client?.name ?? "", contact },
      notes: { hold_id: hold.id, person_id: asked.personId },
      closesAt,
      notify,
    });
  } catch (error) {
    deps.log.warn("hold_link_failed", { hold_id: hold.id, reason: failureReason(error) });
    made = await linkMadeBefore(deps.payments, reference);
  }
  if (made === null) return null;
  if (!notify) deps.log.info("payment_link_not_texted", { hold_id: hold.id });
  // Beside Razorpay's SMS, the link on WhatsApp (docs/decisions/0300-payment-links-on-whatsapp.md).
  await db
    .prepare("UPDATE slot_holds SET payment_link_id = ?2, payment_link_url = ?3, updated_at = ?4 WHERE id = ?1")
    .bind(hold.id, made.id, made.shortUrl, now.toISOString())
    .run();
  const link = { url: made.shortUrl, amount: sale.price.amount, what: visitPaidFor(asked), openUntil: closesAt };
  await queuePayLink(db, { ...link, personId: asked.personId, subject: { kind: "hold", id: hold.id } }, now, deps.log);
  return { ...made, texted: notify };
}

/**
 * A hold's link paid: the order Razorpay made for the link becomes the hold's, then the payment is recorded as made
 * for it, which confirms the hold from Razorpay's own time, as a payment at Checkout does (src/domain/money/payments.ts).
 * Whether it came in time, and so is booked or refunded, is the booking's to decide.
 */
export async function recordHoldLinkPaid(
  db: D1Database,
  paid: { readonly hold: LinkHold; readonly payment: RazorpayPayment; readonly orderId: string },
  hashSalt: string,
  now: Date,
): Promise<void> {
  const { hold, payment, orderId } = paid;
  await db
    .prepare(
      "UPDATE slot_holds SET razorpay_order_id = ?2, updated_at = ?3 WHERE id = ?1 AND razorpay_order_id IS NULL",
    )
    .bind(hold.id, orderId, now.toISOString())
    .run();
  const notes = { hold_id: hold.id, person_id: hold.personId };
  await recordPayment({ db, payment: { ...payment, order_id: orderId, notes }, status: "captured", hashSalt, now });
}
