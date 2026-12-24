// Stock of consumables at each place it is kept, behind Access
// (docs/decisions/0087-consumables-and-stock.md, 0155-the-stock-place-tree.md; src/policy/stock.ts):
// the places themselves (src/routes/ops/stock.places.ts), transfers received or sent back
// (src/routes/ops/stock.transit.ts), what the weeks ahead will use (src/routes/ops/stock.read.ts), and the units and
// labels of pieces (src/routes/ops/stock.units.ts).
//
// Each movement is a row of the ledger, with the Access identity behind it,
// written with its audit entry in one batch (ADR 0031); what a place holds is
// the sum of its rows. A job's use comes out of the technician's kit as their
// step lands (src/routes/tech/jobs.ts). A place that falls to its reorder level
// raises one alert, and the table marks it low. Every write answers the whole
// of GET's answer, so the screen follows it without reading again.
//
// Each keeps to the caller's cities: the kits of the technicians there and the
// stockrooms in them, a hub with every city of its zone, and the warehouse,
// which is in no city, only with a role given nationally.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { CONSUMABLE_BOUNDS } from "../../config/consumables.ts";
import { count, receiveStock, tellOfLowStock, writeOff, type Moved } from "../../domain/inventory/stock.ts";
import { hairSystemSpecs } from "../../domain/inventory/hair-systems.ts";
import { sendStock } from "../../domain/inventory/stock-transit.ts";
import type { Movements } from "../../domain/inventory/stock-movements.ts";
import { stockView } from "../../domain/inventory/stock-view.ts";
import { poLetterhead } from "../../domain/purchasing/letterhead.ts";
import { piecesInUse } from "../../domain/purchasing/pieces-in-use.ts";
import {
  isPlaceWithin,
  placeAreas,
  placesWithin,
  WAREHOUSE,
  type Place,
  type StockPlace,
} from "../../domain/inventory/stock-places.ts";
import { written } from "../../http/audit.ts";
import { writtenUnread } from "../../http/idempotency.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { reachOf, routeReach } from "../../http/staff-access.ts";
import { addDays, indiaDate } from "../../lib/india-time.ts";
import { Code, Note, PlaceId } from "../schemas/stock.ts";
import { Labels, LotCode, NOT_READ, Quantity, STOCK } from "./stock.schemas.ts";

const REFUSED = errorResponse(
  "invalid_request: fields names consumable_code for one nobody added, place_id for no place or one not in the caller's cities, lot_id for a lot the place holds none of, quantity for more pieces of a hair system than one delivery labels, quantity.held for more than the place holds, quantity.lot for more than it holds of the lot named, or units for a label the place does not hold, one of another lot, or a count other than the quantity",
);

/** A place outside the caller's cities, as anything elsewhere is. */
const ELSEWHERE = errorResponse("not_found: a place outside the caller's cities");

const stockRoute = opsRoute({
  method: "get",
  path: "/api/stock",
  summary: "Every place, what each holds of each consumable, what is low, and the latest movements",
  responses: { 200: STOCK },
});

const deliveryRoute = opsRoute({
  method: "post",
  path: "/api/stock/deliveries",
  summary: "Stock received into the national warehouse",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({
            consumable_code: Code,
            quantity: Quantity,
            note: Note.nullable().optional(),
            lot_code: LotCode.nullable().optional(),
            expires_on: z.iso.date().nullable().optional().openapi({
              description: "India's date it expires on; by default the day received plus the stock code's shelf life.",
            }),
          })
          .strict()
          .openapi("StockDelivery"),
      ),
    },
  },
  responses: { 200: STOCK, 204: NOT_READ, 400: REFUSED },
});

const transferRoute = opsRoute({
  method: "post",
  path: "/api/stock/transfers",
  summary: "Stock moved from one place to another: out of one, into the other",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({
            consumable_code: Code,
            quantity: Quantity,
            from: PlaceId,
            to: PlaceId,
            lot_id: z.string().min(1).max(64).nullable().optional().openapi({
              description: "The lot it is of, taken alone; by default the lots that expire soonest go first.",
            }),
            units: Labels.optional(),
            listed_at: z.iso
              .datetime()
              .optional()
              .openapi({
                description:
                  "When the list of what to send was read (its read_at): refused where the place has been sent the item " +
                  "since, by anyone, and to a kit without wait_for_scan.",
              }),
            sent_with: z.number().int().min(0).max(1000).optional().openapi({
              description:
                "With listed_at: how many of those sent since were sent by this same press, which refuse nothing.",
            }),
            good_on: z.iso
              .date()
              .optional()
              .openapi({
                description:
                  "With listed_at: the move's good_on. Nothing that expires before it is taken; by default, before the last " +
                  "day the list looks ahead to.",
              }),
            wait_for_scan: z.boolean().optional().openapi({
              description: "To a kit: it arrives only once the technician scans it in; by default it arrives at once.",
            }),
          })
          .strict()
          .openapi("StockTransfer"),
      ),
    },
  },
  responses: {
    404: ELSEWHERE,
    409: errorResponse("already_sent: the place has been sent the item since listed_at"),
    200: STOCK,
    204: NOT_READ,
    400: errorResponse(
      "invalid_request: fields names consumable_code, from, or to for the place it came from, or a place not in the caller's cities, wait_for_scan for one sent to a kit from the list without it, lot_id for a lot the place holds none of, quantity.held for more than the place holds, quantity.lot for more than it holds of the lot named, or units for a label the place does not hold, one of another lot, or a count other than the quantity",
    ),
  },
});

const countRoute = opsRoute({
  method: "post",
  path: "/api/stock/counts",
  summary: "What ops counted at a place. The ledger takes the difference from what it held",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({
            consumable_code: Code,
            place_id: PlaceId,
            counted: z.number().int().min(0).max(CONSUMABLE_BOUNDS.maxQuantity),
            note: Note.nullable().optional(),
            lot_code: LotCode.nullable().optional().openapi({
              description: "The lot any more found than was held is of, as at an opening count.",
            }),
            expires_on: z.iso.date().nullable().optional(),
          })
          .strict()
          .openapi("StockCount"),
      ),
    },
  },
  responses: {
    404: ELSEWHERE,
    200: STOCK,
    204: NOT_READ,
    400: REFUSED,
  },
});

const writeOffRoute = opsRoute({
  method: "post",
  path: "/api/stock/write-offs",
  summary: "A loss somebody saw at a place, with what happened",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({
            consumable_code: Code,
            place_id: PlaceId,
            quantity: Quantity,
            note: Note,
            lot_id: z.string().min(1).max(64).nullable().optional().openapi({
              description: "The lot lost, as one that expired; by default the lots that expire soonest.",
            }),
            units: Labels.optional(),
          })
          .strict()
          .openapi("StockWriteOff"),
      ),
    },
  },
  responses: {
    404: ELSEWHERE,
    200: STOCK,
    204: NOT_READ,
    400: REFUSED,
  },
});

/** The places the caller's supply-chain reach takes in at a level; null for every place. */
export const supplyPlaces = (c: Context<AppEnv>, level: "view" | "act") =>
  reachOf(c, { level, area: "supply_chain" }).then((reach) => placesWithin(c.env.DB, reach));

const placeJson = (place: StockPlace) => ({
  id: place.id,
  kind: place.kind,
  name: place.name,
  parent_id: place.parentId,
  zone: place.zone,
  city: place.city,
  active: place.active,
  delivery_address: place.deliveryAddress,
});

/** A place only named, by a movement or a transfer: no address goes with it, as nothing is delivered there from here. */
export const namedPlaceJson = (place: StockPlace) => ({ ...placeJson(place), delivery_address: null });

export const movementJson = (movement: Movements["movements"][number]) => ({
  at: movement.at,
  consumable_code: movement.code,
  place_id: movement.place,
  quantity: movement.quantity,
  reason: movement.reason,
  by: movement.by,
  note: movement.note,
});

/** GET's answer, which every write here and on the places answers too. */
export async function stockAnswer(c: Context<AppEnv>) {
  const now = c.var.deps.now();
  // One may see a place without the right to record there: a movement keeps to the places their Act reaches.
  const [within, acts] = await Promise.all([supplyPlaces(c, "view"), supplyPlaces(c, "act")]);
  const [view, areas, hairSystems, letterhead] = await Promise.all([
    stockView(c.env.DB, now, within),
    placeAreas(c.env.DB),
    hairSystemSpecs(c.env.DB),
    poLetterhead(c.env.DB),
  ]);
  // The warehouse is delivered to at the letterhead's address, which is changed on the letterhead.
  const addressed = (place: StockPlace) =>
    place.kind === "warehouse"
      ? { ...placeJson(place), delivery_address: letterhead?.deliverTo ?? null }
      : placeJson(place);
  const today = indiaDate(now);
  return {
    consumables: view.consumables.map((consumable) => ({
      code: consumable.code,
      name: consumable.name,
      unit: consumable.unit,
      sku: consumable.sku,
      sku_size: consumable.skuSize,
      retired: consumable.retiredDate !== null && consumable.retiredDate <= today,
      tool: consumable.tool,
      hair_system: hairSystems.has(consumable.code),
      reorder_kit: consumable.reorderKit,
      reorder_central: consumable.reorderCentral,
      reorder_store: consumable.reorderStore,
    })),
    places: view.places.map(addressed),
    other_places: view.otherPlaces.map(namedPlaceJson),
    holdings: view.holdings.map((holding) => ({
      consumable_code: holding.code,
      place_id: holding.place,
      quantity: holding.quantity,
      low: holding.low,
      counted_at: holding.countedAt,
      reserved: holding.reserved,
      free: holding.free,
      lots: holding.lots.map((lot) => ({
        id: lot.id,
        lot_code: lot.lotCode,
        expires_on: lot.expiresOn,
        quantity: lot.quantity,
        free: lot.free,
      })),
    })),
    movements: view.movements.map(movementJson),
    today,
    expiry_warning_days: (await opsInputs(c)).stockWatch.expiry_warning_days,
    max_quantity: CONSUMABLE_BOUNDS.maxQuantity,
    in_transit: view.transfers.map((transfer) => ({
      id: transfer.id,
      consumable_code: transfer.code,
      quantity: transfer.quantity,
      from: transfer.from,
      to: transfer.to,
      sent_at: transfer.sentAt,
      sent_by: transfer.sentBy,
    })),
    recordable_places: acts === null ? null : [...acts],
    ...areas,
  };
}

/** The fields that name a place outside the caller's cities; the warehouse is in none of them. */
async function placesOutOfReach(c: Context<AppEnv>, places: Readonly<Record<string, Place>>): Promise<string[]> {
  const within = await placesWithin(c.env.DB, await routeReach(c));
  return Object.entries(places)
    .filter(([, place]) => !isPlaceWithin(within, place))
    .map(([field]) => field);
}

/** A place outside the caller's cities is not found, as anything elsewhere is. */
const outOfReach = (c: Context<AppEnv>, _fields: string[]) => refuse(c, "not_found");

/** The last day the list of what to send looks ahead to. */
const lastDayListed = async (c: Context<AppEnv>) =>
  addDays(indiaDate(c.var.deps.now()), (await opsInputs(c)).stockWatch.demand_days - 1);

/** What the visits under way use of an item at the place a transfer from the list takes it from. */
const inUseThere = async (c: Context<AppEnv>, body: { from: string; consumable_code: string; listed_at?: string }) =>
  body.listed_at === undefined
    ? undefined
    : (await piecesInUse(c.env.DB, indiaDate(c.var.deps.now()), body.from)).get(body.consumable_code);

/** Pieces named by their labels number the quantity moved. */
const countsAsScanned = (body: { readonly quantity: number; readonly units?: readonly string[] }) =>
  body.units === undefined || body.units.length === body.quantity;

/** The movement's answer: refused, or the stock as it now stands, once each place it touched is checked for low. */
async function after(c: Context<AppEnv>, moved: Moved, touched: readonly Place[]) {
  if (!moved.ok) return refuse(c, "invalid_request", moved.fields);
  return stockMoved(c, { touched, lowered: moved.lowered });
}

/**
 * The answer once stock has moved. It has, whatever cannot be told or read after it: a failure answered here would have
 * the same movement recorded again.
 */
export async function stockMoved(
  c: Context<AppEnv>,
  places: { readonly touched: readonly Place[]; readonly lowered: readonly Place[] },
) {
  try {
    await tellOfLowStock(c.env.DB, c.var.deps, places);
  } catch (error) {
    c.var.log.error("low_stock_not_told", { error });
  }
  try {
    return c.json(await stockAnswer(c), 200);
  } catch (error) {
    c.var.log.error("stock_not_read_after_write", { error });
    return writtenUnread(c);
  }
}

export function registerOpsStock(app: App): void {
  app.openapi(stockRoute, async (c) => c.json(await stockAnswer(c), 200));

  app.openapi(deliveryRoute, async (c) => {
    const body = c.req.valid("json");
    const moved = await receiveStock(
      c.env.DB,
      {
        code: body.consumable_code,
        quantity: body.quantity,
        note: body.note ?? null,
        lot: { lotCode: body.lot_code ?? null, expiresOn: body.expires_on ?? null },
      },
      written(c),
    );
    return after(c, moved, [WAREHOUSE]);
  });

  app.openapi(transferRoute, async (c) => {
    const body = c.req.valid("json");
    const refused = await placesOutOfReach(c, { from: body.from, to: body.to });
    if (refused.length > 0) return outOfReach(c, refused);
    if (!countsAsScanned(body)) return refuse(c, "invalid_request", ["units"]);
    const moved = await sendStock(
      c.env.DB,
      {
        code: body.consumable_code,
        quantity: body.quantity,
        from: body.from,
        to: body.to,
        lotId: body.lot_id ?? null,
        units: body.units ?? null,
        waitForScan: body.wait_for_scan === true,
        listedAt: body.listed_at ?? null,
        sentWith: body.sent_with ?? 0,
        goodOn: body.good_on ?? (await lastDayListed(c)),
        inUse: await inUseThere(c, body),
      },
      written(c),
    );
    if (!moved.ok && moved.code === "already_sent") return refuse(c, moved.code);
    return after(c, moved, [body.from, body.to]);
  });

  app.openapi(countRoute, async (c) => {
    const body = c.req.valid("json");
    const refused = await placesOutOfReach(c, { place_id: body.place_id });
    if (refused.length > 0) return outOfReach(c, refused);
    const moved = await count(
      c.env.DB,
      {
        code: body.consumable_code,
        place: body.place_id,
        counted: body.counted,
        note: body.note ?? null,
        // A count names a lot only where ops give one: found stock of no known age is of no lot.
        ...((body.lot_code ?? null) === null && (body.expires_on ?? null) === null
          ? {}
          : { lot: { lotCode: body.lot_code ?? null, expiresOn: body.expires_on ?? null } }),
      },
      written(c),
    );
    return after(c, moved, [body.place_id]);
  });

  app.openapi(writeOffRoute, async (c) => {
    const body = c.req.valid("json");
    const refused = await placesOutOfReach(c, { place_id: body.place_id });
    if (refused.length > 0) return outOfReach(c, refused);
    if (!countsAsScanned(body)) return refuse(c, "invalid_request", ["units"]);
    const moved = await writeOff(
      c.env.DB,
      {
        code: body.consumable_code,
        place: body.place_id,
        quantity: body.quantity,
        note: body.note,
        lotId: body.lot_id ?? null,
        units: body.units ?? null,
      },
      written(c),
    );
    return after(c, moved, [body.place_id]);
  });
}
