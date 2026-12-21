// The windows open for a service in the app (./booking.ts): 14 days of the windows the visit can start in, and who
// could come.

import { z } from "@hono/zod-openapi";
import { BOOKING_DAYS, BOOKING_WINDOWS, type BookingWindow } from "../../config/scheduling.ts";
import { VISIT_TYPES, type VisitType } from "../../config/visit-types.ts";
import { availability } from "../../domain/booking/availability.ts";
import { loadSlotSchedule } from "../../domain/booking/slot-times.ts";
import type { Price } from "../../domain/money/price-book.ts";
import { visitPriceOf } from "../../domain/booking/client-prices.ts";
import { termsInForce } from "../../domain/visits/visit-changes.ts";
import {
  addressOutsideArea,
  bookable,
  movedService,
  moveTermsFor,
  notOffered,
  rangeFor,
  stockedRange,
} from "../../http/client-booking.ts";
import { clientOf } from "../../http/client-session.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import type { OpsInputs } from "../../domain/platform/ops-settings.ts";
import { selfServeRoute } from "../../http/session-routes.ts";
import { servesItself } from "../../http/self-serve.ts";
import { addDays, indiaInstant } from "../../lib/india-time.ts";
import { type SoldTerms, changeChargedOnBooking } from "../../policy/moving-a-visit.ts";
import { stripStart } from "../../policy/next-visit.ts";
import { type SlotTimes, windowAt, windowTimesOf } from "../../policy/slot-times.ts";
import { AddOnSchema, AddOnsQuery, PriceSchema, ServiceSchema, StartSchema, Tier } from "../schemas/booking.ts";
import { startGrid } from "../../policy/start-times.ts";
import { MINUTE_MS } from "../../lib/durations.ts";
import { ONE_VISIT_FIT, fittingOf } from "../../domain/booking/occupancy.ts";
import { ONE_VISIT_TERMS, planStartsIn } from "../../policy/one-visit.ts";
import { cityOfPerson } from "../../domain/cities/cities.ts";
import { addOnsFor } from "../../domain/booking/add-ons.ts";

const AvailabilitySchema = z
  .object({
    type: z.enum(VISIT_TYPES),
    service: ServiceSchema.openapi({ description: "The service the windows are for: a move's is its visit's." }),
    price: PriceSchema.openapi({ description: "The first day's price." }),
    add_ons: z.array(AddOnSchema).openapi({
      description:
        "The add-ons on offer with this visit, at their prices on the first day asked (docs/decisions/0428-add-ons.md); " +
        "none for a demo or a move. With add_ons, the starts are for the visit with those asked.",
    }),
    change_notice_hours: z.number().int().openapi({
      description: "The notice a visit booked here is sold under: a move keeps its visit's own, else as ops set it.",
    }),
    opens: z.iso.date().openapi({
      description:
        "The first day this visit may be booked on: a replacement's no sooner than its hair system can be fitted, where none is in stock.",
    }),
    last: z.iso
      .date()
      .openapi({ description: "The last day this visit may be booked on: later days are asked for up to it." }),
    days: z.array(
      z
        .object({
          date: z.iso.date(),
          price: PriceSchema.openapi({ description: "What a visit on this day costs: a price changes from its date." }),
          starts: z.array(StartSchema).openapi({
            description:
              "The day's starts a step apart, each open or taken (docs/decisions/0210-booking-by-start-time.md).",
          }),
          windows: z.array(
            z
              .object({
                window: z.enum(BOOKING_WINDOWS),
                start: z
                  .string()
                  .openapi({ description: "When the window starts that day, in India's time, as 12:00." }),
                end: z.string().openapi({ description: "When it ends that day: ops set the day's times from a date." }),
                open: z.boolean().openapi({
                  description:
                    "Whether a technician is free to take it: never the one who took the client's visit just " +
                    "before or just after it. False when full.",
                }),
                change_charged: z.boolean().openapi({
                  description:
                    "Booked now, moving or cancelling it would already cost the client: it starts inside the notice, " +
                    "and its kind is charged there.",
                }),
              })
              .strict(),
          ),
        })
        .strict(),
    ),
  })
  .strict()
  .openapi("Availability");
/** A day's grid of starts as the API gives it, each open or taken. */
function startsOfDay(asked: {
  readonly day: {
    readonly date: string;
    readonly starts: readonly { readonly time: string; readonly recommended: boolean }[];
  };
  readonly minutes: number;
  readonly shut: boolean;
  readonly inputs: OpsInputs;
  readonly terms: Parameters<typeof changeChargedOnBooking>[2];
  readonly now: Date;
}) {
  const { day, inputs } = asked;
  const grid = startGrid(
    {
      hours: inputs.workingHours,
      step: inputs.bookingRules.step,
      minutes: asked.minutes + inputs.bookingRules.wrap_up,
    },
    day.starts.map((start) => start.time),
  );
  const recommended = new Set(day.starts.filter((start) => start.recommended).map((start) => start.time));
  return grid.map(({ time, open }) => {
    const startsAt = indiaInstant(day.date, time);
    return {
      time,
      starts_at: startsAt.toISOString(),
      arrives_by: new Date(startsAt.getTime() + inputs.bookingRules.arrival * MINUTE_MS).toISOString(),
      open: !asked.shut && open,
      change_charged: changeChargedOnBooking(startsAt, asked.now, asked.terms),
      recommended: !asked.shut && open && recommended.has(time),
    };
  });
}

/** The days open to the visit sold, and the strip's first day: later than asked where a replacement's opens later. */
async function openDays(
  c: Parameters<typeof stockedRange>[0],
  personId: string,
  sold: Parameters<typeof stockedRange>[2],
  asked: {
    readonly range: { readonly opens: string; readonly last: string };
    readonly from: string | undefined;
    readonly start: string;
  },
) {
  const open = await stockedRange(c, personId, sold, asked.range);
  return { open, first: open === asked.range ? asked.start : stripStart(asked.from, open, BOOKING_DAYS) };
}

/**
 * One day of the strip: its windows with their hours and its starts, shut before the days open or past the last. A one
 * visit starts in the morning or the afternoon, as the site's form and the console book it (src/policy/one-visit.ts):
 * its evening is left out, as a first fit's is.
 */
function stripDay(
  day: Awaited<ReturnType<typeof availability>>[number],
  at: {
    readonly times: SlotTimes;
    readonly oneVisit: boolean;
    readonly open: { readonly opens: string; readonly last: string };
    readonly minutes: number;
    readonly inputs: OpsInputs;
    readonly terms: Parameters<typeof changeChargedOnBooking>[2];
    readonly now: Date;
  },
) {
  const shut = day.date < at.open.opens || day.date > at.open.last;
  const hours = windowTimesOf(at.times);
  const startsIn = (window: BookingWindow) => !at.oneVisit || planStartsIn("one_visit", window);
  const windows = day.windows
    .filter((each) => startsIn(each.window))
    .map((each) => {
      const times = hours[each.window];
      const changeCharged = changeChargedOnBooking(indiaInstant(day.date, times.start), at.now, at.terms);
      return { ...each, ...times, open: !shut && each.open, change_charged: changeCharged };
    });
  const starts = startsOfDay({
    day,
    minutes: at.minutes,
    shut,
    inputs: at.inputs,
    terms: at.terms,
    now: at.now,
  }).filter((start) => startsIn(windowAt(start.time, at.times)));
  return { date: day.date, windows, starts };
}

/**
 * What a visit booked from the strip is sold under: a move in place keeps its visit's terms, as its hold will
 * (soldAs); a one visit is sold under its own; anything else under those in force.
 */
async function stripTerms(
  c: Parameters<typeof opsInputs>[0],
  sold: { readonly kept: SoldTerms | null; readonly oneVisit: boolean; readonly type: VisitType },
): Promise<SoldTerms> {
  if (sold.kept !== null) return sold.kept;
  return sold.oneVisit ? ONE_VISIT_TERMS : termsInForce(await opsInputs(c), sold.type);
}

/** A service as the API names it. */
const serviceBody = (service: { readonly tier: string; readonly name: string; readonly minutes: number }) => ({
  tier: service.tier,
  name: service.name,
  minutes: service.minutes,
});

/**
 * The add-ons on offer with a new visit, at their prices on the first day asked. A move keeps the add-ons its visit has:
 * they are chosen with a new visit.
 */
const addOnsOffered = async (
  db: D1Database,
  visit: { readonly move: unknown; readonly tier: string; readonly type: VisitType; readonly start: string },
  city: string | null,
) => (visit.move === null ? addOnsFor(db, { kind: visit.type, tier: visit.tier }, { on: visit.start, city }) : []);

/**
 * What a visit costs on a day: a one visit, or a free or late-fee move, the same whichever day it goes to; a new visit
 * that day's price, in the client's city.
 */
function priceOnDay(
  db: D1Database,
  sold: { readonly oneVisit: boolean; readonly kept: boolean; readonly price: Price },
) {
  return async (
    visit: { readonly type: VisitType; readonly tier: string; readonly city: string | null; readonly personId: string },
    date: string,
  ): Promise<Price> => {
    if (sold.oneVisit || sold.kept) return sold.price;
    return (await visitPriceOf(db, { ...visit, on: date })) ?? sold.price;
  };
}

const availabilityRoute = selfServeRoute({
  method: "get",
  path: "/api/availability",
  summary: "The windows open for a service over 14 days",
  request: {
    query: z.object({
      type: z.enum(VISIT_TYPES),
      tier: Tier,
      from: z.iso
        .date()
        .optional()
        .openapi({
          description:
            "The first day; the first bookable day if left out, or if earlier. The 14 days end within how far ahead a " +
            "visit may be booked, and a day outside it, or before a first fit may be booked, has no window open.",
        }),
      moving: z.uuid().optional().openapi({ description: "One of the client's visits, to move: its own type." }),
      one_visit: z
        .enum(["true", "false"])
        .optional()
        .openapi({
          description:
            "A consultation and fit in one visit, asked as a first fit by a client who may book a consultation: " +
            "held for both, with nothing paid until they are fitted (docs/decisions/0105-a-consultation-and-fit-in-one-visit.md).",
        }),
      add_ons: AddOnsQuery,
    }),
  },
  responses: {
    200: { description: "Each day's three windows", content: { "application/json": { schema: AvailabilitySchema } } },
    401: errorResponse("session_required"),
    409: errorResponse("ops_assisted: self-serve booking is off; or not_changeable: the visit can no longer be moved"),
    422: errorResponse(
      "not_bookable: the client may not book this kind of visit, or the service is not offered; no_product: a first " +
        "fit, on a day the console offers no hair system; made_to_order: a fit whose hair system no stock code is " +
        "made to the client's size, which ops order and book; not_served: the client's address is in a pincode we " +
        "do not come to",
    ),
  },
});

export function registerClientAvailability(app: App): void {
  app.openapi(availabilityRoute, async (c) => {
    const personId = clientOf(c).subjectId;
    const { type, tier, from, moving: movingId, one_visit: asked, add_ons: addOnsAsked } = c.req.valid("query");
    const oneVisit = asked === "true";
    if (!servesItself(c, type, oneVisit)) return refuse(c, "ops_assisted");
    if (oneVisit && movingId !== undefined) return refuse(c, "not_bookable");
    const now = c.var.deps.now();
    const db = c.env.DB;
    // Where the client lives is read beside the days they may book, rather than after what they may book.
    const [range, outside, city] = await Promise.all([
      rangeFor(c, personId, oneVisit ? "consultation" : type),
      addressOutsideArea(db, personId),
      cityOfPerson(db, personId),
    ]);
    const start = stripStart(from, range, BOOKING_DAYS);
    const move =
      movingId === undefined ? null : await moveTermsFor({ c, personId, visitId: movingId, type, on: start });
    if (movingId !== undefined && move === null) return refuse(c, "not_changeable");
    const offered = move === null ? await bookable(c, personId, { type, tier, oneVisit }, start) : null;
    if (typeof offered === "string") return notOffered(c, offered, outside ? "not_served" : null);
    const service = move === null ? offered : await movedService(c, move.terms.visit);
    const price = move === null ? (offered?.price ?? null) : move.terms.move.price;
    if (service === null || price === null) return refuse(c, "not_bookable");
    if (outside) return refuse(c, "not_served");
    // A replacement opens no sooner than its hair system can be fitted, of the package it is sold as; the strip starts
    // there where that is later than the day asked for.
    // Read beside the rest, but first where the starts must have room for them.
    const addOnsRead = addOnsOffered(db, { move, tier: service.tier, type, start }, city);
    const { open, first } = await openDays(c, personId, { type, tier: service.tier }, { range, from, start });
    // Waited on here only where the starts must have room for some.
    const asking = new Set(addOnsAsked ?? []);
    const grownBy = asking.size === 0 ? [] : (await addOnsRead).filter((addOn) => asking.has(addOn.code));
    const minutes = grownBy.reduce((sum, addOn) => sum + addOn.minutes, service.minutes);
    // A move in place keeps the visit's technician; a charged move books a new visit with anyone.
    const moving = move === null || move.terms.move.cost === "charged" ? null : move.moving;
    const kept = move !== null && moving !== null ? move.terms.sold : null;
    const terms = await stripTerms(c, { kept, oneVisit, type });
    const until = offered?.retired_date ?? null;
    // A charged move books a new visit in place of the old, which stands beside it no longer.
    const placing = {
      personId,
      moving,
      replacing: move?.moving.visitId ?? null,
      ownUnpaid: true,
      // A new visit's window the client is paying for stays open to them, its hold given back; a one visit pays at none.
      atCheckout: move === null && !oneVisit ? { type, tier: service.tier } : null,
    };
    // Each day's price is read beside the days themselves, not after them.
    const priceOn = priceOnDay(db, { oneVisit, kept: move !== null && move.terms.move.cost !== "charged", price });
    const dates = Array.from({ length: BOOKING_DAYS }, (_, index) => addDays(first, index));
    const [days, schedule, addOns, prices] = await Promise.all([
      availability({
        db,
        placing,
        visit: { minutes, until, fitting: oneVisit ? ONE_VISIT_FIT : fittingOf(type, service.tier) },
        from: first,
        days: BOOKING_DAYS,
        now,
      }),
      loadSlotSchedule(db),
      addOnsRead,
      Promise.all(
        dates.map(async (date) => [date, await priceOn({ type, tier: service.tier, city, personId }, date)] as const),
      ),
    ]);
    const pricedOn = new Map(prices);
    // A day before the bookable days open, or past the last, is offered to nobody. Each window says its hours that day,
    // and whether a visit booked in it now would already cost the client to change.
    const inputs = await opsInputs(c);
    const strip = days.map((day) =>
      stripDay(day, { times: schedule.on(day.date), oneVisit, open, minutes, inputs, terms, now }),
    );
    return c.json(
      {
        type,
        service: serviceBody(service),
        price,
        add_ons: addOns,
        change_notice_hours: terms.noticeHours,
        opens: open.opens,
        last: range.last,
        days: strip.map((day) => ({ ...day, price: pricedOn.get(day.date) ?? price })),
      },
      200,
    );
  });
}
