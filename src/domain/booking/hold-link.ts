// The Razorpay payment link a booking ops made waits on (docs/decisions/0300-payment-links-on-whatsapp.md): made under
// the hold's own reference and kept on it, then, once the client has paid it, recorded as the hold's payment.

import { shortDate } from "@maneman/web-kit/dates";
import { onAllowlist, type MessagingSettings } from "../../config/settings.ts";
import { failureReason, type Logger } from "../../log.ts";
import type { MadeLink, PaymentsProvider } from "../../providers/payments/index.ts";
import type { RazorpayPayment } from "../../providers/payments/razorpay.ts";
import type { NameForBooking } from "../clients/client-names.ts";
import { queuePayLink, visitPaidFor, type SendNow } from "../money/pay-links.ts";
import { recordPayment, referenceHold } from "../money/payments.ts";
import type { LinkHold } from "./booked-hold.ts";
import type { Hold } from "./hold-slot.ts";
import type { Sale, VisitAsked } from "./visit-booking.ts";
import { holdAdvanceKept } from "../money/advance-links.ts";

/** What of a sale its link says: the service, and what is paid for it. */
type LinkSale = { readonly service: Pick<Sale["service"], "name">; readonly price: Sale["price"] };

/** What the client reads on Razorpay's page: "Mane Man Natural · Fri 25 Sep, morning", as Checkout writes it. */
const linkDescription = (sale: LinkSale, asked: VisitAsked) =>
  `${sale.service.name} · ${shortDate(asked.date)}, ${asked.window}`;

/** What a hold's link is asked for with. */
export interface LinkAsked {
  readonly hold: Hold;
  readonly asked: VisitAsked;
  readonly sale: LinkSale;
  readonly closesAt: Date;
  readonly typedName: NameForBooking | null;
}

/** Why a hold has no link: Razorpay made none, or none it kept; or it cannot say, so one may be open under the hold. */
export type NoLink = "not_made" | "cannot_say";

/** The link Razorpay made under the hold, if a try whose answer never came made one. */
async function linkMadeBefore(payments: PaymentsProvider, reference: string): Promise<MadeLink | NoLink> {
  try {
    return (await payments.findPaymentLink(reference)) ?? "not_made";
  } catch {
    return "cannot_say";
  }
}

/** Cancels a link whose hold went while Razorpay made it; one Razorpay will not cancel closes as the hold would have. */
export async function cancelUnkept(
  deps: { readonly payments: PaymentsProvider; readonly log: Logger },
  holdId: string,
  linkId: string,
): Promise<void> {
  try {
    await deps.payments.cancelPaymentLink(linkId);
  } catch (error) {
    deps.log.warn("hold_link_not_cancelled", { hold_id: holdId, reason: failureReason(error) });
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
 * ops are never told a link went that did not. A name typed for the client is theirs once the link is made. With none,
 * why, and the hold is then the caller's to let go; none is kept either where the hold was let go while Razorpay made
 * it, as by the client's erasure, or the advance its price is net of was refunded meanwhile, and the link is cancelled.
 */
export async function sendHoldLink(
  db: D1Database,
  deps: {
    readonly payments: PaymentsProvider;
    readonly log: Logger;
    readonly messagingSettings: MessagingSettings;
    readonly sendNow: SendNow;
  },
  held: LinkAsked,
  now: Date,
): Promise<(MadeLink & { readonly texted: boolean }) | NoLink> {
  const { hold, asked, sale, closesAt, typedName } = held;
  const client = await db
    .prepare("SELECT name, mobile_e164 FROM people WHERE id = ?1")
    .bind(asked.personId)
    .first<{ name: string; mobile_e164: string }>();
  const reference = await holdReference(db, hold.id, now);
  const contact = client?.mobile_e164 ?? "";
  const notify = onAllowlist(deps.messagingSettings, contact);
  let made: MadeLink | NoLink;
  try {
    made = await deps.payments.createPaymentLink({
      amount: sale.price.amount,
      reference,
      description: linkDescription(sale, asked),
      customer: { name: typedName?.name ?? client?.name ?? "", contact },
      notes: { hold_id: hold.id, person_id: asked.personId },
      closesAt,
      notify,
    });
  } catch (error) {
    deps.log.warn("hold_link_failed", { hold_id: hold.id, reason: failureReason(error) });
    made = await linkMadeBefore(deps.payments, reference);
  }
  if (typeof made === "string") return made;
  if (!notify) deps.log.info("payment_link_not_texted", { hold_id: hold.id });
  // Beside Razorpay's SMS, the link on WhatsApp.
  const [kept] = await db.batch([
    db
      .prepare(
        `UPDATE slot_holds SET payment_link_id = ?2, payment_link_url = ?3, updated_at = ?4
         WHERE id = ?1 AND state = 'held' AND ${holdAdvanceKept("slot_holds")}`,
      )
      .bind(hold.id, made.id, made.shortUrl, now.toISOString()),
    ...(typedName?.keptWith(hold.id) ?? []),
  ]);
  if ((kept?.meta.changes ?? 0) === 0) {
    await cancelUnkept(deps, hold.id, made.id);
    return "not_made";
  }
  const link = { url: made.shortUrl, amount: sale.price.amount, what: visitPaidFor(asked), openUntil: closesAt };
  await queuePayLink(db, { ...link, personId: asked.personId, subject: { kind: "hold", id: hold.id } }, now, deps);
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
