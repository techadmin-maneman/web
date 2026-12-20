// The people who reached us, by how far they got (docs/decisions/0391-cohorts-before-a-booking.md): Growth › Cohorts
// lists the seven cohorts our own records put them in, beside the days before, and a cohort opens to its people, a
// WhatsApp message to those who take one, and those to call. So does the list across them of those nobody has contacted.

import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { LEAD_TEMPLATES } from "../../config/message-templates.ts";
import { VISIT_TYPES } from "../../config/visit-types.ts";
import { reachBinding } from "../../domain/clients/places.ts";
import { leadsInGroup, listLeadGroups, type CameIn } from "../../domain/leads/lead-groups.ts";
import { leadLostReasons } from "../../domain/leads/lost-words.ts";
import { callsOf, joinedIn, sendToCohort, type CohortSendAsked } from "../../http/cohort-sends.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { routeReach } from "../../http/staff-access.ts";
import { LEAD_GROUP_IDS, MESSAGED_LEAD_GROUPS, NOT_CONTACTED } from "../../policy/lead-groups.ts";
import { LEAD_STEPS } from "../../policy/leads.ts";
import {
  COHORT_PERSON,
  COHORT_SEND,
  CohortCallsSchema,
  cohortPerson,
  CohortSendSchema,
  JOINED_IN,
  unsentCohort,
} from "../schemas/cohorts.ts";

const people = z.number().int();
const cameAndBooked = {
  came: people.openapi({ description: "Everyone who came to it, booked and lost included." }),
  booked: people.openapi({ description: "Of those, how many had booked." }),
};

const LeadGroupsSchema = z
  .object({
    groups: z.array(
      z
        .object({
          id: z.enum(LEAD_GROUP_IDS),
          booked: people,
          contacted: people,
          not_contacted: people,
          dont_contact: people,
          lost: people,
          before: z.union([z.object(cameAndBooked).strict(), z.null()]).openapi({
            description: "The same of the days before; null with none, or where how far people got was not kept then.",
          }),
        })
        .strict(),
    ),
    before: z
      .union([
        z
          .object({
            from: z.iso.date(),
            to: z.iso.date(),
            stood_on: z.iso.date().openapi({
              description: "The day its people are counted as they stood on, so both had as long to book.",
            }),
            ...cameAndBooked,
          })
          .strict(),
        z.null(),
      ])
      .openapi({ description: "The same number of days just before those asked for; null where an end is open." }),
  })
  .strict()
  .openapi("LeadGroups");

const LeadGroupPageSchema = z
  .object({
    leads: z.array(
      z
        .object({
          ...COHORT_PERSON,
          lead_group: z.enum(LEAD_GROUP_IDS),
          step: z.enum(LEAD_STEPS).openapi({ description: "Where the Leads list says they stand." }),
          visit_type: z.union([z.enum(VISIT_TYPES), z.null()]).openapi({ description: "Their next visit's." }),
          lost: z.union([z.string(), z.null()]).openapi({ description: "Why they were lost, in words." }),
          place: z.union([z.string(), z.null()]).openapi({
            description: "Their city, or the pincode they gave where it is in none of ours; null for neither.",
          }),
        })
        .strict(),
    ),
  })
  .strict()
  .openapi("LeadGroupPage");

const listed = z.object({
  id: z.enum([...LEAD_GROUP_IDS, NOT_CONTACTED]).openapi({
    description: "A cohort, or not_contacted for everyone nobody has contacted, whichever cohort they are in.",
  }),
});
const joinedQuery = z.object(JOINED_IN);

const listRoute = opsRoute({
  method: "get",
  path: "/api/lead-groups",
  summary: "The people who joined in the days asked for, by how far they got: each cohort, an empty one too",
  request: { query: joinedQuery },
  responses: {
    200: { description: "The cohorts, in the page's order", ...json(LeadGroupsSchema) },
    400: errorResponse("invalid_request"),
  },
});

const groupRoute = opsRoute({
  method: "get",
  path: "/api/lead-groups/{id}",
  summary: "Everyone who came to a cohort, booked and lost included, the latest to join first",
  request: { params: listed, query: joinedQuery },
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
      id: z.enum([...MESSAGED_LEAD_GROUPS, NOT_CONTACTED]).openapi({
        description: "Not those outside our area, who cannot book yet; not_contacted leaves them out.",
      }),
    }),
    body: {
      required: true,
      ...json(
        z
          .object({ template: z.enum(LEAD_TEMPLATES), ...COHORT_SEND })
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
  summary: "The people in a cohort who have not booked yet, reached by a call and not on WhatsApp, the latest first",
  request: { params: listed, query: joinedQuery },
  responses: {
    200: { description: "The people to call", ...json(CohortCallsSchema) },
    400: errorResponse("invalid_request"),
    404: errorResponse("not_found"),
  },
});

/** Whom the caller reaches, of those who joined in the days asked for, as they stand now. */
async function askedBy(c: Context<AppEnv>, query: Pick<CohortSendAsked, "joined_from" | "joined_to">): Promise<CameIn> {
  return { reach: reachBinding(await routeReach(c)), joined: joinedIn(query), now: c.var.deps.now() };
}

export function registerOpsLeadGroups(app: App): void {
  app.openapi(listRoute, async (c) => {
    const { groups, before } = await listLeadGroups(c.env.DB, await askedBy(c, c.req.valid("query")));
    if (before === null) return c.json({ groups, before }, 200);
    const { from, to, stoodOn, came, booked } = before;
    return c.json({ groups, before: { from, to, stood_on: stoodOn, came, booked } }, 200);
  });

  app.openapi(groupRoute, async (c) => {
    const asked = await askedBy(c, c.req.valid("query"));
    const [leads, { words }] = await Promise.all([
      leadsInGroup(c.env.DB, c.req.valid("param").id, asked),
      leadLostReasons(c.env.DB),
    ]);
    return c.json(
      {
        leads: leads.map((lead) => ({
          ...cohortPerson(lead),
          lead_group: lead.lead_group,
          step: lead.step,
          visit_type: lead.visit_type,
          lost: lead.lost_reason === null ? null : (words.get(lead.lost_reason) ?? lead.lost_reason),
          place: lead.city ?? lead.pincode,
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
    const calls = await callsOf(c, { kind: "lead_group", id: c.req.valid("param").id }, joinedIn(c.req.valid("query")));
    return calls === null ? refuse(c, "not_found") : c.json({ calls }, 200);
  });
}
