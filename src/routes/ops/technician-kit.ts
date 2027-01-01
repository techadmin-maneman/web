// What a technician was sent, behind Access (docs/decisions/0378-tools-and-kits.md): their kit issued or items sent,
// their request for items declined, what they did not receive settled, and the tools they have.
//
// Each keeps to the caller's cities, as its technician and the place sent from do. Every write answers the whole of
// GET's answer, so the screen follows it without reading again.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { MAX_REQUEST_NOTE, REQUEST_REASONS } from "../../config/kit-requests.ts";
import { rosterTechnician } from "../../domain/dispatch/technician-roster.ts";
import { comingTo, isSentTo, sendDelivery } from "../../domain/inventory/kit-deliveries.ts";
import { kitIssued } from "../../domain/inventory/kit-issued.ts";
import { declineRequest, openRequestOf, requestFrom } from "../../domain/inventory/kit-requests.ts";
import { notReceivedBy, settleNotReceived, shortfallOf } from "../../domain/inventory/not-received.ts";
import { tellOfLowStock } from "../../domain/inventory/stock.ts";
import { allPlaces, isPlaceWithin, placesWithin, type Place } from "../../domain/inventory/stock-places.ts";
import { toolsWith } from "../../domain/inventory/tools.ts";
import { written } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { readsCosts, reachOf, routeReach, withinRouteReach } from "../../http/staff-access.ts";
import { KitLines, linesOf } from "../schemas/kit-lines.ts";
import { PlaceId } from "../schemas/stock.ts";
import { PlaceRef, placeRef, ToolSchema, toolJson } from "../schemas/tools.ts";

const Quantity = z.number().int().openapi({ description: "In the item's unit." });

const item = {
  code: z.string(),
  name: z.string(),
  unit: z.string(),
  sku: z.string(),
  sku_size: z.number().int(),
};

const RequestSchema = z
  .object({
    id: z.string(),
    requested_at: z.iso.datetime(),
    reason: z.union([z.enum(REQUEST_REASONS), z.null()]),
    note: z.union([z.string(), z.null()]),
    items: z.array(z.object({ ...item, quantity: Quantity, held: Quantity }).strict()).openapi({
      description: "What they asked for, and what their kit holds of it.",
    }),
  })
  .strict();

const NotReceivedSchema = z
  .object({
    transfer_id: z.string(),
    ...item,
    label: z.union([z.string(), z.null()]).openapi({ description: "A tool's." }),
    quantity: Quantity,
    kind: z.enum(["kit", "items"]).openapi({ description: "What it was sent in." }),
    template: z.union([z.string(), z.null()]).openapi({ description: "The kit's template." }),
    sent_at: z.iso.datetime(),
    sent_again: z.boolean().openapi({ description: "Whether more of it was sent since." }),
    back_to: z.union([PlaceRef, z.null()]).openapi({
      description: "Where it goes back to once found, the place that sent it; null for one not in the caller's cities.",
    }),
  })
  .strict();

const TechnicianKitSchema = z
  .object({
    has_kit: z.boolean().openapi({ description: "Whether they were issued their kit, which is done once." }),
    request: z
      .union([RequestSchema, z.null()])
      .openapi({ description: "Their request for items, until it is sent or declined; null for none." }),
    not_received: z
      .array(NotReceivedSchema)
      .openapi({ description: "What they marked not received, until ops settle it, the oldest first." }),
    coming: z
      .array(z.object({ code: z.string(), quantity: Quantity }).strict())
      .openapi({ description: "What is on its way to them, in all, by item." }),
    tools: z.array(ToolSchema).openapi({ description: "The tools they have, or that are on their way to them." }),
  })
  .strict()
  .openapi("TechnicianItems");

const KIT = { description: "What the technician was sent", ...json(TechnicianKitSchema) };
const MISSING = errorResponse("not_found: no such technician, or one not in the caller's cities");

const technicianPath = z.object({ id: z.string().min(1).max(64) });

const kitRoute = opsRoute({
  method: "get",
  path: "/api/technicians/{id}/kit",
  summary: "What a technician asked for, did not receive and has coming, and their tools",
  request: { params: technicianPath },
  responses: { 200: KIT, 404: MISSING },
});

const sendRoute = opsRoute({
  method: "post",
  path: "/api/technicians/{id}/kit/deliveries",
  summary: "Issue a technician their kit, once, or send them items",
  request: {
    params: technicianPath,
    body: {
      required: true,
      ...json(
        z
          .object({
            id: z.uuid().openapi({ description: "The console's own, so a send tried again is sent once." }),
            kind: z.enum(["kit", "items"]),
            template_id: z.uuid().nullable().openapi({ description: "The template a kit was filled from." }),
            request_id: z.uuid().nullable().openapi({ description: "The request it answers." }),
            from: PlaceId,
            lines: KitLines,
            unless_sent: z.boolean().optional().openapi({
              description:
                "Refused with already_sent where its ID was used before, and never answered as sent now: for a send whose first answer never came, tried again later, when another may be meant.",
            }),
          })
          .strict()
          .openapi("KitDelivery"),
      ),
    },
  },
  responses: {
    200: KIT,
    400: errorResponse(
      "invalid_request: fields names from for a place not in the caller's cities, lines for what no kit holds, or lines.CODE for more of an item than the place holds",
    ),
    404: MISSING,
    409: errorResponse(
      "not_changeable: they have their kit, they are switched off, or the request was settled already; already_sent: unless_sent, and something was sent under this ID",
    ),
  },
});

const Reason = z
  .string()
  .trim()
  .min(1)
  .max(MAX_REQUEST_NOTE)
  .regex(/^[^\p{Cc}]+$/u);

const declineRoute = opsRoute({
  method: "post",
  path: "/api/technicians/{id}/kit/requests/{request}/decline",
  summary: "Decline a technician's request for items, with why, which they are told",
  request: {
    params: technicianPath.extend({ request: z.uuid() }),
    body: { required: true, ...json(z.object({ reason: Reason }).strict().openapi("KitRequestDecline")) },
  },
  responses: {
    200: KIT,
    400: errorResponse("invalid_request: fields names reason for one left out, or too long"),
    404: MISSING,
    409: errorResponse("not_changeable: it was settled already"),
  },
});

const settleRoute = opsRoute({
  method: "post",
  path: "/api/technicians/{id}/kit/not-received/{transfer}",
  summary: "What a technician did not receive, found back where it was sent from, or lost",
  request: {
    params: technicianPath.extend({ transfer: z.string().min(1).max(64) }),
    body: {
      required: true,
      ...json(
        z
          .object({ outcome: z.enum(["back", "lost"]) })
          .strict()
          .openapi("NotReceivedOutcome"),
      ),
    },
  },
  responses: { 200: KIT, 404: errorResponse("not_found: nothing open of theirs, or not in the caller's cities") },
});

/** GET's answer, which every write answers too. */
async function answer(c: Context<AppEnv>, id: string) {
  const db = c.env.DB;
  const [hasKit, request, missing, coming, tools, costs, places, acts] = await Promise.all([
    kitIssued(db, id),
    openRequestOf(db, id),
    notReceivedBy(db, id),
    comingTo(db, id),
    toolsWith(db, id),
    readsCosts(c),
    allPlaces(db),
    reachOf(c, { level: "act", area: "supply_chain" }).then((reach) => placesWithin(db, reach)),
  ]);
  const backTo = (from: Place) => {
    const place = places.find((each) => each.id === from && isPlaceWithin(acts, from));
    return place === undefined ? null : placeRef(place);
  };
  return {
    has_kit: hasKit,
    request:
      request === null
        ? null
        : {
            id: request.id,
            requested_at: request.requestedAt,
            reason: request.reason,
            note: request.note,
            items: request.items.map(({ skuSize, ...each }) => ({ ...each, sku_size: skuSize })),
          },
    not_received: missing.map((each) => ({
      transfer_id: each.transferId,
      code: each.code,
      name: each.name,
      label: each.label,
      quantity: each.quantity,
      unit: each.unit,
      sku: each.sku,
      sku_size: each.skuSize,
      kind: each.kind,
      template: each.template,
      sent_at: each.sentAt,
      sent_again: each.sentAgain,
      back_to: backTo(each.from),
    })),
    coming: coming.map((each) => ({ ...each })),
    tools: tools.map((tool) => toolJson(tool, costs)),
  };
}

const fromWithin = async (c: Context<AppEnv>, place: Place): Promise<boolean> =>
  isPlaceWithin(await placesWithin(c.env.DB, await routeReach(c)), place);

export function registerOpsTechnicianKit(app: App): void {
  app.openapi(kitRoute, async (c) => {
    const { id } = c.req.valid("param");
    const technician = await rosterTechnician(c.env.DB, id);
    if (technician === null || !(await withinRouteReach(c, "technician", id))) return refuse(c, "not_found");
    return c.json(await answer(c, id), 200);
  });

  app.openapi(sendRoute, async (c) => {
    const { id } = c.req.valid("param");
    const technician = await rosterTechnician(c.env.DB, id);
    if (technician === null || !(await withinRouteReach(c, "technician", id))) return refuse(c, "not_found");
    if (!technician.active) return refuse(c, "not_changeable");
    const body = c.req.valid("json");
    if (!(await fromWithin(c, body.from))) return refuse(c, "invalid_request", ["from"]);
    if (body.unless_sent === true && (await isSentTo(c.env.DB, id, body.id))) return refuse(c, "already_sent");
    const sent = await sendDelivery(
      c.env.DB,
      {
        id: body.id,
        technicianId: id,
        kind: body.kind,
        templateId: body.template_id,
        requestId: body.request_id,
        from: body.from,
        lines: linesOf(body.lines),
      },
      written(c),
    );
    if (!sent.ok) return refuse(c, sent.code, sent.fields);
    await tellOfLowStock(c.env.DB, c.var.deps, { touched: sent.lowered, lowered: sent.lowered });
    return c.json(await answer(c, id), 200);
  });

  app.openapi(declineRoute, async (c) => {
    const { id, request } = c.req.valid("param");
    const asked = await requestFrom(c.env.DB, request);
    if (asked !== id || !(await withinRouteReach(c, "technician", id))) return refuse(c, "not_found");
    const { reason } = c.req.valid("json");
    const declined = await declineRequest(c.env.DB, { id: request, technicianId: id, reason }, written(c));
    return declined.ok ? c.json(await answer(c, id), 200) : refuse(c, declined.code);
  });

  app.openapi(settleRoute, async (c) => {
    const { id, transfer } = c.req.valid("param");
    const { outcome } = c.req.valid("json");
    const short = await shortfallOf(c.env.DB, transfer);
    if (short?.to_place !== id || !(await withinRouteReach(c, "technician", id))) return refuse(c, "not_found");
    if (outcome === "back" && !(await fromWithin(c, short.from_place))) return refuse(c, "not_found");
    const settled = await settleNotReceived(c.env.DB, transfer, outcome, written(c));
    if (!settled.ok) return refuse(c, settled.code);
    await tellOfLowStock(c.env.DB, c.var.deps, { touched: [settled.at], lowered: [] });
    return c.json(await answer(c, id), 200);
  });
}
