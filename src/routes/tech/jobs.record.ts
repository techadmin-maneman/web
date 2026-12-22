// Recording a technician's step (./jobs.steps.ts): the job it names, the write it carries, landing it once
// with what its step records, and the answer, accepted or refused.

import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppEnv } from "../../http/context.ts";
import { arrivalOfEvent } from "../../domain/visits/check-ins.ts";
import {
  closedAt,
  eventByClientId,
  landJobEvent,
  wasTechniciansJob,
  type EventInput,
  type JobEvent,
  type Landing,
  type MovedTo,
  type Superseding,
} from "../../domain/field/job-events.ts";
import { jobRecordOf, type LandingStep } from "../../domain/field/job-record.ts";
import { type PieceField } from "../../domain/inventory/pieces.ts";
import { progressOf } from "../../domain/field/job-card.ts";
import { workableJob, type WorkableJob } from "../../domain/field/workable-job.ts";
import { clientMadeLate } from "../../domain/dispatch/late-for-next.ts";
import { errorBody, type ErrorResponse, refuse } from "../../http/errors.ts";
import { boardTimesAhead, tasksBefore } from "../../http/task-board.ts";
import { technicianOf } from "../../http/technician-session.ts";
import { timeOfUuidV7 } from "../../lib/uuidv7.ts";
import { type JobEventKind } from "../../policy/in-job-steps.ts";
import { type TaskExitHow } from "../../policy/tasks.ts";
import { noShowWaitEnds } from "../../policy/no-show.ts";
import { boundedPhoneTime } from "../../policy/phone-clock.ts";
import { inputsIn } from "../../domain/cities/city-rules.ts";
import { opsInputs } from "../../http/ops-inputs.ts";

import { EVENT_ID_HEADER, JOB_STARTS_AT_HEADER, AcceptedSchema, CheckInSchema } from "./jobs.schemas.ts";

export type Ctx = Context<AppEnv>;

/**
 * The job a write names, while it is or was this technician's: one moved to someone else is answered `superseded`,
 * with what changed, so the phone can tell them. Any other job is not found, and nothing of it is answered.
 */
export async function namedJob(c: Ctx, id: string): Promise<WorkableJob | null> {
  const job = await workableJob(c.env.DB, id);
  if (job === null) return null;
  return (await wasTechniciansJob(c.env.DB, job, technicianOf(c).technicianId)) ? job : null;
}

/**
 * What a step's handler returns: the event's body, the fields that were wrong, the piece label already on record, by
 * its field, or what the client has still to do first: approve and pay for a one visit's hair system, or accept the line
 * on a patch we did not supply.
 */
export type StepBody =
  | Record<string, unknown>
  | { invalid: string[] }
  | { labelTaken: PieceField }
  | { refused: "not_paid" | "own_patch_not_accepted" };

/** The steps that clear tasks of the client's, and how each exit says it went. */
const CLEARS_TASKS: Partial<Record<JobEventKind, TaskExitHow>> = { start: "other", outcome: "visit_done" };

/**
 * What a step that clears tasks needs before their boards are read, read beside the job itself: the board's times, and
 * the next visit's client whom an add-on added late made late. Null for a step that clears none.
 */
async function clearingAhead(c: Ctx, jobId: string, kind: JobEventKind) {
  const how = CLEARS_TASKS[kind];
  if (how === undefined) return null;
  const [times, late] = await Promise.all([boardTimesAhead(c), clientMadeLate(c.env.DB, jobId, c.var.deps.now())]);
  return { how, times, late };
}

/**
 * What records the tasks a step clears, by this technician: the client's own, and the task of the next visit's client
 * that an add-on added late made, where that is another client.
 */
async function tasksBeforeStep(
  c: Ctx,
  job: WorkableJob,
  ahead: Awaited<ReturnType<typeof clearingAhead>>,
): Promise<() => Promise<void>> {
  if (ahead === null) return () => Promise.resolve();
  const { how, times, late } = ahead;
  const by = `technician:${technicianOf(c).technicianId}`;
  const people = late === null || late === job.personId ? [job.personId] : [job.personId, late];
  const records = await Promise.all(people.map((person) => tasksBefore(c, { person, how, by }, times)));
  return async () => {
    await Promise.all(records.map((record) => record()));
  };
}

/**
 * One in-job step: check it, land it once, and record what it does with the event.
 * What a step keeps of its own, `afterRecorded` does once it has landed, first time
 * or replayed, told which; called again, it changes nothing it kept the first time.
 * A step that begins or closes the visit records each of the client's tasks it cleared, by this technician.
 */
export async function step(
  c: Ctx,
  kind: JobEventKind,
  build: (job: WorkableJob) => StepBody | Promise<StepBody>,
  afterRecorded?: (job: WorkableJob, accepted: z.infer<typeof AcceptedSchema>) => Promise<void>,
) {
  const id = c.req.param("id") ?? "";
  const [job, ahead] = await Promise.all([namedJob(c, id), clearingAhead(c, id, kind)]);
  if (job === null) return refuse(c, "not_found");
  const built = await build(job);
  if ("invalid" in built && Array.isArray(built.invalid)) {
    return refuse(c, "invalid_request", built.invalid);
  }
  if ("labelTaken" in built && typeof built.labelTaken === "string") {
    return refuse(c, "piece_code", [built.labelTaken]);
  }
  if ("refused" in built && (built.refused === "not_paid" || built.refused === "own_patch_not_accepted")) {
    return refuse(c, built.refused);
  }
  const before = tasksBeforeStep(c, job, ahead);
  const write = await writeOf({ c, job, kind, body: built });
  // Where the step does nothing more once it lands, the board is read again beside where the job then stands.
  const landing = await recordStep(c, write, { before, thenRecord: afterRecorded === undefined });
  if (!landing.ok) return c.json(refusalOf(c, landing), 409);
  if (afterRecorded !== undefined) {
    await afterRecorded(job, landing.accepted);
    const recordExits = await before;
    await recordExits();
  }
  return c.json(landing.accepted, 202);
}

/** Whether this step's event ID has already landed on the job. */
export async function isReplay(c: Ctx, job: WorkableJob): Promise<boolean> {
  const eventId = c.req.header(EVENT_ID_HEADER) ?? "";
  return (await eventByClientId(c.env.DB, job.id, eventId)) !== null;
}

/** What landing an event came to: the write, or the 409 the route answers. */
type StepResult =
  | { readonly ok: true; readonly accepted: z.infer<typeof AcceptedSchema> }
  | {
      readonly ok: false;
      readonly code:
        "superseded" | "out_of_order" | "not_today" | "already_started" | "already_closed" | "too_early_to_arrive";
      readonly fields?: string[];
      /** On a job given to another technician: whom, by first name, and when (docs/open-points.md, item 92). */
      readonly moved?: MovedTo;
      /** On a check-in or a start too early: the earliest moment the job takes one. */
      readonly earliest?: Date;
    };

/** The 409 of a job that changed under the phone: what changed, and whom it went to where that is to be said. */
export function superseded(superseding: Superseding): Extract<StepResult, { ok: false }> {
  const fields = [...superseding.changed];
  if (superseding.moved === null) return { ok: false, code: "superseded", fields };
  return { ok: false, code: "superseded", fields, moved: superseding.moved };
}

/**
 * A refused write's 409: its code and fields; for a job given to another technician, whom and when; and for a
 * check-in or a start too early, when the job takes one.
 */
export function refusalOf(c: Ctx, refused: Extract<StepResult, { ok: false }>): ErrorResponse {
  const body = errorBody(refused.code, c.var.requestId, refused.fields);
  if (refused.moved !== undefined) return { error: { ...body.error, moved: refused.moved } };
  if (refused.earliest !== undefined) return { error: { ...body.error, earliest_at: refused.earliest.toISOString() } };
  return body;
}

/** What the write's step records, written with the event (src/domain/field/job-record.ts). */
export async function recordsOf(c: Ctx, write: EventInput): Promise<D1PreparedStatement[]> {
  const step: LandingStep = {
    visit: write.job,
    kind: write.kind,
    body: write.body,
    occurredAt: write.occurredAt,
    now: write.now,
  };
  return jobRecordOf(c.env.DB, step);
}

/**
 * The write a request carries: whose, from which phone, its event ID, and the job's start as the phone holds it. Its
 * time is the phone's, within bounds: the check-in passes its own, and any other write's comes from its event ID.
 */
export async function writeOf({
  c,
  job,
  kind,
  body,
  phone,
}: {
  c: Ctx;
  job: WorkableJob;
  kind: JobEventKind;
  body: Record<string, unknown>;
  phone?: { at: Date; claimed: Date | null };
}): Promise<EventInput> {
  const { technicianId, deviceRowId } = technicianOf(c);
  const now = c.var.deps.now();
  const eventId = c.req.header(EVENT_ID_HEADER) ?? "";
  const heldStart = c.req.header(JOB_STARTS_AT_HEADER);
  const { phoneClock } = await opsInputs(c);
  const bounds = { visitStart: job.windowStart, receivedAt: now };
  return {
    job,
    technicianId,
    deviceRowId,
    eventId,
    kind,
    body,
    occurredAt: phone?.at ?? boundedPhoneTime(timeOfUuidV7(eventId), bounds, phoneClock),
    claimedAt: phone === undefined ? timeOfUuidV7(eventId) : phone.claimed,
    expectedStart: heldStart === undefined ? null : new Date(heldStart),
    now,
    phoneClock,
  };
}

/**
 * Records one event, and the step's work, in one batch, once the board's look before it has ended; then, where asked,
 * the exits of the tasks it cleared.
 */
async function recordStep(
  c: Ctx,
  write: EventInput,
  { before, thenRecord }: { readonly before: Promise<() => Promise<void>>; readonly thenRecord: boolean },
): Promise<StepResult> {
  const landing = await landJobEvent(c.env.DB, { ...write, records: await recordsOf(c, write), readFirst: before });
  const recordExits = await before;
  const [result] = await Promise.all([
    resultOf(c, write, landing),
    thenRecord && landing.kind === "landed" ? recordExits() : undefined,
  ]);
  return result;
}

type Refusal = Exclude<Landing, { kind: "landed" }>;

/** The 409 of a write that may not land. */
export function refusedOf(c: Ctx, write: EventInput, refusal: Refusal): Extract<StepResult, { ok: false }> {
  if (refusal.kind === "superseded") {
    c.var.log.info("job_event_superseded", {
      appointment_id: write.job.id,
      kind: write.kind,
      changed: refusal.changed,
    });
    return superseded(refusal);
  }
  if (refusal.kind === "out_of_order") return { ok: false, code: "out_of_order", fields: [refusal.needs] };
  if (refusal.kind === "too_early") return { ok: false, code: "too_early_to_arrive", earliest: refusal.earliest };
  return { ok: false, code: refusal.kind };
}

/** What landing a write came to: accepted, with where the job stands now, or refused. */
export async function resultOf(c: Ctx, write: EventInput, landing: Landing): Promise<StepResult> {
  if (landing.kind !== "landed") return refusedOf(c, write, landing);
  return { ok: true, accepted: await acceptedOf(c, write.job, landing.event, landing.replayed) };
}

async function acceptedOf(
  c: Ctx,
  job: WorkableJob,
  event: JobEvent,
  replayed: boolean,
): Promise<z.infer<typeof AcceptedSchema>> {
  const { noShowWaitMin } = await opsInputs(c);
  return {
    event_id: event.eventId,
    replayed,
    write_state: event.writeState,
    fsm_write_state: event.writeState,
    progress: await progressOf(c.env.DB, job, noShowWaitMin),
  };
}

/**
 * A check-in sent again, answered from the row it landed as, so nothing is measured, recorded or told again. One that
 * landed before its row named its event is answered from where the job stands.
 */
export async function checkInReplayed(
  c: Ctx,
  job: WorkableJob,
  event: JobEvent,
): Promise<z.infer<typeof CheckInSchema>> {
  const { noShowWaitMin, checkinRadiusM } = inputsIn(await opsInputs(c), job.cityRules);
  const accepted = await acceptedOf(c, job, event, true);
  const arrival = await arrivalOfEvent(c.env.DB, event.id);
  if (arrival === null) {
    const { progress } = accepted;
    return {
      passed: true,
      distance_m: progress.distance_m,
      radius_m: checkinRadiusM,
      checked_in_at: event.occurredAt,
      wait_ends_at: progress.wait_ends_at,
      accepted,
    };
  }
  return {
    passed: true,
    distance_m: arrival.distanceM,
    radius_m: arrival.radiusM,
    checked_in_at: arrival.at.toISOString(),
    wait_ends_at: noShowWaitEnds(arrival, job.windowStart, job.type, noShowWaitMin).toISOString(),
    accepted,
  };
}

/** Whether the job has closed: an outcome landed, or ops closed it by hand. */
export async function hasClosed(c: Ctx, appointmentId: string): Promise<boolean> {
  return (await closedAt(c.env.DB, appointmentId)) !== null;
}
