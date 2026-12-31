// A technician's word to the client from the job card (docs/decisions/0145-technician-presets.md):
// It never refuses a word the phone could send again: one that reaches us too late, or of a visit since given away, moved
// or closed, or past how many a visit may have, is answered as not sent, so the job's queue on the phone carries on.

import { z } from "@hono/zod-openapi";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { techRoute } from "../../http/session-routes.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { queueMessage } from "../../http/queue-message.ts";
import { technicianOf } from "../../http/technician-session.ts";
import { timeOfUuidV7 } from "../../lib/uuidv7.ts";
import { isOfVisitNow, PRESETS, recordTechnicianUpdate, wentBefore } from "../../domain/messages/technician-updates.ts";
import { namedJob } from "./jobs.record.ts";
import { EventIdSchema, JOB_STARTS_AT_HEADER, jobId } from "./jobs.schemas.ts";

const updateRoute = techRoute({
  method: "post",
  path: "/api/tech/jobs/{id}/updates",
  summary: "Tell the client the technician is on the way, at the gate, or running late, from our number",
  request: {
    params: jobId,
    headers: EventIdSchema,
    body: {
      required: true,
      ...json(
        z
          .object({ preset: z.enum(PRESETS), minutes: z.union([z.number().int().min(1).max(120), z.null()]) })
          .strict()
          .openapi("TechnicianUpdate"),
      ),
    },
  },
  responses: {
    200: {
      description:
        "Whether the client is told: queued now, or already, by an earlier try or the same words a moment ago",
      ...json(z.object({ sent: z.boolean() }).strict()),
    },
    400: errorResponse("invalid_request: minutes are for on the way and running late, and not for at the gate"),
    401: errorResponse("session_required; device_revoked; technician_inactive: ops switched the technician off"),
    404: errorResponse("not_found: no such job, or never this technician's"),
  },
});

export function registerTechUpdates(app: App): void {
  app.openapi(updateRoute, async (c) => {
    const { preset, minutes } = c.req.valid("json");
    if ((preset === "at_gate") !== (minutes === null)) return refuse(c, "invalid_request", ["minutes"]);
    const eventId = c.req.valid("header")["x-client-event-id"];
    const word = {
      eventId,
      appointmentId: c.req.valid("param").id,
      technicianId: technicianOf(c).technicianId,
    };
    // Sent already and its answer lost: the client has it, whatever has become of the visit since.
    if (await wentBefore(c.env.DB, word)) return c.json({ sent: true }, 200);
    const job = await namedJob(c, word.appointmentId);
    if (job === null) return refuse(c, "not_found");
    const heldStart = c.req.header(JOB_STARTS_AT_HEADER);
    if (!isOfVisitNow(job, word.technicianId, heldStart === undefined ? null : new Date(heldStart))) {
      return c.json({ sent: false }, 200);
    }
    const now = c.var.deps.now();
    const claimed = timeOfUuidV7(eventId) ?? now;
    const { messageId, sent } = await recordTechnicianUpdate(c.env.DB, {
      ...word,
      personId: job.personId,
      preset,
      minutes,
      // Never later than now: a phone whose clock runs fast would have the words after it dropped as older.
      writtenAt: claimed > now ? now : claimed,
      now,
      most: (await opsInputs(c)).technicianWords,
    });
    if (messageId !== null) await queueMessage(c, messageId);
    return c.json({ sent }, 200);
  });
}
