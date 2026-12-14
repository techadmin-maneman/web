// Booking from the public site, /book and an invite's /r/:code, which asks for the full address before it books
// (ADR 0025, item 62; docs/decisions/0081-the-site-takes-the-address.md). The form proves the number with its
// WhatsApp code before it books, and needs no login, so it never moves where that person's visits go; a number we
// know is told why nothing was booked only once its code proved it. src/domain/booking/public-booking.ts applies it.
//
// The form books the consultation, or the consultation and the first fit in one visit, paid for at the visit
// (src/policy/one-visit.ts; docs/decisions/0105-a-consultation-and-fit-in-one-visit.md), with nothing paid to book either;
// or a service of the client's own patch, paid for by a link (docs/decisions/0406-service-your-own-patch.md).

/**
 * What a booking from the site does with the address typed into it: "saved", as the person's, when they have
 * none; "on_account" when they have one, which is kept and used, and the typed one is not written.
 */
type TypedAddress = "saved" | "on_account";

export function typedAddress(person: { readonly hasSavedAddress: boolean }): TypedAddress {
  return person.hasSavedAddress ? "on_account" : "saved";
}

/**
 * Why the site books nothing for a number we know: the page says it, since the number's WhatsApp code proved it, and
 * its owner is told on WhatsApp as well.
 */
export const NOT_BOOKED_FROM_SITE = ["consultation_exists", "book_in_app", "address_not_served"] as const;
export type NotBookedFromSite = (typeof NOT_BOOKED_FROM_SITE)[number];

/** Null when the person may book what they asked for from the site, as anyone may. */
export function notBookedFromSite(person: {
  /** The visit they asked for, of which a client has one at a time: a consultation, or a service of their own patch. */
  readonly hasOneToCome: boolean;
  /** Whether the visit's kind is one they may book now: a service of their own patch only until we have fitted them. */
  readonly mayBook: boolean;
  /** Whether the address on their account is in a pincode we do not come to; false when they have none. */
  readonly addressOutsideArea: boolean;
}): NotBookedFromSite | null {
  if (person.hasOneToCome) return "consultation_exists";
  if (!person.mayBook) return "book_in_app";
  if (person.addressOutsideArea) return "address_not_served";
  return null;
}
