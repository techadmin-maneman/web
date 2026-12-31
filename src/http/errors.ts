// Errors returned to clients carry a stable code and the request ID. Never a
// stack trace, never a provider's message.

import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { AppEnv } from "./context.ts";

export const ERROR_CODES = [
  "not_found",
  "invalid_request",
  "turnstile_failed",
  "rate_limited",
  "idempotency_in_progress",
  "idempotency_key_reused",
  "environment_mismatch",
  "unavailable",
  "internal_error",
  // Try-on (docs/decisions/0014-try-on-api.md).
  "busy",
  "photo_invalid_file",
  // A report holds its three photographs already (docs/decisions/0259-the-issue-log.md).
  "photos_full",
  "upload_already_received",
  "upload_missing",
  "session_required",
  "job_not_claimable",
  "look_limit_reached",
  // The look goes to WhatsApp only (docs/decisions/0104-the-try-ons-look-on-whatsapp-only.md): a render waits for the
  // gate's claim, and no try-on runs while WhatsApp cannot send its look.
  "claim_required",
  "whatsapp_unavailable",
  // WhatsApp never answered, so what was sent may have gone: the console says so as it does of any answer it never got.
  "unconfirmed",
  // A Care reply past WhatsApp's 24-hour window from the client's last message.
  "window_closed",
  // A site form that acts on a number only once its WhatsApp code was entered: every booking, and the try-on's gate.
  "number_not_proved",
  // A webhook whose token or signature does not match.
  "unauthorized",
  // What an erasure waits for: a visit or booking still to happen, a payment held with no visit behind it, or a payment
  // link unpaid (docs/decisions/0066-erasure-all-or-nothing.md).
  "visit_booked",
  "payment_held",
  "payment_owed",
  // The signed-in surfaces: a write from another page's origin (docs/decisions/0026-hosts-and-surfaces.md).
  "forbidden_origin",
  // The ops surface: no valid Cloudflare Access token (docs/decisions/0031-access-and-audit.md).
  "access_required",
  // The client app's login (docs/decisions/0030-one-time-codes.md): the challenge is closed, or it is too soon to resend.
  "code_expired",
  "too_early",
  // A number change ops cannot confirm: another person holds the new number (docs/decisions/0042-client-profile.md).
  "number_in_use",
  // A technician added, or renamed, to the name another active technician goes by: the two could not be told apart.
  "name_taken",
  // A Razorpay refund for a payment not yet recorded: Razorpay retries it (docs/decisions/0044-payments-mirror.md). And
  // a pincode served in a city where nobody is trained to fit, or there is no stockroom.
  "not_ready",
  // Booking (docs/decisions/0045-self-serve-booking.md): self-serve is off and ops book instead; the time was taken;
  // the client may not book that kind of visit or that day; the hold has lapsed.
  "ops_assisted",
  "taken",
  "not_bookable",
  "hold_expired",
  // No slot is held for a client who has not given their address (docs/decisions/0079-an-address-before-a-slot.md).
  "address_required",
  // An address in a pincode we do not come to: no visit is booked there, and the app saves no such address.
  "not_served",
  // Ops booking a visit a client has one at a time of (a consultation, a first fit, a service of their own patch) while
  // one is still to come, or a payment link is open for one.
  "already_booked",
  // Moving or cancelling a visit (docs/decisions/0046-moving-and-cancelling.md): it has started, passed or gone;
  // or the 24 hours ran out between showing the terms and confirming them. And new words for a message in a locked flow
  // (docs/decisions/0442-new-wording-goes-to-whatsapp.md).
  "not_changeable",
  "terms_changed",
  // The visit a client cancels stands on another day than the one they were shown.
  "visit_day_changed",
  // A referral card without the client's consent to photographs on referral cards (docs/decisions/0048-referrals.md).
  "consent_required",
  // Refer opens once the client's first consultation is done; a card of their own waits for their first fit's
  // photographs; and a held referral whose friend's consultation and fit is not paid yet cannot be approved.
  "not_consulted",
  "not_fitted",
  "not_paid",
  // The service of a patch we did not supply, before the client has accepted its one line
  // (docs/decisions/0406-service-your-own-patch.md).
  "own_patch_not_accepted",
  // The technician app (docs/decisions/0052-technician-sessions.md, 0038-offline-writes.md):
  // ops revoked this phone, so it drops its cached jobs; the job moved under it while it
  // was offline; the step before this one has not been sent; a check-in or start on a day
  // that is not the job's; a no-show on a job already started (ADR 0065). And a technician who may not sign in
  // until ops let them, since they revoked a phone of theirs.
  "device_revoked",
  "sign_in_stopped",
  "superseded",
  // A flow put in force beside another that starts from the same thing, with nothing said of whether that one stays on
  // (docs/decisions/0436-flows-as-data.md).
  "shares_start",
  "out_of_order",
  "not_today",
  "already_started",
  // A piece label already on record, for another client or as this client's piece from an earlier visit: the
  // technician corrects it on the phone.
  "piece_code",
  // Ops switched the technician off: the phone sets their unsent work aside rather than wiping it.
  "technician_inactive",
  // Dispatch (docs/decisions/0034-clash-check.md): the technician already holds a job in that
  // window, is away that day (ADR 0062), or the window is free but the visit has no room in it.
  "clash",
  "on_leave",
  "does_not_fit",
  // A dispatch move onto the technician who took the client's visit just before or just after (ADR 0111).
  "back_to_back",
  // A dispatch move to a day gone, or to today's window once every start in it has passed; or onto a day ops blacked
  // out, without the reason that lets it through.
  "past_day",
  "window_passed",
  "blackout",
  // A dispatch move handing the visit to a technician in another city, or in none yet (ADR 0117).
  "other_city",
  // A first fit handed to a technician not trained to fit (ADR 0119).
  "not_trained",
  // A visit handed to a technician still in training (ADR 0278).
  "in_training",
  // The technician has begun the visit, so a move would leave their work on another day or with another technician.
  "in_progress",
  // A month's pay sent to payroll (src/routes/ops/technician-payroll.ts): the figures are no longer those agreed to, more
  // people cannot be read than was said, or HR is not switched on here.
  "pay_changed",
  "pay_unread",
  "hr_off",
  // The no-show wait has not run out yet (src/policy/no-show.ts), or a visit ops would close by hand is still to come.
  "too_early_to_close",
  // A visit ops would close by hand as a no-show has no check-in from its technician to stand on.
  "no_check_in",
  // A check-in or a start before the earliest check-in (src/policy/phone-clock.ts).
  "too_early_to_arrive",
  // A visit ops would close by hand is closed or cancelled already, or the technician's phone closed it; or a
  // technician's step or photograph sent for a job that has closed.
  "already_closed",
  // A service-area change that would leave no pincode served at all, and every
  // client on the waitlist (docs/decisions/0061-ops-editable-inputs.md).
  "no_service_area",
  // A pincode served from a day still to come, which /book would take bookings for at once; and a pincode ops would add
  // that the service area holds already.
  "launch_in_future",
  // Serving a pincode in a city no active technician works in, where nothing could be booked.
  "no_technician",
  "pincode_held",
  // A launch scheduled for pincodes we serve already, or that another scheduled launch holds
  // (docs/decisions/0221-launches-scheduled-paused-and-checked.md).
  "already_served",
  "already_scheduled",
  // A cohort's message in a template WhatsApp has not approved, where MSG91 would send it; or confirmed, with no one
  // left to send it to (docs/decisions/0367-messaging-a-cohort.md). And new words for a message whose last ones WhatsApp
  // still has.
  "template_awaiting",
  "nobody_to_send",
  // The services clients book (docs/decisions/0085-services-ops-can-edit.md): another service has the name, or its
  // kind the code; retiring it would leave its kind with nothing to book; a price for a service retired by its day.
  "service_exists",
  "last_of_kind",
  "service_retired",
  // A first fit, or a consultation and fit in one visit, on a day the console offers no hair system to sell.
  "no_product",
  // A first fit for a client with no hair profile: nothing says which hair system to fit.
  "no_profile",
  // A fit whose hair system no stock code is made to the client's size: ops order it and book it on WhatsApp.
  "made_to_order",
  // An ask to order a hair system made to the client's size, where no such package is, or their size is in stock.
  "not_made_to_order",
  // An invite ops attach to a client (docs/decisions/0089-an-invite-is-not-lost.md): no invite has the code; it is the
  // client's own; or the client came with one already.
  "unknown_invite",
  "own_invite",
  "already_invited",
  // A client's dispute of a no-show's charge (docs/decisions/0096-a-no-shows-charge-and-its-dispute.md): the charge
  // was disputed already, took nothing to give back, or is past the days it could be disputed.
  "already_disputed",
  "not_disputable",
  "dispute_window_closed",
  // The client's sign-off of a fit (docs/decisions/0254-client-signs-off-the-fit.md): not asked for yet, signed or
  // declined already, or signed with a check left open.
  "sign_off_not_asked",
  "sign_off_closed",
  "sign_off_checks_open",
  // The client's approval of a one visit's hair system (docs/decisions/0358-the-fit-is-paid-before-it-starts.md): the
  // technician has not asked, or asked for another since; the hair system has no price that day; or a code went on or
  // came off as the order was made, so pay again.
  "fit_not_asked",
  "fit_unpriced",
  "fit_price_changing",
  // A client's rating (docs/decisions/0260-ratings.md): the visit has its rating already, is not one done, or is past
  // the days to rate it.
  "already_rated",
  "visit_not_done",
  "rating_closed",
  // An ad account's CSV whose rows are on the figures already (docs/decisions/0288-attribution-and-conversions.md).
  "already_imported",
  // A move to another day the client tried to accept, whose time was taken since or whose visit cannot move now
  // (docs/decisions/0115-a-move-to-another-day-waits-for-the-client.md).
  "move_gone",
  // A move ops tried to make to another day, which the client is asked to confirm instead.
  "ask_the_client",
  // Discount codes (docs/decisions/0108-discount-codes.md): the code entered does not apply, which is all its enterer
  // is told; the booking carries a code already; the booking's price is settled, so no code goes on or comes off; or
  // ops typed a code that already exists. Ops alone are told a code is switched off, since they switch them off.
  "code_not_applicable",
  "code_off",
  "already_discounted",
  "price_settled",
  "code_exists",
  // A change of the day's times from a day a client can still book, or a visit is booked on or after
  // (docs/decisions/0102-window-times.md).
  "slot_times_too_soon",
  "slot_times_in_use",
  // The Staff list: the caller's roles do not reach this, or a change would leave nobody holding Admin nationally.
  "not_permitted",
  "last_admin",
  // A delete of something added by mistake, refused because a visit, a booking, stock or a job now names it.
  "in_use",
  // The same of a consumable or a tool, by what names it (src/domain/inventory/consumables.ts).
  "has_pieces",
  "has_stock",
  "used_on_visit",
  "has_orders",
  "supplier_lists",
  // A rule's figures each within their bounds, but not together: fields names the box, then the one it must reach.
  "figures_conflict",
  "transfer_settled",
  "already_sent",
  "order_state",
  // The second approval of an order asked by the manager who gave its first.
  "same_approver",
  // A purchase order carrying a client's custom order, cancelled on its own rather than through the custom order.
  "custom_order",
  // A claim on a supplier past the step asked; a returned piece settled already; one that may not be claimed.
  "claim_state",
  "return_settled",
  "out_of_warranty",
  // A custom order's refund asked for a reason that does not hold (docs/decisions/0176-custom-order-refunds.md).
  "refund_not_due",
  // Another sum asked for from a console drawer whose first may have been made
  // (docs/decisions/0100-a-refund-is-made-once.md).
  "refund_asked",
  // A payment made by UPI at the visit, to the bank, which no refund through Razorpay reaches (docs/decisions/0209).
  "paid_by_upi",
  // A UPI payment recorded for a visit not paid at the visit, one already paid, or under a UTR already recorded
  // (docs/decisions/0209-paid-at-the-visit-by-upi.md).
  "not_due",
  "already_paid",
  "reference_used",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const ErrorResponseSchema = z
  .object({
    error: z
      .object({
        code: z.enum(ERROR_CODES),
        request_id: z.string(),
        fields: z.array(z.string()).optional().openapi({
          description:
            "invalid_request: the fields that failed validation, never their values; superseded: what changed under the caller.",
        }),
        moved: z
          .object({
            technician: z.string().openapi({ description: "Their first name, and nothing else of theirs" }),
            at: z.union([z.iso.datetime(), z.null()]).openapi({
              description: "When ops moved the job to them; null where nothing recorded when",
            }),
          })
          .strict()
          .optional()
          .openapi({
            description: "superseded, to a technician's phone, for a job given to another technician: whom, and when.",
          }),
        earliest_at: z.iso.datetime().optional().openapi({
          description:
            "too_early_to_arrive, to a technician's check-in or start: the earliest moment the job takes one.",
        }),
      })
      .strict(),
  })
  .strict()
  .openapi("ErrorResponse");
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

export function errorBody(code: ErrorCode, requestId: string, fields?: readonly string[]): ErrorResponse {
  return fields === undefined
    ? { error: { code, request_id: requestId } }
    : { error: { code, request_id: requestId, fields: [...fields] } };
}

/**
 * The status each code is answered with, the same wherever it is answered: a route lists the code under this status
 * in its OpenAPI responses (test/worker/platform/contract.test.ts holds the two together).
 */
export const ERROR_STATUS = {
  not_found: 404,
  invalid_request: 400,
  turnstile_failed: 403,
  rate_limited: 429,
  idempotency_in_progress: 409,
  idempotency_key_reused: 422,
  environment_mismatch: 503,
  unavailable: 503,
  window_closed: 409,
  internal_error: 500,
  busy: 503,
  photo_invalid_file: 422,
  photos_full: 409,
  upload_already_received: 409,
  already_imported: 409,
  upload_missing: 409,
  session_required: 401,
  job_not_claimable: 409,
  look_limit_reached: 403,
  claim_required: 409,
  whatsapp_unavailable: 503,
  unconfirmed: 504,
  number_not_proved: 403,
  unauthorized: 401,
  visit_booked: 409,
  payment_held: 409,
  payment_owed: 409,
  forbidden_origin: 403,
  access_required: 403,
  code_expired: 410,
  too_early: 429,
  number_in_use: 409,
  name_taken: 409,
  not_ready: 409,
  ops_assisted: 409,
  taken: 409,
  not_bookable: 422,
  hold_expired: 409,
  address_required: 409,
  not_served: 422,
  already_booked: 409,
  not_changeable: 409,
  terms_changed: 409,
  visit_day_changed: 409,
  consent_required: 409,
  not_consulted: 403,
  not_fitted: 403,
  not_paid: 409,
  own_patch_not_accepted: 409,
  device_revoked: 401,
  sign_in_stopped: 403,
  superseded: 409,
  shares_start: 409,
  out_of_order: 409,
  not_today: 409,
  already_started: 409,
  piece_code: 409,
  technician_inactive: 401,
  clash: 409,
  on_leave: 409,
  does_not_fit: 409,
  back_to_back: 409,
  past_day: 409,
  window_passed: 409,
  blackout: 409,
  other_city: 409,
  not_trained: 409,
  in_training: 409,
  in_progress: 409,
  pay_changed: 409,
  pay_unread: 409,
  hr_off: 503,
  too_early_to_close: 409,
  no_check_in: 409,
  too_early_to_arrive: 409,
  already_closed: 409,
  no_service_area: 400,
  launch_in_future: 400,
  no_technician: 409,
  pincode_held: 409,
  already_served: 409,
  already_scheduled: 409,
  template_awaiting: 409,
  nobody_to_send: 409,
  service_exists: 409,
  last_of_kind: 409,
  service_retired: 400,
  no_product: 422,
  no_profile: 422,
  made_to_order: 422,
  not_made_to_order: 422,
  unknown_invite: 422,
  own_invite: 409,
  already_invited: 409,
  already_disputed: 409,
  not_disputable: 409,
  dispute_window_closed: 409,
  sign_off_not_asked: 409,
  fit_not_asked: 409,
  fit_unpriced: 409,
  fit_price_changing: 409,
  already_rated: 409,
  visit_not_done: 409,
  rating_closed: 409,
  sign_off_closed: 409,
  sign_off_checks_open: 422,
  move_gone: 409,
  ask_the_client: 409,
  code_not_applicable: 422,
  code_off: 422,
  already_discounted: 409,
  price_settled: 409,
  code_exists: 409,
  slot_times_too_soon: 409,
  slot_times_in_use: 409,
  not_permitted: 403,
  last_admin: 409,
  in_use: 409,
  has_pieces: 409,
  has_stock: 409,
  used_on_visit: 409,
  has_orders: 409,
  supplier_lists: 409,
  figures_conflict: 422,
  transfer_settled: 409,
  already_sent: 409,
  order_state: 409,
  same_approver: 409,
  custom_order: 409,
  claim_state: 409,
  return_settled: 409,
  out_of_warranty: 409,
  refund_not_due: 409,
  refund_asked: 409,
  paid_by_upi: 409,
  not_due: 409,
  already_paid: 409,
  reference_used: 409,
} as const satisfies Record<ErrorCode, ContentfulStatusCode>;

/** A refusal: the code, answered with its own status and the request's ID, and the fields it names. */
export const refuse = <Code extends ErrorCode>(c: Context<AppEnv>, code: Code, fields?: readonly string[]) =>
  c.json(errorBody(code, c.var.requestId, fields), ERROR_STATUS[code]);

/** The codes a response's description names, "busy: …; unavailable: …", each as a word of its own. */
export function codesNamed(description: string): ErrorCode[] {
  const words = new Set(description.split(/[^a-z_]+/));
  return ERROR_CODES.filter((code) => words.has(code));
}

/**
 * The OpenAPI entry for an error response, its code one of those its description names, so the contract says which a
 * route answers; any code where it names none. What any route may answer besides (test/any-route.ts) stands apart.
 */
export function errorResponse(description: string) {
  const [first, ...rest] = codesNamed(description);
  // The error as every route has it, its code narrowed to this answer's: the rest of it is written once.
  const schema =
    first === undefined
      ? ErrorResponseSchema
      : ErrorResponseSchema.and(z.looseObject({ error: z.looseObject({ code: z.enum([first, ...rest]) }) }));
  return { description, content: { "application/json": { schema } } } as const;
}
