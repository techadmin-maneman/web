// The places stock is kept, behind Access (docs/decisions/0155-the-stock-place-tree.md).
//
// Both need a role given nationally to manage operations, and answer the whole of GET /api/stock, so the screen follows
// without reading again. A technician's kit comes with them, under the warehouse until it is moved.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import { addPlace, changePlace } from "../../domain/inventory/stock-places.ts";
import { written } from "../../http/audit.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { PlaceId } from "../schemas/stock.ts";
import { STOCK, StockSchema } from "./stock.schemas.ts";
import { stockAnswer } from "./stock.ts";

const Name = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[^\p{Cc}]+$/u);

const MANAGE_ONLY = "access_required, or not_permitted: changing a place asks Operations MANAGE everywhere";

const addRoute = opsRoute({
  method: "post",
  path: "/api/stock/places",
  summary: "A hub for a zone, or a stockroom in a city, under a place above it",
  request: {
    body: {
      required: true,
      ...json(
        z
          .discriminatedUnion("kind", [
            z.object({ kind: z.literal("hub"), name: Name, parent_id: PlaceId, zone: z.string().min(1) }).strict(),
            z
              .object({ kind: z.literal("stockroom"), name: Name, parent_id: PlaceId, city: z.string().min(1) })
              .strict(),
          ])
          .openapi("StockPlaceAdd"),
      ),
    },
  },
  responses: {
    200: STOCK,
    400: errorResponse(
      "invalid_request: fields names name for one another place has, parent_id for no open place above it, or zone or city for none of ours",
    ),
    403: errorResponse(MANAGE_ONLY),
  },
});

const changeRoute = opsRoute({
  method: "post",
  path: "/api/stock/places/{id}",
  summary:
    "A place renamed, moved under another, closed or opened again, or a hub's or stockroom's delivery address set; a kit only moved",
  request: {
    params: z.object({ id: PlaceId }),
    body: {
      required: true,
      ...json(
        z
          .object({
            name: Name.optional(),
            parent_id: PlaceId.optional(),
            active: z.boolean().optional(),
            delivery_address: z
              .string()
              .trim()
              .min(5)
              .max(400)
              .nullable()
              .optional()
              .openapi({ description: "As the lines a purchase order prints; null takes it away." }),
          })
          .strict()
          .refine((change) => Object.keys(change).length > 0)
          .openapi("StockPlaceChange"),
      ),
    },
  },
  responses: {
    200: {
      description: "What every place holds",
      ...json(
        StockSchema.extend({
          undo: z.literal(true).optional().openapi({
            description: "Given where this closed the place: active true opens it again, as its Undo does.",
          }),
        }).strict(),
      ),
    },
    400: errorResponse(
      "invalid_request: fields names name for a kit or one another place has, parent_id for the warehouse or no open place above it, active for the warehouse, a kit, a place still holding stock or with an open place under it, or one under a closed place; active and awaited for a place an order is still to be delivered to; active and in_transit for one a transfer is on its way to; or delivery_address for the warehouse, a kit, or taking away the address of a place an order is still to be delivered to",
    ),
    403: errorResponse(MANAGE_ONLY),
    404: errorResponse("not_found: no such place"),
  },
});

export function registerOpsStockPlaces(app: App): void {
  app.openapi(addRoute, async (c) => {
    const body = c.req.valid("json");
    const area = body.kind === "hub" ? body.zone : body.city;
    const added = await addPlace(
      c.env.DB,
      { kind: body.kind, name: body.name, parentId: body.parent_id, area },
      written(c),
    );
    if (!added.ok) return refuse(c, "invalid_request", added.fields);
    return c.json(await stockAnswer(c), 200);
  });

  app.openapi(changeRoute, async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const changed = await changePlace(
      c.env.DB,
      id,
      { name: body.name, parentId: body.parent_id, active: body.active, deliveryAddress: body.delivery_address },
      written(c),
    );
    if (!changed.ok) return refuse(c, changed.code, changed.fields);
    return c.json({ ...(await stockAnswer(c)), undo: changed.closed === true ? (true as const) : undefined }, 200);
  });
}
