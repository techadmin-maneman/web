// The payment link a consultation and fit in one visit is paid by, once the client is fitted
// (docs/decisions/0105-a-consultation-and-fit-in-one-visit.md; src/policy/one-visit.ts).
//
// It is made when the technician closes the visit as done, for the product the client chose, at its price in the
// price book on the visit's day, less any discount code entered on the booking before GST
// (docs/decisions/0108-discount-codes.md), and Razorpay texts it to the client itself. A visit has one link, and its row is
// written before Razorpay is asked, with the reference its payment will have (src/domain/money/payments.ts), which the client
// reads on Razorpay's page. The close asks once and lands whatever Razorpay answers, so a phone is never held
// up by it; a link the close could not have made, for a timeout, a 5xx or a missing key, is asked for again by the
// cron, a few a run. Razorpay refuses a second link under the same reference, which is what a try whose
// answer never came leaves behind, so a refusal first looks for the link by its reference and keeps it if it is
// there. A link Razorpay refuses outright is not asked for again, and ops are told once, with the visit's ID as the
// reference of the link they then make by hand. Until it is paid, the Tasks board lists it (src/domain/ops/tasks.ts).
//
// Paid, Razorpay's webhook says so (src/routes/hooks/razorpay.ts), or the cron finds it paid when the webhook never
// came (src/domain/money/razorpay-catch-up.ts): the payment is the visit's, as a payment made ahead is, and follows the same
// path to Books (src/domain/books/books-sync.ts), and the client gets our receipt on WhatsApp. A link ops made by hand finds
// the visit by its reference, the visit's ID. A link paid is ./payment-links-paid.ts.
//
// A visit booked in the client's app is never texted by Razorpay, nor reminded: its link goes on WhatsApp, at once, and
// shows on its card in the app (docs/decisions/0418-app-bookings-get-no-razorpay-texts.md).

import { shortDate } from "@maneman/web-kit/dates";
import { payLinkSentAgain, queuePayLink, type SendNow } from "./pay-links.ts";
import { onAllowlist, type MessagingSettings } from "../../config/settings.ts";
import type { CallBudget } from "../../lib/call-budget.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { failureReason, type Logger } from "../../log.ts";
import { linkClosed, oneVisitLinkClosesAt } from "../../policy/one-visit.ts";
import type { PaymentsProvider } from "../../providers/payments/index.ts";
import { isRefusal } from "../../providers/provider-error.ts";
import { paymentsTab, type AlertOnce, type ResolveAlert } from "../platform/alerts.ts";
import { codeAsRead } from "./discount-code-uses.ts";
import { referenceLink } from "./payments.ts";
import { advanceStillFor, lessVisitAdvance, type VisitNet } from "./advance-links.ts";
import { priceOf, type Price } from "./price-book.ts";
import { cancelAtRazorpay } from "./payment-link-close.ts";
import { partsOf, type PriceParts } from "../../policy/packages.ts";
import { visitPriceOf } from "../booking/client-prices.ts";
import { serviceOf } from "../booking/services.ts";
import { visitMessage } from "../messages/visit-messages.ts";
import { cityOfVisit } from "../cities/cities.ts";
import { ALERT_WORDS } from "../../config/alert-words.ts";
import { oneVisitOwedAtVisit } from "../booking/hold-slot.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";

/** What asking for the link came to; "free" when a discount code left nothing to pay, so no link was asked for. */
export type LinkSent = "sent" | "already_sent" | "unpriced" | "refused" | "unavailable" | "free" | "at_visit";

export interface LinkDeps {
  readonly payments: PaymentsProvider;
  readonly alertOnce: AlertOnce;
  readonly resolveAlert: ResolveAlert;
  readonly log: Logger;
  /** Whose numbers Razorpay may text the link to. */
  readonly messagingSettings: MessagingSettings;
  /** Sends the link's WhatsApp message at once: beside Razorpay's SMS, or alone for a visit booked in the app. */
  readonly sendNow: SendNow;
}

/** The visit a link is for: the client Razorpay texts it to, and what they pay for. */
export interface FittedVisit {
  readonly appointmentId: string;
  readonly personId: string;
  /** The first fit's service the client chose, by its tier; or the service of their own hair patch. */
  readonly tier: string;
  /** India's date of the visit, which prices it. */
  readonly day: string;
}

interface LinkRow {
  id: string;
  amount: number;
  /** Null on a link written before links carried their payment's reference. */
  reference: string | null;
  sent_at: string | null;
  refused_at: string | null;
}

/** How many unsent links one cron run asks Razorpay for at most. */
const LINKS_PER_PASS = 5;

/** Outside calls one link may cost: its making, and the look for one Razorpay says it already made. */
const CALLS_PER_LINK = 2;

/** A failure other than a refusal is told once it has happened this many times, five minutes apart. */
const FAILURES_BEFORE_ALERT = 3;

const refusedKey = (appointmentId: string) => `payment_link:${appointmentId}`;
const failedKey = (appointmentId: string) => `payment_link_failed:${appointmentId}`;

const LINK_COLUMNS = "id, amount, reference, sent_at, refused_at";

/** The link's reference at Razorpay: its payment's, or the visit's ID on a link written before links had one. */
const referenceOf = (link: LinkRow, visit: FittedVisit) => link.reference ?? visit.appointmentId;

/** What the client reads they are paying for: "Mane Man Natural hair patch". */
export function hairSystemName(product: string | undefined): string {
  if (product === undefined) return "Hair patch";
  return /hair patch$/i.test(product) ? product : `${product} hair patch`;
}

/** What the visit's link came to: the row, nothing to pay, no price in the book, or a code changing as it was made. */
type LinkFor =
  { readonly kind: "link"; readonly row: LinkRow } | { readonly kind: "free" | "unpriced" | "code_changing" };

/** A code going on or coming off the visit as its link is written makes the link be read again, this many times. */
const LINK_TRIES = 3;

/**
 * The visit's link, or a new one for the product at its price on the visit's day, less the visit's discount code
 * before GST. What the code takes off is fixed in the batch that writes the link, which is written only while the code
 * is still the one read. A code that leaves nothing to pay settles the visit instead, with no link and nothing owed,
 * and the client told on WhatsApp.
 */
async function linkFor(db: D1Database, visit: FittedVisit, now: Date): Promise<LinkFor> {
  const current = () =>
    db
      .prepare(`SELECT ${LINK_COLUMNS} FROM payment_links WHERE appointment_id = ?1`)
      .bind(visit.appointmentId)
      .first<LinkRow>();
  for (let tries = 0; tries < LINK_TRIES; tries += 1) {
    const existing = await current();
    if (existing !== null) return { kind: "link", row: existing };
    const listed = await fittedPrice(db, visit);
    if (listed === null) return { kind: "unpriced" };
    const after = await lessVisitAdvance(db, visit, listed, now);
    if (after.price.amount === 0) {
      await settleFree(db, visit, after, now);
      return { kind: "free" };
    }
    // Another close of the same visit may write it first; either way the row is the visit's one.
    const linkId = crypto.randomUUID();
    await db.batch([
      ...after.fix,
      db
        .prepare(
          `INSERT INTO payment_links (id, appointment_id, tier, amount, amount_ex_gst, gst_percent, created_at,
             updated_at)
           SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7 WHERE ${codeAsRead("?2", "?8")} AND ${advanceStillFor("?9", "?2")}
           ON CONFLICT (appointment_id) DO NOTHING`,
        )
        .bind(
          linkId,
          visit.appointmentId,
          visit.tier,
          after.price.amount,
          after.price.amount_ex_gst,
          after.price.gst_percent,
          now.toISOString(),
          after.useId,
          after.advance?.id ?? null,
        ),
      referenceLink(db, linkId, now),
      ...after.offVisit({ sql: "EXISTS (SELECT 1 FROM payment_links WHERE id = ?4)", by: linkId }),
    ]);
  }
  const written = await current();
  return written === null ? { kind: "code_changing" } : { kind: "link", row: written };
}

/**
 * What a fitted one visit costs on its day: the hair system made to the client and the package's service visit. A demo
 * changed into a service has its link already, at the price its client agreed to (./changed-demos.ts).
 */
export async function fittedPrice(db: D1Database, visit: FittedVisit): Promise<Price | null> {
  const city = await cityOfVisit(db, visit.appointmentId);
  return visitPriceOf(db, { type: "first_fit", tier: visit.tier, on: visit.day, city, personId: visit.personId });
}

/**
 * A one visit's hair system priced in its parts, as the client approves it: the hair system, with any code taken off,
 * and its package's service visit in the visit's city (docs/decisions/0361-prices-after-the-consultation.md).
 */
export async function fittedParts(
  db: D1Database,
  visit: Pick<FittedVisit, "appointmentId" | "day">,
  tier: string,
  price: Price,
): Promise<PriceParts | null> {
  const city = await cityOfVisit(db, visit.appointmentId);
  return partsOf(price, await priceOf(db, "service", { on: visit.day, tier, city }));
}

/**
 * A one visit a discount code made free: what the code took is fixed, nothing is owed, so no link and no task, and
 * the client is told on WhatsApp, once, as a paid visit's client is. The message is queued here and the sweeper sends
 * it within minutes, as it sends any the queue never had. The visit is marked as owing nothing, which settles an
 * invited friend's referral as a payment would (src/domain/referrals/referral-grants.ts).
 */
async function settleFree(db: D1Database, visit: FittedVisit, after: VisitNet, now: Date): Promise<void> {
  const told = await db
    .prepare("SELECT 1 FROM outbound_messages WHERE subject_id = ?1 AND kind = 'nothing_to_pay'")
    .bind(visit.appointmentId)
    .first();
  const message = visitMessage(db, {
    personId: visit.personId,
    appointmentId: visit.appointmentId,
    kind: "nothing_to_pay",
    now,
  });
  await db.batch([
    ...after.fix,
    ...after.offVisit(),
    db
      .prepare("UPDATE appointments SET nothing_owed_at = COALESCE(nothing_owed_at, ?2) WHERE id = ?1")
      .bind(visit.appointmentId, now.toISOString()),
    ...(told === null ? [message.statement] : []),
  ]);
}

/**
 * A fitted one visit while online payment is off (docs/decisions/0209-paid-at-the-visit-by-upi.md): no link, but its
 * booking owes the product's price, less the visit's discount code, by UPI at the visit, as a paid visit ops booked
 * then does; ops record it once it is in the account. A code that leaves nothing to pay settles it, as with a link.
 */
export async function oweAtVisit(db: D1Database, visit: FittedVisit, now: Date): Promise<LinkSent> {
  const listed = await fittedPrice(db, visit);
  if (listed === null) return "unpriced";
  const after = await lessVisitAdvance(db, visit, listed, now);
  if (after.price.amount === 0) {
    await settleFree(db, visit, after, now);
    return "free";
  }
  await db.batch([...after.fix, oneVisitOwedAtVisit(db, visit.appointmentId, after.price, now), ...after.offVisit()]);
  return "at_visit";
}

/** The visit's link at its close: written once, then asked of Razorpay once; what could not be made waits for the cron. */
export async function sendPaymentLink(
  db: D1Database,
  deps: LinkDeps,
  visit: FittedVisit,
  now: Date,
): Promise<LinkSent> {
  const made = await linkFor(db, visit, now);
  if (made.kind === "free") return "free";
  if (made.kind !== "link") {
    const product = (await serviceOf(db, "first_fit", visit.tier))?.name ?? visit.tier;
    await deps.alertOnce({
      key: refusedKey(visit.appointmentId),
      message: ALERT_WORDS.payment_link_not_made({ visit: visit.appointmentId, product, why: made.kind }),
      link: paymentsTab(visit.personId),
    });
    return made.kind === "unpriced" ? "unpriced" : "unavailable";
  }
  const link = made.row;
  if (link.sent_at !== null) return "already_sent";
  if (link.refused_at !== null) return "refused";
  return askRazorpay({ db, deps, link, visit, now });
}

/** Tells Finance of a one visit closed by hand whose link may not have been made: no row may stand to ask again from. */
export const tellLinkStopped = (deps: LinkDeps, visit: { readonly id: string; readonly personId: string }) =>
  deps.alertOnce({
    key: refusedKey(visit.id),
    message: ALERT_WORDS.payment_link_stopped({ visit: visit.id }),
    link: paymentsTab(visit.personId),
  });

/** Why a one visit's link was not made, for ops, naming the hair system the client was fitted with. */
interface UnsentRow extends LinkRow {
  appointment_id: string;
  tier: string;
  person_id: string;
  window_start: string;
}

/**
 * The links a close could not have made, asked of Razorpay again, oldest first: a few a run, each paid for from the
 * run's outside calls first. Never one for a client erased since. Answers how many were made.
 */
export async function sendUnsentLinks(db: D1Database, deps: LinkDeps, now: Date, budget: CallBudget): Promise<number> {
  const { results } = await db
    .prepare(
      `SELECT l.id, l.amount, l.reference, l.sent_at, l.refused_at, l.appointment_id, l.tier, a.person_id,
         a.window_start
       FROM payment_links l JOIN appointments a ON a.id = l.appointment_id
       WHERE l.sent_at IS NULL AND l.refused_at IS NULL AND l.cancelled_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM people p WHERE p.id = a.person_id AND p.erased_at IS NOT NULL)
       ORDER BY l.created_at LIMIT ?1`,
    )
    .bind(LINKS_PER_PASS)
    .all<UnsentRow>();
  let sent = 0;
  for (const row of results) {
    if (!budget.spend(CALLS_PER_LINK)) break;
    if ((await askRazorpay({ db, deps, link: row, visit: fittedVisitOf(row), now })) === "sent") sent += 1;
  }
  return sent;
}

function fittedVisitOf(row: UnsentRow): FittedVisit {
  return {
    appointmentId: row.appointment_id,
    personId: row.person_id,
    tier: row.tier,
    day: indiaDate(new Date(row.window_start)),
  };
}

/** What ops sending a client's link again came to: texted again, made now, or why it was not sent. */
type Resent = "resent" | "sent" | "not_texted" | "paid" | "refused" | "closed" | "unavailable" | "not_found";

interface ResendRow extends UnsentRow {
  razorpay_link_id: string | null;
  paid_at: string | null;
  short_url: string | null;
  closes_at: string | null;
  cancelled_at: string | null;
}

/**
 * Whether the visit was booked in the client's app, whose links Razorpay never texts: by its first booking, as its job
 * card names where it was booked, a move made since in the app or by ops being a booking of its own.
 */
async function bookedInApp(db: D1Database, appointmentId: string): Promise<boolean> {
  const hold = await db
    .prepare(
      `SELECT booked_from FROM slot_holds WHERE appointment_id = ?1 AND state = 'booked'
       ORDER BY created_at, rowid LIMIT 1`,
    )
    .bind(appointmentId)
    .first<{ booked_from: string | null }>();
  return hold?.booked_from === "app";
}

/**
 * A link of a visit booked in the app sent again on WhatsApp alone: under the token it went with, or under a new one
 * where none is open, while Razorpay's link is; never as Razorpay's text. A link closed is not sent, nor said sent where
 * its message could not be written.
 */
async function resendOnWhatsapp(db: D1Database, deps: LinkDeps, row: ResendRow, now: Date): Promise<Resent> {
  const subject = { kind: "payment_link", id: row.id } as const;
  const sentAgain = await payLinkSentAgain(db, subject, now, deps.sendNow);
  if (!sentAgain) {
    if (row.short_url === null || row.closes_at === null) return "unavailable";
    const what = `visit of ${shortDate(fittedVisitOf(row).day)}`;
    const paidFor = { personId: row.person_id, subject, amount: row.amount, what, url: row.short_url };
    if (!(await queuePayLink(db, { ...paidFor, openUntil: new Date(row.closes_at) }, now, deps))) return "unavailable";
  }
  deps.log.info("payment_link_resent", { appointment_id: row.appointment_id, by: "whatsapp" });
  return "resent";
}

/** A visit's payment link, by its own ID; null for a visit with none. */
export async function linkOfVisit(db: D1Database, appointmentId: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT id FROM payment_links WHERE appointment_id = ?1")
    .bind(appointmentId)
    .first<{ id: string }>();
  return row?.id ?? null;
}

/** The visit a payment link is for, by the link's own ID; null for no such link. */
export async function visitOfOwnLink(db: D1Database, linkId: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT appointment_id FROM payment_links WHERE id = ?1")
    .bind(linkId)
    .first<{ appointment_id: string }>();
  return row?.appointment_id ?? null;
}

/**
 * Ops send a client's unpaid link again: Razorpay texts the link it made once more, or, for a visit booked in the app,
 * WhatsApp alone sends it; and a link the close could not have made is asked for now rather than at the cron's next run. A link already paid is not sent, nor one Razorpay
 * refused, which ops send from Razorpay's dashboard. A number messaging may not text (a staging test record) is not
 * texted again. An erased client's link is not found.
 */
export async function resendLink(db: D1Database, deps: LinkDeps, linkId: string, now: Date): Promise<Resent> {
  const row = await db
    .prepare(
      `SELECT l.id, l.amount, l.reference, l.sent_at, l.refused_at, l.paid_at, l.razorpay_link_id, l.appointment_id,
         l.tier, l.short_url, l.closes_at, l.cancelled_at, a.person_id, a.window_start
       FROM payment_links l JOIN appointments a ON a.id = l.appointment_id JOIN people pe ON pe.id = a.person_id
       WHERE l.id = ?1 AND pe.erased_at IS NULL`,
    )
    .bind(linkId)
    .first<ResendRow>();
  if (row === null) return "not_found";
  if (row.paid_at !== null) return "paid";
  if (row.refused_at !== null) return "refused";
  if (row.cancelled_at !== null) return "closed";
  // Razorpay takes no payment on a link past its close, so sending it again sends nothing that could be paid.
  if (linkClosed({ sentAt: row.sent_at, closesAt: row.closes_at }, now)) return "closed";
  if (row.razorpay_link_id === null) return askRazorpay({ db, deps, link: row, visit: fittedVisitOf(row), now });
  const client = await db.prepare("SELECT mobile_e164 FROM people WHERE id = ?1").bind(row.person_id).first<{
    mobile_e164: string;
  }>();
  if (!onAllowlist(deps.messagingSettings, client?.mobile_e164 ?? "")) {
    deps.log.info("payment_link_not_texted", { appointment_id: row.appointment_id });
    return "not_texted";
  }
  if (await bookedInApp(db, row.appointment_id)) return resendOnWhatsapp(db, deps, row, now);
  try {
    await deps.payments.resendPaymentLink(row.razorpay_link_id);
  } catch (error) {
    deps.log.warn("payment_link_resend_failed", { appointment_id: row.appointment_id, reason: failureReason(error) });
    return "unavailable";
  }
  deps.log.info("payment_link_resent", { appointment_id: row.appointment_id });
  await payLinkSentAgain(db, { kind: "payment_link", id: row.id }, now, deps.sendNow);
  return "resent";
}

/** Asks Razorpay to make the link and text it to the client; never throws. */
async function askRazorpay({
  db,
  deps,
  link,
  visit,
  now,
}: {
  db: D1Database;
  deps: LinkDeps;
  link: LinkRow;
  visit: FittedVisit;
  now: Date;
}): Promise<Extract<LinkSent, "sent" | "refused" | "unavailable">> {
  const client = await db
    .prepare("SELECT name, mobile_e164 FROM people WHERE id = ?1")
    .bind(visit.personId)
    .first<{ name: string; mobile_e164: string }>();
  const contact = client?.mobile_e164 ?? "";
  const notify = onAllowlist(deps.messagingSettings, contact) && !(await bookedInApp(db, visit.appointmentId));
  // The one visit is paid the same day, or within the days ops allow after it.
  const closesAt = oneVisitLinkClosesAt(now, (await readOpsInputs(db, now)).paymentLinks.one_visit_days);
  try {
    const made = await deps.payments.createPaymentLink({
      amount: link.amount,
      reference: referenceOf(link, visit),
      // Razorpay shows it on the page its text opens, so it names no hair system: that is the receipt's and invoice's.
      description: `Mane Man · visit of ${shortDate(visit.day)}`,
      customer: { name: client?.name ?? "", contact },
      notes: { appointment_id: visit.appointmentId, person_id: visit.personId },
      closesAt,
      notify,
    });
    if (!notify) deps.log.info("payment_link_not_texted", { appointment_id: visit.appointmentId });
    await keepLink(db, deps, { link, visit, made, closesAt }, now);
    return "sent";
  } catch (error) {
    const reason = failureReason(error);
    deps.log.warn("payment_link_failed", { appointment_id: visit.appointmentId, reason });
    if (isRefusal(error)) return refusedOrMadeBefore(db, deps, { link, visit, reason, closesAt }, now);
    await tellFailure(deps, visit, reason);
    return "unavailable";
  }
}

/**
 * A refusal. Razorpay refuses a second link under a reference it already holds, which a try whose answer never came
 * leaves behind: that link is the visit's, already texted to the client, and is kept. Any other is refused for good,
 * and ops are told once.
 */
async function refusedOrMadeBefore(
  db: D1Database,
  deps: LinkDeps,
  refused: { readonly link: LinkRow; readonly visit: FittedVisit; readonly reason: string; readonly closesAt: Date },
  now: Date,
): Promise<Extract<LinkSent, "sent" | "refused" | "unavailable">> {
  const { link, visit, reason, closesAt } = refused;
  let madeBefore: { id: string; shortUrl: string } | null;
  try {
    madeBefore = await deps.payments.findPaymentLink(referenceOf(link, visit));
  } catch (error) {
    await tellFailure(deps, visit, failureReason(error));
    return "unavailable";
  }
  if (madeBefore !== null) {
    await keepLink(db, deps, { link, visit, made: madeBefore, closesAt }, now);
    return "sent";
  }
  await db
    .prepare("UPDATE payment_links SET refused_at = ?2, updated_at = ?2 WHERE id = ?1")
    .bind(link.id, now.toISOString())
    .run();
  await deps.alertOnce({
    key: refusedKey(visit.appointmentId),
    message: ALERT_WORDS.payment_link_refused({ visit: visit.appointmentId, amount: link.amount, reason }),
    link: paymentsTab(visit.personId),
  });
  return "refused";
}

/** The link Razorpay made, kept on its row, and whatever ops were told of it closed. */
async function keepLink(
  db: D1Database,
  deps: LinkDeps,
  kept: {
    readonly link: LinkRow;
    readonly visit: FittedVisit;
    readonly made: { id: string; shortUrl: string };
    readonly closesAt: Date;
  },
  now: Date,
): Promise<void> {
  const row = await db
    .prepare(
      `UPDATE payment_links SET razorpay_link_id = ?2, short_url = ?3, sent_at = ?4, updated_at = ?4, closes_at = ?5
       WHERE id = ?1 RETURNING cancelled_at, razorpay_cancelled_at`,
    )
    .bind(kept.link.id, kept.made.id, kept.made.shortUrl, now.toISOString(), kept.closesAt.toISOString())
    .first<{ cancelled_at: string | null; razorpay_cancelled_at: string | null }>();
  await deps.resolveAlert(failedKey(kept.visit.appointmentId));
  // Its visit closed, nothing to pay, while Razorpay was making it; the close found it by its reference and cancelled
  // it there already, or did not.
  if (row !== null && row.cancelled_at !== null) {
    const { appointmentId, personId } = kept.visit;
    if (row.razorpay_cancelled_at === null) {
      await cancelAtRazorpay(db, deps, { appointmentId, personId, razorpayLinkId: kept.made.id }, now);
    }
    return;
  }
  deps.log.info("payment_link_sent", { appointment_id: kept.visit.appointmentId });
  // The link on WhatsApp, beside Razorpay's SMS or, booked in the app, alone (ADRs 0300 and 0418).
  const what = `visit of ${shortDate(kept.visit.day)}`;
  const subject = { kind: "payment_link", id: kept.link.id } as const;
  const paidFor = { personId: kept.visit.personId, subject, amount: kept.link.amount, what };
  await queuePayLink(db, { ...paidFor, url: kept.made.shortUrl, openUntil: kept.closesAt }, now, deps);
}

/** A failure on the way, which the cron tries again: ops are told once it has happened three times. */
async function tellFailure(deps: LinkDeps, visit: FittedVisit, reason: string): Promise<void> {
  await deps.alertOnce({
    key: failedKey(visit.appointmentId),
    message: ALERT_WORDS.payment_link_failed({ visit: visit.appointmentId, times: FAILURES_BEFORE_ALERT, reason }),
    link: paymentsTab(visit.personId),
    after: FAILURES_BEFORE_ALERT,
  });
}
