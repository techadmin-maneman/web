// A consultation and the first fit in one visit (docs/decisions/0105-a-consultation-and-fit-in-one-visit.md). How
// such a booking holds no payment is still to be confirmed (open point 90).
//
// The site books it as a first fit marked as one visit, with nothing paid (src/domain/booking/public-booking.ts). The client
// chooses the product with the technician, who fits it from their kit; closing the visit as done sends the client a
// Razorpay payment link for it (src/domain/money/payment-links.ts). A client who decides against it ends the visit as a
// consultation, with nothing charged.

import { FIRST_FIT_WINDOWS, type BookingWindow } from "../config/scheduling.ts";
import { DAY_MS, MINUTE_MS } from "../lib/durations.ts";
import { addDays, indiaDate, indiaInstant } from "../lib/india-time.ts";
import { FREE_CHANGE_NOTICE_HOURS, type SoldTerms } from "./moving-a-visit.ts";
import { PAYMENT_LINKS } from "./pay-by-link.ts";

/** When a payment link Razorpay makes at this moment stops taking payment, open for ops' days (`payment_links`). */
export const paymentLinkClosesAt = (madeAt: Date, days: number): Date => new Date(madeAt.getTime() + days * DAY_MS);

/** The least a one visit's link stays open: Razorpay refuses a link that closes within 15 minutes of being made. */
const ONE_VISIT_LINK_OPEN_AT_LEAST_MS = 30 * MINUTE_MS;

/**
 * When a one visit's payment link stops taking payment: at midnight in India at the end of the day it is sent, or of
 * ops' `days` after it (`payment_links`, none to begin with, as the visit is paid the same day), and never sooner than
 * half an hour after it is sent.
 */
export const oneVisitLinkClosesAt = (sentAt: Date, days: number): Date => {
  const endOfDay = indiaInstant(addDays(indiaDate(sentAt), days + 1), "00:00");
  return new Date(Math.max(endOfDay.getTime(), sentAt.getTime() + ONE_VISIT_LINK_OPEN_AT_LEAST_MS));
};

/**
 * The latest a link with no closing time of its own can have been sent and be closed by `now`: one made before links
 * kept their closing time was open the committed days.
 */
export const closedIfSentBy = (now: Date): Date => new Date(now.getTime() - PAYMENT_LINKS.pay_within_days * DAY_MS);

/**
 * Whether a link has stopped taking payment, as the Tasks board counts it: by its own close, or, made before links kept
 * one, the committed days after it was sent. One not sent yet has not.
 */
export const linkClosed = (
  link: { readonly sentAt: string | null; readonly closesAt: string | null },
  now: Date,
): boolean =>
  link.closesAt === null
    ? link.sentAt !== null && link.sentAt <= closedIfSentBy(now).toISOString()
    : link.closesAt <= now.toISOString();

/**
 * How long a one visit is held for until ops set it in Settings (`one_visit_minutes`), whatever a consultation and a
 * first fit are booked for: two hours. The site's lines name no length for it.
 */
export const ONE_VISIT_MINUTES = 120;

/**
 * What the site's form books: the consultation alone, the consultation and the fit in one visit, or a service of the
 * client's own patch (docs/decisions/0406-service-your-own-patch.md).
 */
export const PLANS = ["consultation", "one_visit", "own_patch"] as const;
export type Plan = (typeof PLANS)[number];

/**
 * The windows a one visit can start in: the first fit's, whose three hours do not fit in the evening's half-slots
 * (docs/decisions/0035-window-slot-map.md). An evening visit that ends by 8 pm waits for a visit's minutes to be
 * counted against the day's times.
 */
export const ONE_VISIT_WINDOWS = FIRST_FIT_WINDOWS;

/** Whether a plan's visit can start in a window: one visit in the morning or the afternoon, any other in all three. */
export function planStartsIn(plan: Plan, window: BookingWindow): boolean {
  if (plan !== "one_visit") return true;
  return (ONE_VISIT_WINDOWS as readonly BookingWindow[]).includes(window);
}

/** What a one visit is sold under: nothing is charged for missing it or for changing it late. */
export const ONE_VISIT_TERMS: SoldTerms = {
  noticeHours: FREE_CHANGE_NOTICE_HOURS,
  lateCharge: "nothing",
  noShowCharge: "nothing",
};

/**
 * Where a visit booked as one stands: booked until the technician closes it, then fitted, or declined when the client
 * decided against it at the consultation, which makes it a consultation.
 */
export type OneVisitState = "booked" | "fitted" | "declined";

/**
 * What the client decided at the visit, as the technician's piece step records it: the product they chose and were
 * fitted with, whose payment link closing the visit sends; that they decided against it; or the product they chose
 * with its fit booked for another day (docs/decisions/0247-the-steps-left.md). Either of the last two makes the visit
 * a consultation, with nothing to pay; the fit booked for later is paid at its own visit.
 */
export type Decision =
  { readonly declined: true } | { readonly product: string } | { readonly product: string; readonly fit_later: true };

/** Whether the client was fitted at the visit: a product chosen and not booked for later. */
export const fitsToday = (decision: Decision): decision is { readonly product: string } =>
  "product" in decision && !("fit_later" in decision);

/** Whether a visit is paid for at the visit: a one visit still to happen, or one the client was fitted at. */
export const paidAtTheVisit = (state: OneVisitState | null): boolean => state === "booked" || state === "fitted";
