// Movements, behind Access: those of a period, read for the console's Movements
// (docs/decisions/0392-rows-deleted-together-totals-and-periods.md), and those from a file
// (docs/decisions/0349-stock-movements-from-a-file.md): the console reads a CSV of deliveries, transfers, counts and
// write-offs and sends its rows here a few at a time, in the file's order.
//
// Each row is a movement as Record a movement makes it, through the same domain calls and with the same audit entry.
// The rows are checked together first: one naming a place outside the caller's cities, or a hair system, which moves
// by its labels, writes nothing. They are then written in order, since a count reads what the place holds by then;
// one refused or failing as it is written stops the rest, and the answer says how many landed and why the next did not.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { CONSUMABLE_BOUNDS } from "../../config/consumables.ts";
import { hairSystemSpecs } from "../../domain/inventory/hair-systems.ts";
import { count, receiveStock, tellOfLowStock, writeOff, type Moved } from "../../domain/inventory/stock.ts";
import { stockMovements } from "../../domain/inventory/stock-movements.ts";
import { allPlaces, isPlaceWithin, placesWithin, WAREHOUSE, type Place } from "../../domain/inventory/stock-places.ts";
import { sendStock } from "../../domain/inventory/stock-transit.ts";
import { written } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { routeReach } from "../../http/staff-access.ts";
import { DaysQuery } from "../schemas/days.ts";
import { Code, Note, PlaceId } from "../schemas/stock.ts";
import { LotCode, MovementsSchema, Quantity, StockSchema } from "./stock.schemas.ts";
import { movementJson, namedPlaceJson, stockAnswer, supplyPlaces } from "./stock.ts";

/** How many rows one request takes: each is a few reads and a batch, and a request has its own budget of queries. */
const MOVEMENTS_PER_REQUEST = 50;

const Lot = {
  lot_code: LotCode.nullable().optional(),
  expires_on: z.iso.date().nullable().optional(),
};

const MovementLine = z
  .discriminatedUnion("kind", [
    z
      .object({ kind: z.literal("delivery"), consumable_code: Code, quantity: Quantity, note: Note.optional(), ...Lot })
      .strict(),
    z
      .object({ kind: z.literal("transfer"), consumable_code: Code, quantity: Quantity, from: PlaceId, to: PlaceId })
      .strict(),
    z
      .object({
        kind: z.literal("count"),
        consumable_code: Code,
        place_id: PlaceId,
        counted: z.number().int().min(0).max(CONSUMABLE_BOUNDS.maxQuantity),
        note: Note.optional(),
        ...Lot,
      })
      .strict(),
    z
      .object({
        kind: z.literal("write_off"),
        consumable_code: Code,
        place_id: PlaceId,
        quantity: Quantity,
        note: Note,
      })
      .strict(),
  ])
  .openapi("StockMovementLine");
type Line = z.infer<typeof MovementLine>;

const Landed = {
  recorded: z.number().int().openapi({ description: "How many of the rows sent were written, from the first." }),
  refused: z
    .object({
      index: z.number().int().openapi({ description: "The row refused as it was written; none after it were." }),
      fields: z.array(z.string()),
    })
    .strict()
    .nullable(),
};
/** With the stock as it now stands, or without it where it could not be read after the rows were written. */
const RecordedSchema = z.union([
  StockSchema.extend(Landed).openapi("StockMovementsRecorded"),
  z.object(Landed).strict().openapi("StockMovementsRecordedUnread"),
]);

const periodRoute = opsRoute({
  method: "get",
  path: "/api/stock/movements",
  summary: "The movements between two days, newest first, within the caller's cities",
  request: { query: z.object(DaysQuery) },
  responses: {
    200: { description: "The movements of those days", ...json(MovementsSchema) },
    400: errorResponse("invalid_request: a day that is not one"),
  },
});

const fileRoute = opsRoute({
  method: "post",
  path: "/api/stock/movements",
  summary: "Movements from a file, written in order: a delivery, transfer, count or write-off each",
  request: {
    body: {
      required: true,
      ...json(z.object({ movements: z.array(MovementLine).min(1).max(MOVEMENTS_PER_REQUEST) }).strict()),
    },
  },
  responses: {
    201: {
      description:
        "How many rows landed, and the stock as it now stands, left out where it could not be read after them",
      ...json(RecordedSchema),
    },
    400: errorResponse(
      "invalid_request: fields names movements.N.consumable_code for a hair system, which moves by its labels, or " +
        "movements.N.to for a transfer to the place it leaves; nothing is written",
    ),
    404: errorResponse("not_found: a place outside the caller's cities, the warehouse for all but a national role"),
  },
});

/** The places a row moves stock at: a delivery's is the warehouse. */
const placesOf = (line: Line): Place[] => {
  if (line.kind === "delivery") return [WAREHOUSE];
  if (line.kind === "transfer") return [line.from, line.to];
  return [line.place_id];
};

/** Why the rows cannot be written at all: the fields refused, each under its row. Empty for none. */
async function refusedTogether(c: Context<AppEnv>, lines: readonly Line[]): Promise<string[]> {
  const hairSystems = await hairSystemSpecs(c.env.DB);
  return lines.flatMap((line, index) => [
    ...(hairSystems.has(line.consumable_code) ? [`movements.${String(index)}.consumable_code`] : []),
    ...(line.kind === "transfer" && line.from === line.to ? [`movements.${String(index)}.to`] : []),
  ]);
}

/** One row written, as its own route writes it. */
function write(c: Context<AppEnv>, line: Line): Promise<Moved> {
  const db = c.env.DB;
  const lot = { lotCode: line.kind === "delivery" || line.kind === "count" ? (line.lot_code ?? null) : null };
  if (line.kind === "delivery") {
    const delivered = { code: line.consumable_code, quantity: line.quantity, note: line.note ?? null };
    return receiveStock(db, { ...delivered, lot: { ...lot, expiresOn: line.expires_on ?? null } }, written(c));
  }
  if (line.kind === "transfer") {
    const moving = { code: line.consumable_code, quantity: line.quantity, from: line.from, to: line.to };
    return sendStock(db, { ...moving, units: null, waitForScan: false }, written(c));
  }
  if (line.kind === "count") {
    const named = lot.lotCode !== null || (line.expires_on ?? null) !== null;
    const counted = { code: line.consumable_code, place: line.place_id, counted: line.counted };
    return count(
      db,
      {
        ...counted,
        note: line.note ?? null,
        ...(named ? { lot: { ...lot, expiresOn: line.expires_on ?? null } } : {}),
      },
      written(c),
    );
  }
  const lost = { code: line.consumable_code, place: line.place_id, quantity: line.quantity, note: line.note };
  return writeOff(db, { ...lost, lotId: null, units: null }, written(c));
}

/**
 * The rows written in order until one is refused, or fails as it is written, which stops the rest the same way: what
 * landed before it is then said exactly, never lost in an error.
 */
async function writeInOrder(c: Context<AppEnv>, movements: readonly Line[]) {
  const touched: Place[] = [];
  const lowered: Place[] = [];
  for (const [index, line] of movements.entries()) {
    let moved: Moved;
    try {
      moved = await write(c, line);
    } catch (error) {
      c.var.log.error("stock_movement_failed", { index, error });
      return { stopped: { index, fields: [] as string[] }, touched, lowered };
    }
    if (!moved.ok) return { stopped: { index, fields: [...(moved.fields ?? [])] }, touched, lowered };
    touched.push(...placesOf(line));
    lowered.push(...moved.lowered);
  }
  return { stopped: null, touched, lowered };
}

export function registerOpsStockMovements(app: App): void {
  app.openapi(periodRoute, async (c) => {
    const within = await supplyPlaces(c, "view");
    const [read, every] = await Promise.all([
      stockMovements(c.env.DB, { within, ...c.req.valid("query") }),
      allPlaces(c.env.DB),
    ]);
    const named = new Set(read.movements.map((movement) => movement.place));
    return c.json(
      {
        movements: read.movements.map(movementJson),
        more: read.more,
        other_places: every.filter((place) => named.has(place.id)).map(namedPlaceJson),
      },
      200,
    );
  });

  app.openapi(fileRoute, async (c) => {
    const { movements } = c.req.valid("json");
    const within = await placesWithin(c.env.DB, await routeReach(c));
    if (movements.some((line) => placesOf(line).some((place) => !isPlaceWithin(within, place)))) {
      return refuse(c, "not_found");
    }
    const refused = await refusedTogether(c, movements);
    if (refused.length > 0) return refuse(c, "invalid_request", refused);
    const { stopped, touched, lowered } = await writeInOrder(c, movements);
    // The rows that landed are told of as their own routes tell of them, whatever stopped the rest.
    try {
      await tellOfLowStock(c.env.DB, c.var.deps, { touched, lowered });
    } catch (error) {
      c.var.log.error("low_stock_check_failed", { error });
    }
    const landed = { recorded: stopped?.index ?? movements.length, refused: stopped };
    // The rows are written, whatever cannot be read after them: a failure answered here would have them recorded again.
    try {
      return c.json({ ...(await stockAnswer(c)), ...landed }, 201);
    } catch (error) {
      c.var.log.error("stock_not_read_after_write", { error });
      return c.json(landed, 201);
    }
  });
}
