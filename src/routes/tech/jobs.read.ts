// The technician's reads (./jobs.ts): the day's jobs, one job's card, and the client's last visit.

import { takesPaymentsOnline } from "../../providers/payments/index.ts";
import { radiusAt, roughPinAt } from "../../domain/visits/check-ins.ts";
import type { App } from "../../http/context.ts";
import { reservedForOthers } from "../../domain/purchasing/custom-orders.ts";
import { recalledIn } from "../../domain/inventory/recalls.ts";
import { type VisitType } from "../../config/visit-types.ts";
import { offeredForJob, serviceOfJob } from "../../domain/inventory/expected-use.ts";
import { kitHairSystems } from "../../domain/inventory/hair-systems.ts";
import { kitUnits } from "../../domain/inventory/kit-units.ts";
import type { JobSheetItem } from "../../config/job-sheet.ts";
import { checklistOf, declinedChecklistOf, jobSheet } from "../../domain/field/job-sheet-settings.ts";
import { daySettled } from "../../domain/booking/allotment-lock.ts";
import { jobsOn } from "../../domain/field/tech-jobs.ts";
import { jobDetail } from "../../domain/field/job-card.ts";
import { refuse } from "../../http/errors.ts";
import { technicianOf } from "../../http/technician-session.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { listableDate, pastWeekFrom } from "../../policy/job-visibility.ts";
import type { JobRules } from "../../domain/field/day-drives.ts";
import { pastWeek } from "../../domain/field/past-jobs.ts";
import { inputsIn, rulesOfVisit } from "../../domain/cities/city-rules.ts";
import { opsInputs } from "../../http/ops-inputs.ts";

import {
  clientHistoryRoute,
  comparePhotoRoute,
  historyPhotoRoute,
  jobsRoute,
  jobRoute,
  pastWeekRoute,
} from "./jobs.routes.ts";
import { clientHistory, comparePhoto, historyPhoto } from "../../domain/field/client-history.ts";
import { alertsForTechnician } from "../../domain/clients/client-alerts.ts";
import { workableJob } from "../../domain/field/workable-job.ts";
import { visitsToFix } from "../../domain/field/step-send-backs.ts";
import { unlocked } from "../../policy/job-visibility.ts";
import type { Ctx } from "./jobs.record.ts";

/**
 * The kit's hair systems in the job card's words, for the piece step to pick and match to the client's profile, each
 * with the labels of its pieces, so a label scanned with no signal still names its hair system. A piece reserved to
 * another client's custom order is left out (docs/decisions/0175-custom-pieces-reserved.md), as is one of a recalled lot
 * (docs/decisions/0187-recalls.md).
 */
async function kitOf(db: D1Database, technicianId: string, job: { readonly id: string; readonly date: string }) {
  const reserved = new Map([
    ...(await reservedForOthers(db, technicianId, job.id)),
    ...(await recalledIn(db, technicianId)),
  ]);
  const units = (await kitUnits(db, technicianId)).filter((unit) => !reserved.has(unit.code));
  const kept = (code: string) => [...reserved.values()].filter((reservedCode) => reservedCode === code).length;
  return (await kitHairSystems(db, technicianId, job.date)).map((each) => ({
    code: each.code,
    name: each.name,
    held: each.held - kept(each.code),
    product: each.product,
    base_width_in: each.baseWidthIn,
    base_length_in: each.baseLengthIn,
    colour: each.colour,
    grey_percent: each.greyPercent,
    density_percent: each.densityPercent,
    units: units
      .filter((unit) => unit.consumableCode === each.code)
      .map((unit) => ({ code: unit.code, lot_code: unit.lotCode, expires_on: unit.expiresOn })),
  }));
}

/**
 * The client's record for a job open on the phone: this technician's own job, unlocked, as its card is; null for any
 * other. A job given to another technician gives its record to them.
 */
async function recordedJob(
  c: Ctx,
  id: string,
): Promise<{ id: string; personId: string; startsAt: string; technicianId: string } | null> {
  const job = await workableJob(c.env.DB, id);
  if (job?.technicianId !== technicianOf(c).technicianId) return null;
  const { addressUnlockHour } = await opsInputs(c);
  if (!unlocked(job.windowStart, c.var.deps.now(), addressUnlockHour)) return null;
  return {
    id: job.id,
    personId: job.personId,
    startsAt: job.windowStart.toISOString(),
    technicianId: job.technicianId,
  };
}

/** A checklist as the phone shows it: the technician's words, not the client's. */
const forThePhone = (items: readonly JobSheetItem[]) => items.map(({ id, label }) => ({ id, label }));

/** What the drives of a technician's days are worked out with, as ops set it. */
const driveRulesOf = (inputs: Awaited<ReturnType<typeof opsInputs>>): JobRules => ({
  booking: inputs.bookingRules,
  drive: inputs.driveEstimate,
  times: inputs.driveTimes,
  learning: inputs.driveLearning,
});

export function registerTechJobReads(app: App): void {
  app.openapi(jobsRoute, async (c) => {
    const { technicianId } = technicianOf(c);
    const now = c.var.deps.now();
    const date = c.req.valid("query").date ?? indiaDate(now);
    // Nothing before yesterday: paging back through every date read every past client's card.
    if (!listableDate(date, now)) return refuse(c, "invalid_request", ["date"]);
    const inputs = await opsInputs(c);
    const unlockHour = inputs.addressUnlockHour;
    const [jobs, sentBack, settled] = await Promise.all([
      jobsOn({ db: c.env.DB, technicianId, date, now, unlockHour, rules: driveRulesOf(inputs) }),
      visitsToFix(c.env.DB, { technicianId, now, unlockHour }),
      daySettled(c.env.DB, { technicianId, date, now, nationalHour: inputs.reminderHour }),
    ]);
    return c.json({ date, jobs, settled, sent_back: sentBack }, 200);
  });

  app.openapi(jobRoute, async (c) => {
    const { technicianId } = technicianOf(c);
    const inputs = await opsInputs(c);
    // The job sheet and the consumables as ops set them, which the phone keeps with the job for the day, and the rules
    // its city sets for itself.
    const jobId = c.req.valid("param").id;
    const [job, sheet, rules, rough] = await Promise.all([
      jobDetail(c.env.DB, {
        technicianId,
        jobId,
        now: c.var.deps.now(),
        unlockHour: inputs.addressUnlockHour,
        arrivalMinutes: inputs.bookingRules.arrival,
        waits: inputs.noShowWaitMin,
        phoneClock: inputs.phoneClock,
        clientSignOff: c.var.config.settings.clientSignOff,
        payBeforeFit: c.var.config.settings.payBeforeFit && takesPaymentsOnline(c.var.deps.payments),
      }),
      jobSheet(c.env.DB),
      rulesOfVisit(c.env.DB, jobId),
      // The technician is told the radius their check-in is measured with: the wider one at a rough pin.
      roughPinAt(c.env.DB, jobId),
    ]);
    if (job === null) return refuse(c, "not_found");
    const type: VisitType = job.type ?? "service";
    return c.json(
      {
        ...job,
        checkin_radius_m: radiusAt(rough, {
          radiusM: inputsIn(inputs, rules).checkinRadiusM,
          approximateRadiusM: inputs.checkinRadiusApproximateM,
        }),
        checklist: forThePhone(checklistOf(sheet, { type, oneVisit: job.one_visit }).items),
        checklist_if_declined: job.one_visit ? forThePhone(declinedChecklistOf(sheet).items) : [],
        partial_reasons: [...sheet.partialReasons.items],
        lost_reasons: type === "consultation" || job.one_visit ? [...sheet.lostReasons.items] : [],
        not_fitted_reasons: job.steps.includes("piece") ? [...sheet.notFittedReasons.items] : [],
        failure_reasons: type === "replacement" ? [...sheet.failureReasons.items] : [],
        consumables: await offeredForJob(c.env.DB, await serviceOfJob(c.env.DB, { id: job.id, type }), {
          today: job.date,
          kit: technicianId,
        }),
        kit_hair_systems: job.steps.includes("piece") ? await kitOf(c.env.DB, technicianId, job) : [],
      },
      200,
    );
  });

  app.openapi(clientHistoryRoute, async (c) => {
    const job = await recordedJob(c, c.req.valid("param").id);
    if (job === null) return refuse(c, "not_found");
    const [alerts, visits] = await Promise.all([
      alertsForTechnician(c.env.DB, job.personId),
      clientHistory(c.env.DB, job),
    ]);
    return c.json({ alerts, visits }, 200);
  });

  registerPhotoReads(app);
  registerPastWeek(app);
}

/** A past week on Schedule, the technician's own jobs in it and nothing of their clients (src/domain/field/past-jobs.ts). */
function registerPastWeek(app: App): void {
  app.openapi(pastWeekRoute, async (c) => {
    const { technicianId } = technicianOf(c);
    const { from } = c.req.valid("query");
    if (!pastWeekFrom(from, c.var.deps.now())) return refuse(c, "invalid_request", ["from"]);
    const rules = driveRulesOf(await opsInputs(c));
    return c.json({ from, days: await pastWeek(c.env.DB, { technicianId, from, rules }) }, 200);
  });
}

/**
 * The client's photographs a job shows (docs/decisions/0242-client-record.md, 0244-the-visit-engine.md): each under the
 * job's own rule, the technician's and unlocked, and never kept by the browser or the service worker.
 */
function registerPhotoReads(app: App): void {
  app.openapi(historyPhotoRoute, async (c) => {
    const { id, photo_id: photoId } = c.req.valid("param");
    const job = await recordedJob(c, id);
    const photo = job === null ? null : await historyPhoto(c.env.DB, job, photoId);
    const object = photo === null ? null : await c.env.CLIENT_PHOTOS.get(photo.key);
    if (photo === null || object === null) return refuse(c, "not_found");
    // A client's photograph stays off a technician's phone: neither the browser nor the service worker keeps it.
    return new Response(object.body, {
      headers: { "Content-Type": photo.contentType, "Cache-Control": "private, no-store" },
    });
  });

  app.openapi(comparePhotoRoute, async (c) => {
    const { id, phase, angle } = c.req.valid("param");
    const job = await recordedJob(c, id);
    const photo = job === null ? null : await comparePhoto(c.env.DB, job, phase, angle);
    const object = photo === null ? null : await c.env.CLIENT_PHOTOS.get(photo.key);
    if (photo === null || object === null) return refuse(c, "not_found");
    return new Response(object.body, {
      headers: { "Content-Type": photo.contentType, "Cache-Control": "private, no-store" },
    });
  });
}
