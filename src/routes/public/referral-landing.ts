// The referral landing's API (docs/decisions/0048-referrals.md),
// on the public host, for maneman.in/r/:code.
//
// Looking up a code that is not there, as the invite or as its preview, counts against the address it comes from;
// past its misses for the hour the address is refused every code (src/domain/referrals/invite-lookups.ts).
//
// Posting takes a Turnstile token, and the same limits per number and address as the booking form. A consultation
// takes the full address it is at, as the booking form's does (docs/decisions/0081-the-site-takes-the-address.md),
// and may book the consultation and fit in one visit, as it may there
// (docs/decisions/0105-a-consultation-and-fit-in-one-visit.md). A number we know is told why nothing was booked, as
// there (src/policy/site-booking.ts). An unknown code still books or waits, without an invite. The same submission sent
// again under its Idempotency-Key gets its first answer.

import { indiaDate } from "../../lib/india-time.ts";
import { FormStartSchema, startOnDate } from "../schemas/booking.ts";
import { BookedQuestionsSchema } from "../schemas/hair-questions.ts";
import { PersonKeySchema } from "../schemas/usage.ts";
import { TermsSchema } from "../schemas/terms.ts";
import { createRoute, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { App, AppEnv } from "../../http/context.ts";
import { HOUSE_CARD } from "../../config/house-card.ts";
import { TOLD_NOTICES, type ToldNotice } from "../../config/notices.ts";
import { BOOKING_WINDOWS } from "../../config/scheduling.ts";
import { WindowHoursSchema } from "../schemas/booking.ts";
import { countInviteMiss, countInviteOpen, inviteMissesSpent } from "../../domain/referrals/invite-lookups.ts";
import { ownPatchSold } from "../../domain/booking/open-windows.ts";
import { pincodeOf, takesNewClientsOn } from "../../domain/clients/service-area.ts";
import { siteBookingOf } from "../../http/public-form.ts";
import { countLookup } from "../../domain/clients/pincode-demand.ts";
import { liveCard } from "../../domain/referrals/referral-cards.ts";
import { CODE_PATTERN } from "../../config/invite-codes.ts";
import { anyInviteOf, isPartnerInvite, partnerInviteOf, type AnyInvite } from "../../domain/referrals/channels.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { IdempotencyKeyHeaderSchema } from "../../http/idempotency.ts";
import { PersonNameSchema } from "../../http/openapi.ts";
import { visitorOf } from "../../http/visitor.ts";
import { addressOf } from "../schemas/address.ts";
import { bookedOnInvite, bookFromForm, joinWaitlistFromForm } from "./forms.ts";
import {
  BOOKED_DESCRIPTION,
  CreditsSchema,
  InviteStateSchema,
  NotBookedSchema,
  NumberCodeSchema,
  OneVisitOutcomeSchema,
  OneVisitRequestSchema,
  planOf,
  takenOrInProgress,
  turnstileOrNotProved,
  TypedAddressSchema,
} from "./consultations.ts";

const CodeParams = z.object({ code: z.string().regex(CODE_PATTERN) });

/** Six digits, and never starting with 0 or 9: India's pincodes. */
const PincodeSchema = z
  .string()
  .regex(/^[1-8]\d{5}$/)
  .openapi({ description: "A six-digit Indian pincode." });

const InviteSchema = z
  .object({
    state: z.enum(["valid", "unknown"]),
    referrer_first_name: z
      .union([z.string(), z.null()])
      .openapi({ description: "Only if the referrer agreed to be named, and naming is on (REFERRER_NAME_ON_INVITE)." }),
    partner: z.union([z.string(), z.null()]).openapi({
      description:
        "A partner's name, where the code is a partner's rather than a client's " +
        "(docs/decisions/0123-partner-referral-channels.md); null otherwise.",
    }),
    friend_visits: z.union([z.number().int(), z.null()]).openapi({
      description:
        "A partner's own service visits for the friend; null for a client's invite, which gives the reward in force.",
    }),
    discount: z
      .union([
        z
          .object({
            kind: z.enum(["percent", "amount"]),
            value: z.number().int(),
            cap: z.union([z.number().int(), z.null()]),
          })
          .strict(),
        z.null(),
      ])
      .openapi({
        description:
          "What a partner's discount code takes off the friend's first fit, which it comes off by itself: per cent or " +
          "paise, and the most a percentage takes off (docs/decisions/0125-partner-discount-codes.md); null for none.",
      }),
    card: z
      .object({ state: z.enum(["house", "personal"]), version: z.number().int() })
      .strict()
      .openapi({ description: "Which card the invite shows, and its version for the preview's URL." }),
  })
  .strict()
  .openapi("Invite");

const PincodeAnswerSchema = z
  .object({
    pincode: z.string(),
    served: z.boolean(),
    area: z.union([z.string(), z.null()]).openapi({
      description: "The area's name once ops have named it; null until then, and for a pincode we do not know.",
    }),
    city: z.union([z.string(), z.null()]),
    own_patch_sold: z.boolean().openapi({
      description:
        "Whether a service of the visitor's own patch is sold there, for /book to list it " +
        "(docs/decisions/0406-service-your-own-patch.md).",
    }),
  })
  .strict()
  .openapi("PincodeAnswer");

const Person = {
  name: PersonNameSchema,
  mobile: z.string().max(20),
  turnstile_token: z.string().min(1).max(2048),
  invite_told: z
    .literal(true)
    .optional()
    .openapi({
      description:
        "true: the form said that whoever sent the invite is told when the friend is fitted. The attribution " +
        "records it; the invite applies either way.",
    }),
};

/** The line the landing showed beside the invite, as its form says; null where it showed none. */
function toldOnLanding(told: true | undefined): ToldNotice | null {
  return told === true ? TOLD_NOTICES.landing : null;
}

const ConsultationRequestSchema = z
  .object({
    ...Person,
    pincode: PincodeSchema,
    date: z.iso.date(),
    window: z.enum(BOOKING_WINDOWS),
    starts_at: FormStartSchema,
    address: TypedAddressSchema,
    one_visit: OneVisitRequestSchema,
    number_code_id: NumberCodeSchema,
    consent: z.literal(true).openapi({ description: '"You may contact me on WhatsApp about this consultation."' }),
    terms: TermsSchema,
  })
  .strict()
  .refine(startOnDate, { message: "the start is on another day", path: ["starts_at"] });

const WaitlistRequestSchema = z
  .object({
    ...Person,
    pincode: PincodeSchema,
    contact_consent: z.literal(true).openapi({ description: '"You may contact me about this request." Required.' }),
    launch_alert: z.boolean().optional().openapi({
      description: "The launch box, from a page that has one. Left out, joining is itself the yes to that launch.",
    }),
  })
  .strict();

/** The crawlers that fetch a shared link to draw its preview in a chat or a feed, by their user agents. */
const LINK_PREVIEW =
  /WhatsApp|facebookexternalhit|facebookcatalog|meta-externalagent|TelegramBot|Discordbot|Slackbot|LinkedInBot|Twitterbot|SkypeUriPreview|Googlebot|bingbot|Applebot/i;

const ogRoute = createRoute({
  method: "get",
  path: "/api/og/{file}",
  summary: "An invite's preview image",
  request: { params: z.object({ file: z.string().regex(/^[A-Za-z0-9]{4,12}\.jpg$/) }) },
  responses: {
    200: { description: "The referrer's card", content: { "image/jpeg": { schema: z.string() } } },
    302: { description: "The house card, on the site; for every code from an address past its misses this hour" },
  },
});

const UNKNOWN_INVITE = {
  state: "unknown" as const,
  referrer_first_name: null,
  partner: null,
  friend_visits: null,
  discount: null,
  card: { state: "house" as const, version: 1 },
};

const inviteRoute = createRoute({
  method: "get",
  path: "/api/r/{code}",
  summary: "An invite: valid or unknown",
  request: { params: CodeParams },
  responses: {
    200: { description: "The invite", content: { "application/json": { schema: InviteSchema } } },
    429: errorResponse("rate_limited: this address looked up too many codes that are not there this hour"),
  },
});

const pincodeRoute = createRoute({
  method: "get",
  path: "/api/pincodes/{pin}",
  summary: "Whether we come to a pincode",
  request: { params: z.object({ pin: PincodeSchema }) },
  responses: {
    200: { description: "Served or not", content: { "application/json": { schema: PincodeAnswerSchema } } },
    400: errorResponse('invalid_request: "That is not a six-digit Indian pincode."'),
  },
});

const consultationRoute = createRoute({
  method: "post",
  path: "/api/r/{code}/consultation",
  summary: "Book a free consultation through an invite",
  request: {
    params: CodeParams,
    headers: IdempotencyKeyHeaderSchema,
    body: { required: true, content: { "application/json": { schema: ConsultationRequestSchema } } },
  },
  responses: {
    201: {
      description: BOOKED_DESCRIPTION,
      content: {
        "application/json": {
          schema: z
            .object({
              state: z.enum(["booked", "requested"]).openapi({
                description:
                  'A slot is held for a "booked" one; a "requested" one waits for ops, self-serve booking being off.',
              }),
              date: z.iso.date(),
              window: z.enum(BOOKING_WINDOWS),
              hours: WindowHoursSchema,
              starts_at: z.union([z.iso.datetime(), z.null()]).openapi({
                description:
                  "When the visit starts, as booked (docs/decisions/0210-booking-by-start-time.md); null for a request ops fix the hour of.",
              }),
              arrives_by: z.union([z.iso.datetime(), z.null()]).openapi({
                description:
                  "The end of the arrival window after the start, as ops set it; null where there is no start.",
              }),
              area: z.string().openapi({ description: "The area once ops have named it, its city until then." }),
              credits: CreditsSchema,
              invite: InviteStateSchema,
              one_visit: OneVisitOutcomeSchema,
              questions: BookedQuestionsSchema,
              person_key: PersonKeySchema,
            })
            .strict()
            .openapi("ReferralConsultation")
            .or(NotBookedSchema),
        },
      },
    },
    400: errorResponse(
      "invalid_request: fields names what was refused, address.pincode for an address in another pincode, window " +
        "for one visit in the evening",
    ),
    403: turnstileOrNotProved,
    409: takenOrInProgress,
    422: errorResponse(
      "not_bookable: the pincode is not served, or the day is not open; no_product: one visit, on a day the console " +
        "offers no hair system; idempotency_key_reused: the key was used with a different body",
    ),
    429: errorResponse("rate_limited"),
    503: errorResponse("unavailable: Turnstile could not be reached"),
  },
});

const waitlistRoute = createRoute({
  method: "post",
  path: "/api/r/{code}/waitlist",
  summary: "Wait for an unserved pincode",
  request: {
    params: CodeParams,
    headers: IdempotencyKeyHeaderSchema,
    body: { required: true, content: { "application/json": { schema: WaitlistRequestSchema } } },
  },
  responses: {
    201: {
      description: "On the list",
      content: {
        "application/json": {
          schema: z
            .object({
              area: z
                .union([z.string(), z.null()])
                .openapi({ description: "Null until ops have named the area, and for a pincode we do not know." }),
              credits: CreditsSchema,
              invite: InviteStateSchema,
            })
            .strict()
            .openapi("ReferralWaitlist"),
        },
      },
    },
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

/** The invite behind a code, a client's or a partner's, as the landing and its forms read it. */
const invite = (c: Context<AppEnv>, code: string): Promise<AnyInvite | null> =>
  anyInviteOf(c.env.DB, code, c.var.config.settings.referrerNameOnInvite, indiaDate(c.var.deps.now()));

/** The landing's answer for an invite: a partner's carries its name and its friend's reward, and the house card. */
function inviteBody(found: AnyInvite) {
  if (isPartnerInvite(found)) {
    const card = { state: "house" as const, version: 1 };
    return {
      state: "valid" as const,
      referrer_first_name: null,
      partner: found.partnerName,
      friend_visits: found.friendVisits,
      discount: found.discount?.terms ?? null,
      card,
    };
  }
  return {
    state: "valid" as const,
    referrer_first_name: found.referrerFirstName,
    partner: null,
    friend_visits: null,
    discount: null,
    card: found.card,
  };
}

export function registerReferralLanding(app: App): void {
  app.openapi(inviteRoute, async (c) => {
    const db = c.env.DB;
    const at = { now: c.var.deps.now(), settings: c.var.config.settings };
    const { ipHash } = await visitorOf(c);
    if (await inviteMissesSpent(db, ipHash, at)) return refuse(c, "rate_limited");

    const found = await invite(c, c.req.valid("param").code);
    if (found === null) {
      await countInviteMiss(db, ipHash, at);
      return c.json(UNKNOWN_INVITE, 200);
    }
    // Ops' funnel counts opens; the referrer never sees them (the tracker shows fits only). A chat app fetching the
    // link for its preview is not an open: the site's Worker passes the visitor's user agent on.
    if (!LINK_PREVIEW.test(c.req.header("User-Agent") ?? "")) await countInviteOpen(db, found.code, ipHash, at);
    return c.json(inviteBody(found), 200);
  });

  app.openapi(ogRoute, async (c) => {
    const db = c.env.DB;
    const at = { now: c.var.deps.now(), settings: c.var.config.settings };
    const { ipHash } = await visitorOf(c);
    if (await inviteMissesSpent(db, ipHash, at)) return c.redirect(HOUSE_CARD, 302);

    const code = c.req
      .valid("param")
      .file.replace(/\.jpg$/, "")
      .toUpperCase();
    const card = await liveCard(db, c.env.REFERRAL_CARDS, code);
    if (card === null) {
      // A partner's code shows the house card, and is no miss.
      if ((await partnerInviteOf(db, code)) === null) await countInviteMiss(db, ipHash, at);
      return c.redirect(HOUSE_CARD, 302);
    }
    // A version's card never changes: a new one gets a new link. The length tells a chat's crawler the card's size
    // before it reads it, as the house card's static file does.
    return c.body(card.body, 200, {
      "Content-Type": "image/jpeg",
      "Content-Length": String(card.size),
      "Cache-Control": "public, max-age=86400",
    });
  });

  app.openapi(pincodeRoute, async (c) => {
    const pin = c.req.valid("param").pin;
    const now = c.var.deps.now();
    const row = await pincodeOf(c.env.DB, pin);
    // A paused pincode takes no new client, so the site offers its waitlist (ADR 0221).
    const served = takesNewClientsOn(row, indiaDate(now));
    // A lookup where we do not come yet is demand, counted for the day with nobody's data (ADR 0224).
    if (!served) await countLookup(c.env.DB, pin, now);
    const ownPatch = served && (await ownPatchSold(c.env.DB, pin, siteBookingOf(c), now));
    const place = { pincode: pin, area: row?.area ?? null, city: row?.city ?? null };
    return c.json({ ...place, served, own_patch_sold: ownPatch }, 200);
  });

  registerReferralForms(app);
}

/** The invite landing's two forms: a consultation booked, and the waitlist joined. */
function registerReferralForms(app: App): void {
  app.openapi(consultationRoute, (c) => {
    const { code } = c.req.valid("param");
    const body = c.req.valid("json");
    const key = c.req.valid("header")["idempotency-key"];
    const keyed = { route: "POST /api/r/:code/consultation", key, request: { code, ...body } };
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
        lossExtent: null, // an invited friend is not asked where the hair loss is
        turnstileToken: body.turnstile_token,
        attribution: {},
        invite: await invite(c, code),
        toldNotice: toldOnLanding(body.invite_told),
        source: "referral_landing",
        notice: null,
        plan: planOf(body.one_visit),
        // An invite's page takes no discount code: the invite is its offer (docs/decisions/0108-discount-codes.md).
        discountCode: null,
        numberCodeId: body.number_code_id ?? null,
      }),
      bookedOnInvite,
    );
  });

  app.openapi(waitlistRoute, (c) => {
    const { code } = c.req.valid("param");
    const body = c.req.valid("json");
    const key = c.req.valid("header")["idempotency-key"];
    const keyed = { route: "POST /api/r/:code/waitlist", key, request: { code, ...body } };
    return joinWaitlistFromForm(c, keyed, async () => ({
      name: body.name,
      mobile: body.mobile,
      pincode: body.pincode,
      lossExtent: null,
      launchAlert: body.launch_alert ?? null,
      turnstileToken: body.turnstile_token,
      attribution: {},
      invite: await invite(c, code),
      toldNotice: toldOnLanding(body.invite_told),
      source: "referral_landing",
    }));
  });
}
