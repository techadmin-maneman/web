// A one visit's hair system, from the technician's side (docs/decisions/0358-the-fit-is-paid-before-it-starts.md):
// sending the one chosen to the client to approve and pay in their own app, again for another until a piece fitted
// today has landed, and asking whether it is paid where Razorpay's word has not come. The ask comes through the phone's outbox with its event ID and is
// answered with the approval as it then stands, never an amount. A job given to another technician, called off or
// closed since says so, as any write does.

import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { offeredProducts } from "../../domain/booking/services.ts";
import { jobChangesSince, type Superseding } from "../../domain/field/job-events.ts";
import type { WorkableJob } from "../../domain/field/workable-job.ts";
import { askFitApproval, checkFitPayment, fitApprovalOf } from "../../domain/money/fit-approvals.ts";
import { decisionAtVisit } from "../../domain/visits/one-visit.ts";
import { fitsToday } from "../../policy/one-visit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { techRoute } from "../../http/session-routes.ts";
import { takeOne } from "../../domain/sign-in/rate-limit.ts";
import { technicianOf } from "../../http/technician-session.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { takesPaymentsOnline } from "../../providers/payments/index.ts";
import { FitApprovalSchema } from "../schemas/fit-approval.ts";
import { hasClosed, namedJob, refusalOf, superseded } from "./jobs.record.ts";
import { EventIdSchema, jobId } from "./jobs.schemas.ts";

const NOT_ASKED_HERE =
  "invalid_request: visit, for a visit that is no one visit, or where clients do not pay for the fit in the app yet " +
  "(PAY_BEFORE_FIT); product, for one not offered on the visit's day";
const SIGNED_IN = errorResponse(
  "session_required; device_revoked: ops revoked this phone; technician_inactive: ops switched the technician off",
);
const NO_JOB = errorResponse("not_found: no such job, or never this technician's");
const CHANGED = errorResponse(
  "superseded: the job was given to another technician or called off under the phone; already_closed: the visit " +
    "has closed",
);
const STANDING = { description: "The approval as it now stands, never an amount", ...json(FitApprovalSchema) };

const askRoute = techRoute({
  method: "post",
  path: "/api/tech/jobs/{id}/fit-approval",
  summary: "Send the hair system chosen to the client to approve and pay in their app, or another in its place",
  request: {
    params: jobId,
    headers: EventIdSchema,
    body: {
      required: true,
      ...json(
        z
          .object({ product: z.string().min(1).openapi({ description: "The first fit's service, by its tier." }) })
          .strict()
          .openapi("FitApprovalRequest"),
      ),
    },
  },
  responses: { 200: STANDING, 400: errorResponse(NOT_ASKED_HERE), 401: SIGNED_IN, 404: NO_JOB, 409: CHANGED },
});

const checkRoute = techRoute({
  method: "post",
  path: "/api/tech/jobs/{id}/fit-approval/check",
  summary: "Ask Razorpay whether the client has paid, where its word has not come",
  request: { params: jobId },
  responses: {
    200: STANDING,
    400: errorResponse(NOT_ASKED_HERE),
    401: SIGNED_IN,
    404: errorResponse("not_found: no such job, or never this technician's, or nothing asked of the client yet"),
    409: CHANGED,
    429: errorResponse("rate_limited: asked too often this hour"),
  },
});

type Ctx = Context<AppEnv>;

/** Whether a piece fitted today has landed: what it was fitted on stands, so no other hair system is asked for. */
async function fittedAlready(db: D1Database, appointmentId: string): Promise<boolean> {
  const decision = await decisionAtVisit(db, appointmentId);
  return decision !== null && fitsToday(decision);
}

/** The job, where it is still this technician's one visit and its client pays in the app; why not otherwise. */
async function oneVisitJob(c: Ctx): Promise<WorkableJob | "not_found" | "not_here" | { superseding: Superseding }> {
  const job = await namedJob(c, c.req.param("id") ?? "");
  if (job === null) return "not_found";
  const paysInApp = c.var.config.settings.payBeforeFit && takesPaymentsOnline(c.var.deps.payments);
  if (job.oneVisit === null || !paysInApp) return "not_here";
  const superseding = await jobChangesSince(c.env.DB, job, technicianOf(c).technicianId, null);
  return superseding.changed.length > 0 ? { superseding } : job;
}

export function registerTechFitApproval(app: App): void {
  app.openapi(askRoute, async (c) => {
    const job = await oneVisitJob(c);
    if (job === "not_found") return refuse(c, "not_found");
    if (job === "not_here") return refuse(c, "invalid_request", ["visit"]);
    if ("superseding" in job) return c.json(refusalOf(c, superseded(job.superseding)), 409);
    if (await hasClosed(c, job.id)) return refuse(c, "already_closed");
    const { product } = c.req.valid("json");
    const offered = await offeredProducts(c.env.DB, indiaDate(job.windowStart));
    if (!offered.some((service) => service.tier === product)) return refuse(c, "invalid_request", ["product"]);
    // Answered as it stands, not refused: a refusal would hold up the phone's queue, and the close behind it.
    const standing = await fitApprovalOf(c.env.DB, job.id);
    if (standing !== null && (await fittedAlready(c.env.DB, job.id))) return c.json(standing, 200);
    const asked = await askFitApproval(c.env.DB, {
      appointmentId: job.id,
      technicianId: technicianOf(c).technicianId,
      eventId: c.req.valid("header")["x-client-event-id"],
      product,
      now: c.var.deps.now(),
    });
    return asked === null ? refuse(c, "already_closed") : c.json(asked, 200);
  });

  app.openapi(checkRoute, async (c) => {
    const job = await oneVisitJob(c);
    if (job === "not_found") return refuse(c, "not_found");
    if (job === "not_here") return refuse(c, "invalid_request", ["visit"]);
    if ("superseding" in job) return c.json(refusalOf(c, superseded(job.superseding)), 409);
    const { deps, config } = c.var;
    const counted = { now: deps.now(), settings: config.settings };
    if (!(await takeOne(c.env.DB, "fit_check:visit", job.id, counted))) return refuse(c, "rate_limited");
    const checked = (await hasClosed(c, job.id))
      ? await fitApprovalOf(c.env.DB, job.id)
      : await checkFitPayment(c.env.DB, deps.payments, {
          appointmentId: job.id,
          hashSalt: config.settings.ipHashSalt,
          now: deps.now(),
        });
    return checked === null ? refuse(c, "not_found") : c.json(checked, 200);
  });
}
