// What the weeks ahead will use, behind Access (docs/decisions/0160-demand-and-opening-counts.md).
//
// It keeps to the caller's cities: a city reached, and visits of no city found only with a role given nationally.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import { VISIT_TYPES } from "../../config/visit-types.ts";
import { kitShortfalls } from "../../domain/purchasing/kit-shortfalls.ts";
import { stockDemand } from "../../domain/purchasing/stock-demand.ts";
import { toSendAndOrder, type ToSend } from "../../domain/purchasing/stock-to-send.ts";
import { isPlaceWithin, placesWithin } from "../../domain/inventory/stock-places.ts";
import type { App } from "../../http/context.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { json } from "../../http/openapi.ts";
import { reachOf } from "../../http/staff-access.ts";
import { indiaDate } from "../../lib/india-time.ts";

const DemandSchema = z
  .object({
    days: z.number().int().openapi({ description: "How far ahead the visits booked are read." }),
    demand: z.array(
      z
        .object({
          consumable_code: z.string(),
          city: z.union([z.string(), z.null()]),
          expected: z.number().int().openapi({ description: "What the visits booked are expected to use." }),
          held: z.number().int().openapi({ description: "What the city's places hold now, a kit in its city." }),
        })
        .strict(),
    ),
    at_risk: z
      .array(
        z
          .object({
            appointment_id: z.string(),
            window_start: z.iso.datetime(),
            city: z.union([z.string(), z.null()]),
            consumable_code: z.union([z.string(), z.null()]).openapi({
              description: "The hair system it needs; null where the client has no profile to match one by.",
            }),
          })
          .strict(),
      )
      .openapi({ description: "Fits booked whose hair system no place in their city holds enough of, soonest first." }),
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
        description:
          "Each kit short of a stock code for its technician's visits already allotted (not drafts); the visits not " +
          "yet allotted are in the city's demand alone.",
      }),
  })
  .strict()
  .openapi("StockDemand");

const demandRoute = opsRoute({
  method: "get",
  path: "/api/stock/demand",
  summary: "What the next four weeks' visits will use, by city, beside what each city holds",
  responses: {
    200: { description: "The demand ahead", ...json(DemandSchema) },
  },
});

export function registerOpsStockDemand(app: App): void {
  app.openapi(demandRoute, async (c) => {
    const reached = await reachOf(c, { level: "view", area: "supply_chain" });
    const within = (city: string | null) =>
      reached.kind === "everywhere" || (city !== null && reached.cities.has(city));
    const days = (await opsInputs(c)).stockWatch.demand_days;
    const today = indiaDate(c.var.deps.now());
    const [{ demand, atRisk }, kits] = await Promise.all([
      stockDemand(c.env.DB, today, days),
      kitShortfalls(c.env.DB, today, days),
    ]);
    return c.json(
      {
        days,
        demand: demand
          .filter((row) => within(row.city))
          .map((row) => ({ consumable_code: row.code, city: row.city, expected: row.expected, held: row.held })),
        at_risk: atRisk
          .filter((fit) => within(fit.city))
          .map((fit) => ({
            appointment_id: fit.appointmentId,
            window_start: fit.date,
            city: fit.city,
            consumable_code: fit.code,
          })),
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
    supplier: PlaceNamed.openapi({ description: "Whom an order goes to; null where none lists the item." }),
    to: PlaceNamed.openapi({ description: "Null where the city has no stockroom, hub or technician set." }),
    amount: z.number().int().openapi({ description: "In units, always whole SKUs where suggested." }),
    there: z
      .union([z.number().int(), z.null()])
      .openapi({ description: "What the place it leaves holds when its turn comes." }),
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
    sent: z.union([z.object({ transfer_id: z.string(), at: z.iso.datetime(), by: z.string() }).strict(), z.null()]),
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

/** The list's transfers and orders as they are served, each with the need of it that is within reach. */
function servedFrom(list: ToSend, within: (city: string | null) => boolean) {
  const placeNames = new Map(list.places.map((place) => [place.id, place.name]));
  const named = (id: string | null, names: ReadonlyMap<string, string>) =>
    id === null ? null : { id, name: names.get(id) ?? id };
  return (move: ToSend["moves"][number]): z.infer<typeof MoveSchema> => {
    const need = move.needs.find((each) => within(each.city));
    const sent = move.comingId === null ? undefined : list.sent.get(move.comingId);
    const order = move.comingId === null ? undefined : list.orders.get(move.comingId);
    return {
      id: move.id,
      consumable_code: move.code,
      kind: move.kind,
      from: named(move.from, placeNames),
      supplier: named(move.supplierId, list.suppliers),
      to: named(move.to, placeNames),
      amount: move.amount,
      there: move.there,
      needed_on: need?.day ?? null,
      need: need === undefined ? null : { of: need.of, city: need.city, has: need.has, uses: need.uses },
      lead_days: move.leadDays,
      sent: sent === undefined ? null : { transfer_id: move.id, at: sent.at, by: sent.by },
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
    const served = servedFrom(list, within);
    // One order may be for several cities: each city's staff read their own need of it. What is on its way is read by
    // either end's staff too, as every transfer on Stock is.
    const moves = list.moves.filter(
      (move) =>
        move.needs.some((need) => within(need.city)) ||
        (move.comingId !== null && [move.from, move.to].some((id) => id !== null && isPlaceWithin(places, id))),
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
