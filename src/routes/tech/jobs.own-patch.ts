// Asking the client to accept that we cannot guarantee a patch we did not supply, from the visit
// (docs/decisions/0406-service-your-own-patch.md). It comes through the phone's outbox with its event ID and is
// answered as it then stands, as a sign-off's ask is (./jobs.sign-off.ts); the client accepts in their own app alone.

import { z } from "@hono/zod-openapi";
import { jobChangesSince } from "../../domain/field/job-events.ts";
import { askOwnPatch } from "../../domain/clients/own-patch.ts";
import { ownPatchOf } from "../../domain/money/changed-demos.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { techRoute } from "../../http/session-routes.ts";
import { technicianOf } from "../../http/technician-session.ts";
import { isOwnPatch } from "../../policy/own-patch.ts";
import { OwnPatchSchema } from "../schemas/own-patch.ts";
import { hasClosed, namedJob, refusalOf, superseded } from "./jobs.record.ts";
import { EventIdSchema, jobId } from "./jobs.schemas.ts";

const askRoute = techRoute({
  method: "post",
  path: "/api/tech/jobs/{id}/own-patch-request",
  summary: "Ask the client to accept the service of a patch we did not supply, in their app",
  request: {
    params: jobId,
    headers: EventIdSchema,
    body: { required: true, ...json(z.object({}).strict().openapi("OwnPatchRequest")) },
  },
  responses: {
    200: { description: "Where their acceptance stands", ...json(OwnPatchSchema) },
    400: errorResponse("invalid_request: the visit is no service of a patch we did not supply"),
    401: errorResponse("session_required; device_revoked; technician_inactive"),
    404: errorResponse("not_found: no such job, or never this technician's"),
    409: errorResponse("superseded: the job was given to another technician or called off; already_closed"),
  },
});

export function registerTechOwnPatch(app: App): void {
  app.openapi(askRoute, async (c) => {
    const job = await namedJob(c, c.req.valid("param").id);
    if (job === null) return refuse(c, "not_found");
    if (!isOwnPatch(job.type, job.tier)) return refuse(c, "invalid_request", ["visit"]);
    const superseding = await jobChangesSince(c.env.DB, job, technicianOf(c).technicianId, null);
    if (superseding.changed.length > 0) return c.json(refusalOf(c, superseded(superseding)), 409);
    if (await hasClosed(c, job.id)) return refuse(c, "already_closed");
    const visit = { personId: job.personId, appointmentId: job.id, now: c.var.deps.now() };
    await askOwnPatch(c.env.DB, { ...visit, eventId: c.req.valid("header")["x-client-event-id"] });
    return c.json(await ownPatchOf(c.env.DB, visit), 200);
  });
}
