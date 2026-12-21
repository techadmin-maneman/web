// A demo changed into a service of the hair patch the client came with, from the technician's side
// (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md): what it would take and cost, and the change. Both need
// signal: nothing of it is queued on the phone, as the client agrees in their app before any of it starts.

import { z } from "@hono/zod-openapi";
import { changeToService, serviceInsteadOf, type ServiceRefusal } from "../../domain/booking/demo-to-service.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse, type ErrorCode } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { techRoute } from "../../http/session-routes.ts";
import { technicianOf } from "../../http/technician-session.ts";
import { takesPaymentsOnline } from "../../providers/payments/index.ts";
import { jobId } from "./jobs.schemas.ts";

const REFUSALS = ["not_offered", "no_room"] as const satisfies readonly ServiceRefusal[];

const ServiceInsteadSchema = z
  .object({
    offer: z.union([
      z
        .object({
          minutes: z.number().int(),
          ends_at: z.iso.datetime().openapi({ description: "When it would be done, changed now." }),
          price: z.number().int().openapi({
            description: "In paise, GST included: what the client agrees to; 0 with a free service visit they hold.",
          }),
        })
        .strict(),
      z.null(),
    ]),
    refusal: z.union([z.enum(REFUSALS), z.null()]).openapi({
      description:
        "Why it is not offered: not_offered (not this technician's demo under way, the service not on sale, the client " +
        "fitted by us, or no payment taken online), no_room (it would run past the end of their day or into the drive " +
        "to their next visit). Null with an offer.",
    }),
  })
  .strict()
  .openapi("TechnicianServiceInstead");

const ChangedDemoSchema = z
  .object({
    changed_at: z.iso.datetime(),
    minutes: z.number().int(),
    price: z.number().int().openapi({ description: "In paise, GST included: what the client agrees to." }),
  })
  .strict()
  .openapi("TechnicianChangedDemo");

const SIGNED_IN = errorResponse("session_required; device_revoked; technician_inactive");

const offerRoute = techRoute({
  method: "get",
  path: "/api/tech/jobs/{id}/service-instead",
  summary: "Whether the demo under way may become a service of the client's own hair patch, and what it costs",
  request: { params: jobId },
  responses: {
    200: { description: "The offer, or why there is none", ...json(ServiceInsteadSchema) },
    401: SIGNED_IN,
  },
});

const changeRoute = techRoute({
  method: "post",
  path: "/api/tech/jobs/{id}/service-instead",
  summary: "Change the demo under way into a service of the client's own hair patch",
  request: { params: jobId },
  responses: {
    201: {
      description: "The change, made now or before: the job's card says what it now is",
      ...json(ChangedDemoSchema),
    },
    401: SIGNED_IN,
    404: errorResponse("not_found: not this technician's demo under way, or not a service this client may have"),
    409: errorResponse("taken: the technician's day has no room for it from now"),
  },
});

const CODE_OF = { not_offered: "not_found", no_room: "taken" } as const satisfies Readonly<
  Record<ServiceRefusal, ErrorCode>
>;

export function registerTechServiceInstead(app: App): void {
  app.openapi(offerRoute, async (c) => {
    // It is paid by a link, so with online payment off there is none to change into.
    if (!takesPaymentsOnline(c.var.deps.payments)) return c.json({ offer: null, refusal: "not_offered" as const }, 200);
    const asked = { technicianId: technicianOf(c).technicianId, jobId: c.req.valid("param").id, now: c.var.deps.now() };
    const offered = await serviceInsteadOf(c.env.DB, asked);
    if (!offered.ok) return c.json({ offer: null, refusal: offered.refusal }, 200);
    const { service, owed, endsAt } = offered.instead;
    const offer = { minutes: service.minutes, ends_at: endsAt.toISOString(), price: owed.amount };
    return c.json({ offer, refusal: null }, 200);
  });

  app.openapi(changeRoute, async (c) => {
    if (!takesPaymentsOnline(c.var.deps.payments)) return refuse(c, "not_found");
    const id = c.req.valid("param").id;
    const asked = { technicianId: technicianOf(c).technicianId, jobId: id, now: c.var.deps.now() };
    const changed = await changeToService(c.env.DB, asked);
    if (!changed.ok) return refuse(c, CODE_OF[changed.refusal]);
    c.var.log.info("demo_changed_to_service", { appointment_id: id });
    return c.json(changed.changed, 201);
  });
}
