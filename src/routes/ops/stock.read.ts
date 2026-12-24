// The kits short for the visits allotted to them, and what to send or order for every visit booked, behind Access
// (docs/decisions/0451-what-to-send-or-order.md).
//
// It keeps to the caller's cities: a city reached, and visits of no city found only with a role given nationally.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import { VISIT_TYPES } from "../../config/visit-types.ts";
import { kitShortfalls } from "../../domain/purchasing/kit-shortfalls.ts";
import { askedWithin, toSendAndOrder, type ToSend } from "../../domain/purchasing/stock-to-send.ts";
import { isPlaceWithin, placesWithin } from "../../domain/inventory/stock-places.ts";
import type { App } from "../../http/context.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { json } from "../../http/openapi.ts";
import { reachOf } from "../../http/staff-access.ts";
import { indiaDate } from "../../lib/india-time.ts";

const DemandSchema = z
  .object({
    days: z.number().int().openapi({ description: "How far ahead the visits booked are read." }),
    kits_short: z
      .array(
        z
          .object({
            technician_id: z.string(),
            technician: z.string().openapi({ description: "The technician's name." }),
            city: z.union([z.string(), z.null()]),
            consumable_code: z.string(),
            expected: z
              .number()
              .int()
              .openapi({ description: "What their visits allotted ahead are expected to use." }),
            held: z.number().int().openapi({ description: "What their kit holds now." }),
          })
          .strict(),
      )
      .openapi({
        description: "Each kit short of a stock code for its technician's visits already allotted (not drafts).",
      }),
  })
  .strict()
  .openapi("StockDemand");

const demandRoute = opsRoute({
  method: "get",
  path: "/api/stock/demand",
  summary: "The kits short for the visits already allotted in the weeks ahead",
  responses: {
    200: { description: "The kits short", ...json(DemandSchema) },
  },
});

export function registerOpsStockDemand(app: App): void {
  app.openapi(demandRoute, async (c) => {
    const reached = await reachOf(c, { level: "view", area: "supply_chain" });
    const within = (city: string | null) =>
      reached.kind === "everywhere" || (city !== null && reached.cities.has(city));
    const days = (await opsInputs(c)).stockWatch.demand_days;
    const today = indiaDate(c.var.deps.now());
    const kits = await kitShortfalls(c.env.DB, today, days);
    return c.json(
      {
        days,
        kits_short: kits
          .filter((kit) => within(kit.city))
          .map((kit) => ({
            technician_id: kit.technicianId,
            technician: kit.name,
            city: kit.city,
            consumable_code: kit.code,
            expected: kit.expected,
            held: kit.held,
          })),
      },
      200,
    );
  });
}

const PlaceNamed = z.union([z.object({ id: z.string(), name: z.string() }).strict(), z.null()]);

const MoveSchema = z
  .object({
    id: z.string(),
    consumable_code: z.string(),
    kind: z.enum(["transfer", "order"]),
    from: PlaceNamed.openapi({ description: "Where a transfer leaves; null for an order." }),
    supplier: PlaceNamed.openapi({
      description: "Whom an order goes to; null where none lists the item, or kept back.",
    }),
    to: PlaceNamed.openapi({ description: "Null where the city has no stockroom, hub or technician set." }),
    amount: z.union([z.number().int(), z.null()]).openapi({
      description:
        "In units, always whole SKUs where suggested; null for an order delivered out of the caller's reach, or a " +
        "transfer on its way between two places out of it.",
    }),
    there: z
      .union([z.number().int(), z.null()])
      .openapi({ description: "What the place it leaves holds when its turn comes; null where out of reach." }),
    needed_on: z
      .union([z.iso.date(), z.null()])
      .openapi({ description: "The first day a city in reach runs short without this; null where none does." }),
    need: z.union([
      z
        .object({
          of: z.enum(["place", "city"]),
          city: z.union([z.string(), z.null()]),
          has: z.number().int(),
          uses: z.number().int(),
        })
        .strict(),
      z.null(),
    ]),
    lead_days: z.union([z.number().int(), z.null()]),
    good_on: z.union([z.iso.date(), z.null()]).openapi({
      description:
        "A transfer still to be sent is of nothing that expires before this, the last day it is needed on; null for " +
        "any other move.",
    }),
    sent: z.union([
      z.object({ transfer_id: z.string(), at: z.iso.datetime(), by: z.union([z.string(), z.null()]) }).strict(),
      z.null(),
    ]),
    kept_back: z.union([z.enum(["to_order", "on_order"]), z.null()]).openapi({
      description:
        "An order delivered out of the caller's reach, still to be placed or placed already: whose it is, its number, " +
        "days and amount are not told.",
    }),
    order: z.union([
      z
        .object({
          id: z.string(),
          number: z.number().int(),
          state: z.enum(["drafted", "approved", "sent", "part_received"]),
          expected_on: z.union([z.iso.date(), z.null()]),
          drafted_by: z.string(),
          drafted_at: z.iso.datetime(),
        })
        .strict(),
      z.null(),
    ]),
  })
  .strict()
  .openapi("StockMove");

const ToSendSchema = z
  .object({
    read_at: z.iso
      .datetime()
      .openapi({ description: "When it was read, for a transfer sent or an order drafted from it (listed_at)." }),
    days: z.number().int().openapi({ description: "How far ahead the visits booked are read." }),
    moves: z
      .array(MoveSchema)
      .openapi({ description: "Each transfer and order the visits booked ask for, or on its way already, by item." }),
    refills: z
      .array(z.object({ place_id: z.string(), consumable_code: z.string(), moves: z.array(MoveSchema) }).strict())
      .openapi({
        description:
          "For each place low or out of an item, with none on its way: what the visits booked ask for it, else what " +
          "lifts it above its level.",
      }),
    unmatched: z
      .array(
        z
          .object({
            appointment_id: z.string(),
            person_id: z.string(),
            type: z.enum(VISIT_TYPES),
            window_start: z.iso.datetime(),
            city: z.union([z.string(), z.null()]),
            why: z.enum(["no_profile", "no_code"]).openapi({
              description: "The client has no hair profile, or one that no stock code is made to.",
            }),
          })
          .strict(),
      )
      .openapi({ description: "Fits booked that no stock code is known for." }),
    enough: z.number().int().openapi({ description: "How many items the visits use have enough everywhere." }),
  })
  .strict()
  .openapi("StockToSend");

const toSendRoute = opsRoute({
  method: "get",
  path: "/api/stock/to-send",
  summary: "What to send or order for the visits booked, and what is on its way",
  responses: {
    200: { description: "The transfers and orders", ...json(ToSendSchema) },
  },
});

/**
 * The list's transfers and orders as they are served, each with the need of it that is within reach. No order, supplier
 * or stock figure of a place out of it is told (docs/decisions/0451-what-to-send-or-order.md, point 15).
 */
function servedFrom(
  list: ToSend,
  within: (city: string | null) => boolean,
  isReached: (place: string | null) => boolean,
) {
  const placeNames = new Map(list.places.map((place) => [place.id, place.name]));
  const named = (id: string | null, names: ReadonlyMap<string, string>) =>
    id === null ? null : { id, name: names.get(id) ?? id };
  let untold = 0;
  return (move: ToSend["moves"][number]): z.infer<typeof MoveSchema> => {
    const need = move.needs.find((each) => within(each.city));
    const sent = move.comingId === null ? undefined : list.sent.get(move.comingId);
    const placed = move.comingId === null ? undefined : list.orders.get(move.comingId);
    const reached = isReached(move.to) || (move.kind === "transfer" && isReached(move.from));
    const order = reached ? placed : undefined;
    const isKeptBack = move.kind === "order" && !reached;
    const state = placed === undefined ? "to_order" : "on_order";
    return {
      // The ID of one on its way is its order's.
      id: isKeptBack && placed !== undefined ? `${move.code}/on order/${String((untold += 1))}` : move.id,
      consumable_code: move.code,
      kind: move.kind,
      from: named(move.from, placeNames),
      supplier: isKeptBack ? null : named(move.supplierId, list.suppliers),
      to: named(move.to, placeNames),
      // With nowhere set to go it is still for the need told, so its amount is.
      amount: isKeptBack || (move.to !== null && !reached) ? null : move.amount,
      there: isReached(move.from) ? move.there : null,
      needed_on: need?.day ?? null,
      need: need === undefined ? null : { of: need.of, city: need.city, has: need.has, uses: need.uses },
      lead_days: isKeptBack ? null : move.leadDays,
      good_on: move.kind === "transfer" && move.comingId === null ? (move.goodOn ?? list.last) : null,
      sent: sent === undefined ? null : { transfer_id: move.id, at: sent.at, by: reached ? sent.by : null },
      // An item no supplier lists is said to be so to anyone who needs it.
      kept_back: isKeptBack && move.supplierId !== null ? state : null,
      order:
        order === undefined
          ? null
          : {
              id: order.id,
              number: order.number,
              state: order.state,
              expected_on: order.expectedOn,
              drafted_by: order.draftedBy,
              drafted_at: order.draftedAt,
            },
    };
  };
}

export function registerOpsStockToSend(app: App): void {
  app.openapi(toSendRoute, async (c) => {
    const reached = await reachOf(c, { level: "view", area: "supply_chain" });
    const within = (city: string | null) =>
      reached.kind === "everywhere" || (city !== null && reached.cities.has(city));
    const days = (await opsInputs(c)).stockWatch.demand_days;
    // Taken before the read, so nothing sent during it is missed.
    const readAt = c.var.deps.now();
    const list = await toSendAndOrder(c.env.DB, indiaDate(readAt), days);
    const places = await placesWithin(c.env.DB, reached);
    const isReached = (place: string | null) => places === null || (place !== null && isPlaceWithin(places, place));
    const served = servedFrom(list, within, isReached);
    // One order may be for several cities: each city's staff read their own need of it. What is on its way is read by
    // either end's staff too, as every transfer on Stock is.
    const asked = new Set(askedWithin(list.moves, within));
    const moves = list.moves.filter(
      (move) => asked.has(move) || (move.comingId !== null && [move.from, move.to].some(isReached)),
    );
    const listed = new Set(moves.map((move) => move.code));
    const used = new Set(list.used.filter((use) => within(use.city)).map((use) => use.code));
    return c.json(
      {
        read_at: readAt.toISOString(),
        days,
        moves: moves.map(served),
        refills: list.refills
          .filter(({ place }) => isPlaceWithin(places, place))
          .map(({ place, code, moves: asks }) => ({
            place_id: place,
            consumable_code: code,
            moves: asks.map(served),
          })),
        unmatched: list.unmatched
          .filter((fit) => within(fit.city))
          .map((fit) => ({
            appointment_id: fit.appointmentId,
            person_id: fit.personId,
            type: fit.type,
            window_start: fit.startsAt,
            city: fit.city,
            why: fit.why,
          })),
        enough: [...used].filter((code) => !listed.has(code)).length,
      },
      200,
    );
  });
}
