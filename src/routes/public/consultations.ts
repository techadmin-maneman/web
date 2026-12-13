// Booking from the public site (docs/decisions/0051-booking-from-the-site.md).
//
// These are the referral landing's two routes without the invite, and they share
// their whole path (src/domain/booking/public-booking.ts, and src/http/public-form.ts for
// the person): the same Turnstile check, the same daily limits per number and
// address, the same consent notices, the same held slot booked as a visit, and the
// same lead behind it so the CRM funnel sees every booking. Whether we come is
// decided by the pincode, which GET /api/pincodes/{pin} answers for the form.
//
// Every booking carries a WhatsApp code that proved its number, so a number we
// know that books nothing (a consultation still to happen, past consultations, or
// an address on the account we do not come to) is answered not_booked with the reason, and its owner is told on WhatsApp too
// (src/policy/site-booking.ts). The same submission sent again under its
// Idempotency-Key gets its first answer.
//
// A consultation is booked with the full address it is at, which becomes the
// person's address unless they already have one; a waitlist entry takes none
// (docs/decisions/0081-the-site-takes-the-address.md).
//
// The form may book the consultation and the first fit in one visit instead,
// its number proved as every booking's is (src/routes/public/number-codes.ts):
// three hours, morning or afternoon, with nothing paid here; the client chooses
// the product with the technician and pays by a link once fitted
// (docs/decisions/0105-a-consultation-and-fit-in-one-visit.md). That one may
// carry a discount code, which comes off the product's price at the link
// (docs/decisions/0108-discount-codes.md).
//
// Either may carry the code of an invite the visitor opened on this browser in the
// last 30 days, and is then attributed to it exactly as the landing's would be,
// once the form has said beside it who is told of the fit. A code sent without
// that, a code we do not have, or one not shaped like a code, is ignored, and the
// booking goes ahead without an invite (docs/decisions/0089-an-invite-is-not-lost.md).

import { indiaDate, indiaInstant } from "../../lib/india-time.ts";
import { createRoute, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { App, AppEnv } from "../../http/context.ts";
import { LOSS_EXTENTS } from "../../config/booking.ts";
import { TOLD_NOTICES } from "../../config/notices.ts";
import { BOOKING_WINDOWS } from "../../config/scheduling.ts";
import { NOT_BOOKED_FROM_SITE } from "../../policy/site-booking.ts";
import { WindowHoursSchema } from "../schemas/booking.ts";
import { LandingLineSchema, TermsSchema } from "../schemas/terms.ts";
import { openDays, tellIfFullyBooked } from "../../domain/booking/open-windows.ts";
import { takesNewClients } from "../../domain/clients/service-area.ts";
import { takesPaymentsOnline } from "../../providers/payments/index.ts";
import { DISCOUNT_KINDS } from "../../policy/discount-codes.ts";
import { PLANS, type Plan } from "../../policy/one-visit.ts";
import { CODE_PATTERN } from "../../config/invite-codes.ts";
import { anyInviteOf, type AnyInvite } from "../../domain/referrals/channels.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { IdempotencyKeyHeaderSchema } from "../../http/idempotency.ts";
import { PersonNameSchema } from "../../http/openapi.ts";
import { addressOf } from "../schemas/address.ts";
import { AddressSaveSchema, RequiredFlatSchema } from "../schemas/address.ts";
import { AttributionSchema } from "../schemas/attribution.ts";
import { bookedWithCode, bookFromForm, joinWaitlistFromForm } from "./forms.ts";
import { FormStartSchema, startOnDate } from "../schemas/booking.ts";
import { BookedQuestionsSchema } from "../schemas/hair-questions.ts";
import { PersonKeySchema } from "../schemas/usage.ts";
import { PincodeSchema } from "../schemas/service-area.ts";

const Person = {
  name: PersonNameSchema,
  mobile: z.string().max(20),
  pincode: PincodeSchema,
  loss_extent: z.enum(LOSS_EXTENTS).optional().openapi({
    description: "Where the hair loss is, as the form's drawings show it. Left out when the visitor does not say.",
  }),
  turnstile_token: z.string().min(1).max(2048),
  attribution: AttributionSchema,
  invite_code: z
    .string()
    .max(64)
    .optional()
    .openapi({
      description:
        "The code of an invite this browser opened in the last 30 days. One sent without invite_told, one we do " +
        "not have, or one not shaped like a code, is ignored: the booking goes ahead without an invite.",
    }),
  invite_told: z
    .literal(true)
    .optional()
    .openapi({
      description:
        "true: beside the invite, the form said that whoever sent it is told when the friend is fitted, and offered " +
        "to go on without it. The attribution records it.",
    }),
};

/** The invite as it stands for the person who used it, as the landing answers it too. */
export const InviteStateSchema = z.enum(["valid", "expired", "unknown"]).openapi({
  description:
    "valid; expired, when the invite held for them on a waitlist lapsed 12 months after their area launched, so " +
    "the consultation is still free and the invite's visits do not apply; or unknown: no invite came with it, or a " +
    "code we do not have.",
});

export const CreditsSchema = z.boolean().openapi({ description: "Whether the invite's service visits apply." });

/**
 * The address a consultation is at: the app's, with the building chosen from Google's suggestions where one was, and
 * the search's session. Its pincode is the one booked at.
 */
export const TypedAddressSchema = AddressSaveSchema.extend({ flat: RequiredFlatSchema })
  .strict()
  .openapi("TypedAddress");

/** "Consultation and fit, in one visit": the second of the form's two choices. */
export const OneVisitRequestSchema = z
  .boolean()
  .optional()
  .openapi({
    description:
      "true: the consultation and the first fit in one visit, three hours, in the morning or the afternoon; the " +
      "client chooses the product with the technician and pays once fitted, so nothing is paid here. Left out or " +
      "false, the consultation alone.",
  });

/** The code that proved the number, which every booking needs. */
export const NumberCodeSchema = z
  .uuid()
  .optional()
  .openapi({
    description:
      "The WhatsApp code that proved the number (POST /api/number-code/verify) in the last 30 minutes. Every " +
      "booking needs it, and is refused number_not_proved without it.",
  });

/** 403, for a booking from either page. */
export const turnstileOrNotProved = errorResponse(
  "turnstile_failed; number_not_proved: no WhatsApp code that proved the number in the last 30 minutes",
);

/** What a booking says of the plan it booked. */
export const OneVisitOutcomeSchema = z.boolean().openapi({
  description: "true: the consultation and the first fit in one visit were booked, or asked for.",
});

/** The plan a booking asked for, as the domain takes it. */
export const planOf = (oneVisit: boolean | undefined): Plan => (oneVisit === true ? "one_visit" : "consultation");

const ConsultationRequestSchema = z
  .object({
    ...Person,
    date: z.iso.date(),
    window: z.enum(BOOKING_WINDOWS),
    starts_at: FormStartSchema,
    address: TypedAddressSchema,
    one_visit: OneVisitRequestSchema,
    number_code_id: NumberCodeSchema,
    discount_code: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .optional()
      .openapi({
        description:
          "A discount code for the consultation and fit in one visit, as typed, any case: it comes off the product's " +
          "price at the payment link (docs/decisions/0108-discount-codes.md). A code that does not apply refuses " +
          "the booking, code_not_applicable, and so does any code with the consultation alone.",
      }),
    consent: z.literal(true).openapi({ description: '"You may contact me on WhatsApp about this consultation."' }),
    terms: TermsSchema,
    notice: LandingLineSchema,
  })
  .strict()
  .refine(startOnDate, { message: "the start is on another day", path: ["starts_at"] });

const WaitlistRequestSchema = z
  .object({
    ...Person,
    contact_consent: z.literal(true).openapi({ description: '"You may contact me about this request." Required.' }),
    launch_alert: z.boolean().openapi({ description: '"Tell me when you launch in my area." Optional.' }),
  })
  .strict();

const StandingCodeSchema = z
  .object({
    code: z.string().openapi({ description: "In capitals, as it is kept." }),
    kind: z.enum(DISCOUNT_KINDS),
    value: z.number().int().openapi({ description: "Per cent for a percentage; paise before GST for an amount." }),
    cap: z
      .union([z.number().int(), z.null()])
      .openapi({ description: "The most a percentage takes off, in paise before GST; null for none." }),
  })
  .strict()
  .openapi("StandingCode");

const ConsultationSchema = z
  .object({
    state: z.enum(["booked", "requested"]).openapi({
      description: 'A slot is held for a "booked" one; a "requested" one waits for ops, self-serve booking being off.',
    }),
    date: z.iso.date(),
    window: z.enum(BOOKING_WINDOWS),
    hours: WindowHoursSchema,
    starts_at: z.union([z.iso.datetime(), z.null()]).openapi({
      description:
        "When the visit starts, as booked (docs/decisions/0210-booking-by-start-time.md); null for a request ops fix the hour of.",
    }),
    arrives_by: z.union([z.iso.datetime(), z.null()]).openapi({
      description: "The end of the arrival window after the start, as ops set it; null where there is no start.",
    }),
    area: z.string().openapi({ description: "The area once ops have named it, its city until then." }),
    credits: CreditsSchema,
    invite: InviteStateSchema,
    one_visit: OneVisitOutcomeSchema,
    discount_code: z.union([StandingCodeSchema, z.null()]).openapi({
      description:
        "The code given, as it stands on the booking or on the request ops book from; null when none was given, " +
        "or another booking took the code's last use a moment before, and the booking stands without it.",
    }),
    questions: BookedQuestionsSchema,
    person_key: PersonKeySchema,
  })
  .strict()
  .openapi("Consultation");

/**
 * A number we know that the form books nothing for. Its WhatsApp code proved the number, so the answer says why, as
 * WhatsApp tells its owner as well.
 */
export const NotBookedSchema = z
  .object({
    state: z.literal("not_booked"),
    reason: z.enum(NOT_BOOKED_FROM_SITE).openapi({
      description:
        "consultation_exists: a consultation still to come, in consultation; book_in_app: a client, whose visits are " +
        "booked in the app; address_not_served: the address on the account is in a pincode we do not come to.",
    }),
    consultation: z
      .union([
        z
          .object({
            date: z.iso.date(),
            window: z.enum(BOOKING_WINDOWS),
            hours: WindowHoursSchema,
            starts_at: z.union([z.iso.datetime(), z.null()]),
            arrives_by: z.union([z.iso.datetime(), z.null()]),
          })
          .strict(),
        z.null(),
      ])
      .openapi({ description: "The consultation still to come, for consultation_exists; null otherwise." }),
    person_key: PersonKeySchema,
  })
  .strict()
  .openapi("NotBooked");

const WaitlistSchema = z
  .object({
    area: z
      .union([z.string(), z.null()])
      .openapi({ description: "Null until ops have named the area, and for a pincode we do not know." }),
    credits: CreditsSchema,
    invite: InviteStateSchema,
  })
  .strict()
  .openapi("Waitlist");

/** 409: a window gone, or the same submission still running; a number we know that books nothing is never refused it. */
export const takenOrInProgress = errorResponse(
  "taken: that window has gone; idempotency_in_progress: the first request with this key is still running",
);

/** Booked, or asked for; or, for a number we know, why nothing was booked, which WhatsApp tells its owner too. */
export const BOOKED_DESCRIPTION =
  "Booked, or asked for. A number with a consultation still to happen, a client, or an address on the account we do " +
  "not come to books nothing, and is answered not_booked with the reason, which WhatsApp tells its owner too.";

const OpenWindowsSchema = z
  .object({
    plan: z.enum(PLANS),
    days: z
      .array(
        z
          .object({
            date: z.iso.date(),
            windows: z
              .object({ morning: z.boolean(), afternoon: z.boolean(), evening: z.boolean() })
              .strict()
              .openapi({ description: "true where booking that window now would be taken; false where it is full." }),
            hours: z
              .object({ morning: WindowHoursSchema, afternoon: WindowHoursSchema, evening: WindowHoursSchema })
              .strict()
              .openapi({ description: "Each window's hours that day, as ops set them." }),
            starts: z
              .array(
                z
                  .object({ time: z.string(), starts_at: z.iso.datetime(), open: z.boolean() })
                  .strict()
                  .openapi("FormStart"),
              )
              .openapi({
                description:
                  "The day's starts a step apart, each open or taken (docs/decisions/0210-booking-by-start-time.md).",
              }),
          })
          .strict(),
      )
      .openapi({
        description:
          "The days the form offers: 14, from today in India where ops let the plan's visit be booked for today " +
          "(same_day_booking), its starts from the lead time on, else from tomorrow.",
      }),
    pays_in_app: z.boolean().openapi({
      description:
        "A consultation and fit in one visit is approved and paid for in the client's app before the fit, not by a " +
        "link once fitted (docs/decisions/0358-the-fit-is-paid-before-it-starts.md).",
    }),
  })
  .strict()
  .openapi("OpenWindows");

const openWindowsRoute = createRoute({
  method: "get",
  path: "/api/availability/public",
  summary: "The days and windows the booking form can book, open or full. Cacheable for a minute.",
  request: {
    query: z.object({
      pincode: PincodeSchema,
      plan: z.enum(PLANS).openapi({ description: "The consultation alone, or the consultation and fit in one visit." }),
    }),
  },
  responses: {
    200: { description: "Each day's three windows", content: { "application/json": { schema: OpenWindowsSchema } } },
    400: errorResponse("invalid_request: fields names the pincode or the plan"),
    422: errorResponse("not_bookable: the pincode is not served"),
  },
});

const consultationRoute = createRoute({
  method: "post",
  path: "/api/consultation",
  summary: "Book a free consultation",
  request: {
    headers: IdempotencyKeyHeaderSchema,
    body: { required: true, content: { "application/json": { schema: ConsultationRequestSchema } } },
  },
  responses: {
    201: {
      description: BOOKED_DESCRIPTION,
      content: { "application/json": { schema: z.union([ConsultationSchema, NotBookedSchema]) } },
    },
    400: errorResponse(
      "invalid_request: fields names what was refused, address.pincode for an address in another pincode, window " +
        "for one visit in the evening",
    ),
    403: turnstileOrNotProved,
    409: takenOrInProgress,
    422: errorResponse(
      "not_bookable: the pincode is not served, or the day is not open; code_not_applicable: the discount code " +
        "does not apply, fields names discount_code; no_product: one visit, on a day the console offers no hair " +
        "system; idempotency_key_reused: the key was used with a different body",
    ),
    429: errorResponse("rate_limited"),
    503: errorResponse("unavailable: Turnstile could not be reached"),
  },
});

const waitlistRoute = createRoute({
  method: "post",
  path: "/api/waitlist",
  summary: "Wait for a pincode we do not serve yet",
  request: {
    headers: IdempotencyKeyHeaderSchema,
    body: { required: true, content: { "application/json": { schema: WaitlistRequestSchema } } },
  },
  responses: {
    201: { description: "On the list", content: { "application/json": { schema: WaitlistSchema } } },
    400: errorResponse("invalid_request"),
    403: errorResponse("turnstile_failed"),
    409: errorResponse("idempotency_in_progress: the first request with this key is still running"),
    422: errorResponse(
      "not_bookable: that pincode is served; book instead; idempotency_key_reused: the key was used with a " +
        "different body",
    ),
    429: errorResponse("rate_limited"),
    503: errorResponse("unavailable: Turnstile could not be reached"),
  },
});

/**
 * The invite a remembered code names, once the form has said who is told of the fit beside it; null for none, one
 * sent without that, one we do not have, or one not shaped like a code.
 */
function rememberedInvite(
  c: Context<AppEnv>,
  sent: { invite_code?: string | undefined; invite_told?: true | undefined },
): Promise<AnyInvite | null> {
  const code = sent.invite_code;
  if (sent.invite_told !== true || code === undefined || !CODE_PATTERN.test(code)) return Promise.resolve(null);
  return anyInviteOf(c.env.DB, code, c.var.config.settings.referrerNameOnInvite, indiaDate(c.var.deps.now()));
}

export function registerConsultations(app: App): void {
  app.openapi(openWindowsRoute, async (c) => {
    const { pincode, plan } = c.req.valid("query");
    if (!(await takesNewClients(c.env.DB, pincode, c.var.deps.now()))) return refuse(c, "not_bookable");
    const { settings } = c.var.config;
    const days = await openDays(c.env.DB, { plan, pincode }, settings.selfServeConsultations, c.var.deps.now());
    await tellIfFullyBooked(c.env.DB, c.var.deps.alertOnce, { plan, pincode, days }, c.var.deps.now());
    const answered = days.map((day) => ({
      ...day,
      starts: day.starts.map((start) => ({ ...start, starts_at: indiaInstant(day.date, start.time).toISOString() })),
    }));
    const paysInApp = settings.payBeforeFit && takesPaymentsOnline(c.var.deps.payments);
    return c.json({ plan, days: answered, pays_in_app: paysInApp }, 200, { "Cache-Control": "public, max-age=60" });
  });

  app.openapi(consultationRoute, (c) => {
    const body = c.req.valid("json");
    const keyed = { route: "POST /api/consultation", key: c.req.valid("header")["idempotency-key"], request: body };
    return bookFromForm(
      c,
      keyed,
      async () => ({
        name: body.name,
        mobile: body.mobile,
        pincode: body.pincode,
        address: addressOf(body.address),
        addressSession: body.address.session_token ?? null,
        date: body.date,
        window: body.window,
        startsAt: body.starts_at === undefined ? null : new Date(body.starts_at),
        lossExtent: body.loss_extent ?? null,
        turnstileToken: body.turnstile_token,
        attribution: body.attribution ?? {},
        invite: await rememberedInvite(c, body),
        toldNotice: TOLD_NOTICES.book,
        source: "site_booking",
        notice: body.notice ?? null,
        plan: planOf(body.one_visit),
        discountCode: body.discount_code ?? null,
        numberCodeId: body.number_code_id ?? null,
      }),
      bookedWithCode,
    );
  });

  app.openapi(waitlistRoute, (c) => {
    const body = c.req.valid("json");
    const keyed = { route: "POST /api/waitlist", key: c.req.valid("header")["idempotency-key"], request: body };
    return joinWaitlistFromForm(c, keyed, async () => ({
      name: body.name,
      mobile: body.mobile,
      pincode: body.pincode,
      lossExtent: body.loss_extent ?? null,
      launchAlert: body.launch_alert,
      turnstileToken: body.turnstile_token,
      attribution: body.attribution ?? {},
      invite: await rememberedInvite(c, body),
      toldNotice: TOLD_NOTICES.book,
      source: "site_waitlist",
    }));
  });
}
