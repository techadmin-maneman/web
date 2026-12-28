// Booking a visit for a client from the console (src/domain/booking/visit-booking.ts), on the ops surface behind Access.
//
// Both keep to the caller's cities: a client elsewhere is not found, and only the technicians there are offered. The
// booking is audited in the batch that holds its slot (ADR 0031).

import { clientPackage } from "../../domain/clients/client-package.ts";
import { pricedFor } from "../../domain/booking/client-prices.ts";
import { servicesFor } from "../../policy/own-patch.ts";
import { offeredTo, retiredPackagesOn } from "../../policy/services.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { AddOnCodesSchema, FormStartSchema, startOnDate } from "../schemas/booking.ts";
import { isMeasured, recommendedProduct } from "../../domain/clients/hair-profiles.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { BOOKING_DAYS, BOOKING_WINDOWS } from "../../config/scheduling.ts";
import { VISIT_TYPES, type VisitType } from "../../config/visit-types.ts";
import { freeTechnicians } from "../../domain/booking/availability.ts";
import { confirmUnpaid, notConfirmed } from "../../domain/booking/bookings.ts";
import { giveBack } from "../../domain/booking/give-back.ts";
import { holdDraft } from "../../domain/booking/allotment-lock.ts";
import { visitOfHold } from "../../domain/booking/booked-hold.ts";
import type { Hold } from "../../domain/booking/hold-slot.ts";
import { remakesOwed, type Remake } from "../../domain/booking/remakes.ts";
import { offeredAmong, servicesOnDay, type PricedService } from "../../domain/booking/services.ts";
import { loadSlotSchedule } from "../../domain/booking/slot-times.ts";
import { asOneVisit } from "../../domain/booking/site-visit.ts";
import { addOnsFor, withAddOns } from "../../domain/booking/add-ons.ts";
import {
  atTheVisit,
  bookableRange,
  codeStillApplies,
  holdForSale,
  linkClosesAt,
  paysByCredit,
  paysFor,
  saleFor,
  type Sale,
  type VisitAsked,
} from "../../domain/booking/visit-booking.ts";
import { letHeldBookingGo, letUnlinkedGo, LINK_NOT_MADE, LINK_UNKNOWN } from "../../domain/booking/held-bookings.ts";
import { type NoLink, sendHoldLink } from "../../domain/booking/hold-link.ts";
import { nameForBooking } from "../../domain/clients/client-names.ts";
import { isWithin, techniciansWithin } from "../../domain/clients/places.ts";
import { spendableCredits } from "../../domain/money/credits.ts";
import { lessAdvance, unusedAdvanceOf } from "../../domain/money/advance-links.ts";
import { auditStatement } from "../../domain/platform/audit.ts";
import { actorOf } from "../../http/audit.ts";
import { bookHold } from "../../http/book-hold.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { takesPaymentsOnline } from "../../providers/payments/index.ts";
import { errorBody, errorResponse, refuse } from "../../http/errors.ts";
import { json, PersonNameSchema } from "../../http/openapi.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { clientInReach, routeReach, withinRouteReach } from "../../http/staff-access.ts";
import { tasksBefore } from "../../http/task-board.ts";
import { stripStart } from "../../policy/next-visit.ts";
import { PRICE_TIER } from "../../policy/services.ts";
import { windowTimesOf } from "../../policy/slot-times.ts";
import { fittingOf } from "../../domain/booking/occupancy.ts";
import { cityOfPerson } from "../../domain/cities/cities.ts";
import { isFitted } from "../../domain/visits/client-visits.ts";
import {
  type AvailabilityQuery,
  AvailabilityQuerySchema,
  OpsAvailabilitySchema,
  OpsBookingSchema,
} from "./visits.schemas.ts";
import { driveCheckOf } from "../../http/drive-check.ts";
import { linkDepsOf } from "../../http/queue-message.ts";

const availabilityRoute = opsRoute({
  method: "get",
  path: "/api/visits/availability",
  summary: "A client's windows for a kind of visit over 14 days, and who is free in each",
  request: { query: AvailabilityQuerySchema },
  responses: {
    200: { description: "Each day's windows", ...json(OpsAvailabilitySchema) },
    400: errorResponse("invalid_request: no client or kind named, or a field that is not one"),
    404: errorResponse("not_found: no such client in the caller's cities, or one who has been erased"),
    422: errorResponse(
      "not_bookable: the kind offers no such service; no_product: a first fit, with no hair system on sale",
    ),
  },
});

const VisitToBookSchema = z
  .object({
    client: z.uuid(),
    kind: z.enum(VISIT_TYPES),
    tier: z.string().regex(PRICE_TIER).optional().openapi({
      description: "The service; left out, the kind's standard one. A first fit names the hair system.",
    }),
    technician: z
      .string()
      .min(1)
      .max(100)
      .optional()
      .openapi({
        description:
          "The technician ops chose; left out, whoever is free. Never the one who took the client's visit just before or " +
          "just after it.",
      }),
    date: z.iso.date(),
    window: z.enum(BOOKING_WINDOWS),
    starts_at: FormStartSchema,
    one_visit: z
      .boolean()
      .optional()
      .openapi({ description: "A consultation and fit in one visit: a first fit, morning or afternoon." }),
    code: z.string().min(1).max(40).optional().openapi({ description: "A discount code the client gave." }),
    add_ons: AddOnCodesSchema.optional().openapi({
      description:
        "The add-ons with the visit, by code, from availability's `add_ons`: their minutes and prices added; a one " +
        "visit's are paid with its fit.",
    }),
    name: PersonNameSchema.optional().openapi({
      description: "The client's name, which a booking needs: for one who has given none, as they may on WhatsApp.",
    }),
    covers: z.string().min(1).max(64).optional().openapi({
      description:
        "One of availability's `owed`, which the visit makes good: free, with no late fee. Not with a one visit or a code.",
    }),
  })
  .strict()
  .refine(startOnDate, { message: "the start is on another day", path: ["starts_at"] })
  .openapi("VisitToBook");

const bookRoute = opsRoute({
  method: "post",
  path: "/api/visits",
  summary: "Book a visit for a client: at once when nothing is paid at booking, else by a payment link",
  request: { body: { required: true, ...json(VisitToBookSchema) } },
  responses: {
    201: { description: "Booked, on its way, or waiting for the link to be paid", ...json(OpsBookingSchema) },
    400: errorResponse(
      "invalid_request: a one visit that is not a first fit, or in the evening; covers for nothing owed of the kind, or " +
        "with a one visit or a code; name, for a client who has given none",
    ),
    404: errorResponse("not_found: no such client in the caller's cities, or one who has been erased"),
    409: errorResponse(
      "taken: nobody chosen is free in that window now, or the technician chosen is not in the caller's cities; " +
        "already_booked: a consultation, a first fit or a service of their own patch is still to come, or a payment " +
        "link for one is open, or the client has just paid for an earlier try of this booking; " +
        "terms_changed: the client's last credit went on another booking a moment before",
    ),
    422: errorResponse(
      "not_bookable: the day, the kind or the service cannot be booked, or an add-on asked where it is not offered; no_product: a first fit, with no hair " +
        "system on sale that day; no_profile: a first fit, for a client with no hair profile; " +
        "code_not_applicable: the code does not apply to this booking",
    ),
    503: errorResponse(
      "unavailable: Razorpay could not make the payment link, so nothing is held; or it could not say whether it had, " +
        "and the time is held until the booking is tried again or Razorpay answers",
    ),
  },
});

/**
 * The service the windows are for: the one asked; else the one recommended, a first fit's by the client's profile and a
 * replacement's their own package; else the kind's standard one; else the first offered.
 */
function serviceAsked(
  services: readonly PricedService[],
  { tier, recommended }: { tier: string | undefined; recommended: string | null },
): PricedService | undefined {
  if (tier !== undefined) return services.find((service) => service.tier === tier);
  const named = (wanted: string | null) => services.find((service) => service.tier === wanted);
  return named(recommended) ?? named("standard") ?? services[0];
}

const serviceBody = (service: { readonly tier: string; readonly name: string; readonly minutes: number }) => ({
  tier: service.tier,
  name: service.name,
  minutes: service.minutes,
});

/** Ops' audit entry of a hold let go, with why. */
function givenBack(c: Context<AppEnv>, holdId: string, reason: string, now: Date): D1PreparedStatement {
  const entry = {
    surface: "ops",
    actor: actorOf(c),
    action: "booking.give_back",
    subject: { kind: "hold", id: holdId },
    requestId: c.var.requestId,
    detail: { reason },
  } as const;
  return auditStatement(c.env.DB, entry, now);
}

/** Lets a hold ops made go, with why in their audit entry, since the booking could not go ahead. */
async function letGo(c: Context<AppEnv>, holdId: string, reason: string): Promise<void> {
  const now = c.var.deps.now();
  const alongside = [givenBack(c, holdId, reason, now)];
  await giveBack({ db: c.env.DB, payments: c.var.deps.payments, now }, holdId, reason, { alongside });
}

/**
 * Lets go a hold that has no link. Where Razorpay cannot say whether it made one, the link is looked for again and
 * cancelled first; while it still cannot say, the hold is kept, as its client may be about to pay, until the booking is
 * tried again (letUnlinkedGo) or Razorpay is asked, an hour on (src/domain/money/razorpay-catch-up.ts).
 */
async function letGoUnlinked(c: Context<AppEnv>, holdId: string, why: NoLink): Promise<void> {
  const now = c.var.deps.now();
  const reason = why === "not_made" ? LINK_NOT_MADE : LINK_UNKNOWN;
  await letHeldBookingGo(c.env.DB, { payments: c.var.deps.payments, log: c.var.log }, holdId, {
    ...{ now, reason, alongside: [givenBack(c, holdId, reason, now)] },
    linkAsked: why === "not_made",
  });
}

interface Answer {
  readonly hold: Hold;
  readonly sale: Sale;
  readonly outcome: z.infer<typeof OpsBookingSchema>["outcome"];
  readonly visitId: string | null;
  readonly link: { readonly url: string; readonly open_until: string; readonly texted: boolean } | null;
  readonly draft: boolean;
}

const bookingBody = ({ hold, sale, outcome, visitId, link, draft }: Answer) => ({
  hold_id: hold.id,
  outcome,
  visit_id: visitId,
  pays: sale.pays,
  service: serviceBody(sale.service),
  price: sale.price,
  date: hold.date,
  window: hold.window,
  starts_at: hold.startsAt.toISOString(),
  technician: { id: hold.technician.id, name: hold.technician.name },
  technician_draft: draft,
  link,
});

/**
 * Each day's windows from `start`, and who of `reached` is free in each, where null is every technician; nobody on a
 * day the client may not book.
 */
async function windowsOffered({
  db,
  clientId,
  service,
  days,
  reached,
  now,
}: {
  db: D1Database;
  clientId: string;
  service: PricedService;
  days: { readonly start: string; readonly range: { readonly opens: string; readonly last: string } };
  reached: ReadonlySet<string> | null;
  now: Date;
}) {
  const visit = {
    minutes: service.minutes,
    until: service.retired_date,
    fitting: fittingOf(service.kind, service.tier),
  };
  const [free, schedule] = await Promise.all([
    freeTechnicians({ db, personId: clientId, visit, from: days.start, days: BOOKING_DAYS, now }),
    loadSlotSchedule(db),
  ]);
  const shut = (date: string) => date < days.range.opens || date > days.range.last;
  return free.map(({ date, windows, starts }) => {
    const hours = windowTimesOf(schedule.on(date));
    const offered = windows.map((each) => ({
      window: each.window,
      ...hours[each.window],
      technicians: shut(date)
        ? []
        : each.technicians.filter((one) => isWithin(reached, one.id)).map((one) => ({ id: one.id, name: one.name })),
    }));
    const startsOffered = (shut(date) ? [] : starts)
      .map((start) => ({
        time: start.time,
        starts_at: start.startsAt.toISOString(),
        technicians: start.takers
          .filter((taker) => isWithin(reached, taker.technician.id))
          .map((taker) => ({
            id: taker.technician.id,
            name: taker.technician.name,
            added_drive_minutes: taker.addedDrive,
          })),
      }))
      .filter((start) => start.technicians.length > 0);
    return { date, windows: offered, starts: startsOffered };
  });
}

const askedOf = (body: Omit<z.infer<typeof VisitToBookSchema>, "name">): VisitAsked => ({
  personId: body.client,
  kind: body.kind,
  tier: body.tier,
  technicianId: body.technician,
  date: body.date,
  window: body.window,
  startsAt: body.starts_at === undefined ? null : new Date(body.starts_at),
  oneVisit: body.one_visit === true,
  code: body.code,
  covers: body.covers,
  addOns: body.add_ons ?? [],
});

/** What a visit of the kind may make good, as availability answers it. */
const owedOf = (owed: readonly Remake[], kind: VisitType) =>
  owed
    .filter((each) => each.kind === kind)
    .map((each) => ({ id: each.id, why: each.why, piece_code: each.pieceCode, since: each.since }));

/** A booking outside the caller's cities: a client or a technician elsewhere is not found, as anything elsewhere is. */
async function refusedElsewhere(c: Context<AppEnv>, asked: VisitAsked) {
  if (!(await withinRouteReach(c, "client", asked.personId))) return { code: "not_found" } as const;
  // A first fit is fitted to the profile the consultation measured; a one visit measures it there and then.
  if (asked.kind === "first_fit" && !asked.oneVisit && !(await isMeasured(c.env.DB, asked.personId))) {
    return { code: "no_profile" } as const;
  }
  if (asked.technicianId === undefined) return null;
  if (!(await withinRouteReach(c, "technician", asked.technicianId))) return { code: "not_found" } as const;
  return null;
}

/** A client's fortnight of windows for a kind of visit, who is free in each and how it would be paid. */
async function availability(c: Context<AppEnv>, query: AvailabilityQuery) {
  const { client, kind, tier, from } = query;
  const db = c.env.DB;
  const now = c.var.deps.now();
  // On our records, not erased, and in the caller's cities.
  if ((await clientInReach(c, client)) === null) return refuse(c, "not_found");

  const range = bookableRange(now, await opsInputs(c));
  const start = stripStart(from, range, BOOKING_DAYS);
  const city = await cityOfPerson(db, client);
  const [all, recommended, onPackage, fitted] = await Promise.all([
    servicesOnDay(db, start, city),
    kind === "first_fit" ? recommendedProduct(db, client) : Promise.resolve(null),
    clientPackage(db, client),
    isFitted(db, client),
  ]);
  // Their package's service visit, or that of their own patch until we have fitted them, and every replacement they may
  // choose, each priced for the hair system made to them.
  const offered = servicesFor(offeredAmong(all, start, [kind]), fitted);
  const theirs = offeredTo(offered, retiredPackagesOn(all, start), onPackage);
  const services = await pricedFor(db, theirs, { personId: client, on: start, city });
  const asked = serviceAsked(services, { tier, recommended: kind === "replacement" ? onPackage : recommended });
  // A one visit is held for its own length, as booking it holds it.
  const oneVisit = asked !== undefined && kind === "first_fit" && query.one_visit === "true";
  const service = oneVisit ? await asOneVisit(db, asked, start) : asked;
  if (service === undefined) {
    const refusal = kind === "first_fit" && services.length === 0 ? "no_product" : "not_bookable";
    return c.json(errorBody(refusal, c.var.requestId), 422);
  }
  const [reached, addOns] = await Promise.all([
    routeReach(c).then((reach) => techniciansWithin(db, reach)),
    addOnsFor(db, { kind, tier: service.tier }, { on: start, city }),
  ]);
  // Add-ons ticked, the visit is held for their minutes too, as booking it holds it.
  const ticked = addOns.filter((addOn) => query.add_ons?.includes(addOn.code));
  const held = { ...service, minutes: withAddOns(service, ticked).minutes };
  const [strip, credits, onCredit, owed, measured, advance] = await Promise.all([
    windowsOffered({ db, clientId: client, service: held, days: { start, range }, reached, now }),
    spendableCredits(db, client, now),
    paysByCredit(db, client, kind, now),
    remakesOwed(db, client),
    kind === "first_fit" ? isMeasured(db, client) : Promise.resolve(true),
    // Booking the fit takes it off the price, as saleFor does; a one visit's comes off at its close.
    kind === "first_fit" && !oneVisit ? unusedAdvanceOf(db, client) : Promise.resolve(null),
  ]);
  return c.json(
    {
      kind,
      needs_profile: !measured,
      services: services.map((each) => ({ ...serviceBody(each), price: each.price })),
      service: serviceBody(service),
      recommended,
      pays: paysFor(false, onCredit, lessAdvance(service.price, advance), takesPaymentsOnline(c.var.deps.payments)),
      advance: advance?.amount ?? null,
      credits: credits.visits,
      add_ons: addOns,
      owed: owedOf(owed, kind),
      days: strip,
    },
    200,
  );
}

export function registerOpsVisits(app: App): void {
  app.openapi(availabilityRoute, (c) => availability(c, c.req.valid("query")));

  app.openapi(bookRoute, async (c) => {
    const { name, ...body } = c.req.valid("json");
    const asked = askedOf(body);
    const db = c.env.DB;
    const now = c.var.deps.now();
    const elsewhere = await refusedElsewhere(c, asked);
    if (elsewhere !== null) return refuse(c, elsewhere.code);
    const inputs = await opsInputs(c);
    const checked = await saleFor(db, asked, inputs, now);
    if (!checked.ok) {
      const { refusal } = checked;
      return refuse(c, refusal.code, "fields" in refusal ? refusal.fields : undefined);
    }
    const sale = takesPaymentsOnline(c.var.deps.payments) ? checked.sale : atTheVisit(checked.sale);
    const closesAt = sale.pays === "link" ? await linkClosesAt(db, asked, now, inputs.paymentLinks) : null;
    if (sale.pays === "link" && closesAt === null) return refuse(c, "not_bookable");
    // A try before this one that Razorpay could not answer for goes first, with its time, or they would have two to pay.
    const alongside = (holdId: string) => [givenBack(c, holdId, LINK_UNKNOWN, now)];
    const before = { now, reason: LINK_UNKNOWN, kind: asked.kind, alongside };
    const money = { payments: c.var.deps.payments, log: c.var.log };
    const earlier = closesAt === null ? "gone" : await letUnlinkedGo(db, money, asked.personId, before);
    if (earlier !== "gone") return refuse(c, earlier === "waits" ? "unavailable" : "already_booked");

    const by = { actor: actorOf(c), requestId: c.var.requestId };
    const typedName = await nameForBooking(db, { personId: asked.personId, name, ...by, now });
    if (typedName === "missing") return refuse(c, "invalid_request", ["name"]);
    const graceSeconds = inputs.paymentHold.grace * 60;
    // Read before the hold, whose own batch closes a visit left partly done as its free remake is booked.
    const recordExits = closesAt ? null : await tasksBefore(c, { person: asked.personId, how: "visit_booked" });
    const hold = await holdForSale({
      db,
      asked,
      sale,
      hold: { closesAt, graceSeconds, by, drives: driveCheckOf(c) },
      now,
    });
    if (hold === null) return refuse(c, "taken");
    if (!(await codeStillApplies(db, asked, hold.id))) {
      await letGo(c, hold.id, "code_taken");
      return refuse(c, "code_not_applicable");
    }
    c.var.log.info("visit_booked_by_ops", { hold_id: hold.id, kind: asked.kind, pays: sale.pays });

    if (closesAt !== null) {
      const made = await sendHoldLink(db, linkDepsOf(c), { hold, asked, sale, closesAt, typedName }, now);
      if (typeof made === "string") {
        await letGoUnlinked(c, hold.id, made);
        return refuse(c, "unavailable");
      }
      const link = { url: made.shortUrl, open_until: closesAt.toISOString(), texted: made.texted };
      const draft = await holdDraft(db, hold.id, now);
      return c.json(bookingBody({ hold, sale, outcome: "awaiting_payment", visitId: null, link, draft }), 201);
    }

    if (!(await confirmUnpaid(db, hold.id, now, typedName?.keptWith(hold.id)))) {
      await letGo(c, hold.id, notConfirmed(asked).reason);
      return refuse(c, notConfirmed(asked).code);
    }
    await bookHold(c, hold.id).then(recordExits);
    const visitId = await visitOfHold(db, hold.id);
    const outcome = visitId === null ? "being_booked" : "booked";
    const draft = await holdDraft(db, hold.id, now);
    return c.json(bookingBody({ hold, sale, outcome, visitId, link: null, draft }), 201);
  });
}
