// The PostHog cohorts in the console (ADR 0366): Growth › Cohorts lists the cohorts Growth marked in PostHog, a
// cohort's page its members, and a client's page and Care's chat what PostHog knows of the client. Cohorts are built in
// PostHog, and the hourly sync brings them here. From a cohort's page Growth sends its members a WhatsApp message, and
// lists the rest to call (ADR 0367). The people who have not booked yet are in cohorts of our own (./lead-groups.ts).

import { z } from "@hono/zod-openapi";
import { COHORT_TEMPLATES } from "../../config/message-templates.ts";
import { clientUsage, cohortMembers, listCohorts, openCohort } from "../../domain/analytics/usage-console.ts";
import { CLIENT_STAGES } from "../../domain/clients/client-stage.ts";
import { reachBinding } from "../../domain/clients/places.ts";
import { callsOf, joinedIn as joinedOf, sendToCohort } from "../../http/cohort-sends.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { stageDays } from "../../http/ops-inputs.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { clientInReach, routeReach } from "../../http/staff-access.ts";
import { createUsagePlatform } from "../../providers/posthog/index.ts";
import { clientId, unknownClient } from "../schemas/clients.ts";
import {
  COHORT_PERSON,
  COHORT_SEND,
  CohortCallsSchema,
  cohortPerson,
  CohortSendSchema,
  JOINED_IN,
  unsentCohort,
} from "../schemas/cohorts.ts";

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
        members: z.number().int().openapi({ description: "The caller's clients in it now, of those who joined then." }),
        not_contacted: z.number().int().openapi({
          description: "Of those, how many nobody has contacted since they came into it.",
        }),
        been: z.number().int().openapi({ description: "Everyone who has been in it, in it still or not." }),
        booked_or_paid: z.number().int().openapi({
          description: "Of those, how many booked or paid since they came into it.",
        }),
        our_count: z.number().int().openapi({
          description: "All our clients in it now, in every place and whenever they joined, to hold against PostHog's.",
        }),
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
          ...COHORT_PERSON,
          city: z.union([z.string(), z.null()]),
          stage: z.enum(CLIENT_STAGES),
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
const joinedIn = z.object(JOINED_IN);
const unknownCohort = errorResponse("not_found: no such cohort, or it is no longer marked for the console");

const listRoute = opsRoute({
  method: "get",
  path: "/api/cohorts",
  summary:
    "The PostHog cohorts marked for the console, with the caller's clients in each who joined in the days asked for",
  request: { query: joinedIn },
  responses: { 200: { description: "Cohorts", ...json(CohortsSchema) }, 400: errorResponse("invalid_request") },
});

const cohortRoute = opsRoute({
  method: "get",
  path: "/api/cohorts/{id}",
  summary: "A cohort's members the caller reaches, the latest to join us first",
  request: { params: cohortId, query: joinedIn },
  responses: {
    200: { description: "The cohort", ...json(CohortPageSchema) },
    400: errorResponse("invalid_request"),
    404: unknownCohort,
  },
});

const usageRoute = opsRoute({
  method: "get",
  path: "/api/clients/{id}/usage",
  summary: "What PostHog knows of the client: their cohorts and ten newest named actions",
  request: { params: clientId },
  responses: { 200: { description: "Their use", ...json(ClientUsageSchema) }, 404: unknownClient },
});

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
            ...COHORT_SEND,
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
    409: unsentCohort,
  },
});

const callsRoute = opsRoute({
  method: "get",
  path: "/api/cohorts/{id}/calls",
  summary: "A cohort's members the caller reaches by a call, not on WhatsApp, the latest to join us first",
  request: { params: cohortId, query: joinedIn },
  responses: {
    200: { description: "The members to call", ...json(CohortCallsSchema) },
    400: errorResponse("invalid_request"),
    404: unknownCohort,
  },
});

/** A cohort's WhatsApp message and its call list. */
function registerCohortSends(app: App): void {
  app.openapi(sendRoute, async (c) => {
    const answer = await sendToCohort(c, { kind: "cohort", id: c.req.valid("param").id }, c.req.valid("json"));
    return typeof answer === "string" ? refuse(c, answer) : c.json(answer, 200);
  });

  app.openapi(callsRoute, async (c) => {
    const calls = await callsOf(c, { kind: "cohort", id: c.req.valid("param").id }, joinedOf(c.req.valid("query")));
    return calls === null ? refuse(c, "not_found") : c.json({ calls }, 200);
  });
}

export function registerOpsCohorts(app: App): void {
  registerCohortSends(app);

  app.openapi(listRoute, async (c) => {
    const reach = reachBinding(await routeReach(c));
    const joined = joinedOf(c.req.valid("query"));
    return c.json({ cohorts: [...(await listCohorts(c.env.DB, { reach, joined }))] }, 200);
  });

  app.openapi(cohortRoute, async (c) => {
    const { id } = c.req.valid("param");
    const [reached, days] = await Promise.all([routeReach(c), stageDays(c)]);
    const cohort = await openCohort(c.env.DB, id);
    if (cohort === null) return refuse(c, "not_found");
    const joined = joinedOf(c.req.valid("query"));
    const members = await cohortMembers(c.env.DB, id, { reach: reachBinding(reached), joined, days });
    return c.json(
      { cohort, members: members.map((row) => ({ ...cohortPerson(row), city: row.city, stage: row.stage })) },
      200,
    );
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
