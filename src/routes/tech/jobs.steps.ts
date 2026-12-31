import { z } from "@hono/zod-openapi";
import type { App } from "../../http/context.ts";
import {
  latestArrival,
  measureArrival,
  passedArrivalStatement,
  recordFailedArrival,
  type ArrivalInput,
} from "../../domain/visits/check-ins.ts";
import { allConsumables } from "../../domain/inventory/consumables.ts";
import { offeredForJob, serviceOfJob } from "../../domain/inventory/expected-use.ts";
import { keepShortfall } from "../../domain/field/consumable-shortfalls.ts";
import { needsReason, shortfallOf, type Shortfall } from "../../policy/consumable-shortfall.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { ownPatchAwaited } from "../../domain/clients/own-patch.ts";
import { answerBeforeLanding, kindsLanded, landInOrder, type EventInput } from "../../domain/field/job-events.ts";
import { pieceLabelTaken, pieceStepOf } from "../../domain/inventory/pieces.ts";
import { checklistOf, jobSheet, knownCodes } from "../../domain/field/job-sheet-settings.ts";
import { hairSystemSpecs } from "../../domain/inventory/hair-systems.ts";
import { recordJobUse } from "../../domain/field/job-use.ts";
import { recordPieceUse } from "../../domain/inventory/piece-use.ts";
import { tellOfLowStock } from "../../domain/inventory/stock.ts";
import { noShowReadiness, openNoShowCase } from "../../domain/no-shows/no-shows.ts";
import { refundUnserviced } from "../../domain/money/visit-given-back.ts";
import { closeOneVisit, decisionAtVisit } from "../../domain/visits/one-visit.ts";
import { closedAs } from "../../domain/visits/visit-status.ts";
import { fitsToday } from "../../policy/one-visit.ts";
import { progressOf } from "../../domain/field/job-card.ts";
import { type WorkableJob } from "../../domain/field/workable-job.ts";
import { refuse } from "../../http/errors.ts";
import { boardTimesAhead, tasksBefore } from "../../http/task-board.ts";
import { technicianOf } from "../../http/technician-session.ts";
import { timeOfUuidV7 } from "../../lib/uuidv7.ts";
import { noShowWaitEnds } from "../../policy/no-show.ts";
import { isOwnPatch } from "../../policy/own-patch.ts";
import { boundedPhoneTime } from "../../policy/phone-clock.ts";
import { inputsIn } from "../../domain/cities/city-rules.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { linkDepsOf, queueMessage } from "../../http/queue-message.ts";
import { arrivalNotice } from "../../domain/messages/visit-messages.ts";

import {
  checkinRoute,
  startRoute,
  checklistRoute,
  consumablesRoute,
  pieceRoute,
  outcomeRoute,
  noShowRoute,
} from "./jobs.routes.ts";
import { EVENT_ID_HEADER, type AcceptedSchema } from "./jobs.schemas.ts";
import {
  type Ctx,
  namedJob,
  step,
  isReplay,
  refusalOf,
  recordsOf,
  writeOf,
  refusedOf,
  resultOf,
  checkInReplayed,
} from "./jobs.record.ts";

import { outcomeBody } from "./jobs.outcome.ts";
import { registerTechJobProfile } from "./jobs.profile.ts";
import { pieceBody, tellOfUndoneFit, undoesTheFit } from "./jobs.piece.ts";
import { registerPhotographs } from "./jobs.photos.ts";
import { takesStep } from "../../policy/in-job-steps.ts";
import { keepDoorEvidence } from "../../domain/no-shows/door-evidence.ts";
import { keepCloseNotes } from "./jobs.close-notes.ts";

export function registerTechJobSteps(app: App): void {
  registerArrival(app);
  registerNoShow(app);
  registerPhotographs(app);
  registerSteps(app);
  registerTechJobProfile(app);
  registerOutcome(app);
}

/** The technician's arrival, and the start. */
function registerArrival(app: App): void {
  // Nothing is measured or recorded until the check-in may land: the job is theirs, today's, and as their phone holds it.
  // One sent again is answered from the check-in it landed as, and tells the client nothing.
  app.openapi(checkinRoute, async (c) => {
    const { deps } = c.var;
    const now = deps.now();
    const body = c.req.valid("json");
    const [job, times] = await Promise.all([namedJob(c, c.req.valid("param").id), boardTimesAhead(c)]);
    if (job === null) return refuse(c, "not_found");

    const eventId = c.req.valid("header")["x-client-event-id"];
    const claimed = body.at === undefined ? timeOfUuidV7(eventId) : new Date(body.at);
    // The rules in the job's city: its own check-in radius, where it sets one.
    const inputs = inputsIn(await opsInputs(c), job.cityRules);
    const at = boundedPhoneTime(claimed, { visitStart: job.windowStart, receivedAt: now }, inputs.phoneClock);
    const write = await writeOf({ c, job, kind: "check_in", body: { at: at.toISOString() }, phone: { at, claimed } });
    const answered = await answerBeforeLanding(c.env.DB, write);
    if (answered?.kind === "landed") return c.json(await checkInReplayed(c, job, answered.event), 200);
    if (answered !== null) return c.json(refusalOf(c, refusedOf(c, write, answered)), 409);

    const device = { lat: body.lat, lng: body.lng };
    // The steps the job holds, and the client's board, which the arrival takes a visit not begun off, are read beside
    // the arrival's measure, in the same round trip to D1.
    const by = `technician:${write.technicianId}`;
    const [measured, done, recordExits] = await Promise.all([
      measureArrival(c.env.DB, {
        appointmentId: job.id,
        personId: job.personId,
        device,
        radiusM: inputs.checkinRadiusM,
        approximateRadiusM: inputs.checkinRadiusApproximateM,
      }),
      kindsLanded(c.env.DB, job.id),
      tasksBefore(c, { person: job.personId, how: "other", by }, times),
    ]);
    c.var.log.info("technician_checked_in", {
      appointment_id: job.id,
      passed: measured.passed,
      distance_m: measured.distanceM,
      radius_m: measured.radiusM,
      waived: measured.waivedBy !== null,
    });
    const arrival: ArrivalInput = {
      appointmentId: job.id,
      technicianId: write.technicianId,
      device,
      accuracyM: body.accuracy_m ?? null,
      at,
      claimedAt: claimed,
      now,
      measured,
    };
    const answer = { distance_m: measured.distanceM, radius_m: measured.radiusM, checked_in_at: at.toISOString() };
    if (!measured.passed) {
      await recordFailedArrival(c.env.DB, arrival);
      return c.json({ passed: false, ...answer, wait_ends_at: null, accepted: null }, 200);
    }

    const checkIn: EventInput = { ...write, body: { at: at.toISOString(), distance_m: measured.distanceM } };
    const landing = await landInOrder(
      c.env.DB,
      {
        ...checkIn,
        records: await recordsOf(c, checkIn),
        withEvent: [passedArrivalStatement(c.env.DB, arrival, eventId)],
      },
      done,
    );
    if (landing.kind === "landed" && landing.replayed) {
      return c.json(await checkInReplayed(c, job, landing.event), 200);
    }
    // The board is read again, and its exits written, beside where the job stands and the client's message.
    const recorded = landing.kind === "landed" ? recordExits() : undefined;
    try {
      const landed = await resultOf(c, checkIn, landing);
      if (!landed.ok) return c.json(refusalOf(c, landed), 409);
      await tellOfArrival(c, { personId: job.personId, appointmentId: job.id, arrivedAt: at });
      const waitEndsAt = noShowWaitEnds({ at, receivedAt: now }, job.windowStart, job.type, inputs.noShowWaitMin);
      const accepted = landed.accepted;
      return c.json({ passed: true, ...answer, wait_ends_at: waitEndsAt.toISOString(), accepted }, 200);
    } finally {
      // The exits end before the answer, a failure's too: the check-in has landed whatever its message did.
      await recorded;
    }
  });

  app.openapi(startRoute, (c) => step(c, "start", () => ({})));
}

/** A no-show: the job closed with nobody home, once the wait has run out. */
function registerNoShow(app: App): void {
  // A job that changed under the phone is refused before its wait is read. The wait runs from the job's technician's
  // own check-in, so one given the job after another arrived must arrive themselves.
  app.openapi(noShowRoute, async (c) => {
    const now = c.var.deps.now();
    const job = await namedJob(c, c.req.valid("param").id);
    if (job === null) return refuse(c, "not_found");
    const write = await writeOf({ c, job, kind: "outcome", body: { outcome: "no_show" } });
    const answered = await answerBeforeLanding(c.env.DB, write);
    if (answered !== null && answered.kind !== "landed") {
      return c.json(refusalOf(c, refusedOf(c, write, answered)), 409);
    }

    const readiness = noShowReadiness(await latestArrival(c.env.DB, job), job, now, (await opsInputs(c)).noShowWaitMin);
    if (readiness.kind === "no_check_in") return refuse(c, "out_of_order");
    if (readiness.kind === "too_early") return refuse(c, "too_early_to_close");

    // The close lands first, so a job started opens no case.
    const landing = answered ?? (await landInOrder(c.env.DB, { ...write, records: await recordsOf(c, write) }));
    const landed = await resultOf(c, write, landing);
    if (!landed.ok) return c.json(refusalOf(c, landed), 409);
    // Sent under the ID of another step, it is answered as that step was, and closed nothing.
    if ((await closedAs(c.env.DB, job.id))?.outcome !== "no_show") return refuse(c, "out_of_order");
    const caseId = await openNoShowCase(c.env.DB, {
      appointmentId: job.id,
      checkIn: readiness.checkIn,
      waitStartsAt: readiness.waitStartsAt,
      waitEndsAt: readiness.waitEndsAt,
      now,
    });
    const seen = c.req.valid("json");
    await keepDoorEvidence({
      db: c.env.DB,
      bucket: c.env.CLIENT_PHOTOS,
      caseId,
      appointmentId: job.id,
      note: seen.note,
      take: seen.door_photo,
    });
    return c.json(
      {
        closed: true,
        wait_ends_at: readiness.waitEndsAt.toISOString(),
        case_id: caseId,
        accepted: landed.accepted,
      },
      200,
    );
  });
}

/** What a consumables step recorded against what the job's service expects, by the expected usage ops set. */
async function shortfallOfStep(
  db: D1Database,
  job: WorkableJob,
  items: readonly ({ code: string; quantity: number } | { name: string; quantity: number })[],
  catalogue: readonly { readonly code: string; readonly name: string }[],
): Promise<Shortfall> {
  const expected = await offeredForJob(db, await serviceOfJob(db, { id: job.id, type: job.type }), {
    id: job.id,
    today: indiaDate(job.windowStart),
    kit: job.technicianId,
  });
  // A line by name, from a phone that queued the step before codes, counts as the consumable of that name.
  const byName = new Map(catalogue.map((each) => [each.name.toLowerCase(), each.code]));
  const used = new Map<string, number>();
  for (const item of items) {
    const code = "code" in item ? item.code : byName.get(item.name.trim().toLowerCase());
    if (code !== undefined) used.set(code, (used.get(code) ?? 0) + item.quantity);
  }
  const total = items.reduce((sum, item) => sum + item.quantity, 0);
  // A consultation and fit in one visit is a fit by what was used, unless its piece step fitted nothing that day.
  if (job.oneVisit !== null) {
    const decision = await decisionAtVisit(db, job.id);
    if (decision !== null && !fitsToday(decision)) return { short: [], nothing: false };
  }
  const type = job.oneVisit === null ? job.type : "first_fit";
  return shortfallOf({ type, expected, used, total });
}

/** The steps on the card: the checklist, what was used, and the piece. */
function registerSteps(app: App): void {
  // An item ops have taken off since the phone kept the job is still one it may send.
  app.openapi(checklistRoute, (c) => {
    const { done } = c.req.valid("json");
    return step(c, "checklist", async (job) => {
      if (await ownPatchAwaited(c.env.DB, job)) return { refused: "own_patch_not_accepted" };
      const list = checklistOf(await jobSheet(c.env.DB), { type: job.type, oneVisit: job.oneVisit !== null });
      const known = knownCodes(list);
      const unknown = done.filter((item) => !known.has(item));
      return unknown.length > 0 ? { invalid: ["done"] } : { done };
    });
  });

  // By code, or by name from a phone that queued the step before codes. A retired consumable is still taken:
  // it was used. What was used comes out of the technician's kit as the step lands, once however often it does. A
  // hair system is the piece step's, never this one's, and a tool is used up by none.
  app.openapi(consumablesRoute, async (c) => {
    const ignored = await stepNotTaken(c);
    if (ignored !== null) return c.json(ignored, 202);
    const { items, short_reason: reason } = c.req.valid("json");
    let shortfall: Shortfall = { short: [], nothing: false };
    return step(
      c,
      "consumables",
      async (job) => {
        const hairSystems = await hairSystemSpecs(c.env.DB);
        const catalogue = (await allConsumables(c.env.DB)).filter(
          (consumable) => !consumable.tool && !hairSystems.has(consumable.code),
        );
        const codes = new Set(catalogue.map((consumable) => consumable.code));
        const sent = new Set(items.flatMap((item) => ("code" in item ? [item.code] : [])));
        const unknown = [...sent].filter((code) => !codes.has(code)).map((code) => `items.${code}`);
        if (unknown.length > 0) return { invalid: ["items", ...unknown] };
        shortfall = await shortfallOfStep(c.env.DB, job, items, catalogue);
        // Less than the service expects, or nothing on a visit that always uses something, is said why (ADR 0222).
        if (needsReason(shortfall) && reason === undefined) return { invalid: ["short_reason"] };
        return reason === undefined ? { items } : { items, short_reason: reason };
      },
      async (job) => {
        const { technicianId } = technicianOf(c);
        const { deps } = c.var;
        await keepShortfall(c.env.DB, {
          appointmentId: job.id,
          technicianId,
          shortfall,
          reason: reason ?? null,
          now: deps.now(),
        });
        const used = await recordJobUse(c.env.DB, { job, technicianId, now: deps.now() });
        await tellOfLowStock(c.env.DB, deps, {
          touched: [technicianId],
          lowered: used.lowered ? [technicianId] : [],
        });
      },
    );
  });

  // The hair system fitted comes out of the technician's kit as the step lands, once however often it does.
  app.openapi(pieceRoute, (c) => {
    const body = c.req.valid("json");
    // Set once the step is built: whether it takes back a fit already landed, which ops are told of once it lands.
    let undone = false;
    return step(
      c,
      "piece",
      async (job) => {
        const built = await pieceBody(c, job, body);
        if ("invalid" in built || "refused" in built) return built;
        // A step sent again is answered as it landed the first time, whatever has been recorded since.
        if (await isReplay(c, job)) return built;
        undone = await undoesTheFit(c, job, built);
        const taken = await pieceLabelTaken(c.env.DB, job, pieceStepOf(built));
        return taken === null ? built : { labelTaken: taken };
      },
      async (job) => {
        const { technicianId } = technicianOf(c);
        const { deps } = c.var;
        const day = indiaDate(job.windowStart);
        const fitted = await recordPieceUse(c.env.DB, { jobId: job.id, technicianId, now: deps.now(), day });
        await tellOfLowStock(c.env.DB, deps, {
          touched: [technicianId],
          lowered: fitted.lowered ? [technicianId] : [],
        });
        if (undone) await tellOfUndoneFit(c, job);
      },
    );
  });
}

/** The outcome that closes the job. */
function registerOutcome(app: App): void {
  // The reasons ops set, partial and lost alike; one they have taken off since the phone kept the job is still taken. A one visit closed as
  // done becomes a consultation or the product's visit, and asks Razorpay for its payment link once, however often
  // it lands: the close lands whatever Razorpay answers, and the cron asks again for a link it could not make.
  app.openapi(outcomeRoute, (c) => {
    const body = c.req.valid("json");
    return step(
      c,
      "outcome",
      (job) => outcomeBody(c, job, body),
      async (job, accepted) => {
        await keepCloseNotes(c, job, body, accepted);
        const { deps } = c.var;
        // By the close on record, never the request: one under the ID of another step is answered as that step was.
        const close = await closedAs(c.env.DB, job.id);
        if (close?.unserviced === true && isOwnPatch(job.type, job.tier)) {
          await refundUnserviced(c.env.DB, linkDepsOf(c), job.id, deps.now());
          return;
        }
        if (job.oneVisit === null || close?.outcome !== "done") return;
        await closeOneVisit(c.env.DB, linkDepsOf(c), job, deps.now());
      },
    );
  });
}

/**
 * A consultation's consumables, from a phone that queued the step before a consultation took none
 * (docs/decisions/0240-consultation-rules-and-inches.md): answered as landed, and nothing recorded or taken from the
 * kit, so no phone is stuck on a refusal. Null for a job that takes the step, and for one ops have given another
 * technician, which the step refuses as any other. For one release, then refused.
 */
async function stepNotTaken(c: Ctx): Promise<z.infer<typeof AcceptedSchema> | null> {
  const job = await namedJob(c, c.req.param("id") ?? "");
  if (job?.technicianId !== technicianOf(c).technicianId) return null;
  if (takesStep("consumables", job.type, job.oneVisit !== null)) return null;
  const { noShowWaitMin } = await opsInputs(c);
  return {
    event_id: c.req.header(EVENT_ID_HEADER) ?? "",
    replayed: false,
    write_state: "written",
    fsm_write_state: "written",
    progress: await progressOf(c.env.DB, job, noShowWaitMin),
  };
}

/**
 * The client's WhatsApp that their technician has arrived, the no-show's evidence (ADR 0047), once per visit. One
 * the queue drops, the sweeper sends; the check-in has landed either way.
 */
async function tellOfArrival(c: Ctx, input: { personId: string; appointmentId: string; arrivedAt: Date }) {
  const { arrivalNoticeMin } = await opsInputs(c);
  const messageId = await arrivalNotice(c.env.DB, { ...input, now: c.var.deps.now(), withinMin: arrivalNoticeMin });
  if (messageId === null) return;
  await queueMessage(c, messageId);
}
