// What ops send a technician, and what the technician asks for (docs/decisions/0378-tools-and-kits.md): a kit or items
// received, saying what did not come; items requested; and the tools in their kit checked.

import { z } from "@hono/zod-openapi";
import { CONSUMABLE_BOUNDS } from "../../config/consumables.ts";
import { asksWhatIsLeft, MAX_REQUEST_NOTE, MAX_SKUS_SENT, REQUEST_REASONS } from "../../config/kit-requests.ts";
import { receiveDelivery } from "../../domain/inventory/kit-deliveries.ts";
import { askForItems, cancelRequest, restoreRequest } from "../../domain/inventory/kit-requests.ts";
import { tellOfLowStock } from "../../domain/inventory/stock.ts";
import { MAX_LABELLED } from "../../domain/inventory/stock-units.ts";
import { checkTools } from "../../domain/inventory/tool-changes.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { techRoute } from "../../http/session-routes.ts";
import { technicianOf } from "../../http/technician-session.ts";
import { kitAnswer, writtenBy } from "./kit.answer.ts";
import { KIT, SIGNED_IN } from "./kit.schemas.ts";

const Skus = z.number().int().min(1).max(MAX_SKUS_SENT);

const receiveRoute = techRoute({
  method: "post",
  path: "/api/tech/kit/deliveries/{id}/receive",
  summary: "A kit or items received, all but what did not come, which ops then look for",
  request: {
    params: z.object({ id: z.uuid() }),
    body: {
      required: true,
      ...json(
        z
          .object({
            not_received: z
              .array(
                z
                  .object({
                    transfer_id: z.string().min(1).max(64),
                    quantity: z.number().int().min(1).max(CONSUMABLE_BOUNDS.maxQuantity),
                  })
                  .strict(),
              )
              .max(500)
              .openapi({ description: "What did not come, as the delivery's lines count it." }),
          })
          .strict()
          .openapi("TechnicianDeliveryReceipt"),
      ),
    },
  },
  responses: {
    200: KIT,
    400: errorResponse("invalid_request: fields names not_received for more of an item than was sent"),
    401: SIGNED_IN,
    404: errorResponse("not_found: nothing sent to this technician"),
  },
});

const Note = z
  .string()
  .trim()
  .max(MAX_REQUEST_NOTE)
  .regex(/^[^\p{Cc}]*$/u);

const requestRoute = techRoute({
  method: "post",
  path: "/api/tech/kit/requests",
  summary: "Ask ops for items, saying why, in place of the request open",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({
            id: z.uuid().openapi({ description: "The phone's own, so one tried again is asked once." }),
            replaces: z.string().max(64).nullable().openapi({
              description: "The request open on the phone, which this one takes the place of; null for none.",
            }),
            reason: z.enum(REQUEST_REASONS),
            note: Note.optional(),
            items: z
              .array(
                z
                  .object({
                    code: z.string().min(1).max(64),
                    quantity: Skus.openapi({ description: "How many of its sku." }),
                    left: z.number().int().min(0).max(CONSUMABLE_BOUNDS.maxQuantity).optional().openapi({
                      description:
                        "What the kit has left of it, in its unit, after extra use or a spill: the kit's count is put right by it.",
                    }),
                  })
                  .strict(),
              )
              .min(1)
              .max(100),
          })
          .strict()
          .openapi("TechnicianItemRequest"),
      ),
    },
  },
  responses: {
    200: KIT,
    400: errorResponse("invalid_request: fields names items for one named twice, or not offered"),
    401: SIGNED_IN,
    409: errorResponse("not_changeable: the request open is not the one named, or none is"),
  },
});

const cancelRoute = techRoute({
  method: "post",
  path: "/api/tech/kit/requests/{id}/cancel",
  summary: "The technician's own request taken back; one ops settled first stays settled",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    200: KIT,
    401: SIGNED_IN,
    409: errorResponse("not_changeable: ops settled it first, or it is not theirs"),
  },
});

const restoreRoute = techRoute({
  method: "post",
  path: "/api/tech/kit/requests/{id}/restore",
  summary: "The technician's own request, taken back, open again as it was",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    200: KIT,
    401: SIGNED_IN,
    404: errorResponse("not_found: no request of theirs that they took back"),
    409: errorResponse("not_changeable: they have asked for something since"),
  },
});

const ToolLabels = z.array(z.string().min(1).max(32)).max(MAX_LABELLED);

const checkRoute = techRoute({
  method: "post",
  path: "/api/tech/kit/tools/check",
  summary: "The tools the technician has, and those they cannot find",
  request: {
    body: {
      required: true,
      ...json(z.object({ have: ToolLabels, missing: ToolLabels }).strict().openapi("TechnicianToolCheck")),
    },
  },
  responses: { 200: KIT, 401: SIGNED_IN },
});

export function registerTechKitItems(app: App): void {
  app.openapi(receiveRoute, async (c) => {
    const { technicianId } = technicianOf(c);
    const notReceived = c.req
      .valid("json")
      .not_received.map((each) => ({ transferId: each.transfer_id, quantity: each.quantity }));
    const delivery = { kit: technicianId, id: c.req.valid("param").id, notReceived };
    const received = await receiveDelivery(c.env.DB, delivery, writtenBy(c, technicianId));
    if (!received.ok) return refuse(c, received.code, received.fields);
    await tellOfLowStock(c.env.DB, c.var.deps, { touched: [technicianId], lowered: [] });
    return c.json(await kitAnswer(c, technicianId), 200);
  });

  app.openapi(requestRoute, async (c) => {
    const { technicianId } = technicianOf(c);
    const { id, replaces, reason, note = "", items } = c.req.valid("json");
    const asked = await askForItems(
      c.env.DB,
      {
        id,
        technicianId,
        replaces,
        reason,
        note: note === "" ? null : note,
        items: items.map(({ code, quantity, left }) => ({
          code,
          skus: quantity,
          left: asksWhatIsLeft(reason) ? (left ?? null) : null,
        })),
      },
      writtenBy(c, technicianId),
    );
    if (!asked.ok) return refuse(c, asked.code, asked.fields);
    await tellOfLowStock(c.env.DB, c.var.deps, {
      touched: [technicianId],
      lowered: asked.lowered ? [technicianId] : [],
    });
    return c.json(await kitAnswer(c, technicianId), 200);
  });

  app.openapi(cancelRoute, async (c) => {
    const { technicianId } = technicianOf(c);
    const request = { id: c.req.valid("param").id, technicianId };
    const cancelled = await cancelRequest(c.env.DB, request, writtenBy(c, technicianId));
    if (!cancelled.ok) return refuse(c, cancelled.code);
    return c.json(await kitAnswer(c, technicianId), 200);
  });

  app.openapi(restoreRoute, async (c) => {
    const { technicianId } = technicianOf(c);
    const request = { id: c.req.valid("param").id, technicianId };
    const restored = await restoreRequest(c.env.DB, request, writtenBy(c, technicianId));
    if (!restored.ok) return refuse(c, restored.code);
    return c.json(await kitAnswer(c, technicianId), 200);
  });

  app.openapi(checkRoute, async (c) => {
    const { technicianId } = technicianOf(c);
    await checkTools(c.env.DB, technicianId, c.req.valid("json"), writtenBy(c, technicianId));
    return c.json(await kitAnswer(c, technicianId), 200);
  });
}
