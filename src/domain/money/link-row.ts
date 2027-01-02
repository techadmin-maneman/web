// A payment link's row as its making and sending read it (./payment-links.ts): the visit's own link, or one of its
// add-ons' (docs/decisions/0431-add-ons.md), with the keys its alerts are told under and the words naming what it pays
// for.

import { shortDate } from "@maneman/web-kit/dates";

export interface LinkRow {
  id: string;
  amount: number;
  /** Null on a link written before links carried their payment's reference. */
  reference: string | null;
  sent_at: string | null;
  refused_at: string | null;
  /** The add-on it pays for, by name; absent or null on the visit's own link. */
  add_on?: string | null;
  add_on_name?: string | null;
}

/** In SQL, that the visit of the link `l` was paid, and not by this link: ops recorded the client's UPI payment. */
export const paidAnotherWay = (l: string): string =>
  `(${l}.add_on IS NULL AND ${l}.paid_at IS NOT NULL AND ${l}.razorpay_payment_id IS NULL)`;

/** Whose link an alert is about: the visit's own, or one of its add-ons'. */
function linkKey(appointmentId: string, link?: LinkRow): string {
  const addOn = link?.add_on ?? null;
  return addOn === null ? appointmentId : `${appointmentId}:${addOn}`;
}
export const refusedKey = (appointmentId: string, link?: LinkRow) => `payment_link:${linkKey(appointmentId, link)}`;
export const failedKey = (appointmentId: string, link?: LinkRow) =>
  `payment_link_failed:${linkKey(appointmentId, link)}`;

/** A link's own columns, an add-on's name with them, from links `l` LEFT JOINed to add_ons `o`. */
export const LINK_COLUMNS_NAMED =
  "l.id, l.amount, l.reference, l.sent_at, l.refused_at, l.add_on, o.name AS add_on_name";

/** What the client's message says the link pays for: "visit of Thu 23 Sep", or "dye at the visit of Thu 23 Sep". */
export function paidForOf(link: LinkRow, day: string): string {
  const name = link.add_on_name ?? null;
  if (name === null) return `visit of ${shortDate(day)}`;
  const named = /^[A-Z][a-z]/.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name;
  return `${named} at the visit of ${shortDate(day)}`;
}
