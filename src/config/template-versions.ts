// Which version of a WhatsApp text goes out (docs/decisions/0420-the-demo-and-the-hair-patch.md), apart from the texts
// themselves (./approved-templates.ts), so the console can show the words a send will use and load nothing else.

import type { TemplateName } from "./message-templates.ts";

/**
 * The version of a text that takes over from it, with the same params or fewer: everything that writes a message names
 * the first, and `inForce` gives the one to send.
 */
export const NEXT_VERSION: Partial<Record<TemplateName, TemplateName>> = {
  tryon_result_v1: "tryon_result_v2",
  consultation_booked_v1: "consultation_booked_v2",
  one_visit_booked_v3: "one_visit_booked_v5",
  one_visit_booked_v4: "one_visit_booked_v6",
  launch_alert_v1: "launch_alert_v2",
  consultation_follow_up_v3: "consultation_follow_up_v4",
  cohort_consultation_v1: "cohort_consultation_v2",
  no_show_missed_v2: "no_show_missed_v3",
  no_show_charged_paid_v1: "no_show_charged_paid_v2",
  no_show_charged_fee_v1: "no_show_charged_fee_v2",
  no_show_charged_credit_v1: "no_show_charged_credit_v2",
  no_show_waived_v2: "no_show_waived_v3",
  no_show_waived_paid_v1: "no_show_waived_paid_v2",
  no_show_waived_credit_v2: "no_show_waived_credit_v3",
  no_show_waived_refund_v1: "no_show_waived_refund_v2",
  no_show_waived_credit_back_v1: "no_show_waived_credit_back_v2",
  no_show_waived_credit_gone_v1: "no_show_waived_credit_gone_v2",
  tryon_result_v2: "tryon_result_v3",
  consultation_booked_v2: "consultation_booked_v3",
  own_patch_care_v1: "own_patch_care_v2",
  address_not_served_v3: "address_not_served_v4",
};

/** A text and every version that takes over from it, oldest first. */
export function versionsOf(name: TemplateName): TemplateName[] {
  const next = NEXT_VERSION[name];
  return next === undefined ? [name] : [name, ...versionsOf(next)];
}

/**
 * Submitted and not yet approved: MSG91 is not asked to send them, and their messages are skipped rather than failed
 * (docs/decisions/0300-payment-links-on-whatsapp.md); the reminder and the nudges of
 * docs/decisions/0359-reminder-and-nudges.md and the questions before a visit are not even written while theirs are
 * here, the evening's reminder goes without the questions (docs/decisions/0395-the-questions-once-booked.md), and a
 * cohort's are refused (docs/decisions/0367-messaging-a-cohort.md). A next version is never skipped for being here: the
 * one before it goes. A template leaves the list once WhatsApp approves it, in Hindi too where it has a Hindi text, and
 * a migration marks its rows approved, which a send reads (docs/decisions/0435-whatsapp-templates-in-the-database.md).
 */
export const AWAITING_APPROVAL: ReadonlySet<TemplateName> = new Set<TemplateName>([
  "custom_order_paid_v1",
  "custom_order_refunded_v1",
  "advance_link_v1",
]);

/** The version of a text to send: the newest WhatsApp has approved, else the text itself. */
export function inForce(name: TemplateName, awaiting: ReadonlySet<TemplateName> = AWAITING_APPROVAL): TemplateName {
  return versionsOf(name).findLast((version) => !awaiting.has(version)) ?? name;
}
