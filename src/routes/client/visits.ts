// The client app's visits and photographs.
//
// Every photograph is served through a link that lasts 15 minutes, and only
// to the client whose photograph it is. The visits are here; the photographs are ./photos.ts.

import { z } from "@hono/zod-openapi";
import { theirPatchesOf } from "../../domain/clients/worn-patches.ts";
import { clientHistory } from "../../domain/visits/client-history.ts";
import { listVisits, visitDetail } from "../../domain/visits/client-visits.ts";
import { rateable, ratingOf } from "../../domain/visits/ratings.ts";
import { VISIT_OUTCOMES } from "../../domain/visits/visit-status.ts";
import { clientOf } from "../../http/client-session.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { clientRoute } from "../../http/session-routes.ts";
import { guaranteeUntil } from "../../policy/fit-guarantee.ts";
import { TheirPatchSchema } from "../schemas/client-patches.ts";
import { HISTORY_FIGURES, NoShowNoteSchema, PhotoSetSchema, VisitSummarySchema } from "../schemas/visits.ts";
import { RatingSchema } from "../schemas/ratings.ts";

const VisitDetailSchema = VisitSummarySchema.extend({
  duration_minutes: z.union([z.number().int(), z.null()]).openapi({ description: "From start to finish, once done." }),
  outcome: z
    .union([z.enum(VISIT_OUTCOMES), z.null()])
    .openapi({ description: "Done, partly done, or a no-show: the client was not home. Null until it is closed." }),
  what_was_done: z.union([z.array(z.string()), z.null()]).openapi({
    description:
      "The job sheet's checklist items the technician ticked, in the sheet's order; null when no checklist was " +
      "recorded.",
  }),
  photos: PhotoSetSchema,
  document_id: z
    .union([z.uuid(), z.null()])
    .openapi({ description: "The visit's invoice, for GET /api/documents/{id}, once Books has issued it." }),
  invoice_expected: z.boolean().openapi({
    description:
      "Whether this visit is billed at all: false for a free visit, and for one that is not finished. " +
      "With no document_id and this false, no invoice will ever exist.",
  }),
  invoice_held: z.union([z.enum(["credit", "checking"]), z.null()]).openapi({
    description:
      "Why a finished visit's invoice is not here yet (ADR 0070): credit, a free-visit credit paid for it and its " +
      "zero-priced invoice is still to come; checking, a draft ops are checking before it is sent. Null otherwise.",
  }),
  no_show: z.union([NoShowNoteSchema, z.null()]).openapi({
    description: "The client was not home for this visit: how long we waited, and what ops ruled. Null otherwise.",
  }),
  paid: z
    .union([
      z
        .object({
          amount: z.number().int().openapi({ description: "In paise, GST included." }),
          receipt: z.union([z.uuid(), z.null()]).openapi({
            description: "The payment, for GET /api/payments/{id}/receipt, once Books has recorded it.",
          }),
        })
        .strict(),
      z.null(),
    ])
    .openapi({ description: "What the client paid for the visit; null where nothing was." }),
  guarantee_until: z.union([z.iso.date(), z.null()]).openapi({
    description:
      "A first fit done: India's last day the client may ask for a refit or a refund under the fit guarantee, by the " +
      "days ops set (guarantee_days; ADR 0256). Null for any other visit.",
  }),
  rating: z.union([RatingSchema, z.null()]).openapi({
    description: "The client's stars for this visit (ADR 0260); null until they give them.",
  }),
  rateable: z.boolean().openapi({
    description:
      "Whether the client may rate it now: ended done or partly done, not yet rated, within the days ops set.",
  }),
}).openapi("VisitDetail");

const ClientHistorySchema = z
  .object({
    ...HISTORY_FIGURES,
    replacement_due: z.union([z.object({ month: z.string().regex(/^\d{4}-\d{2}$/) }).strict(), z.null()]).openapi({
      description:
        "The month the piece now in wear falls due, and null when no piece is in wear. " +
        "A month, not a day (ADR 0059).",
    }),
  })
  .strict()
  .openapi("ClientHistory");

const VisitsSchema = z
  .object({
    upcoming: z.array(VisitSummarySchema),
    past: z.array(VisitSummarySchema),
    history: ClientHistorySchema.openapi({ description: "What the client's record adds up to, derived at read time." }),
    their_patches: z.array(TheirPatchSchema).openapi({
      description: "Each hair patch of another brand's they have worn, newest first (ADR 0425).",
    }),
  })
  .strict()
  .openapi("Visits");

const visitsRoute = clientRoute({
  method: "get",
  path: "/api/visits",
  summary: "The client's visits, upcoming and past",
  responses: {
    200: {
      description: "Upcoming soonest first; past newest first, a visit cancelled among them",
      content: { "application/json": { schema: VisitsSchema } },
    },
    401: errorResponse("session_required"),
  },
});

const visitRoute = clientRoute({
  method: "get",
  path: "/api/visits/{id}",
  summary: "One of the client's visits, with its photographs",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    200: { description: "The visit", content: { "application/json": { schema: VisitDetailSchema } } },
    401: errorResponse("session_required"),
    404: errorResponse("not_found: no such visit of this client's"),
  },
});

export function registerClientVisits(app: App): void {
  app.openapi(visitsRoute, async (c) => {
    const session = clientOf(c);
    const [visits, history, theirs] = await Promise.all([
      listVisits(c.env.DB, session.subjectId, c.var.deps.now(), { clientsOwn: true }),
      clientHistory(c.env.DB, session.subjectId),
      theirPatchesOf(c.env.DB, session.subjectId),
    ]);
    // When one ends is for Home alone.
    const theirPatches = theirs.map(({ ends_month: _ends, ...patch }) => patch);
    // The client is told the month and never the day: see ClientHistorySchema.
    const { replacement_due: due, ...figures } = history;
    const replacementDue = due === null ? null : { month: due.month };
    return c.json(
      { ...visits, history: { ...figures, replacement_due: replacementDue }, their_patches: theirPatches },
      200,
    );
  });

  app.openapi(visitRoute, async (c) => {
    const session = clientOf(c);
    const visitId = c.req.valid("param").id;
    const [visit, inputs, rating] = await Promise.all([
      visitDetail({
        db: c.env.DB,
        personId: session.subjectId,
        visitId,
        signingKey: c.var.config.settings.tryon.linkSigningKey,
        now: c.var.deps.now(),
      }),
      opsInputs(c),
      ratingOf(c.env.DB, visitId),
    ]);
    if (visit === null) return refuse(c, "not_found");
    const fitted = visit.type === "first_fit" && visit.outcome === "done";
    // The days in force when the fit was signed off or declined: a change ops make since moves no promise made.
    const days = visit.sign_off?.guarantee_days ?? inputs.guaranteeDays;
    const guarantee = fitted ? guaranteeUntil(visit.date, days) : null;
    const open =
      rating === null &&
      rateable(
        { status: visit.status, outcome: visit.outcome, startsAt: visit.starts_at },
        inputs.ratings,
        c.var.deps.now(),
      ) === null;
    return c.json({ ...visit, guarantee_until: guarantee, rating, rateable: open }, 200);
  });
}
