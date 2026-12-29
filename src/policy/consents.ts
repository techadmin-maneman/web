// What a client consents to (docs/decisions/0049-dpdp.md).
// The purposes, each with its own date. A client switches each in src/domain/clients/profile.ts;
// ops read them in the console (src/routes/ops/client-consents.ts) and never write a yes: only a lead's no to our
// messages, as they said it (docs/decisions/0413-leads-for-growth.md). Each consent also records where it was given
// (docs/decisions/0094-where-a-consent-was-given.md).

/** The five purposes, in the order the profile lists them. */
export const CONSENT_PURPOSES = [
  "photos_own_record",
  "photos_referral_cards",
  "photos_marketing",
  "whatsapp_visits",
  "whatsapp_launches",
] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

/** The purposes we message a person under: what a STOP reply withdraws, and all a message's stop link can name. */
export const MESSAGE_PURPOSES = ["whatsapp_visits", "whatsapp_launches"] as const satisfies readonly ConsentPurpose[];
export type MessagePurpose = (typeof MESSAGE_PURPOSES)[number];

export function isMessagePurpose(value: unknown): value is MessagePurpose {
  return (MESSAGE_PURPOSES as readonly unknown[]).includes(value);
}

/**
 * The messages that confirm a payment, ask for one at the visit, or say money is on its way back. They are
 * transactional, so they go even after a no to WhatsApp about their visits; every other message about their own visit
 * goes unless they have said no (src/domain/privacy/own-visit-messages.ts).
 */
const TRANSACTIONAL_TEMPLATES: ReadonlySet<string> = new Set([
  "visit_booked_v1",
  "visit_booked_at_visit_v1",
  "link_paid_v1",
  "fit_refunded_v1",
  "upi_received_v1",
  "custom_order_paid_v1",
  "custom_order_refunded_v1",
  "payment_link_v1",
  "advance_link_v1",
  "visit_cancelled_refund_v1",
  "booking_refunded_v3",
  "move_refunded_v1",
  "no_show_charged_fee_v1",
  "no_show_waived_refund_v1",
  "no_show_dispute_refunded_v1",
]);

export function isTransactional(template: string): boolean {
  return TRANSACTIONAL_TEMPLATES.has(template);
}

/** The messages that ask for or announce more than a visit does, so they need the consent about launches. */
const LAUNCH_TEMPLATES: ReadonlySet<string> = new Set([
  "fit_nudge_v1",
  "fit_last_nudge_v1",
  "review_request_v1",
  "referral_nudge_v1",
  "own_patch_welcome_v1",
  "own_patch_nudge_v1",
]);

/**
 * The messages that answer what the person asked for, or that they are owed
 * (docs/decisions/0025-phase-2-conflicts-register.md).
 */
const OWED_TEMPLATES: ReadonlySet<string> = new Set([
  "tryon_result_v1",
  "login_code_v1",
  "recall_notice_v2",
  "concern_received_v1",
  "concern_answered_v1",
  "deletion_done_v1",
  "deletion_rejected_v1",
  "friend_fitted_thanks_v1",
  "friend_fitted_yours_v1",
  "friend_fitted_v2",
  "friend_fitted_each_v1",
  "referral_rejected_referrer_v1",
]);

/**
 * What a message of a flow goes under: one of the two purposes above, being contacted about a request, or the
 * waitlist's own two. `contact_and_launches` is a yes to being contacted and a place on the list kept to be told of its
 * launch; `launches_if_asked` is waiting for one. A no to launches ends both (src/domain/booking/city-waitlist.ts).
 */
export const MESSAGE_CONSENTS = [...MESSAGE_PURPOSES, "contact", "contact_and_launches", "launches_if_asked"] as const;
export type MessageConsent = (typeof MESSAGE_CONSENTS)[number];

/** The messages of the waitlist, each asked its own way (src/domain/booking/waitlist.ts). */
const WAITLIST_CONSENTS: ReadonlyMap<string, MessageConsent> = new Map([
  ["waitlist_listed_v1", "contact"],
  ["waitlist_listed_alert_v1", "contact_and_launches"],
  ["launch_alert_v1", "launches_if_asked"],
]);

/** The consent a message of a flow goes under, to show to staff; null for one that needs none. Its sender asks for it. */
export function consentOfMessage(template: string): MessageConsent | null {
  if (isTransactional(template) || OWED_TEMPLATES.has(template)) return null;
  const ofWaitlist = WAITLIST_CONSENTS.get(template);
  if (ofWaitlist !== undefined) return ofWaitlist;
  return LAUNCH_TEMPLATES.has(template) ? "whatsapp_launches" : "whatsapp_visits";
}

/**
 * Every place a consent is given, kept on its row, one for each screen or page:
 * the site's booking form, its waitlist and an invite's page; the booking form inside WhatsApp; the site's try-on; the
 * app's booking, profile and share sheet; the technician, where nothing asks for one yet; and the withdrawals: an
 * erasure's, the link a reminder or alert ends with, a STOP reply on WhatsApp, and what a lead told staff.
 */
export const CONSENT_SOURCES = [
  "site_booking",
  "site_waitlist",
  "referral_landing",
  "whatsapp_booking",
  "whatsapp_try_on",
  "try_on",
  "app_booking",
  "app_profile",
  "app_share_sheet",
  "technician",
  "erasure",
  "message_link",
  "whatsapp_stop",
  // Said on one of the flows' calls.
  "on_call",
  "told_staff",
] as const;
export type ConsentSource = (typeof CONSENT_SOURCES)[number];

/** How the console says a purpose stands: a no is withdrawn only where it took a yes back; a first no is not given. */
export const CONSENT_STATES = ["given", "withdrawn", "not_given"] as const;

export function consentStateOf(last: {
  readonly granted: boolean;
  readonly takesBack: boolean;
}): (typeof CONSENT_STATES)[number] {
  if (last.granted) return "given";
  return last.takesBack ? "withdrawn" : "not_given";
}

/** The replies that mean stop, as isStopReply reads them: in capitals, punctuation gone. */
const STOP_REPLIES = new Set(["STOP", "STOP ALL", "UNSUBSCRIBE"]);
/** The same in Hindi, the last in the words of the link that stops our messages (HINDI_BUTTONS, ../config/hindi-templates.ts). */
const HINDI_STOP_REPLIES = new Set([
  "स्टॉप",
  "बंद करें",
  "बन्द करें",
  "बंद करो",
  "बन्द करो",
  "मैसेज बंद करें",
  "ये मैसेज बंद करें",
]);

/** Whether a WhatsApp reply asks us to stop: "stop", "Stop." or "STOP!" on its own, never a sentence with it in. */
export function isStopReply(text: string): boolean {
  const words = text
    .toUpperCase()
    .replace(/[^A-Z]+/g, " ")
    .trim();
  // The words of every script are kept: "booking बंद करें" asks to cancel a booking.
  const hindi = text.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu)?.join(" ") ?? "";
  return STOP_REPLIES.has(words) || HINDI_STOP_REPLIES.has(hindi);
}

/** The screens of the client app that switch a consent through the profile's own route. */
export const APP_SWITCH_SOURCES = [
  "app_profile",
  "app_booking",
  "app_share_sheet",
] as const satisfies readonly ConsentSource[];
type AppSwitchSource = (typeof APP_SWITCH_SOURCES)[number];

/** What each screen asks for: the profile any purpose, the booking sheet its reminder, the share sheet its card. */
const ASKED_ON: Readonly<Record<AppSwitchSource, readonly ConsentPurpose[]>> = {
  app_profile: CONSENT_PURPOSES,
  app_booking: ["whatsapp_visits"],
  app_share_sheet: ["photos_referral_cards"],
};

/** Whether the screen asks for the purpose, so a switch of it may be recorded as made there. */
export function screenAsks(screen: AppSwitchSource, purpose: ConsentPurpose): boolean {
  return ASKED_ON[screen].includes(purpose);
}
