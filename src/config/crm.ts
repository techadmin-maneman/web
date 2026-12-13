// What the lead sync may write to the Zoho CRM org beyond the fields it has
// always written (src/providers/crm/zoho.ts; docs/decisions/0074-hand-offs-and-messages.md).
//
// Zoho refuses a record carrying a pick-list value the org does not have, so a
// lead written with the referral fields before they exist would not reach the
// CRM at all. scripts/ops/setup-crm.ts creates them, and this turns them on. Staging and production write to the one org
// (docs/decisions/0020-production-on-the-zoho-test-org.md), so one switch serves
// both.

import type { BookingWindow } from "./scheduling.ts";

/**
 * Whether the org has the referral fields: the value "Referral" in Lead_Source,
 * and the Referral_Code and Booked_Window fields. Widened from its literal, so
 * the code for either answer stays checked while the switch stands at one.
 */
export const CRM_ORG_HAS_REFERRAL_FIELDS = true as boolean;

/**
 * Whether the org has what Customer Care's work writes: the last-contact fields (docs/decisions/0137-last-contact-in-the-crm.md),
 * Last_Contact_Date and Last_Contact_Reason with LAST_CONTACT_REASONS' values; and the Lead_Source and Lead_Status of
 * someone who wrote to us (docs/decisions/0396-whoever-writes-is-a-lead.md) or called
 * (docs/decisions/0288-attribution-and-conversions.md). Made by scripts/ops/setup-crm.ts and proved by
 * scripts/ops/check-zoho-setup.ts on 13 December 2026. Off, nothing of the last contact is written, and a WhatsApp or
 * phone lead waits, pending, unsent.
 */
export const CRM_ORG_HAS_CARE_FIELDS = true as boolean;

/** Last_Contact_Reason's values: what a closed chat was about, by the reason Care closed it with. */
export const LAST_CONTACT_REASONS: Readonly<Record<string, string>> = {
  booking: "Booking",
  move_or_cancel: "Move or cancel",
  fit_problem: "Fit problem",
  aftercare: "Aftercare",
  billing: "Billing",
  sign_in: "Signing in",
  try_on: "Try-on",
  data_request: "Their data",
  other: "Other",
};

/** Lead_Source's value for a lead who came through a friend's invite. */
export const REFERRAL_LEAD_SOURCE = "Referral";

/**
 * Booked_Window's values: the three windows a booking asks for, by name. Not their hours, which ops set in the
 * console from a date (docs/decisions/0102-window-times.md): a pick-list's values are fixed in the org by
 * scripts/ops/setup-crm.ts, and Zoho refuses a value it does not hold.
 */
export const BOOKED_WINDOW_NAMES: Readonly<Record<BookingWindow, string>> = {
  morning: "Morning",
  afternoon: "Afternoon",
  evening: "Evening",
};
