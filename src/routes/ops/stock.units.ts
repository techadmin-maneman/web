// Labels, behind Access (docs/decisions/0161-pieces-as-units.md).
//
// The units keep to the caller's cities, as the place does; a piece that has left the stock, by the last place it was.
// So does its history.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { auditStatement } from "../../domain/platform/audit.ts";
import { heldPieces } from "../../domain/inventory/held-pieces.ts";
import { historyWithin, isPlaceWithin, placesWithin } from "../../domain/inventory/stock-places.ts";
import {
  labelledAs,
  labelHeld,
  lotLabel,
  MAX_LABELLED,
  UNIT_STATES,
  unitFound,
} from "../../domain/inventory/stock-units.ts";
import { TOOL_EVENTS, toolById } from "../../domain/inventory/tools.ts";
import { piecesInUse } from "../../domain/purchasing/pieces-in-use.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { actorOf } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { routeReach } from "../../http/staff-access.ts";
import { TOOL_STATUSES } from "../../policy/tools.ts";
import { PlaceId } from "../schemas/stock.ts";
import { refusal, type Refusal } from "../../lib/refusal.ts";

const Code = z.string().min(1).max(64);

const PiecesSchema = z
  .object({
    consumable_code: z.string(),
    units: z
      .array(
        z
          .object({
            code: z.string().openapi({ description: "The label, as its QR code holds it." }),
            lot_code: z.union([z.string(), z.null()]),
            expires_on: z.union([z.iso.date(), z.null()]),
            labelled_at: z.iso.datetime(),
            kept: z.boolean().openapi({
              description:
                "Not to be sent to a visit: reserved to a client's custom order, for repair, expired, recalled, or in use at a visit under way.",
            }),
          })
          .strict(),
      )
      .openapi({ description: "The units the place holds, the latest labelled first." }),
    unlabelled: z.number().int().openapi({ description: "Pieces the place holds that were never labelled." }),
  })
  .strict();

const UnitsSchema = z
  .object({
    place_id: PlaceId,
    items: z.array(PiecesSchema).openapi({ description: "Each hair system and tool the place holds." }),
    max_labelled: z.number().int().openapi({ description: "The most pieces one labelling labels." }),
  })
  .strict()
  .openapi("StockUnits");

const UNITS = { description: "The units a place holds of each hair system and tool", ...json(UnitsSchema) };

const REFUSED = errorResponse(
  "invalid_request: fields names consumable_code for a stock code that is neither a hair system nor a tool",
);
/** A place outside the caller's cities, as anything elsewhere is. */
const ELSEWHERE = errorResponse("not_found: a place outside the caller's cities");

const unitsRoute = opsRoute({
  method: "get",
  path: "/api/stock/units",
  summary: "The units a place holds of each hair system and tool, and how many pieces it holds unlabelled",
  request: { query: z.object({ place_id: PlaceId }) },
  responses: { 200: UNITS, 404: ELSEWHERE },
});

const labelRoute = opsRoute({
  method: "post",
  path: "/api/stock/units",
  summary: "Labels for pieces a place held before labels, soonest to expire first",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({
            consumable_code: Code,
            place_id: PlaceId,
            quantity: z.number().int().min(1).max(MAX_LABELLED),
          })
          .strict()
          .openapi("StockLabelling"),
      ),
    },
  },
  responses: { 200: UNITS, 400: REFUSED, 404: ELSEWHERE },
});

const lotLabelRoute = opsRoute({
  method: "post",
  path: "/api/stock/lots/{id}/label",
  summary: "A lot's label, for its boxes, made the first time it is asked for",
  request: { params: z.object({ id: z.string().min(1).max(64) }) },
  responses: {
    200: {
      description: "The lot's label",
      ...json(
        z
          .object({ label: z.string().openapi({ description: "As its QR code holds it." }) })
          .strict()
          .openapi("StockLotLabel"),
      ),
    },
    404: errorResponse("not_found: no such lot"),
  },
});

const UnitFoundSchema = z
  .object({
    code: z.string(),
    consumable_code: z.string(),
    lot_code: z.union([z.string(), z.null()]),
    expires_on: z.union([z.iso.date(), z.null()]),
    state: z.enum(UNIT_STATES),
    tool_status: z.union([z.enum(TOOL_STATUSES), z.null()]).openapi({
      description: "How a tool stands, as on its record; null for a hair system's piece.",
    }),
    place_id: z.union([PlaceId, z.null()]).openapi({
      description: "Where it is now, or is going to in transit; null once it has left the stock.",
    }),
    history: z
      .array(
        z
          .object({
            at: z.iso.datetime(),
            state: z.enum([...UNIT_STATES, ...TOOL_EVENTS]).openapi({
              description: "The state it moved into, or what else happened to a tool.",
            }),
            place_id: z.union([PlaceId, z.null()]),
            by: z
              .string()
              .openapi({ description: "Ops' Access identity, a service token's label, or a technician's ID." }),
          })
          .strict(),
      )
      .openapi({ description: "Every change in the caller's cities, oldest first." }),
  })
  .strict()
  .openapi("StockUnitFound");

const unitRoute = opsRoute({
  method: "get",
  path: "/api/stock/units/{code}",
  summary: "The piece a label names: its stock code and lot, where it is, and its history",
  request: { params: z.object({ code: z.string().min(1).max(32) }) },
  responses: {
    200: { description: "The piece", ...json(UnitFoundSchema) },
    404: errorResponse("not_found: no piece has that label, or none in the caller's cities"),
  },
});

const reaches = async (c: Context<AppEnv>, place: string): Promise<boolean> =>
  isPlaceWithin(await placesWithin(c.env.DB, await routeReach(c)), place);

/** The fields refused: a stock code whose pieces take no label, or a place out of reach. Else what they are labelled as. */
async function labelledAt(
  c: Context<AppEnv>,
  code: string,
  place: string,
): Promise<{ readonly ok: true; readonly product: string } | Refusal<"not_found" | "invalid_request">> {
  if (!(await reaches(c, place))) return refusal("not_found");
  const product = await labelledAs(c.env.DB, code);
  return product === null ? refusal("invalid_request", ["consumable_code"]) : { ok: true, product };
}

async function unitsAnswer(c: Context<AppEnv>, place: string) {
  const today = indiaDate(c.var.deps.now());
  const [held, inUse] = await Promise.all([heldPieces(c.env.DB, place, today), piecesInUse(c.env.DB, today, place)]);
  return {
    place_id: place,
    items: held.map((item) => ({
      consumable_code: item.code,
      units: item.units.map((unit) => ({
        code: unit.code,
        lot_code: unit.lotCode,
        expires_on: unit.expiresOn,
        labelled_at: unit.labelledAt,
        kept: unit.kept || inUse.get(item.code)?.labels.has(unit.code) === true,
      })),
      unlabelled: item.unlabelled,
    })),
    max_labelled: MAX_LABELLED,
  };
}

export function registerOpsStockUnits(app: App): void {
  app.openapi(unitsRoute, async (c) => {
    const { place_id: place } = c.req.valid("query");
    if (!(await reaches(c, place))) return refuse(c, "not_found");
    return c.json(await unitsAnswer(c, place), 200);
  });

  app.openapi(labelRoute, async (c) => {
    const body = c.req.valid("json");
    const found = await labelledAt(c, body.consumable_code, body.place_id);
    if (!found.ok) return refuse(c, found.code, found.fields);
    const now = c.var.deps.now();
    const audit = auditStatement(
      c.env.DB,
      {
        surface: "ops",
        actor: actorOf(c),
        action: "stock.label",
        subject: { kind: "consumable", id: body.consumable_code },
        requestId: c.var.requestId,
        detail: { place: body.place_id, quantity: body.quantity },
      },
      now,
    );
    await labelHeld(
      c.env.DB,
      { code: body.consumable_code, product: found.product, place: body.place_id, quantity: body.quantity },
      { at: now.toISOString(), actor: actorOf(c).id },
      audit,
    );
    return c.json(await unitsAnswer(c, body.place_id), 200);
  });

  app.openapi(unitRoute, async (c) => {
    const found = await unitFound(c.env.DB, c.req.valid("param").code.trim().toUpperCase());
    const within = await placesWithin(c.env.DB, await routeReach(c));
    const last = found?.lastPlace ?? null;
    if (found === null || last === null || !isPlaceWithin(within, last)) {
      return refuse(c, "not_found");
    }
    const tool = await toolById(c.env.DB, found.id);
    return c.json(
      {
        code: found.code,
        consumable_code: found.consumableCode,
        lot_code: found.lotCode,
        expires_on: found.expiresOn,
        state: found.state,
        tool_status: tool?.status ?? null,
        place_id: found.place,
        history: historyWithin(within, found.history, (line) => line.place).map((line) => ({
          at: line.at,
          state: line.state,
          place_id: line.place,
          by: line.actor,
        })),
      },
      200,
    );
  });

  app.openapi(lotLabelRoute, async (c) => {
    const label = await lotLabel(c.env.DB, c.req.valid("param").id);
    if (label === null) return refuse(c, "not_found");
    return c.json({ label }, 200);
  });
}
