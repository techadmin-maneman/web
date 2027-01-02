// A job assigned or moved on the dispatch board, and a client called who had not heard of a move (./dispatch.ts).
//
// Both writes run the clash check, then move the visit and message the client
// with their new window, in one batch. A visit the technician has begun is not
// moved, unless they have only checked in
// and ops choose to clear their check-in. "The client's payment carries over and
// they are never charged for a move ops make", so no amount appears anywhere
// below.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import { json } from "../../http/openapi.ts";
import type { Context } from "hono";
import { BOOKING_WINDOWS } from "../../config/scheduling.ts";
import { type MoveInput, moveFromTheBoard, moveJob, recordToldByPhone } from "../../domain/dispatch/dispatch.ts";
import { proposeMove, withdrawProposal } from "../../domain/dispatch/move-proposals.ts";
import type { AuditEntry } from "../../domain/platform/audit.ts";
import { actorOf } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorBody, errorResponse, refuse } from "../../http/errors.ts";
import { queueMessage } from "../../http/queue-message.ts";
import { withinRouteReach } from "../../http/staff-access.ts";
import { REASON_MAX_CHARS } from "../../policy/decision-reasons.ts";
import { CLIENT_NOTICES, MOVE_REASONS } from "../../policy/dispatch.ts";

/**
 * The job as the board the move was made from showed it. If either differs from the job now, another ops user
 * has moved it since, and nothing is written.
 */
const EXPECTED = {
  expected_technician_id: z
    .union([z.uuid(), z.null()])
    .openapi({ description: "The technician the board showed the job with; null for a job in the tray." }),
  expected_starts_at: z.iso.datetime().openapi({ description: "The start the board showed the job with." }),
};

const STARTS_AT = {
  starts_at: z.iso.datetime().optional().openapi({
    description:
      "The start it goes to, in place of a date and window. With a date and window instead, it goes to the window's earliest start the technician's day has room for; with neither, it keeps its start.",
  }),
};

const BLACKOUT_REASON = {
  blackout_reason: z.string().trim().min(1).max(REASON_MAX_CHARS).optional().openapi({
    description:
      "Why the visit goes onto a day ops blacked out, as ops typed it: kept with the move, blanked if the client is erased. Without it, a move onto a blacked-out day answers 409 blackout. Ignored for any other day.",
  }),
};

const AssignRequestSchema = z
  .object({
    appointment_id: z.uuid(),
    technician_id: z.uuid(),
    date: z.iso.date().optional(),
    window: z.enum(BOOKING_WINDOWS).optional(),
    ...STARTS_AT,
    reason: z.enum(MOVE_REASONS),
    ...EXPECTED,
    ...BLACKOUT_REASON,
  })
  .strict()
  .openapi("DispatchAssignRequest");
const MoveRequestSchema = z
  .object({
    appointment_id: z.uuid(),
    technician_id: z.uuid().optional().openapi({ description: "Left out keeps the technician it has." }),
    date: z.iso.date().optional(),
    window: z.enum(BOOKING_WINDOWS).optional(),
    ...STARTS_AT,
    reason: z.enum(MOVE_REASONS),
    ...EXPECTED,
    ...BLACKOUT_REASON,
    clear_check_in: z.literal(true).optional().openapi({
      description:
        "Ops were warned that the technician has checked in, and move the visit anyway: their check-in is cleared, and they check in again at the new time. The audit log names who chose it. Without it, a visit they have checked in at answers 409 in_progress.",
    }),
  })
  .strict()
  .openapi("DispatchMoveRequest");
const MovedSchema = z
  .object({
    move_id: z.uuid(),
    client_notice: z.enum(CLIENT_NOTICES).openapi({
      description:
        "messaged: the new window was queued to go on WhatsApp; call: the client said no to WhatsApp about their visits, so ops call them, and a task waits until they say they have; unchanged: only the technician changed, so there was nothing to tell.",
    }),
  })
  .strict()
  .openapi("DispatchMoved");

const assignRoute = opsRoute({
  method: "post",
  path: "/api/dispatch/assign",
  summary: "Put a job on a technician, with a reason. The clash check runs before anything is written",
  request: { body: { required: true, ...json(AssignRequestSchema) } },
  responses: {
    200: { description: "Assigned", ...json(MovedSchema) },
    400: errorResponse("invalid_request: fields names technician_id for one not in the caller's cities"),
    404: errorResponse("not_found: no such live job in the caller's cities"),
    409: errorResponse(
      "past_day: the day has gone; window_passed: the start, or every start in today's window, has passed; clash: the technician already has a visit at that time, or a hold or another move took it after it was checked; on_leave: they are away that day, or do not work it; back_to_back: they took the client's visit just before or just after this one, and a technician never takes two in a row; does_not_fit: the technician's day has no room for the visit there, with its drives, at a start still ahead; blackout: ops blacked the day out, and no blackout_reason came; other_city: the technician works in another city than the visit, or in none; not_trained: a first fit or a replacement, to a technician not trained to fit; in_training: to a technician still in training; switched_off: to a technician switched off, the visit's own included; superseded: the job is not as the board showed it, and fields names what changed (technician, time, or moving: another move of it is being written); in_progress: a technician has begun the visit",
    ),
  },
});

const moveRoute = opsRoute({
  method: "post",
  path: "/api/dispatch/move",
  summary: "Move a job to another technician, day or window, with a reason. The client is never charged",
  request: { body: { required: true, ...json(MoveRequestSchema) } },
  responses: {
    200: { description: "Moved, and the client told", ...json(MovedSchema) },
    400: errorResponse(
      "invalid_request, including a move to the technician and start the job already has, or to a technician not in the caller's cities",
    ),
    404: errorResponse("not_found: no such live job in the caller's cities"),
    409: errorResponse(
      "past_day; window_passed; clash; on_leave; back_to_back; does_not_fit; blackout; other_city: the technician works in another city than the visit, or in none; not_trained: a first fit or a replacement, to a technician not trained to fit; in_training: to a technician still in training; switched_off: to a technician switched off, the visit's own included; superseded, with what changed in fields; in_progress: the technician has begun the visit. One they have only checked in at moves with clear_check_in; one they have started or closed stays where it is. ask_the_client: a client's visit to another day they did not ask for, which POST /api/dispatch/propose asks of them",
    ),
  },
});

const toldRoute = opsRoute({
  method: "post",
  path: "/api/dispatch/moves/{id}/told",
  summary: "Ops called the client about a move they had not heard of; its task leaves the board",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    200: { description: "Recorded", ...json(z.object({ told: z.literal(true) }).strict()) },
    404: errorResponse("not_found: no move of a live visit in the caller's cities whose client is still to be told"),
  },
});

const ProposedSchema = z
  .object({
    proposal_id: z.uuid(),
    client_notice: z.enum(["messaged", "call"]).openapi({
      description:
        "messaged: the client was sent the proposal on WhatsApp; call: they said no to WhatsApp about their " +
        "visits, so ops call them, and they accept it in the app.",
    }),
  })
  .strict()
  .openapi("DispatchProposed");

const proposeRoute = opsRoute({
  method: "post",
  path: "/api/dispatch/propose",
  summary:
    "Ask the client to confirm a move to another day: the move's checks run, and the visit stays where it is until the client accepts (ADR 0115)",
  request: { body: { required: true, ...json(MoveRequestSchema) } },
  responses: {
    200: { description: "Asked", ...json(ProposedSchema) },
    400: errorResponse(
      "invalid_request: the move keeps the visit's day (fields: date), names a technician not in the caller's cities, or the visit has no client",
    ),
    404: errorResponse("not_found: no such live job in the caller's cities"),
    409: errorResponse(
      "the move's checks, as POST /api/dispatch/move answers them: past_day; window_passed; clash; on_leave; back_to_back; does_not_fit; blackout; other_city; not_trained; in_training; switched_off; superseded, with what changed in fields; in_progress",
    ),
  },
});

const withdrawRoute = opsRoute({
  method: "post",
  path: "/api/dispatch/proposals/{id}/withdraw",
  summary: "Take back a move to another day the client has not yet accepted",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    204: { description: "Taken back" },
    404: errorResponse("not_found: no open proposal of a visit in the caller's cities"),
  },
});

export function registerOpsDispatchMoves(app: App): void {
  app.openapi(proposeRoute, (c) => propose(c, c.req.valid("json")));

  app.openapi(withdrawRoute, async (c) => {
    const { id } = c.req.valid("param");
    if (!(await withinRouteReach(c, "move_proposal", id))) return refuse(c, "not_found");
    const withdrawn = await withdrawProposal(c.env.DB, {
      proposalId: id,
      audit: {
        surface: "ops",
        actor: actorOf(c),
        action: "dispatch.proposal_withdrawn",
        subject: { kind: "move_proposal", id },
        requestId: c.var.requestId,
      },
      now: c.var.deps.now(),
    });
    if (!withdrawn) return refuse(c, "not_found");
    return c.body(null, 204);
  });

  app.openapi(assignRoute, (c) => write(c, c.req.valid("json")));

  app.openapi(moveRoute, (c) => write(c, c.req.valid("json")));

  app.openapi(toldRoute, async (c) => {
    const { requestId, deps } = c.var;
    const { id } = c.req.valid("param");
    if (!(await withinRouteReach(c, "move", id))) return refuse(c, "not_found");
    const actor = actorOf(c);
    const recorded = await recordToldByPhone(c.env.DB, {
      moveId: id,
      actor: actor.id,
      audit: {
        surface: "ops",
        actor,
        action: "dispatch.client_told",
        subject: { kind: "dispatch_move", id },
        requestId,
      },
      now: deps.now(),
    });
    if (!recorded) return refuse(c, "not_found");
    return c.json({ told: true as const }, 200);
  });
}

type MoveRequest = z.infer<typeof MoveRequestSchema>;
/** The technician a job goes to: one in the caller's cities, or the one the board showed it with. */
async function mayGoTo(c: Context<AppEnv>, request: MoveRequest): Promise<boolean> {
  const named = request.technician_id;
  if (named === undefined || named === request.expected_technician_id) return true;
  return withinRouteReach(c, "technician", named);
}

/** The audit entry for clearing the technician's check-in, under whoever chose it; null for an ordinary move. */
function checkInClearedBy(c: Context<AppEnv>, request: MoveRequest): AuditEntry | null {
  if (request.clear_check_in !== true) return null;
  return {
    surface: "ops",
    actor: actorOf(c),
    action: "dispatch.check_in_cleared",
    subject: { kind: "appointment", id: request.appointment_id },
    requestId: c.var.requestId,
  };
}

/** A move as ops asked for it from the board. */
function inputOf(c: Context<AppEnv>, request: MoveRequest): MoveInput {
  return {
    appointmentId: request.appointment_id,
    technicianId: request.technician_id ?? null,
    date: request.date ?? null,
    window: request.window ?? null,
    startsAt: request.starts_at === undefined ? null : new Date(request.starts_at),
    reason: request.reason,
    actor: actorOf(c).id,
    expected: { technicianId: request.expected_technician_id, startsAt: request.expected_starts_at },
    clearCheckIn: checkInClearedBy(c, request),
    blackoutReason: request.blackout_reason ?? null,
    audit: {
      surface: "ops",
      actor: actorOf(c),
      action: "dispatch.move",
      subject: { kind: "appointment", id: request.appointment_id },
      requestId: c.var.requestId,
    },
  };
}

type Refused = Exclude<Awaited<ReturnType<typeof moveJob>>, { readonly kind: "moved" }>;

/** A move's checks that did not pass, answered alike from moving and from proposing. */
function refusedMove(c: Context<AppEnv>, outcome: Refused) {
  if (outcome.kind === "not_found") return refuse(c, "not_found");
  if (outcome.kind === "superseded") return refuse(c, "superseded", outcome.changed);
  if (outcome.kind === "in_progress") return refuse(c, "in_progress");
  if (outcome.kind === "nothing_to_move")
    return refuse(c, "invalid_request", ["technician_id", "date", "window", "starts_at"]);
  if (outcome.kind === "no_technician") return refuse(c, "invalid_request", ["technician_id"]);
  return c.json(errorBody(outcome.reason, c.var.requestId), 409);
}

/** A move to another day, asked of the client rather than made. */
async function propose(c: Context<AppEnv>, request: MoveRequest) {
  if (!(await withinRouteReach(c, "visit", request.appointment_id))) return refuse(c, "not_found");
  if (!(await mayGoTo(c, request))) return refuse(c, "not_found");
  const input = inputOf(c, request);
  const now = c.var.deps.now();
  const audit = (proposalId: string) => ({
    surface: "ops" as const,
    actor: actorOf(c),
    action: "dispatch.move_proposed" as const,
    subject: { kind: "appointment", id: input.appointmentId },
    requestId: c.var.requestId,
    detail: { proposal_id: proposalId, reason: input.reason },
  });
  const notify = (messageId: string) => queueMessage(c, messageId);
  const outcome = await proposeMove(c.env.DB, { notify, audit }, input, now);
  if (outcome.kind === "same_day") return refuse(c, "invalid_request", ["date"]);
  if (outcome.kind !== "proposed") return refusedMove(c, outcome);
  c.var.log.info("dispatch_move_proposed", { appointment_id: input.appointmentId, proposal_id: outcome.proposalId });
  return c.json({ proposal_id: outcome.proposalId, client_notice: outcome.clientNotice }, 200);
}

/** Assigning and moving are the same write; only what ops change differs. */
async function write(c: Context<AppEnv>, request: MoveRequest) {
  const { deps, log } = c.var;
  if (!(await withinRouteReach(c, "visit", request.appointment_id))) {
    return refuse(c, "not_found");
  }
  if (!(await mayGoTo(c, request))) return refuse(c, "not_found");

  const input = inputOf(c, request);
  const notify = (messageId: string) => queueMessage(c, messageId);
  const outcome = await moveFromTheBoard(c.env.DB, { notify }, input, deps.now());

  if (outcome.kind === "ask_the_client") return refuse(c, "ask_the_client");
  if (outcome.kind !== "moved") return refusedMove(c, outcome);
  log.info("dispatch_moved", { appointment_id: input.appointmentId, move_id: outcome.moveId, reason: input.reason });
  return c.json({ move_id: outcome.moveId, client_notice: outcome.clientNotice }, 200);
}
