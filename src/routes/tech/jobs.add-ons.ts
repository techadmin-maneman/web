// Add-ons at a visit under way, from the technician's side (docs/decisions/0431-add-ons.md): what may be added, at what
// price to the client, and the add-on added, which the client then agrees to in their app. Both need signal, as a
// demo's change into a service does (./jobs.service-instead.ts): nothing of it is queued on the phone.

import { z } from "@hono/zod-openapi";
import { addedAddOns, addOnsOnTheDay, addOnTheDay, type AddOnOffer } from "../../domain/booking/add-ons-on-the-day.ts";
import { clientMadeLate } from "../../domain/dispatch/late-for-next.ts";
import { takeOffAddOn } from "../../domain/money/add-on-taken-off.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { linkDepsOf } from "../../http/queue-message.ts";
import { techRoute } from "../../http/session-routes.ts";
import { clearingTasks } from "../../http/task-board.ts";
import { technicianOf } from "../../http/technician-session.ts";
import { takesPaymentsOnline } from "../../providers/payments/index.ts";
import { jobId } from "./jobs.schemas.ts";

const PAISE = "In paise, GST included: what the client pays for it, 0 where a credit or code covers it.";

const AddOnOfferSchema = z
  .object({
    code: z.string(),
    name: z.string(),
    minutes: z.number().int(),
    price: z.number().int().openapi({ description: PAISE }),
    in_kit: z.union([z.number().int(), z.null()]).openapi({
      description: "How many of the consumable it uses are in the technician's kit; null for one that uses none.",
    }),
    late: z.boolean().openapi({
      description:
        "It would run past the end of the day or into the drive to the next visit; it may be added all the same.",
    }),
    next_at: z.union([z.string(), z.null()]).openapi({
      description: "When the technician's next visit today starts, where it would run into it; null otherwise.",
    }),
  })
  .strict()
  .openapi("TechnicianAddOnOffer");

const AddedAddOnSchema = z
  .object({
    code: z.string(),
    name: z.string(),
    minutes: z.number().int(),
    price: z.number().int().openapi({ description: PAISE }),
    from: z.enum(["booking", "visit"]),
    agreed: z.boolean().openapi({ description: "Whether the client has agreed to it: at booking, as it was booked." }),
    link: z.union([z.object({ url: z.string().nullable(), sent: z.boolean(), paid: z.boolean() }).strict(), z.null()]),
  })
  .strict()
  .openapi("TechnicianAddedAddOn");

const AddOnsSchema = z
  .object({
    offered: z.array(AddOnOfferSchema).openapi({
      description: "What may be added now, in the order ops added them: none while payment online is off.",
    }),
    added: z.array(AddedAddOnSchema).openapi({ description: "Those on the visit, none taken off." }),
  })
  .strict()
  .openapi("TechnicianAddOns");

const CODE = z.string().regex(/^[a-z][a-z0-9_]*$/);
const AddBody = z.object({ code: CODE }).strict();

const SIGNED_IN = errorResponse("session_required; device_revoked; technician_inactive");
const NOT_FOUND = errorResponse(
  "not_found: not this technician's visit under way, or the add-on is not offered with it, or is on it already",
);

const listRoute = techRoute({
  method: "get",
  path: "/api/tech/jobs/{id}/add-ons",
  summary: "The add-ons that may be added to the visit under way, and those on it",
  request: { params: jobId },
  responses: {
    200: { description: "What may be added, and what is on the visit", ...json(AddOnsSchema) },
    401: SIGNED_IN,
    404: NOT_FOUND,
  },
});

const addRoute = techRoute({
  method: "post",
  path: "/api/tech/jobs/{id}/add-ons",
  summary: "Add an add-on to the visit under way, for the client to agree to in their app",
  request: { params: jobId, body: { content: { "application/json": { schema: AddBody } }, required: true } },
  responses: {
    201: { description: "The add-on, added now or before", ...json(AddedAddOnSchema) },
    400: errorResponse("invalid_request"),
    401: SIGNED_IN,
    404: NOT_FOUND,
  },
});

const takeOffRoute = techRoute({
  method: "delete",
  path: "/api/tech/jobs/{id}/add-ons/{code}",
  summary: "Take an add-on off the visit under way: its link closes, and what was paid for it goes back in full",
  request: { params: jobId.extend({ code: CODE }) },
  responses: {
    204: { description: "Taken off, now or before" },
    400: errorResponse("invalid_request"),
    401: SIGNED_IN,
    404: errorResponse("not_found: not on this technician's visit under way"),
  },
});

const offerOf = ({ code, name, minutes, price, inKit, late, nextAt }: AddOnOffer) => ({
  ...{ code, name, minutes },
  ...{ price: price.amount, in_kit: inKit, late, next_at: nextAt },
});

export function registerTechAddOns(app: App): void {
  app.openapi(listRoute, async (c) => {
    const id = c.req.valid("param").id;
    const asked = { technicianId: technicianOf(c).technicianId, jobId: id, now: c.var.deps.now() };
    const offered = await addOnsOnTheDay(c.env.DB, asked);
    if (offered === null) return refuse(c, "not_found");
    // Each is paid by a link of its own, so with payment online off there is none to add.
    const online = takesPaymentsOnline(c.var.deps.payments);
    return c.json({ offered: online ? offered.map(offerOf) : [], added: await addedAddOns(c.env.DB, id) }, 200);
  });

  app.openapi(addRoute, async (c) => {
    if (!takesPaymentsOnline(c.var.deps.payments)) return refuse(c, "not_found");
    const id = c.req.valid("param").id;
    const { code } = c.req.valid("json");
    const asked = { technicianId: technicianOf(c).technicianId, jobId: id, now: c.var.deps.now(), code };
    const added = await addOnTheDay(c.env.DB, asked);
    if (!added.ok) return refuse(c, "not_found");
    c.var.log.info("add_on_added", { appointment_id: id, add_on: code });
    return c.json(added.added, 201);
  });

  app.openapi(takeOffRoute, async (c) => {
    const { id, code } = c.req.valid("param");
    const asked = { technicianId: technicianOf(c).technicianId, jobId: id, now: c.var.deps.now(), code };
    // The last add-on added late taken off, the next visit's client is told of no delay.
    const cleared = {
      person: await clientMadeLate(c.env.DB, id, asked.now),
      how: "other",
      by: `technician:${asked.technicianId}`,
    } as const;
    const taken = await clearingTasks(c, cleared, () => takeOffAddOn(c.env.DB, linkDepsOf(c), asked));
    if (!taken) return refuse(c, "not_found");
    c.var.log.info("add_on_taken_off", { appointment_id: id, add_on: code });
    return c.body(null, 204);
  });
}
