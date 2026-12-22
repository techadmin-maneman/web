// Ops changing a client's visit from the console, on the ops surface behind Access.
//
// A cancel is free to the client unless ops apply the client's own late terms (src/policy/moving-a-visit.ts). Each is
// audited in the batch that makes it (ADR 0031), with codes and amounts; ops' reason is kept with the change. Both keep
// to the caller's cities: a visit elsewhere is answered as one that does not exist.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { VISIT_TYPES } from "../../config/visit-types.ts";
import type { AuditEntry } from "../../domain/platform/audit.ts";
import { waiveCheckIn } from "../../domain/visits/check-ins.ts";
import { clientMadeLate } from "../../domain/dispatch/late-for-next.ts";
import { closeByHand, fitAskedOf, personOfVisit } from "../../domain/visits/hand-close.ts";
import {
  changeableVisitFor,
  changeTerms,
  opsCancelTerms,
  termsInForce,
  type ChangeTerms,
} from "../../domain/visits/visit-changes.ts";
import { cancelVisit, type OpsCancel } from "../../domain/visits/visit-cancel.ts";
import { actorOf } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorBody, errorResponse, refuse } from "../../http/errors.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { json } from "../../http/openapi.ts";
import { linkDepsOf, queueMessage } from "../../http/queue-message.ts";
import { withinRouteReach } from "../../http/staff-access.ts";
import { clearingTasks } from "../../http/task-board.ts";
import { REASON_MAX_CHARS } from "../../policy/decision-reasons.ts";

const visitParams = z.object({ id: z.uuid().openapi({ description: "The visit's ID." }) });

const NoticeSchema = z.enum(["free", "late"]).openapi({
  description: "free: before the notice the visit was booked under starts; late: inside it.",
});

const CancelOutcomeSchema = z
  .object({
    refund: z.number().int().openapi({ description: "In paise: what goes back to the payment's source." }),
    kept: z.number().int().openapi({ description: "In paise: what is kept as a charge." }),
    credit: z.union([z.enum(["restored", "lost"]), z.null()]).openapi({
      description:
        "For a visit paid with a credit: whether it comes back. Lost on the client's late terms, or where its grant " +
        "has been taken back or has expired; null for a visit paid otherwise.",
    }),
  })
  .strict()
  .openapi("OpsCancelOutcome");

const OpsCancelTermsSchema = z
  .object({
    visit_id: z.uuid(),
    type: z.enum(VISIT_TYPES),
    notice: NoticeSchema,
    notice_hours: z.number().int().openapi({ description: "The notice the visit was booked under, in hours." }),
    paid: z.number().int().openapi({ description: "In paise: what the visit's payment holds." }),
    destination: z.union([z.string(), z.null()]).openapi({ description: "The payment's method: upi, card and so on." }),
    free: CancelOutcomeSchema.openapi({ description: "Free to the client: what ops cancel on unless they choose." }),
    client_terms: CancelOutcomeSchema.openapi({
      description: "On the client's own late terms, which ops may apply with a reason.",
    }),
    cancelled: z.boolean().openapi({ description: "false: the terms only; true: the visit is cancelled." }),
  })
  .strict()
  .openapi("OpsCancelTerms");

const OpsCancelSchema = z
  .object({
    confirm: z.boolean(),
    notice: NoticeSchema.optional().openapi({ description: "With confirm: the notice ops were shown." }),
    on_client_terms: z.boolean().optional().openapi({
      description: "With confirm: apply the client's own late terms. Left out, the cancel is free to the client.",
    }),
    reason: z.string().trim().max(REASON_MAX_CHARS).optional().openapi({
      description: "With confirm, required: why, kept with the cancel and never written to the audit log.",
    }),
  })
  .strict()
  .openapi("OpsCancel");

const cancelRoute = opsRoute({
  method: "post",
  path: "/api/visits/{id}/cancel",
  summary: "What cancelling a client's visit gives back, or cancel it: free to the client unless ops choose otherwise",
  request: { params: visitParams, body: { required: true, ...json(OpsCancelSchema) } },
  responses: {
    200: { description: "The terms, or the cancelled visit", ...json(OpsCancelTermsSchema) },
    400: errorResponse("invalid_request: a cancel with no reason"),
    409: errorResponse(
      "not_changeable: the visit has begun, passed or gone, is no client's, or is not in the caller's cities; " +
        "terms_changed: the notice is not the one shown, so show the terms again",
    ),
    503: errorResponse("unavailable: the cancel could not be written; nothing changed"),
  },
});

/** What the client decided at a consultation and fit in one visit, as the technician's phone would have sent it. */
const ClientChoiceSchema = z
  .union([
    z.object({ product: z.string().min(1).max(40) }).strict(),
    z.object({ product: z.string().min(1).max(40), fit_later: z.literal(true) }).strict(),
    z.object({ declined: z.literal(true) }).strict(),
  ])
  .openapi("ClientChoice", {
    description:
      "The hair patch fitted, by its tier; the one whose first fit is to be booked; or that they decided against it.",
  });

const CloseAsksSchema = z
  .object({
    visit_id: z.uuid(),
    fit: z
      .union([
        z
          .object({
            hair_patches: z.array(z.object({ tier: z.string(), name: z.string() }).strict()),
            paid: z.boolean(),
          })
          .strict(),
        z.null(),
      ])
      .openapi({
        description:
          "The hair patches a close as done must choose from: those offered that day, or the one the client has paid " +
          "for in the app. Null where it asks nothing: any visit but a consultation and fit in one whose choice the " +
          "technician's phone never sent.",
      }),
  })
  .strict()
  .openapi("CloseAsks");

const closeAsksRoute = opsRoute({
  method: "get",
  path: "/api/visits/{id}/close-asks",
  summary: "What closing this visit by hand must say: what was fitted, where the technician's phone never sent it",
  request: { params: visitParams },
  responses: {
    200: { description: "What the close asks", ...json(CloseAsksSchema) },
    404: errorResponse("not_found: no such visit in the caller's cities"),
  },
});

const HandCloseSchema = z
  .object({
    outcome: z.enum(["done", "partial", "no_show"]),
    started_at: z.iso
      .datetime()
      .optional()
      .openapi({ description: "When the work began, on the visit's own day; left out for a no-show." }),
    ended_at: z.iso
      .datetime()
      .optional()
      .openapi({ description: "When it ended: after it began, and not later than now; left out for a no-show." }),
    reason: z.string().trim().max(REASON_MAX_CHARS).openapi({
      description: "Why it is closed by hand, and, for a visit partly done, why: kept with the visit.",
    }),
    choice: ClientChoiceSchema.optional().openapi({
      description: "Required to close as done a visit whose close asks what was fitted (GET close-asks).",
    }),
  })
  .strict()
  .openapi("HandClose");

const closeRoute = opsRoute({
  method: "post",
  path: "/api/visits/{id}/close",
  summary: "Close a visit by hand, as done, partly done or a no-show, for work whose technician's phone was lost",
  request: { params: visitParams, body: { required: true, ...json(HandCloseSchema) } },
  responses: {
    200: {
      description: "Closed",
      ...json(
        z
          .object({
            visit_id: z.uuid(),
            status: z.enum(["completed", "terminated"]),
            duration_minutes: z.union([z.number().int(), z.null()]),
          })
          .strict()
          .openapi("HandClosed"),
      ),
    },
    400: errorResponse(
      "invalid_request: no reason, times that do not fit the visit's day or end after now, or no choice, or one not " +
        "offered, where the close asks what was fitted, or another than the technician's phone has recorded since",
    ),
    404: errorResponse("not_found: no such visit in the caller's cities"),
    409: errorResponse(
      "already_closed: the visit is closed or cancelled, or the technician's phone closed it; " +
        "no_check_in: a no-show stands on the technician's check-in, and there is none; " +
        "too_early_to_close: the visit's time, or a no-show's wait, has not come",
    ),
  },
});

const letInRoute = opsRoute({
  method: "post",
  path: "/api/visits/{id}/let-in",
  summary: "Let the visit's technician check in wherever their phone puts them, with why: a pin far from the door",
  request: {
    params: visitParams,
    body: {
      required: true,
      ...json(
        z
          .object({
            reason: z.string().trim().max(REASON_MAX_CHARS).openapi({
              description: "Why, as ops write it: kept with the visit, and shown with the no-show's evidence.",
            }),
          })
          .strict()
          .openapi("LetIn"),
      ),
    },
  },
  responses: {
    200: { description: "Their next check-in lands", ...json(z.object({ let_in: z.literal(true) }).strict()) },
    400: errorResponse("invalid_request: no reason"),
    404: errorResponse("not_found: no such visit in the caller's cities"),
    409: errorResponse("not_changeable: they have checked in already, or the visit is closed or cancelled"),
  },
});

/** What a cancel gives back, as the console shows it before ops confirm. */
const cancelOutcomeOf = (terms: ChangeTerms) => ({
  refund: terms.cancel.refund,
  kept: terms.cancel.kept,
  credit: terms.credit?.outcome ?? null,
});

/** The terms the console shows: what the visit's payment holds, and what each choice of terms gives back. */
const cancelTermsOf = (terms: ChangeTerms) => ({
  visit_id: terms.visit.id,
  type: terms.visit.type,
  notice: terms.notice,
  notice_hours: terms.noticeHours,
  paid: terms.payment?.paid ?? 0,
  destination: terms.payment?.method ?? null,
  free: cancelOutcomeOf(opsCancelTerms({ terms, onClientTerms: false })),
  client_terms: cancelOutcomeOf(opsCancelTerms({ terms, onClientTerms: true })),
});

/** The audit entry for a change ops make to one visit; the detail holds codes and amounts, never their reason. */
function visitAudit(
  c: Context<AppEnv>,
  action: "visit.cancel" | "visit.close" | "visit.checkin_waive",
  visitId: string,
  detail: AuditEntry["detail"],
) {
  return {
    surface: "ops",
    actor: actorOf(c),
    action,
    subject: { kind: "appointment", id: visitId },
    requestId: c.var.requestId,
    detail,
  } as const;
}

export function registerOpsVisitChanges(app: App): void {
  app.openapi(cancelRoute, (c) => cancelForClient(c, c.req.valid("param").id, c.req.valid("json")));
  app.openapi(closeAsksRoute, async (c) => {
    const { id } = c.req.valid("param");
    if (!(await withinRouteReach(c, "visit", id))) return refuse(c, "not_found");
    return c.json({ visit_id: id, fit: await fitAskedOf(c.env.DB, id) }, 200);
  });
  app.openapi(closeRoute, (c) => closeForTechnician(c, c.req.valid("param").id, c.req.valid("json")));
  app.openapi(letInRoute, async (c) => {
    const { deps, log } = c.var;
    const visitId = c.req.valid("param").id;
    const { reason } = c.req.valid("json");
    if (reason === "") return refuse(c, "invalid_request", ["reason"]);
    if (!(await withinRouteReach(c, "visit", visitId))) return refuse(c, "not_found");
    const waived = await waiveCheckIn(c.env.DB, {
      appointmentId: visitId,
      by: actorOf(c).id,
      reason,
      audit: visitAudit(c, "visit.checkin_waive", visitId, undefined),
      now: deps.now(),
    });
    if (!waived) return refuse(c, "not_changeable");
    log.info("visit_checkin_waived", { appointment_id: visitId });
    return c.json({ let_in: true as const }, 200);
  });
}

type CancelAsked = z.infer<typeof OpsCancelSchema>;

/** The cancel ops chose: on which terms, by whom, why, and the audit entry that records it, amounts and no words. */
function opsCancelOf(c: Context<AppEnv>, terms: ChangeTerms, onClientTerms: boolean, reason: string) {
  const applied = opsCancelTerms({ terms, onClientTerms });
  const choice = onClientTerms ? "client" : "free";
  const detail = { terms: choice, refund: applied.cancel.refund, kept: applied.cancel.kept };
  const ops: OpsCancel = {
    staff: actorOf(c).id,
    reason,
    terms: choice,
    audit: visitAudit(c, "visit.cancel", terms.visit.id, detail),
  };
  return { applied, ops };
}

/**
 * A client's visit cancelled for them: the terms each choice gives, or, confirmed with a reason, the cancel itself, on
 * the terms ops chose.
 */
async function cancelForClient(c: Context<AppEnv>, visitId: string, asked: CancelAsked) {
  const db = c.env.DB;
  const { deps, log } = c.var;
  const now = deps.now();
  if (!(await withinRouteReach(c, "visit", visitId))) return refuse(c, "not_changeable");
  const visit = await changeableVisitFor(db, visitId, now);
  if (visit === null) return refuse(c, "not_changeable");
  const terms = await changeTerms({ db, visit, now, inForce: termsInForce(await opsInputs(c), visit.type) });
  const shown = cancelTermsOf(terms);
  if (!asked.confirm) return c.json({ ...shown, cancelled: false }, 200);
  const reason = asked.reason ?? "";
  if (reason === "") return refuse(c, "invalid_request", ["reason"]);
  if (asked.notice !== terms.notice) return refuse(c, "terms_changed");

  const { applied, ops } = opsCancelOf(c, terms, asked.on_client_terms === true, reason);
  const notify = (messageId: string) => queueMessage(c, messageId);
  let outcome;
  try {
    outcome = await cancelVisit({ db, deps: { ...deps, notify }, terms: applied, now, options: { log, ops } });
  } catch (error) {
    log.error("cancel_failed", { appointment_id: visit.id, error });
    return refuse(c, "unavailable");
  }
  if (outcome.kind === "not_changeable") return refuse(c, "not_changeable");
  log.info("visit_cancelled_by_ops", {
    appointment_id: visit.id,
    terms: ops.terms,
    refund: outcome.refund,
    refund_pending: outcome.refundPending,
  });
  return c.json({ ...shown, cancelled: true }, 200);
}

/** A visit closed by hand for its technician, whose phone was lost before it sent anything. */
async function closeForTechnician(c: Context<AppEnv>, visitId: string, asked: z.infer<typeof HandCloseSchema>) {
  const { requestId, deps, log } = c.var;
  if (asked.reason === "") return refuse(c, "invalid_request", ["reason"]);
  if (!(await withinRouteReach(c, "visit", visitId))) return refuse(c, "not_found");

  const close = {
    appointmentId: visitId,
    outcome: asked.outcome,
    startedAt: asked.started_at ?? null,
    endedAt: asked.ended_at ?? null,
    choice: asked.choice ?? null,
    byHand: { by: actorOf(c).id, reason: asked.reason },
    audit: visitAudit(c, "visit.close", visitId, { outcome: asked.outcome }),
    waits: (await opsInputs(c)).noShowWaitMin,
    clientSignOff: c.var.config.settings.clientSignOff,
  };
  const cleared = {
    person: await personOfVisit(c.env.DB, visitId),
    how: asked.outcome === "no_show" ? "other" : "visit_done",
  } as const;
  // The task of the next visit's client that an add-on added late made, where that is another client.
  const late = await clientMadeLate(c.env.DB, visitId, deps.now());
  const theirs = { ...cleared, person: late === cleared.person ? null : late };
  const closed = await clearingTasks(c, cleared, () =>
    clearingTasks(c, theirs, () => closeByHand(c.env.DB, linkDepsOf(c), close, deps.now())),
  );
  if (closed.kind === "closed") {
    log.info("visit_closed_by_hand", { appointment_id: visitId, outcome: asked.outcome });
    return c.json({ visit_id: visitId, status: closed.status, duration_minutes: closed.durationMinutes }, 200);
  }
  if (closed.code === "not_found") return refuse(c, "not_found");
  if (closed.code === "bad_times") {
    return refuse(c, "invalid_request", ["started_at", "ended_at"]);
  }
  if (closed.code === "bad_choice") return refuse(c, "invalid_request", ["choice"]);
  return c.json(errorBody(closed.code, requestId), 409);
}
