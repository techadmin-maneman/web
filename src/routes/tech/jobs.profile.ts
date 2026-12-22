// The technician's profile step (docs/decisions/0106-a-clients-hair-profile.md): the client's hair profile and, at a
// demo, the year they were born (docs/decisions/0422-one-profile-one-timeline.md). A new version of the profile, once
// however often the phone sends it. At a service of a patch we did not supply it takes that patch as well
// (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md). Like a step it is refused for a job that changed under the phone, before the start,
// and on a visit that takes none; unlike one it is no job event, and goes to no queue.

import type { z } from "@hono/zod-openapi";
import { ALERT_WORDS } from "../../config/alert-words.ts";
import { birthYearStatements } from "../../domain/clients/birth-year.ts";
import { patchSeenStatements, type PatchSaid } from "../../domain/clients/current-patch.ts";
import { profileLanded, recordAtVisit } from "../../domain/clients/hair-profiles.ts";
import { progressOf } from "../../domain/field/job-card.ts";
import { jobChangesSince, kindsLanded } from "../../domain/field/job-events.ts";
import type { WorkableJob } from "../../domain/field/workable-job.ts";
import type { App } from "../../http/context.ts";
import { refuse } from "../../http/errors.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { clearingTasks } from "../../http/task-board.ts";
import { technicianOf } from "../../http/technician-session.ts";
import { isBirthYear } from "../../policy/birth-year.ts";
import { monthsWorn } from "../../policy/current-patch.ts";
import { asksBirthYear, takesProfile } from "../../policy/hair-profile.ts";
import { isOwnPatch } from "../../policy/own-patch.ts";
import { fitSent } from "../schemas/hair-profile.ts";
import { type Ctx, hasClosed, namedJob, refusalOf, superseded } from "./jobs.record.ts";
import { profileRoute } from "./jobs.routes.ts";
import type { ProfileRecordedSchema } from "./jobs.schemas.ts";

/** Whether a birth year may be theirs; null takes it off. */
const mayBe = (year: number | null, now: Date): boolean => year === null || isBirthYear(year, now);

export function registerTechJobProfile(app: App): void {
  app.openapi(profileRoute, async (c) => {
    const { technicianId } = technicianOf(c);
    const { deps } = c.var;
    const job = await namedJob(c, c.req.valid("param").id);
    if (job === null) return refuse(c, "not_found");
    const headers = c.req.valid("header");
    const eventId = headers["x-client-event-id"];
    const { personId } = job;
    if (await profileLanded(c.env.DB, job.id, eventId)) {
      return c.json(await profileRecorded(c, job, eventId, true), 202);
    }

    const heldStart = headers["x-job-starts-at"];
    const superseding = await jobChangesSince(
      c.env.DB,
      job,
      technicianId,
      heldStart === undefined ? null : new Date(heldStart),
    );
    if (superseding.changed.length > 0) {
      c.var.log.info("profile_superseded", { appointment_id: job.id, changed: superseding.changed });
      return c.json(refusalOf(c, superseded(superseding)), 409);
    }
    if (await hasClosed(c, job.id)) return refuse(c, "already_closed");
    if (!(await kindsLanded(c.env.DB, job.id)).has("start")) {
      return refuse(c, "out_of_order", ["start"]);
    }
    const ownPatch = isOwnPatch(job.type, job.tier);
    if (!takesProfile(job.type, job.oneVisit !== null, ownPatch)) {
      return refuse(c, "invalid_request", ["visit"]);
    }

    const { fit, history, based_on, birth_year: year, hair_patch: patch } = c.req.valid("json");
    const now = deps.now();
    if (year !== undefined && !(asksBirthYear(job.type, job.oneVisit !== null) && mayBe(year, now))) {
      return refuse(c, "invalid_request", ["birth_year"]);
    }
    if (ownPatch !== (patch !== undefined)) return refuse(c, "invalid_request", ["hair_patch"]);
    const actor = { kind: "technician", id: technicianId } as const;
    const said = { personId, surface: "tech", actor, requestId: c.var.requestId, now } as const;
    const alongside = [
      ...(year === undefined ? [] : birthYearStatements(c.env.DB, { ...said, year })),
      ...(patch === undefined ? [] : await servicedPatch(c, job, { patch, now })),
    ];
    const cleared = { person: personId, how: "other", by: `technician:${technicianId}` } as const;
    const written = await clearingTasks(c, cleared, () =>
      recordAtVisit(c.env.DB, {
        personId,
        appointmentId: job.id,
        technicianId,
        eventId,
        fit: fitSent(fit),
        history,
        basedOn: based_on,
        now,
        alongside,
      }),
    );
    if (written.kind === "invalid") return refuse(c, "invalid_request", written.fields);
    if (written.fromOlder) await tellOfOlderBase(c, personId, written.versionId);
    return c.json(await profileRecorded(c, job, eventId, written.replayed), 202);
  });
}

/** The patch the technician has in hand, its end worked out; its last service elsewhere stays as it was said. */
async function servicedPatch(c: Ctx, job: WorkableJob, { patch, now }: { patch: PatchSaid; now: Date }) {
  const worn = monthsWorn((await opsInputs(c)).patchWear);
  const seen = { personId: job.personId, appointmentId: job.id, from: "service", patch, worn, now } as const;
  return patchSeenStatements(c.env.DB, { ...seen, firstSentAt: null });
}

/**
 * A profile the phone took from an older version than the latest, which it has now replaced: ops are told, by the
 * client's ID and the version's, to compare the two. Never a word of the profile.
 */
async function tellOfOlderBase(c: Ctx, personId: string, versionId: string): Promise<void> {
  await c.var.deps.alertOnce({
    key: `hair_profile_from_older:${versionId}`,
    message: ALERT_WORDS.hair_profile_from_older({ client: personId, version: versionId }),
    link: `/clients/${personId}/pieces`,
  });
}

/** The profile step's answer: the event, whether it had landed before, and where the job stands. */
async function profileRecorded(
  c: Ctx,
  job: WorkableJob,
  eventId: string,
  replayed: boolean,
): Promise<z.infer<typeof ProfileRecordedSchema>> {
  const { noShowWaitMin } = await opsInputs(c);
  return { event_id: eventId, replayed, progress: await progressOf(c.env.DB, job, noShowWaitMin) };
}
