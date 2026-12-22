// The technician's kit (docs/decisions/0164-the-kit-screen.md). What ops send to it, and the technician asks for, is in
// ./kit.items.ts.
//
// Each is the technician's own kit alone, and no cost reaches the phone. The writes are made with signal, as a discount
// code is: the technician hears at once whether they landed, and they are no job's steps for the outbox to hold.

import { z } from "@hono/zod-openapi";
import { handBack } from "../../domain/inventory/kit.ts";
import { tellOfLowStock } from "../../domain/inventory/stock.ts";
import { receiveTransfer } from "../../domain/inventory/stock-transit.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { techRoute } from "../../http/session-routes.ts";
import { technicianOf } from "../../http/technician-session.ts";
import { isPieceCode } from "../../config/pieces.ts";
import { MAX_LABELLED } from "../../domain/inventory/stock-units.ts";
import { kitAnswer, writtenBy } from "./kit.answer.ts";
import { KIT, SIGNED_IN } from "./kit.schemas.ts";

/** A hair system's pieces by their labels, as scanned. */
const Labels = z.array(z.string().max(32).refine(isPieceCode)).min(1).max(MAX_LABELLED);

const kitRoute = techRoute({
  method: "get",
  path: "/api/tech/kit",
  summary: "What the kit holds, what is on its way to it, and the pieces to hand back",
  responses: { 200: KIT, 401: SIGNED_IN },
});

const receiveRoute = techRoute({
  method: "post",
  path: "/api/tech/kit/transfers/{id}/receive",
  summary: "A top-up received: all of it, or of a hair system the pieces scanned, the rest still to come or missing",
  request: {
    params: z.object({ id: z.string().min(1).max(64) }),
    body: {
      required: true,
      ...json(
        z
          .object({
            units: Labels.optional(),
            rest: z.enum(["on_its_way", "missing"]).default("on_its_way").openapi({
              description:
                "Of a part received, whether the pieces not scanned are still to come or were lost on the way.",
            }),
          })
          .strict()
          .openapi("TechnicianKitReceipt"),
      ),
    },
  },
  responses: {
    200: KIT,
    400: errorResponse("invalid_request: fields names units for a label the top-up does not carry"),
    401: SIGNED_IN,
    404: errorResponse("not_found: no top-up on its way to this kit"),
    409: errorResponse("transfer_settled: it was received or sent back already"),
  },
});

const handBackRoute = techRoute({
  method: "post",
  path: "/api/tech/kit/hand-back",
  summary: "Returned pieces, and the kit's expired stock, back to the place the kit hangs from",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({
            pieces: z.array(z.string().min(1).max(32)).max(100).default([]),
            expired: z.boolean().default(false).openapi({ description: "Whether every expired lot goes back too." }),
          })
          .strict()
          .openapi("TechnicianKitHandBack"),
      ),
    },
  },
  responses: {
    200: KIT,
    400: errorResponse(
      "invalid_request: fields names pieces for a label not of a piece the kit holds as returned, or expired for expired stock that moved as it was handed back",
    ),
    401: SIGNED_IN,
  },
});

export function registerTechKit(app: App): void {
  app.openapi(kitRoute, async (c) => c.json(await kitAnswer(c, technicianOf(c).technicianId), 200));

  app.openapi(receiveRoute, async (c) => {
    const { technicianId } = technicianOf(c);
    const { id } = c.req.valid("param");
    const transfer = await c.env.DB.prepare("SELECT to_place FROM stock_transfers WHERE id = ?1")
      .bind(id)
      .first<string>("to_place");
    if (transfer !== technicianId) return refuse(c, "not_found");
    const body = c.req.valid("json");
    const settled = await receiveTransfer(
      c.env.DB,
      id,
      { received: null, note: null, units: body.units ?? null, restOnItsWay: body.rest === "on_its_way" },
      writtenBy(c, technicianId),
    );
    if (!settled.ok) return refuse(c, settled.code, settled.fields);
    await tellOfLowStock(c.env.DB, c.var.deps, { touched: [technicianId], lowered: [] });
    return c.json(await kitAnswer(c, technicianId), 200);
  });

  app.openapi(handBackRoute, async (c) => {
    const { technicianId } = technicianOf(c);
    const body = c.req.valid("json");
    const handed = await handBack(c.env.DB, technicianId, body, writtenBy(c, technicianId));
    if (!handed.ok) return refuse(c, "invalid_request", handed.fields);
    await tellOfLowStock(c.env.DB, c.var.deps, { touched: [technicianId], lowered: [technicianId] });
    return c.json(await kitAnswer(c, technicianId), 200);
  });
}
