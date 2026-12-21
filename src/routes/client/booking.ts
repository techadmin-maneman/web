// Booking in the app (docs/decisions/0045-self-serve-booking.md): the windows open for a service, one held for ten
// minutes while the client pays, and its booking. With self-serve booking off, every route answers ops_assisted. No
// window is held before the client has given the visit's address, and with `moving` a hold moves one of their visits.
// The windows open are ./availability.ts; holding one, and booking it, are here.

import { heldNetOf } from "../../domain/money/advance-links.ts";
import { z } from "@hono/zod-openapi";
import { BOOKING_WINDOWS, type BookingWindow } from "../../config/scheduling.ts";
import { VISIT_TYPES, type VisitType } from "../../config/visit-types.ts";
import { holdSlot } from "../../domain/booking/hold-slot.ts";
import { heldWithAddOns } from "../../domain/booking/add-ons.ts";
import { clientHold, holdAtCheckout, releaseHold, takeBackAtCheckout } from "../../domain/booking/holds.ts";
import { currentAddress } from "../../domain/clients/profile.ts";
import { isServed, takesNewClients } from "../../domain/clients/service-area.ts";
import { spendableCredits } from "../../domain/money/credits.ts";
import { codeToCarry } from "../../domain/money/discount-code-uses.ts";
import { checkForOneVisit, enterOnHold, useOnNewHold } from "../../domain/money/discount-code-holds.ts";
import { partnerCodeFor } from "../../domain/referrals/channels.ts";
import { linkCodeFor } from "../../domain/growth/campaign-links.ts";
import { keepShownConsents, recordBookingConsents } from "../../domain/privacy/booking-consents.ts";
import { acceptTerms } from "../../domain/privacy/terms-acceptances.ts";
import {
  type AddressRefusal,
  bookable,
  movedService,
  moveTermsFor,
  notOffered,
  rangeFor,
  soldAs,
  startCheckout,
  stockedRange,
} from "../../http/client-booking.ts";
import { clientOf } from "../../http/client-session.ts";
import type { Context } from "hono";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { selfServeRoute } from "../../http/session-routes.ts";
import { servesItself } from "../../http/self-serve.ts";
import { visitorOf } from "../../http/visitor.ts";
import { GIVEN_BY_BOOKING, isFullAddress } from "../../policy/booking.ts";
import { takesCredit } from "../../policy/referral-reward.ts";
import { HOLDS_PER_HOUR } from "../../policy/rate-limits.ts";
import { takeOne } from "../../domain/sign-in/rate-limit.ts";
import { AddOnCodesSchema, BookingSchema, HoldSchema, Tier } from "../schemas/booking.ts";
import { TermsSchema } from "../schemas/terms.ts";
import { driveCheckOf } from "../../http/drive-check.ts";
import { loadSlotSchedule } from "../../domain/booking/slot-times.ts";
import { indiaDate, indiaTime } from "../../lib/india-time.ts";
import { windowAt } from "../../policy/slot-times.ts";
import { planStartsIn } from "../../policy/one-visit.ts";
import type { OpsInputs } from "../../domain/platform/ops-settings.ts";
import type { Moving } from "../../domain/booking/occupancy.ts";

/**
 * The window and start a hold asks for: the start the client chose, in its window that day; or a window, any start in
 * it. Null for a start on another day than the hold's, or for a one visit in the evening, which it never starts in, as
 * on the site's form and in the console (src/policy/one-visit.ts).
 */
async function askedTime(
  db: D1Database,
  asked: TimeAsked & { readonly oneVisit: boolean | undefined },
): Promise<{ readonly window: BookingWindow; readonly startsAt: Date | undefined } | null> {
  const time = await chosenTime(db, asked);
  return time !== null && asked.oneVisit === true && !planStartsIn("one_visit", time.window) ? null : time;
}

interface TimeAsked {
  readonly date: string;
  readonly window: BookingWindow | undefined;
  readonly startText: string | undefined;
}

/** The start the client chose, in its window that day; or a window, any start in it; null for a start on another day. */
async function chosenTime(
  db: D1Database,
  asked: TimeAsked,
): Promise<{ readonly window: BookingWindow; readonly startsAt: Date | undefined } | null> {
  if (asked.startText === undefined) {
    return asked.window === undefined ? null : { window: asked.window, startsAt: undefined };
  }
  const startsAt = new Date(asked.startText);
  if (indiaDate(startsAt) !== asked.date) return null;
  return { window: windowAt(indiaTime(startsAt), (await loadSlotSchedule(db)).on(asked.date)), startsAt };
}

const holdRoute = selfServeRoute({
  method: "post",
  path: "/api/holds",
  summary: "Hold a window for ten minutes while the client pays",
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z
            .object({
              type: z.enum(VISIT_TYPES),
              tier: Tier,
              date: z.iso.date(),
              window: z
                .enum(BOOKING_WINDOWS)
                .optional()
                .openapi({ description: "Any start inside it, the best first; or name the start." }),
              starts_at: z.iso.datetime().optional().openapi({
                description:
                  "The start the client chose, on `date` (docs/decisions/0210-booking-by-start-time.md); or name a window.",
              }),
              moving: z.uuid().optional().openapi({ description: "One of the client's visits, to move instead." }),
              one_visit: z
                .boolean()
                .optional()
                .openapi({
                  description:
                    "A consultation and fit in one visit, held as a first fit by a client who may book a " +
                    "consultation, with nothing paid until they are fitted " +
                    "(docs/decisions/0105-a-consultation-and-fit-in-one-visit.md).",
                }),
              add_ons: AddOnCodesSchema.optional().openapi({
                description:
                  "The add-ons with the visit, by code (docs/decisions/0431-add-ons.md): their minutes join the time " +
                  "held and their prices the amount, at the prices they have on `date`. Never with a move.",
              }),
            })
            .strict()
            .refine((asked) => (asked.window === undefined) !== (asked.starts_at === undefined), {
              message: "name a window or a start, not both",
              path: ["starts_at"],
            })
            .refine((asked) => asked.one_visit !== true || (asked.type === "first_fit" && asked.moving === undefined), {
              message: "a one visit is a first fit, and never a move",
              path: ["one_visit"],
            })
            .refine((asked) => (asked.add_ons ?? []).length === 0 || asked.moving === undefined, {
              message: "add-ons are chosen with a new visit, never a move",
              path: ["add_ons"],
            }),
        },
      },
    },
  },
  responses: {
    201: { description: "Held", content: { "application/json": { schema: HoldSchema } } },
    400: errorResponse(
      "invalid_request: a window and a start both, or neither, or a start on another day; or a one visit not a first " +
        "fit, or in the evening",
    ),
    401: errorResponse("session_required"),
    409: errorResponse(
      "address_required: the client has not given the address the visit goes to; taken: nobody is free in that " +
        "window now; not_changeable; or ops_assisted",
    ),
    429: errorResponse(`rate_limited: ${String(HOLDS_PER_HOUR)} holds an hour`),
    422: errorResponse(
      "not_bookable: this kind of visit, this service, or that day, is not open to the client, or an add-on is asked " +
        "for where it is not offered; no_product: a first " +
        "fit, on a day the console offers no hair system; made_to_order: a fit whose hair system no stock code is " +
        "made to the client's size, which ops order and book; not_served: the client's address is in a pincode we " +
        "do not come to",
    ),
  },
});

const holdByIdRoute = selfServeRoute({
  method: "get",
  path: "/api/holds/{id}",
  summary: "One of the client's holds",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    200: { description: "The hold", content: { "application/json": { schema: HoldSchema } } },
    401: errorResponse("session_required"),
    404: errorResponse("not_found"),
    409: errorResponse("ops_assisted"),
  },
});

const BookingStartSchema = z
  .object({
    hold_id: z.uuid(),
    consents: z
      .array(z.enum(GIVEN_BY_BOOKING))
      .max(GIVEN_BY_BOOKING.length)
      .optional()
      .openapi({
        description:
          "The photograph purposes the pay step showed its lines for. Booking agrees to each the client has never " +
          "decided on, recorded once the booking is paid for, or at once for a free visit (ADR 0080); left out, none.",
      }),
    terms: TermsSchema,
  })
  .strict()
  .openapi("BookingStart");

const bookingRoute = selfServeRoute({
  method: "post",
  path: "/api/bookings",
  summary: "Book a held window: pay through Checkout, or, if free, book it at once",
  request: { body: { required: true, content: { "application/json": { schema: BookingStartSchema } } } },
  responses: {
    201: { description: "Started", content: { "application/json": { schema: BookingSchema } } },
    400: errorResponse("invalid_request"),
    401: errorResponse("session_required"),
    409: errorResponse("hold_expired: the hold lapsed, was let go, or is booked already; or ops_assisted"),
  },
});

const releaseRoute = selfServeRoute({
  method: "delete",
  path: "/api/holds/{id}",
  summary: "Let a hold go",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    204: {
      description:
        "Let go, or already gone; or kept, when it has a Razorpay order and its pay_by has not passed, since a " +
        "payment may still land on it.",
    },
    401: errorResponse("session_required"),
    409: errorResponse("ops_assisted"),
  },
});

/** Whether the hold is a new first fit's, whose price is net of the client's kept advance. */
const isNewFit = (type: VisitType, move: unknown) => move === null && type === "first_fit";

/** Whether a credit pays for the hold: one the kind of visit and move can take, while the client has one to spend. */
async function creditPays(
  db: D1Database,
  hold: { personId: string; type: VisitType; moveKind: "move" | "replace" | null },
  now: Date,
): Promise<boolean> {
  if (!takesCredit(hold.type, hold.moveKind)) return false;
  return (await spendableCredits(db, hold.personId, now)).visits > 0;
}

/** The discount code a hold is made with, written once it has an ID: a late move's carried, or a one visit's. */
function codesOnHold(
  db: D1Database,
  codes: {
    readonly carried: Awaited<ReturnType<typeof codeToCarry>>;
    readonly oneVisitCode: string | null;
    readonly personId: string;
  },
  now: Date,
) {
  const { carried, oneVisitCode, personId } = codes;
  return (holdId: string) => [
    ...(carried === null ? [] : [carried.useOn(holdId)]),
    ...(oneVisitCode === null ? [] : [useOnNewHold(db, { codeId: oneVisitCode, personId, holdId }, now)]),
  ];
}

/** What a hold moves: the visit in place, or a new visit replacing it where moving it is charged. */
const movesOf = (
  move: { readonly moving: Moving; readonly terms: { readonly move: { readonly cost: string } } } | null,
) =>
  move === null
    ? undefined
    : { visit: move.moving, kind: move.terms.move.cost === "charged" ? ("replace" as const) : ("move" as const) };

/** The client's own hold at Checkout given back to them, its countdown started again; null where it is gone. */
async function resumeAtCheckout(
  db: D1Database,
  holdId: string,
  asked: { readonly personId: string; readonly now: Date; readonly inputs: OpsInputs },
) {
  const holdSeconds = asked.inputs.paymentHold.countdown * 60;
  await takeBackAtCheckout(db, { holdId, personId: asked.personId, now: asked.now, holdSeconds });
  return clientHold(db, holdId, asked.personId, asked.now);
}

/** Whether a visit of this kind is booked at the address's pincode: a paused one takes no new consultation (ADR 0221). */
async function servedFor(
  db: D1Database,
  address: Awaited<ReturnType<typeof currentAddress>>,
  type: VisitType,
  now: Date,
): Promise<boolean> {
  if (!isFullAddress(address)) return false;
  return type === "consultation" ? takesNewClients(db, address.pincode, now) : isServed(db, address.pincode);
}
/** The refusal the address gives a visit: none given yet, or one we do not come to; null for one we come to. */
async function addressRefusal(
  db: D1Database,
  address: Awaited<ReturnType<typeof currentAddress>>,
  type: VisitType,
  now: Date,
): Promise<AddressRefusal> {
  if (!isFullAddress(address)) return "address_required";
  return (await servedFor(db, address, type, now)) ? null : "not_served";
}

type HoldAsked = z.infer<(typeof holdRoute)["request"]["body"]["content"]["application/json"]["schema"]>;

/**
 * What a hold is read with, each read a trip to D1 and back, so the reads that need nothing from each other go
 * together: whether the client may hold again this hour, the time asked, the move or the visit, its range, their
 * address, and the inputs in force.
 */
function holdReads(c: Context<AppEnv>, personId: string, body: HoldAsked, now: Date) {
  const { type, tier, date, window: asked, starts_at: startText, moving: movingId, one_visit: oneVisit } = body;
  return Promise.all([
    takeOne(c.env.DB, "hold:person", personId, { now, settings: c.var.config.settings }),
    askedTime(c.env.DB, { date, window: asked, startText, oneVisit }),
    movingId === undefined ? null : moveTermsFor({ c, personId, visitId: movingId, type, on: date }),
    movingId === undefined ? bookable(c, personId, { type, tier, oneVisit }, date) : null,
    // A one visit is booked on the days a consultation is.
    rangeFor(c, personId, oneVisit === true ? "consultation" : type),
    currentAddress(c.env.DB, personId),
    opsInputs(c),
  ]);
}

export function registerClientBooking(app: App): void {
  app.openapi(holdRoute, async (c) => {
    const personId = clientOf(c).subjectId;
    const body = c.req.valid("json");
    const { type, date, moving: movingId, one_visit: oneVisit = false, add_ons: addOns = [] } = body;
    if (!servesItself(c, type, oneVisit)) return refuse(c, "ops_assisted");
    const now = c.var.deps.now();
    const [allowed, time, move, offered, range, address, inputs] = await holdReads(c, personId, body, now);
    if (!allowed) return refuse(c, "rate_limited");
    if (time === null) return refuse(c, "invalid_request", ["starts_at"]);
    const { window, startsAt } = time;
    if (movingId !== undefined && move === null) return refuse(c, "not_changeable");
    if (typeof offered === "string") return notOffered(c, offered, () => addressRefusal(c.env.DB, address, type, now));
    const moves = movesOf(move);
    const moveKind = moves?.kind ?? null;
    const [service, sold, useCredit, served, atCheckout] = await Promise.all([
      move === null ? offered : movedService(c, move.terms),
      soldAs(c, { type, date, move: move?.terms ?? null, kind: moveKind, personId, oneVisit }, inputs),
      // A one visit takes no credit, and is booked where a consultation is: an address that takes new clients.
      !oneVisit && creditPays(c.env.DB, { personId, type, moveKind }, now),
      servedFor(c.env.DB, address, oneVisit ? "consultation" : type, now),
      // A client back from Checkout without paying who picks the same window again gets their hold back, whose order a
      // payment may still land on, with its countdown started again, rather than a second technician's time.
      move === null && offered !== null && !oneVisit
        ? holdAtCheckout(c.env.DB, { personId, type, tier: offered.tier, date, window, startsAt, address, addOns, now })
        : null,
    ]);
    const price = move === null ? (offered?.price ?? null) : move.terms.move.price;
    // A replacement opens no sooner than its hair system can be fitted, of the package it is sold as.
    const open = service === null ? range : await stockedRange(c, personId, { type, tier: service.tier }, range);
    if (service === null || price === null || date < open.opens || date > open.last) {
      return refuse(c, "not_bookable");
    }
    if (!isFullAddress(address)) return refuse(c, "address_required");
    if (!served) return refuse(c, "not_served");
    const asHeld = await heldWithAddOns(c.env.DB, { personId, type, date, addOns, oneVisit }, { ...service, price });
    if (asHeld === null) return refuse(c, "not_bookable");
    const resumed =
      atCheckout === null ? null : await resumeAtCheckout(c.env.DB, atCheckout, { personId, now, inputs });
    if (resumed !== null) return c.json(resumed, 201);
    // A visit moved late books a new one in its place, which keeps the visit's discount code, unless a credit pays it
    // (docs/decisions/0108-discount-codes.md).
    const carried =
      moves?.kind === "replace" && !useCredit ? await codeToCarry(c.env.DB, moves.visit.visitId, price, now) : null;
    const oneVisitCode = oneVisit ? await codeForOneVisit(c, { personId, pincode: address.pincode }, now) : null;
    const hold = await holdSlot({
      db: c.env.DB,
      input: {
        personId,
        service: { type, tier: service.tier, minutes: asHeld.minutes },
        date,
        window,
        ...(startsAt === undefined ? {} : { startsAt }),
        ...(await heldNetOf(c.env.DB, personId, carried?.price ?? asHeld.price, !oneVisit && isNewFit(type, move))),
        addOns: asHeld.addOns,
        lateFee: sold.lateFee,
        terms: sold.terms,
        pincode: address.pincode,
        useCredit,
        oneVisit,
        from: "app",
        ...(moves === undefined ? {} : { moves }),
        afterHold: codesOnHold(c.env.DB, { carried, oneVisitCode, personId }, now),
      },
      now,
      holdSeconds: inputs.paymentHold.countdown * 60,
      graceSeconds: inputs.paymentHold.grace * 60,
      drives: driveCheckOf(c),
    });
    if (hold === null) return refuse(c, "taken");
    c.var.log.info("slot_held", { hold_id: hold.id, type, tier: service.tier, date, window });
    if (type === "first_fit" && move === null && !useCredit && !oneVisit) {
      await enterPartnerCode(c, { holdId: hold.id, personId, pincode: address.pincode }, now);
    }
    const held = await clientHold(c.env.DB, hold.id, personId, now);
    if (held === null) return refuse(c, "taken");
    return c.json(held, 201);
  });

  app.openapi(holdByIdRoute, async (c) => {
    const session = clientOf(c);
    const held = await clientHold(c.env.DB, c.req.valid("param").id, session.subjectId, c.var.deps.now());
    if (held === null) return refuse(c, "not_found");
    return c.json(held, 200);
  });

  registerHoldOutcomes(app);
}

/**
 * A friend a partner sent finds the partner's code already on their first fit, entered as the pay step enters one;
 * where it no longer applies, the hold keeps its price (docs/decisions/0125-partner-discount-codes.md). A client a
 * campaign link brought finds its code there the same way, where no partner's comes first (ADR 0288); one they type
 * at the pay step takes the place of either.
 */
async function enterPartnerCode(
  c: Context<AppEnv>,
  hold: { readonly holdId: string; readonly personId: string; readonly pincode: string },
  now: Date,
): Promise<void> {
  const { holdId, personId } = hold;
  const text = (await partnerCodeFor(c.env.DB, personId)) ?? (await linkCodeFor(c.env.DB, personId, hold.pincode));
  if (text === null) return;
  const entered = await enterOnHold(c.env.DB, c.var.deps.payments, { holdId, personId, text }, now);
  c.var.log.info("partner_code_entered", { hold_id: holdId, outcome: entered.kind });
}

/**
 * The partner's or campaign link's code a client came with, kept on their one visit as the site keeps it, what it takes
 * off waiting for the fit's payment; null for none, or one that no longer applies, which the visit is booked without.
 */
async function codeForOneVisit(
  c: Context<AppEnv>,
  client: { readonly personId: string; readonly pincode: string },
  now: Date,
): Promise<string | null> {
  const { personId } = client;
  const text = (await partnerCodeFor(c.env.DB, personId)) ?? (await linkCodeFor(c.env.DB, personId, client.pincode));
  if (text === null) return null;
  const checked = await checkForOneVisit({ db: c.env.DB, text, personId, now });
  c.var.log.info("partner_code_entered", { one_visit: true, outcome: checked.ok ? "applied" : checked.reason });
  return checked.ok ? checked.codeId : null;
}

/** What becomes of a hold: booked, once paid or at once when free, or let go. */
function registerHoldOutcomes(app: App): void {
  app.openapi(bookingRoute, async (c) => {
    const session = clientOf(c);
    const { hold_id: holdId, consents = [] } = c.req.valid("json");
    const booking = await startCheckout(c, holdId, session.subjectId);
    if (booking === null) return refuse(c, "hold_expired");
    const db = c.env.DB;
    const { ipHash } = await visitorOf(c);
    await keepShownConsents(db, { personId: session.subjectId, holdId, shown: consents, ipHash });
    const at = c.var.deps.now().toISOString();
    await acceptTerms(db, { personId: session.subjectId, source: "app_booking", ipHash, at }).run();
    // A free visit is confirmed already; a paid one is once Razorpay's webhook says so.
    await recordBookingConsents(db, { holdId, requestId: c.var.requestId, now: c.var.deps.now() });
    return c.json(booking, 201);
  });

  app.openapi(releaseRoute, async (c) => {
    const session = clientOf(c);
    await releaseHold(c.env.DB, {
      holdId: c.req.valid("param").id,
      personId: session.subjectId,
      now: c.var.deps.now(),
    });
    return c.body(null, 204);
  });
}
