// A hold's stages, as SQL fragments the queries about holds share (docs/architecture.md, "A hold's stages"). `hold`
// names the slot_holds row in the query a fragment goes into.

import { PAYMENT_GRACE_SECONDS } from "../../config/scheduling.ts";

/** A hold's state column: held while it keeps its time, booked once it is a visit, released once let go. */
export type HoldState = "held" | "booked" | "released";

/**
 * When an unpaid hold stops keeping its time: its countdown, then the grace it was made with, or the committed two
 * minutes for a hold made before holds kept one.
 */
export const graceEnds = (hold: string): string =>
  `strftime('%Y-%m-%dT%H:%M:%fZ', ${hold}.expires_at, '+' || COALESCE(${hold}.grace_seconds, ${String(PAYMENT_GRACE_SECONDS)}) || ' seconds')`;

/**
 * A booking ops made that waits on its payment link, paid or not, until its grace is over: what refuses the client a
 * second of its kind (visit-booking.ts), and what ops are shown for it. `now` is the time's parameter.
 */
export const heldOnLink = (hold: string, now: string): string =>
  `${hold}.pay_by_link = 1 AND ${hold}.state = 'held' AND ${graceEnds(hold)} > ${now}`;

/** graceEnds, for a hold already read: the last moment a payment for it counts as made in time. */
export function graceEndOf(hold: { readonly expires_at: string; readonly grace_seconds: number | null }): Date {
  const graceSeconds = hold.grace_seconds ?? PAYMENT_GRACE_SECONDS;
  return new Date(Date.parse(hold.expires_at) + graceSeconds * 1000);
}

/** Keeping its time at `now`: paid for, or inside its countdown and grace. */
export const keepingItsTime = (hold: string, now: string): string =>
  `${hold}.state = 'held' AND (${hold}.confirmed_at IS NOT NULL OR ${graceEnds(hold)} > ${now})`;

/** Paid for, or taken free or on a credit, and not yet a visit: its request, or the half-hour pass, books it. */
export const paidNotBooked = (hold: string): string => `${hold}.state = 'held' AND ${hold}.confirmed_at IS NOT NULL`;

/**
 * Whether a move the client has paid for, or booked free, waits to be booked onto visit `a`. It is booked onto the visit
 * as it was when the client chose the time, so ops' move, and the evening's re-plan, wait for it.
 */
export const CLIENT_MOVING = `EXISTS (SELECT 1 FROM slot_holds h WHERE h.moves_appointment_id = a.id AND ${paidNotBooked("h")})`;

/**
 * A client's own holds the app lets go when it holds them another: unconfirmed, with no Razorpay order and no payment
 * link, so nothing can be paid on them. `person` is the client's parameter.
 */
export const ownUnpaid = (hold: string, person: string): string =>
  `${hold}.person_id = ${person} AND ${hold}.confirmed_at IS NULL AND ${hold}.razorpay_order_id IS NULL AND ${hold}.pay_by_link = 0`;

/**
 * A client's own hold for a new visit of this service, already at Checkout, with its countdown still running. A payment
 * may still land on its order, so it is never let go; asked for again, the client is given it back to pay on. Each
 * parameter is the query's placeholder for it.
 */
export const ownAtCheckout = (
  hold: string,
  on: { readonly person: string; readonly type: string; readonly tier: string; readonly now: string },
): string =>
  `${hold}.person_id = ${on.person} AND ${hold}.type = ${on.type} AND ${hold}.tier = ${on.tier}
   AND ${hold}.state = 'held' AND ${hold}.confirmed_at IS NULL AND ${hold}.razorpay_order_id IS NOT NULL
   AND ${hold}.pay_by_link = 0 AND ${hold}.moves_appointment_id IS NULL AND ${hold}.expires_at > ${on.now}`;

/** Whether a hold is booked at once, with nothing to pay first, and so is confirmed as it is made: the site's, WhatsApp's or a call's. */
export const isBookedAtOnce = (hold: {
  readonly from?: "app" | "site" | "whatsapp" | "ops";
  readonly payByLink?: boolean;
  readonly callId?: string;
}): boolean =>
  hold.callId !== undefined || ((hold.from === "site" || hold.from === "whatsapp") && hold.payByLink !== true);
