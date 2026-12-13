// The people who reached us and have not booked yet (docs/decisions/0391-cohorts-before-a-booking.md): Growth › Cohorts
// lists the seven cohorts our own records put them in, and a cohort opens to its people, a WhatsApp message to those
// who take one, and those to call.

import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { LEAD_TEMPLATES } from "../../config/message-templates.ts";
import { reachBinding } from "../../domain/clients/places.ts";
import { leadsInGroup, listLeadGroups } from "../../domain/leads/lead-groups.ts";
import { callsOf, sendToCohort } from "../../http/cohort-sends.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { routeReach } from "../../http/staff-access.ts";
import { indiaDate, indiaInstant } from "../../lib/india-time.ts";
import { hasNumber } from "../../lib/has-number.ts";
import { CHANNEL_CODES } from "../../policy/channels.ts";
import { LEAD_GROUP_IDS, MESSAGED_LEAD_GROUPS } from "../../policy/lead-groups.ts";
import { CohortCallsSchema, CohortSendSchema, ReachSchema, unsentCohort } from "../schemas/cohorts.ts";

const LeadGroupsSchema = z
  .object({
    groups: z.array(
      z
        .object({
          id: z.enum(LEAD_GROUP_IDS),
          leads: z.number().int().openapi({ description: "The people in it the caller reaches." }),
          joined_today: z.number().int().openapi({ description: "Of those, how many stopped there today, in India." }),
          newest_at: z.union([z.iso.datetime(), z.null()]).openapi({
            description: "When the newest of them stopped there; null for an empty cohort.",
          }),
        })
        .strict(),
    ),
  })
  .strict()
  .openapi("LeadGroups");

const LeadGroupPageSchema = z
  .object({
    leads: z.array(
      z
        .object({
          id: z.uuid(),
          name: z.string().openapi({ description: "Empty for someone who has given us none: their number stands in." }),
          mobile: z.union([z.string(), z.null()]).openapi({ description: "Null once it is someone else's." }),
          place: z.union([z.string(), z.null()]).openapi({
            description: "Their city, or the pincode they gave where it is in none of ours; null for neither.",
          }),
          channel: z.enum(CHANNEL_CODES).openapi({ description: "The channel that brought them." }),
          at: z.iso.datetime().openapi({ description: "When they stopped there." }),
          reach: ReachSchema,
        })
        .strict(),
    ),
  })
  .strict()
  .openapi("LeadGroupPage");

const groupId = z.object({ id: z.enum(LEAD_GROUP_IDS) });

const listRoute = opsRoute({
  method: "get",
  path: "/api/lead-groups",
  summary: "The people who have not booked yet, by how far they got of late: each cohort, an empty one too",
  description: "How long each person stays in their cohort is Settings › Growth › Cohorts' (`lead_group_days`).",
  responses: { 200: { description: "The cohorts, in the page's order", ...json(LeadGroupsSchema) } },
});

const groupRoute = opsRoute({
  method: "get",
  path: "/api/lead-groups/{id}",
  summary: "The people in a cohort who have not booked yet, the latest to stop first",
  request: { params: groupId },
  responses: {
    200: { description: "Those the caller reaches", ...json(LeadGroupPageSchema) },
    400: errorResponse("invalid_request"),
  },
});

const sendRoute = opsRoute({
  method: "post",
  path: "/api/lead-groups/{id}/sends",
  summary: "Send a cohort who have not booked yet a template: without confirm, who it would reach; with it, the send",
  request: {
    params: z.object({
      id: z.enum(MESSAGED_LEAD_GROUPS).openapi({ description: "Not those outside our area, who cannot book yet." }),
    }),
    body: {
      required: true,
      ...json(
        z
          .object({ template: z.enum(LEAD_TEMPLATES), confirm: z.boolean() })
          .strict()
          .openapi("LeadGroupSend"),
      ),
    },
  },
  responses: {
    200: { description: "Who it would reach, or who it was sent to", ...json(CohortSendSchema) },
    400: errorResponse("invalid_request"),
    404: errorResponse("not_found"),
    409: unsentCohort,
  },
});

const callsRoute = opsRoute({
  method: "get",
  path: "/api/lead-groups/{id}/calls",
  summary: "The people in a cohort who have not booked yet, reached by a call and not on WhatsApp, newest first",
  request: { params: groupId },
  responses: {
    200: { description: "The people to call", ...json(CohortCallsSchema) },
    400: errorResponse("invalid_request"),
    404: errorResponse("not_found"),
  },
});

/** Whom the caller reaches, and the days each person stays in their cohort, counted back from now. */
async function askedBy(c: Context<AppEnv>) {
  const [reached, { leadGroupDays: days }] = await Promise.all([routeReach(c), opsInputs(c)]);
  return { reach: reachBinding(reached), days, now: c.var.deps.now() };
}

export function registerOpsLeadGroups(app: App): void {
  app.openapi(listRoute, async (c) => {
    const asked = await askedBy(c);
    const todayFrom = indiaInstant(indiaDate(asked.now), "00:00").toISOString();
    return c.json({ groups: await listLeadGroups(c.env.DB, { ...asked, todayFrom }) }, 200);
  });

  app.openapi(groupRoute, async (c) => {
    const leads = await leadsInGroup(c.env.DB, c.req.valid("param").id, await askedBy(c));
    return c.json(
      {
        leads: leads.map(({ id, name, mobile_e164, city, pincode, channel, at, reach: by }) => ({
          id,
          name,
          mobile: hasNumber(mobile_e164) ? mobile_e164 : null,
          place: city ?? pincode,
          channel,
          at,
          reach: by,
        })),
      },
      200,
    );
  });

  app.openapi(sendRoute, async (c) => {
    const answer = await sendToCohort(c, { kind: "lead_group", id: c.req.valid("param").id }, c.req.valid("json"));
    return typeof answer === "string" ? refuse(c, answer) : c.json(answer, 200);
  });

  app.openapi(callsRoute, async (c) => {
    const calls = await callsOf(c, { kind: "lead_group", id: c.req.valid("param").id });
    return calls === null ? refuse(c, "not_found") : c.json({ calls }, 200);
  });
}
