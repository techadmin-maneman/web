// The outcome step's body (./jobs.steps.ts): done, with what a consultation's client said and picked, or partly done
// for one of ops' reasons (docs/decisions/0247-the-steps-left.md). A reason ops have taken off since the phone kept the
// job is still taken.

import { z } from "@hono/zod-openapi";
import { profileTakenAt } from "../../domain/clients/profile-taken.ts";
import { offeredProducts } from "../../domain/booking/services.ts";
import { OutcomeRequestSchema } from "../../domain/field/job-event-bodies.ts";
import { jobSheet, knownCodes } from "../../domain/field/job-sheet-settings.ts";
import { type WorkableJob } from "../../domain/field/workable-job.ts";
import { kindsLanded } from "../../domain/field/job-events.ts";
import { anglesHeld } from "../../domain/field/tech-photos.ts";
import { decisionAtVisit } from "../../domain/visits/one-visit.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { CANNOT_SERVICE, NO_PIECE, takesStep } from "../../policy/in-job-steps.ts";
import { isOwnPatch } from "../../policy/own-patch.ts";
import { fitsToday } from "../../policy/one-visit.ts";
import { closesFit, needsSignOff } from "../../policy/sign-off.ts";
import { signOffOf } from "../../domain/field/sign-offs.ts";
import { type Ctx, hasClosed, type StepBody } from "./jobs.record.ts";

type OutcomeBody = z.infer<typeof OutcomeRequestSchema>;

/** The product a one visit's piece step booked for another day; null for one fitted, declined or still to decide. */
async function bookedLater(c: Ctx, job: WorkableJob): Promise<string | null> {
  if (job.oneVisit === null) return null;
  const decision = await decisionAtVisit(c.env.DB, job.id);
  return decision !== null && "fit_later" in decision ? decision.product : null;
}

/**
 * A one visit whose fit the client booked for another day: going ahead, with the product its piece step chose as their
 * pick, whether or not the close names it. Nothing where the visit was not booked for later; null for a close that
 * contradicts its piece step.
 */
async function laterPick(
  c: Ctx,
  job: WorkableJob,
  goingAhead: boolean,
  product: string | undefined,
): Promise<{ product?: string } | null> {
  const later = await bookedLater(c, job);
  if (later === null) return product === undefined ? {} : null;
  if (!goingAhead || (product !== undefined && product !== later)) return null;
  return { product: later };
}

/**
 * A consultation's pick from Options, kept with a client going ahead: one of the products offered on the visit's day;
 * a one visit's is its fit booked for later. Nothing where none was picked; null for a pick refused, as one on any
 * other visit, on a client not going ahead, or of a product not offered.
 */
async function pickOf(
  c: Ctx,
  job: WorkableJob,
  goingAhead: boolean,
  product: string | undefined,
): Promise<{ product?: string } | null> {
  if (job.oneVisit !== null) return laterPick(c, job, goingAhead, product);
  if (product === undefined) return {};
  if (job.type !== "consultation" || !goingAhead) return null;
  const offered = await offeredProducts(c.env.DB, indiaDate(job.windowStart));
  return offered.some((each) => each.tier === product) ? { product } : null;
}

/** A close done: as said, with a yes and its pick, or a no and why. */
async function doneBody(c: Ctx, job: WorkableJob, body: Extract<OutcomeBody, { outcome: "done" }>): Promise<StepBody> {
  if (body.lost_reason === undefined) {
    if (body.going_ahead === undefined)
      return body.product === undefined ? { outcome: "done" } : { invalid: ["product"] };
    const picked = await pickOf(c, job, body.going_ahead, body.product);
    return picked === null ? { invalid: ["product"] } : { outcome: "done", going_ahead: body.going_ahead, ...picked };
  }
  if (body.product !== undefined) return { invalid: ["product"] };
  // A client who booked the fit for later is going ahead: a reason they are not contradicts the piece step.
  if ((await bookedLater(c, job)) !== null) return { invalid: ["lost_reason"] };
  const lost = knownCodes((await jobSheet(c.env.DB)).lostReasons);
  return lost.has(body.lost_reason)
    ? { outcome: "done", lost_reason: body.lost_reason, going_ahead: false }
    : { invalid: ["lost_reason"] };
}

/**
 * Whether the fit may close done: one that needs the client's sign-off (src/policy/sign-off.ts) only once they have
 * signed, or the technician has recorded that they declined (docs/decisions/0254-client-signs-off-the-fit.md).
 */
async function signOffLetsClose(c: Ctx, job: WorkableJob): Promise<boolean> {
  if (!c.var.config.settings.clientSignOff) return true;
  const decision = job.oneVisit === null ? null : await decisionAtVisit(c.env.DB, job.id);
  const oneVisit = job.oneVisit === null ? null : { fitsToday: decision !== null && fitsToday(decision) };
  if (!needsSignOff(job.type, oneVisit)) return true;
  return closesFit((await signOffOf(c.env.DB, job.id))?.state ?? null);
}

/** "Can't fit today": a fit closed from its piece step, with why where the phone asked (docs/decisions/0270-the-design-checks-api-side.md). */
async function cannotFitBody(
  c: Ctx,
  job: WorkableJob,
  body: Extract<OutcomeBody, { outcome: "partial" }>,
): Promise<StepBody> {
  if (body.reason !== NO_PIECE || !takesStep("piece", job.type, job.oneVisit !== null)) {
    return { invalid: ["cannot_fit"] };
  }
  const why = body.not_fitted_reason;
  if (why === undefined) return { outcome: "partial", reason: NO_PIECE, cannot_fit: true };
  const known = knownCodes((await jobSheet(c.env.DB)).notFittedReasons);
  return known.has(why)
    ? { outcome: "partial", reason: NO_PIECE, cannot_fit: true, not_fitted_reason: why }
    : { invalid: ["not_fitted_reason"] };
}

/**
 * "Can't be serviced": a service of their own patch closed at its checklist, before its tasks are done, once its
 * photograph has reached us.
 */
async function cannotServiceBody(c: Ctx, job: WorkableJob, reason: string): Promise<StepBody> {
  const serviced = async () => (await kindsLanded(c.env.DB, job.id)).has("checklist");
  if (reason !== CANNOT_SERVICE || !isOwnPatch(job.type, job.tier) || (await serviced())) {
    return { invalid: ["cannot_service"] };
  }
  const photographed = (await anglesHeld(c.env.DB, job.id, "after")).includes("hair");
  return photographed ? { outcome: "partial", reason: CANNOT_SERVICE, cannot_service: true } : { invalid: ["photo"] };
}

/**
 * Whether the visit still owes the client's profile and their patch's details: a service of a patch we did not supply,
 * worked on, does not close without them (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md).
 */
async function owesProfile(c: Ctx, job: WorkableJob, body: OutcomeBody): Promise<boolean> {
  if (!isOwnPatch(job.type, job.tier) || (body.outcome === "partial" && body.cannot_service === true)) return false;
  // One closed already is answered as it was, by a phone sending its close again.
  return (await profileTakenAt(c.env.DB, job.id)) === null && !(await hasClosed(c, job.id));
}

/**
 * The close as it is kept, or the fields refused: `sign_off` for a fit closed done before its sign-off, `profile` for a
 * service of their own patch closed before its profile.
 */
export async function outcomeBody(c: Ctx, job: WorkableJob, body: OutcomeBody): Promise<StepBody> {
  const built = await closeBody(c, job, body);
  if ("invalid" in built || !(await owesProfile(c, job, body))) return built;
  return { invalid: ["profile"] };
}

async function closeBody(c: Ctx, job: WorkableJob, body: OutcomeBody): Promise<StepBody> {
  if (body.outcome === "done") {
    return (await signOffLetsClose(c, job)) ? doneBody(c, job, body) : { invalid: ["sign_off"] };
  }
  if (body.cannot_fit === true) return cannotFitBody(c, job, body);
  if (body.cannot_service === true) return cannotServiceBody(c, job, body.reason);
  if (body.not_fitted_reason !== undefined) return { invalid: ["not_fitted_reason"] };
  // A consultation closes done, going ahead or not (docs/decisions/0268-the-visits-design-check.md).
  if (job.type === "consultation" && job.oneVisit === null) return { invalid: ["outcome"] };
  // An ops reason coded as "Can't be serviced" is none: that close gives the money back, on its own terms above.
  const known = knownCodes((await jobSheet(c.env.DB)).partialReasons);
  if (body.reason === CANNOT_SERVICE || !known.has(body.reason)) return { invalid: ["reason"] };
  return { outcome: "partial", reason: body.reason };
}
