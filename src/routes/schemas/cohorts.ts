// What a cohort's page shows, sends and lists to call, alike for a PostHog cohort (src/routes/ops/cohorts.ts) and one of
// people who have not booked yet (src/routes/ops/lead-groups.ts).

import { z } from "@hono/zod-openapi";
import { lastOf, latestOf, type LastContactRow } from "../../domain/leads/last-contact.ts";
import type { Reached } from "../../domain/privacy/reached-by.ts";
import { errorResponse } from "../../http/errors.ts";
import { hasNumber } from "../../lib/has-number.ts";
import { CHANNEL_CODES, type ChannelCode } from "../../policy/channels.ts";
import { COHORT_SEND_AMONG_MAX } from "../../policy/cohort-messages.ts";
import { COHORT_STATUSES, REACHED_STATUSES, type CohortStatus } from "../../policy/lead-groups.ts";
import { CONTACT_OUTCOMES, CONTACT_WAYS } from "../../policy/leads.ts";

const ReachSchema = z.enum(["whatsapp", "call", "none"]).openapi({
  description:
    "whatsapp where the client takes news of launches on WhatsApp; call where they let us contact them, or only tried " +
    "a look on and never asked us not to, and never turned our WhatsApp off; otherwise none.",
});

/** A day someone may have joined on: of this century, so that as many days before it are days too. */
const JoinDay = z.iso.date().refine((day) => day.startsWith("20"), "A day of this century.");

/** The days someone joined us in, each included: a query, or part of what a message is asked to do. */
export const JOINED_IN = {
  joined_from: JoinDay.optional().openapi({ description: "India's day they first reached us, or after." }),
  joined_to: JoinDay.optional().openapi({ description: "India's day they first reached us, or before." }),
};

const CohortStatusSchema = z.enum(COHORT_STATUSES).openapi({
  description:
    "booked: a visit, a time held or a consultation asked for; lost: marked so by staff; dont_contact: nothing reaches " +
    "them; contacted: a call or a meeting logged, a message one of us wrote, or a cohort's; not_contacted: none of these.",
});

/** What a list shows of anyone in a cohort, of either kind. */
export const COHORT_PERSON = {
  id: z.uuid(),
  name: z.string().openapi({ description: "Empty for someone who has given us none: their number stands in." }),
  mobile: z.union([z.string(), z.null()]).openapi({ description: "Null once it is someone else's." }),
  status: CohortStatusSchema,
  channel: z.enum(CHANNEL_CODES).openapi({ description: "The channel that brought them." }),
  campaign: z.union([z.string(), z.null()]).openapi({
    description: "The campaign link they count on, else the campaign their first touch named.",
  }),
  joined_at: z.iso.datetime().openapi({ description: "When they first reached us." }),
  last: z
    .union([
      z
        .object({
          kind: z.enum(["contact", "wrote", "called", "replied", "messaged"]),
          at: z.iso.datetime(),
          way: z.union([z.enum(CONTACT_WAYS), z.null()]),
          outcome: z.union([z.enum(CONTACT_OUTCOMES), z.null()]),
        })
        .strict(),
      z.null(),
    ])
    .openapi({
      description: "The last time we were in touch: a contact logged, their message, our reply or a cohort's message.",
    }),
  reach: ReachSchema,
};

/** A list's row of someone in a cohort, as COHORT_PERSON has them. */
export function cohortPerson(row: CohortPersonRow) {
  const last = lastOf(row);
  const messaged = row.messaged_at === null ? null : { kind: "messaged" as const, at: row.messaged_at };
  const latest = latestOf([last, messaged].filter((contact) => contact !== null));
  return {
    id: row.id,
    name: row.name,
    mobile: hasNumber(row.mobile_e164) ? row.mobile_e164 : null,
    status: row.status,
    channel: row.channel,
    campaign: row.campaign,
    joined_at: row.joined_at,
    last: latest === null ? null : { way: null, outcome: null, ...latest },
    reach: row.reach,
  };
}

interface CohortPersonRow extends LastContactRow {
  readonly id: string;
  readonly name: string;
  readonly mobile_e164: string;
  readonly status: CohortStatus;
  readonly channel: ChannelCode;
  readonly campaign: string | null;
  readonly joined_at: string;
  readonly messaged_at: string | null;
  readonly reach: Reached;
}

/** What a message to a cohort is asked to do, beside its template. */
export const COHORT_SEND = {
  confirm: z.boolean(),
  whom: z.enum([...REACHED_STATUSES, "both"]).openapi({
    description: "Whom a confirmed send goes to. Nobody booked, lost or not to be contacted is ever sent one.",
  }),
  among: z.array(z.uuid()).max(COHORT_SEND_AMONG_MAX).optional().openapi({
    description: "The people the list shows, where it is narrowed: no one else is counted or sent it.",
  }),
  ...JOINED_IN,
};

const CohortSendCountsSchema = z
  .object({
    members: z.number().int().openapi({ description: "Those who stand so now." }),
    sending: z.number().int().openapi({
      description: "Those it goes to on WhatsApp: who take news of launches there and had it not within the gap.",
    }),
    to_call: z.number().int().openapi({ description: "Those to call instead, as the cohort's calls list them." }),
    had_it: z.number().int().openapi({ description: "Those it would go to who had it within the gap, held back." }),
  })
  .strict()
  .openapi("CohortSendCounts");

export const CohortSendSchema = z
  .object({ not_contacted: CohortSendCountsSchema, contacted: CohortSendCountsSchema, sent: z.boolean() })
  .strict()
  .openapi("CohortSendResult");

export const CohortCallsSchema = z
  .object({
    calls: z.array(
      z
        .object({
          id: z.uuid(),
          name: z.string().openapi({ description: "Empty for someone who has given us none: their number stands in." }),
          status: z.enum(REACHED_STATUSES),
          city: z.union([z.string(), z.null()]).openapi({
            description: "For someone who has not booked yet and is in none of our cities, the pincode they gave.",
          }),
          mobile: z.string(),
        })
        .strict(),
    ),
  })
  .strict()
  .openapi("CohortCalls");

export const unsentCohort = errorResponse(
  "template_awaiting: WhatsApp has not approved the template, so MSG91 would send none of it; nobody_to_send: " +
    "confirmed, it found no one left to send it to, as they had it meanwhile or their reach changed",
);
