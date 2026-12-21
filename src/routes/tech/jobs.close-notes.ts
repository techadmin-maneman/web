// What a visit's close leaves on the client's record (./jobs.steps.ts; docs/decisions/0242-client-record.md): the
// note for the next technician, an alert, the patch they wear that is not ours
// (docs/decisions/0407-the-patch-they-wear.md), and at a service visit their own days between service visits
// (docs/decisions/0429-a-clients-own-service-interval.md), kept in their own tables and never in the close's event.

import { z } from "@hono/zod-openapi";
import { alertAtClose } from "../../domain/clients/client-alerts.ts";
import { patchSeenStatements } from "../../domain/clients/current-patch.ts";
import { serviceIntervalStatements } from "../../domain/clients/service-interval.ts";
import { noteAtClose } from "../../domain/clients/handoff-notes.ts";
import { OutcomeRequestSchema } from "../../domain/field/job-event-bodies.ts";
import { closedAt, eventByClientId } from "../../domain/field/job-events.ts";
import { type WorkableJob } from "../../domain/field/workable-job.ts";
import { welcomeStatement, welcomeWritten } from "../../domain/visits/own-patch-messages.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { queueMessage } from "../../http/queue-message.ts";
import { technicianOf } from "../../http/technician-session.ts";
import { closeNotesLand } from "../../policy/in-job-steps.ts";
import { monthsWorn } from "../../policy/current-patch.ts";
import { serviceEveryMost } from "../../policy/packages.ts";
import { isOwnPatch } from "../../policy/own-patch.ts";
import { type Ctx } from "./jobs.record.ts";
import { type AcceptedSchema } from "./jobs.schemas.ts";

/**
 * Keeps the note, the alert, the patch and the days once however often the phone sends the close. An event ID that had landed before leaves
 * them only where it is this job's close, sent again within the hour after it.
 */
export async function keepCloseNotes(
  c: Ctx,
  job: WorkableJob,
  notes: Pick<
    z.infer<typeof OutcomeRequestSchema>,
    "handoff_note" | "client_alert" | "current_patch" | "service_every_days"
  >,
  accepted: z.infer<typeof AcceptedSchema>,
): Promise<void> {
  const now = c.var.deps.now();
  let firstSentAt: Date | null = null;
  if (accepted.replayed) {
    const close = await eventByClientId(c.env.DB, job.id, accepted.event_id);
    if (close?.kind !== "outcome" || close.superseded) return;
    // From when the close reached us, as a correction's hour runs: a close held offline is sent again at once.
    firstSentAt = await closedAt(c.env.DB, job.id);
    if (firstSentAt === null || !closeNotesLand(firstSentAt, now)) return;
  }
  const { technicianId } = technicianOf(c);
  const kept = { personId: job.personId, appointmentId: job.id, technicianId, now };
  const writes = [
    notes.handoff_note === undefined ? null : noteAtClose(c.env.DB, { ...kept, body: notes.handoff_note }),
    notes.client_alert === undefined ? null : alertAtClose(c.env.DB, { ...kept, body: notes.client_alert }),
  ].filter((write) => write !== null);
  const seen = notes.current_patch;
  if (seen !== undefined) {
    const worn = monthsWorn((await opsInputs(c)).patchWear);
    const from = isOwnPatch(job.type, job.tier) ? "service" : "demo";
    writes.push(...(await patchSeenStatements(c.env.DB, { ...kept, from, patch: seen, worn, firstSentAt })));
  }
  if (notes.service_every_days !== undefined && job.type === "service") {
    const actor = { kind: "technician", id: technicianId } as const;
    // An older app may send more than clients can book ahead: the close never fails on it, so it is kept to the most.
    const most = serviceEveryMost((await opsInputs(c)).nextVisitDays.horizon);
    const days = notes.service_every_days === null ? null : Math.min(notes.service_every_days, most);
    writes.push(
      ...serviceIntervalStatements(c.env.DB, {
        ...{ ...kept, days, surface: "tech", actor, requestId: c.var.requestId },
        saidAt: firstSentAt?.toISOString() ?? null,
      }),
    );
  }
  // Marked at a demo, they are welcomed to a service of it.
  if (seen !== undefined) writes.push(welcomeStatement(c.env.DB, kept));
  if (writes.length === 0) return;
  const written = await c.env.DB.batch(writes);
  const welcome = seen === undefined ? null : welcomeWritten(written);
  if (welcome !== null) await queueMessage(c, welcome);
}
