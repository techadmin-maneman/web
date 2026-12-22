// A visit ops book from the console that the client pays for: the slot is held while a Razorpay payment link is
// open, and the visit is booked once it is paid. A visit nothing is paid for at booking, free, on a credit, or a
// consultation and fit in one visit, is booked at once.

import { HOUR_MS, MINUTE_MS } from "../lib/durations.ts";

export const PAYMENT_LINK_KEYS = [
  "holds_hours",
  "closes_before_hours",
  "pay_within_days",
  "one_visit_days",
  "advance_percent",
  "advance_hours",
] as const;
/**
 * The longest a console link keeps its slot; how long before the visit it closes at the latest, so the technician
 * knows of the visit in time; how long a custom order's link takes payment once it is made; and how many days after
 * the day it is sent a one visit's link stays open, none to begin with, as the one visit is paid the same day
 * (src/policy/one-visit.ts); the share of the recommended hair system's fit price an advance asks for, and how long its
 * link takes payment (docs/decisions/0432-an-advance-on-the-fit.md). Ops set them in Settings.
 */
export type PaymentLinks = Readonly<Record<(typeof PAYMENT_LINK_KEYS)[number], number>>;

export const PAYMENT_LINKS: PaymentLinks = {
  holds_hours: 24,
  closes_before_hours: 2,
  pay_within_days: 14,
  one_visit_days: 0,
  advance_percent: 20,
  advance_hours: 24,
};

/** Razorpay takes no link that closes sooner than this after it is made. */
const SHORTEST_LINK_MINUTES = 15;

/**
 * When the link stops taking payment and the slot is let go: the hold's end, or its close before the visit,
 * whichever comes first. Null for a visit too close for a link.
 */
export function linkOpenUntil(now: Date, visitStart: Date, links: PaymentLinks = PAYMENT_LINKS): Date | null {
  const dayOn = now.getTime() + links.holds_hours * HOUR_MS;
  const beforeVisit = visitStart.getTime() - links.closes_before_hours * HOUR_MS;
  const until = Math.min(dayOn, beforeVisit);
  if (until < now.getTime() + SHORTEST_LINK_MINUTES * MINUTE_MS) return null;
  return new Date(until);
}
