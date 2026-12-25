// What outbound_messages may hold (migrations/0006_outbound_messages_v2.sql).
// The database leaves kind and subject_kind unchecked, so that a new one needs
// no table rebuild. The list below is every kind the code writes, and its type
// is the check; subject_kind names the table a message's subject_id is in.

/** Each kind of WhatsApp message we send a person. */
export const MESSAGE_KINDS = [
  // The try-on result, with its image.
  "tryon_result",
  // The client's:
  "consultation_confirmation",
  "visit_reminder", // the day before
  "waitlist_confirmation",
  "payment_receipt",
  "nothing_to_pay", // a one visit a discount code left nothing to pay for, once the client is fitted (ADR 0108)
  "link_paid", // the receipt for a one visit paid by its payment link, once the client is fitted
  "fit_refunded", // a fit paid for in the app and not fitted, given back in full (ADR 0358)
  "upi_received", // the receipt for a visit paid by UPI at the visit, once ops record it; its subject is the payment
  "custom_order_paid", // the receipt for a custom order ops recorded paid by hand; its subject is the payment (ADR 0427)
  "custom_order_refunded", // a custom order refunded, through Razorpay or by hand; its subject is the order (ADR 0427)
  "payment_link", // a payment link ops made, beside Razorpay's SMS; its subject is the pay_links token (ADR 0300)
  "advance_link", // an advance on the fit, sent as a payment link is; its subject is the pay_links token (ADR 0432)
  "reschedule_confirmation",
  "cancel_confirmation",
  "visit_cancelled", // ops cancelled the visit from the console
  "visit_moved", // ops moved the visit: the new window
  "move_proposed", // ops ask the client to confirm a move to another day; its subject is the proposal (ADR 0115)
  "arrival_notice", // the technician has arrived
  "technician_update", // on the way, at the gate, or running late, from the job card
  "no_show_decided", // ops ruled on a visit the client was not home for
  "no_show_dispute_ruled", // ops refunded or upheld a no-show's charge the client disputed
  "booking_refunded", // a booking given back by itself; its subject is the hold
  "next_service_reminder", // the next visit falls due soon, and nothing is booked (ADR 0086)
  "friend_fitted", // to the referrer
  "friend_credited", // to the friend: the invite's credits are theirs
  "referral_rejected", // to either side: ops refused a held grant
  "credits_expiring", // free service visits run out: a month before their last day, and a week before
  "launch_alert", // the person's pincode went live
  // The site's booking form, for a number we know (src/domain/booking/site-notices.ts): why nothing was booked, as the
  // page says too, or, booked, that the visit goes to the address on the account, which only WhatsApp says.
  "consultation_exists",
  "book_in_app",
  "address_on_account",
  "address_not_served",
  // Ops kept the account the client asked us to delete, with their reason (src/domain/privacy/deletion.ts).
  "deletion_rejected",
  "concern_received", // the client raised a concern about their data, which we have (src/routes/client/data.ts)
  "concern_answered", // ops answered a concern the client raised about their data (src/routes/ops/grievances.ts)
  "recall_notice", // a lot the client wears was recalled: replaced free (src/domain/inventory/recalls.ts)
  // What follows a visit (src/domain/visits/follow-ups.ts): the technician's recommendation after a consultation,
  // the care guide after a fit or a replacement, and the two check-ins after it.
  "consultation_follow_up",
  "fit_aftercare",
  "first_check_in",
  "second_check_in",
  "messages_stopped", // the answer to a STOP reply (src/domain/messages/stop-messages.ts)
  "consultation_soon", // two hours before a consultation (src/domain/messages/visit-messages.ts)
  "hair_questions", // the questions before a visit, on their own (src/domain/visits/hair-questions.ts)
  // The nudges (src/domain/visits/nudges.ts): to book the fit two days and a week after a consultation, a Google review
  // a week after a first fit, and an invite for a friend after the second service visit.
  "fit_nudge",
  "fit_last_nudge",
  "review_request",
  "referral_nudge",
  // To someone who wears another brand's hair patch (src/domain/visits/own-patch-messages.ts): a welcome as they are
  // marked, a nudge while nothing is booked, and the care guide after our first service of it (./follow-ups.ts).
  "own_patch_welcome",
  "own_patch_nudge",
  "own_patch_care",
  "cohort_message", // Growth's message to a PostHog cohort's members; its subject is the send (cohort_sends)
  "flow_message", // one ops wrote themselves, which goes only in a flow (src/policy/own-messages.ts)
] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

/**
 * What a kind does while a call of ours nobody has read may hold a wish that we stop (src/domain/messages/calls-that-hold.ts):
 * one goes that is about a visit booked, their money or their safety, or that they asked for; every other waits. One that
 * `invites` waits too, and asks them to book, which is untrue of whoever booked while it waited.
 */
const WHILE_A_CALL_IS_UNREAD: Readonly<Record<MessageKind, "goes" | "waits" | "invites">> = {
  tryon_result: "goes",
  consultation_confirmation: "goes",
  visit_reminder: "goes",
  waitlist_confirmation: "goes",
  payment_receipt: "goes",
  nothing_to_pay: "goes",
  link_paid: "goes",
  fit_refunded: "goes",
  upi_received: "goes",
  custom_order_paid: "goes",
  custom_order_refunded: "goes",
  payment_link: "goes",
  advance_link: "goes",
  reschedule_confirmation: "goes",
  cancel_confirmation: "goes",
  visit_cancelled: "goes",
  visit_moved: "goes",
  move_proposed: "goes",
  arrival_notice: "goes",
  technician_update: "goes",
  no_show_decided: "goes",
  no_show_dispute_ruled: "goes",
  booking_refunded: "goes",
  consultation_exists: "goes",
  book_in_app: "goes",
  address_on_account: "goes",
  address_not_served: "goes",
  deletion_rejected: "goes",
  concern_received: "goes",
  concern_answered: "goes",
  recall_notice: "goes",
  messages_stopped: "goes",
  consultation_soon: "goes",
  hair_questions: "goes",
  next_service_reminder: "waits",
  friend_fitted: "waits",
  friend_credited: "waits",
  referral_rejected: "waits",
  credits_expiring: "waits",
  launch_alert: "invites",
  consultation_follow_up: "waits",
  fit_aftercare: "waits",
  first_check_in: "waits",
  second_check_in: "waits",
  fit_nudge: "invites",
  fit_last_nudge: "invites",
  review_request: "waits",
  referral_nudge: "waits",
  own_patch_welcome: "invites",
  own_patch_nudge: "invites",
  own_patch_care: "waits",
  cohort_message: "invites",
  flow_message: "invites", // but for one ops say is about a visit (below)
};

/** What ops say a message of their own is, and whether its run is about a visit that stands and is still to come. */
interface OwnWords {
  readonly kind: "visit" | "promotional";
  readonly visitAhead: boolean;
}

/** Whether a message waits then. One of ops' own about a visit goes, while there is one ahead for it to be about. */
export const waitsForCalls = (kind: MessageKind, own?: OwnWords | null): boolean =>
  WHILE_A_CALL_IS_UNREAD[kind] !== "goes" && !(kind === "flow_message" && own?.kind === "visit" && own.visitAhead);

/** Whether a message that waits asks them to book. */
export const invitesToBook = (kind: MessageKind, own?: Pick<OwnWords, "kind"> | null): boolean =>
  WHILE_A_CALL_IS_UNREAD[kind] === "invites" && !(kind === "flow_message" && own?.kind === "visit");
