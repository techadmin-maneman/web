// The PostHog cohorts in the console (ADR 0366): Growth › Cohorts lists the cohorts Growth marked in PostHog, a
// cohort's page its members, and a client's page and Care's chat what PostHog knows of the client. Cohorts are built in
// PostHog, and the hourly sync brings them here. From a cohort's page Growth sends its members a WhatsApp message, and
// lists the rest to call (ADR 0367).

import { z } from "@hono/zod-openapi";
import { AWAITING_APPROVAL } from "../../config/approved-templates.ts";
import { COHORT_TEMPLATES } from "../../config/message-templates.ts";
import {
  cohortCalls,
  cohortSendPlan,
  cohortSendStatements,
  writtenSends,
} from "../../domain/analytics/cohort-sends.ts";
import { clientUsage, cohortMembers, listCohorts } from "../../domain/analytics/usage-console.ts";
import { CLIENT_STAGES } from "../../domain/clients/client-stage.ts";
import { reachBinding } from "../../domain/clients/places.ts";
import { auditStatementCountingSends, opsEntry } from "../../domain/platform/audit.ts";
import { actorOf } from "../../http/audit.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { opsInputs, stageDays } from "../../http/ops-inputs.ts";
import { json } from "../../http/openapi.ts";
import { queuePacedMessages } from "../../http/queue-message.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { clientInReach, routeReach } from "../../http/staff-access.ts";
import { indiaDate, indiaInstant } from "../../lib/india-time.ts";
import { createUsagePlatform } from "../../providers/posthog/index.ts";
import { clientId, unknownClient } from "../schemas/clients.ts";

const CohortSchema = z
  .object({
    id: z.number().int(),
    name: z.string(),
    posthog_count: z.number().int().openapi({ description: "How many PostHog counts in it, our clients or not." }),
    synced_at: z.union([z.iso.datetime(), z.null()]).openapi({
      description: "When the hourly sync last found its members as PostHog has them; null before it has.",
    }),
  })
  .strict();

const CohortsSchema = z
  .object({
    cohorts: z.array(
      CohortSchema.extend({
        members: z.number().int().openapi({ description: "The caller's clients in it now." }),
        joined_today: z.number().int().openapi({ description: "Of those, how many joined today, in India." }),
      }).strict(),
    ),
  })
  .strict()
  .openapi("Cohorts");

const CohortPageSchema = z
  .object({
    cohort: CohortSchema,
    members: z.array(
      z
        .object({
          id: z.uuid(),
          name: z.string(),
          city: z.union([z.string(), z.null()]),
          stage: z.enum(CLIENT_STAGES),
          joined_at: z.iso.datetime(),
          reach: z.enum(["whatsapp", "call", "none"]).openapi({
            description:
              "whatsapp where the client takes news of launches on WhatsApp; call where they let us contact them and " +
              "never turned our WhatsApp off; otherwise none.",
          }),
        })
        .strict(),
    ),
  })
  .strict()
  .openapi("CohortPage");

const ClientUsageSchema = z
  .object({
    measured: z
      .boolean()
      .openapi({ description: "false where the client turned measurement off: nothing else shows." }),
    cohorts: z.array(z.object({ id: z.number().int(), name: z.string(), joined_at: z.iso.datetime() }).strict()),
    actions: z
      .union([
        z.array(
          z
            .object({
              name: z.string().openapi({ description: "The named action (src/config/usage-actions.ts)." }),
              at: z.string(),
              recording_url: z.union([z.url(), z.null()]),
            })
            .strict(),
        ),
        z.null(),
      ])
      .openapi({ description: "The ten newest, newest first; null where PostHog could not be read." }),
    person_url: z.union([z.url(), z.null()]).openapi({ description: "The client's person in PostHog." }),
  })
  .strict()
  .openapi("ClientUsage");

const cohortId = z.object({ id: z.coerce.number().int().positive() });
const unknownCohort = errorResponse("not_found: no such cohort, or it is no longer marked for the console");

const listRoute = opsRoute({
  method: "get",
  path: "/api/cohorts",
  summary: "The PostHog cohorts marked for the console, with the caller's clients in each",
  responses: { 200: { description: "Cohorts", ...json(CohortsSchema) } },
});

const cohortRoute = opsRoute({
  method: "get",
  path: "/api/cohorts/{id}",
  summary: "A cohort's members the caller reaches, newest first",
  request: { params: cohortId },
  responses: { 200: { description: "The cohort", ...json(CohortPageSchema) }, 404: unknownCohort },
});

const usageRoute = opsRoute({
  method: "get",
  path: "/api/clients/{id}/usage",
  summary: "What PostHog knows of the client: their cohorts and ten newest named actions",
  request: { params: clientId },
  responses: { 200: { description: "Their use", ...json(ClientUsageSchema) }, 404: unknownClient },
});

const CohortSendSchema = z
  .object({
    members: z.number().int().openapi({ description: "The caller's clients in the cohort now." }),
    sending: z.number().int().openapi({
      description: "Those it goes to on WhatsApp: who take news of launches there and had it not within the gap.",
    }),
    to_call: z.number().int().openapi({ description: "Those to call instead, as GET /api/cohorts/{id}/calls lists." }),
    had_it: z.number().int().openapi({ description: "Those it would go to who had it within the gap, held back." }),
    sent: z.boolean(),
  })
  .strict()
  .openapi("CohortSendResult");

const sendRoute = opsRoute({
  method: "post",
  path: "/api/cohorts/{id}/sends",
  summary: "Send a cohort template to the members who take it: without confirm, who it would reach; with it, the send",
  request: {
    params: cohortId,
    body: {
      required: true,
      ...json(
        z
          .object({
            template: z.enum(COHORT_TEMPLATES),
            confirm: z.boolean(),
          })
          .strict()
          .openapi("CohortSend"),
      ),
    },
  },
  responses: {
    200: { description: "Who it would reach, or who it was sent to", ...json(CohortSendSchema) },
    400: errorResponse("invalid_request"),
    404: unknownCohort,
    409: errorResponse(
      "template_awaiting: WhatsApp has not approved the template, so MSG91 would send none of it; nobody_to_send: " +
        "confirmed, it found no one left to send it to, as they had it meanwhile or their reach changed",
    ),
  },
});

const callsRoute = opsRoute({
  method: "get",
  path: "/api/cohorts/{id}/calls",
  summary: "A cohort's members the caller reaches by a call, not on WhatsApp, newest first",
  request: { params: cohortId },
  responses: {
    200: {
      description: "The members to call",
      ...json(
        z
          .object({
            calls: z.array(
              z
                .object({
                  id: z.uuid(),
                  name: z.string(),
                  city: z.union([z.string(), z.null()]),
                  mobile: z.string(),
                })
                .strict(),
            ),
          })
          .strict()
          .openapi("CohortCalls"),
      ),
    },
    404: unknownCohort,
  },
});

/** A cohort's WhatsApp message and its call list. */
function registerCohortSends(app: App): void {
  app.openapi(sendRoute, async (c) => {
    const { id } = c.req.valid("param");
    const { template, confirm } = c.req.valid("json");
    const db = c.env.DB;
    const now = c.var.deps.now();
    const [reached, inputs] = await Promise.all([routeReach(c), opsInputs(c)]);
    const gapDays = inputs.cohortMessageDays;
    const plan = await cohortSendPlan(db, { cohortId: id, template, reach: reachBinding(reached), gapDays, now });
    if (plan === null) return refuse(c, "not_found");
    // MSG91 skips a template WhatsApp has not approved, yet the send would hold its members back for the gap.
    if (c.var.config.settings.messaging.msg91 !== null && AWAITING_APPROVAL.has(template)) {
      return refuse(c, "template_awaiting");
    }
    const counts = { members: plan.members, to_call: plan.toCall.length, had_it: plan.hadIt };
    if (!confirm) return c.json({ ...counts, sending: plan.sending.length, sent: false }, 200);
    if (plan.sending.length === 0) return refuse(c, "nobody_to_send");

    const { sends, statements } = await cohortSendStatements(db, {
      cohortId: id,
      template,
      sending: plan.sending,
      gapDays,
      now,
    });
    const ids = sends.map((send) => send.id);
    const entry = opsEntry(
      { actor: actorOf(c), requestId: c.var.requestId, now },
      "cohort.send",
      { kind: "cohort", id: String(id) },
      { template, sent: ids.length, to_call: counts.to_call },
    );
    await db.batch([...statements, auditStatementCountingSends(db, entry, now, ids)]);
    const written = await writtenSends(db, sends);
    // Confirmed at once by another, or a second tap: this one wrote no one, so it has no entry of its own.
    if (written.length === 0) return refuse(c, "nobody_to_send");
    await queuePacedMessages(
      c,
      written.map((send) => ({ id: send.messageId, delaySeconds: send.delaySeconds })),
    );
    return c.json({ ...counts, sending: written.length, sent: true }, 200);
  });

  app.openapi(callsRoute, async (c) => {
    const { id } = c.req.valid("param");
    const calls = await cohortCalls(c.env.DB, { cohortId: id, reach: reachBinding(await routeReach(c)) });
    if (calls === null) return refuse(c, "not_found");
    return c.json(
      {
        calls: calls.map(({ id: personId, name, city, mobile_e164 }) => ({
          id: personId,
          name,
          city,
          mobile: mobile_e164,
        })),
      },
      200,
    );
  });
}

export function registerOpsCohorts(app: App): void {
  registerCohortSends(app);

  app.openapi(listRoute, async (c) => {
    const reach = reachBinding(await routeReach(c));
    const todayFrom = indiaInstant(indiaDate(c.var.deps.now()), "00:00").toISOString();
    return c.json({ cohorts: [...(await listCohorts(c.env.DB, { reach, todayFrom }))] }, 200);
  });

  app.openapi(cohortRoute, async (c) => {
    const { id } = c.req.valid("param");
    const [reached, days] = await Promise.all([routeReach(c), stageDays(c)]);
    const page = await cohortMembers(c.env.DB, id, { reach: reachBinding(reached), days });
    if (page === null) return refuse(c, "not_found");
    return c.json(page, 200);
  });

  app.openapi(usageRoute, async (c) => {
    const { id } = c.req.valid("param");
    if ((await clientInReach(c, id)) === null) return refuse(c, "not_found");
    const platform = createUsagePlatform(c.var.config.providers, c.var.config.settings.usage, {
      fetch: c.var.deps.fetch,
      log: c.var.log,
    });
    const usage = await clientUsage(c.env.DB, platform, id, { cache: caches.default });
    return c.json(
      { ...usage, cohorts: [...usage.cohorts], actions: usage.actions === null ? null : [...usage.actions] },
      200,
    );
  });
}
