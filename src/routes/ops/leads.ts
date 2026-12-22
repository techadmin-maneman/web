// Leads, whom Growth follow up until their first fit (docs/decisions/0413-leads-for-growth.md), behind Access:
//
// - POST /api/leads/find: the leads the caller reaches, the next to contact first, narrowed and searched. A POST, so a
//   name or a number stays out of the URL.
// - GET /api/leads/{id}: one lead, what has passed between us, and what logging a contact may pick.
// - POST /api/leads/{id}/contacts: a contact logged, with what it told us of them.
// - POST /api/leads/{id}/owner: the lead moved to another of the Growth team.
//
// Taking a lead on a call, and marking one lost, are ./attribution.ts's.

import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { listCities } from "../../domain/cities/cities.ts";
import { currentPatchStatements } from "../../domain/clients/current-patch.ts";
import { welcomeStatement, welcomeWritten } from "../../domain/visits/own-patch-messages.ts";
import { reachBinding } from "../../domain/clients/places.ts";
import { isCityToSay, saidCityStatements } from "../../domain/clients/said-city.ts";
import { contactStatements } from "../../domain/leads/lead-contacts.ts";
import { standardServiceDays } from "../../domain/booking/packages.ts";
import { LEAD_FOLLOW_UPS, LEAD_PATCHES, LEADS_PER_PAGE, listLeads, oneLead } from "../../domain/leads/lead-list.ts";
import { growthEmails, moveLead } from "../../domain/leads/lead-owners.ts";
import { lostStatements } from "../../domain/leads/lead-stages.ts";
import { leadLostReasons, type LostReasons } from "../../domain/leads/lost-words.ts";
import { written } from "../../http/audit.ts";
import { queueCrmContact } from "../../http/contact-sync.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { queueMessage } from "../../http/queue-message.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { countOf, CursorQuery, cursorOf, NextCursor } from "../../http/paging.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { clientInReach, routeReach } from "../../http/staff-access.ts";
import { clearingTasks } from "../../http/task-board.ts";
import { DAY_MS, MINUTE_MS } from "../../lib/durations.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { CHANNEL_CODES } from "../../policy/channels.ts";
import { monthsWorn } from "../../policy/current-patch.ts";
import { CONTACT_NOTE_MAX, CONTACT_OUTCOMES, CONTACT_WAYS, LEAD_STEPS } from "../../policy/leads.ts";
import { ClientSearchSchema, searchOf } from "../schemas/client-search.ts";
import { PatchSaidSchema } from "../schemas/current-patch.ts";
import { LeadChoicesSchema, LeadSchema, LostSchema } from "../schemas/leads.ts";

const Id = z.object({ id: z.uuid() });
const NotFound = errorResponse("not_found: no such lead in the caller's cities: nobody, a client by now, or erased");

const findRoute = opsRoute({
  method: "post",
  path: "/api/leads/find",
  summary: "The leads, the next to contact first: those still open, or at one step, narrowed and searched",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({
            step: z.enum(LEAD_STEPS).optional().openapi({ description: "Left out, every lead still open." }),
            text: ClientSearchSchema.optional(),
            city: z.string().trim().min(1).max(60).optional(),
            source: z.enum(CHANNEL_CODES).optional(),
            owner: z.string().max(320).optional().openapi({ description: "By e-mail; empty for those nobody has." }),
            patch: z.enum(LEAD_PATCHES).optional().openapi({ description: "Whether they wear a patch now." }),
            follow_up: z
              .enum(LEAD_FOLLOW_UPS)
              .optional()
              .openapi({ description: "due: today, or before; overdue: its time has passed; none: nothing is set." }),
            joined_from: z.iso.date().optional().openapi({ description: "India's day they reached us, or after." }),
            joined_to: z.iso.date().optional().openapi({ description: "That day, or before." }),
            cursor: CursorQuery,
          })
          .strict()
          .openapi("LeadFind"),
      ),
    },
  },
  responses: {
    200: {
      description: `A page of ${String(LEADS_PER_PAGE)}`,
      ...json(
        z
          .object({
            leads: z.array(LeadSchema),
            counts: z
              .object({
                open: z.number().int(),
                ...Object.fromEntries(LEAD_STEPS.map((step) => [step, z.number().int()])),
              } as Record<(typeof LEAD_STEPS)[number] | "open", z.ZodNumber>)
              .strict()
              .openapi({ description: "How many stand at each step, over the rest of what was asked." }),
            due: z
              .number()
              .int()
              .openapi({ description: "How many of those open are to be contacted today, or were." }),
            owners: z.array(z.string()).openapi({ description: "Whoever has a lead the caller reaches, by e-mail." }),
            choices: LeadChoicesSchema,
            next_cursor: NextCursor,
          })
          .strict()
          .openapi("Leads"),
      ),
    },
    400: errorResponse("invalid_request: a cursor this list did not give, or a field that is not one"),
  },
});

const readRoute = opsRoute({
  method: "get",
  path: "/api/leads/{id}",
  summary: "One lead: where they stand, and what logging a contact may pick",
  request: { params: Id },
  responses: {
    200: {
      description: "The lead",
      ...json(
        z
          .object({
            lead: LeadSchema,
            choices: LeadChoicesSchema,
            team: z.array(z.string()).openapi({ description: "The Growth team, by e-mail." }),
          })
          .strict()
          .openapi("LeadRecord"),
      ),
    },
    404: NotFound,
  },
});

const ContactSchema = z
  .object({
    way: z.enum(CONTACT_WAYS),
    outcome: z.enum(CONTACT_OUTCOMES),
    note: z.string().trim().min(1).max(CONTACT_NOTE_MAX).optional(),
    follow_up_at: z.iso.datetime().optional().openapi({
      description:
        "When to contact them next, within a year; left out for none. In place of the one before, either way.",
    }),
    patch: PatchSaidSchema.optional().openapi({ description: "The patch they wear, as they just said." }),
    city: z.string().trim().min(1).max(60).optional().openapi({
      description: "The city they are in: one of `cities`, or elsewhere.",
    }),
    lost: LostSchema.optional().openapi({
      description:
        "Why they are lost: asked of someone not interested and of a wrong number, and allowed of no answer.",
    }),
  })
  .strict()
  .refine(({ outcome, lost }) => lost !== undefined || (outcome !== "not_interested" && outcome !== "wrong"), {
    message: "why they are lost",
    path: ["lost"],
  })
  .refine(({ outcome, lost }) => lost === undefined || (outcome !== "spoke" && outcome !== "later"), {
    message: "they are not lost",
    path: ["lost"],
  })
  .refine(({ lost, follow_up_at: at }) => lost === undefined || at === undefined, {
    message: "one lost is tried again instead",
    path: ["follow_up_at"],
  });

const contactRoute = opsRoute({
  method: "post",
  path: "/api/leads/{id}/contacts",
  summary: "Log a contact with a lead: how, what came of it, when next, and what they told us of themselves",
  request: { params: Id, body: { required: true, ...json(ContactSchema.openapi("LeadContact")) } },
  responses: {
    200: { description: "The lead as they now stand", ...json(LeadSchema) },
    400: errorResponse(
      "invalid_request: fields names follow_up_at for a time gone by or over a year off, city for none of ours, " +
        "lost.reason for a code not offered, lost.try_on for a day gone by or for one who asked us not to contact them",
    ),
    404: NotFound,
    409: errorResponse("superseded: marked lost meanwhile, by someone else; reopened, a contact may be logged again"),
  },
});

const ownerRoute = opsRoute({
  method: "post",
  path: "/api/leads/{id}/owner",
  summary: "Move a lead to another of the Growth team",
  request: {
    params: Id,
    body: { required: true, ...json(z.object({ email: z.email() }).strict().openapi("LeadOwnerMove")) },
  },
  responses: {
    200: { description: "The lead as they now stand", ...json(LeadSchema) },
    400: errorResponse("invalid_request: fields names email when it is not one of the Growth team"),
    404: NotFound,
  },
});

/** What when a lead is contacted next is worked out with. */
async function clockFor(c: Context<AppEnv>) {
  const { careHours, leadRules, patchWear, nextVisitDays, lostAfterDays } = await opsInputs(c);
  return {
    ...{ now: c.var.deps.now(), hours: careHours, rules: leadRules, patchCallDays: patchWear.call_days },
    ...{ atRiskAfterDue: nextVisitDays.at_risk_after_due, lostAfter: lostAfterDays },
  };
}

type Listed = NonNullable<Awaited<ReturnType<typeof oneLead>>>;

const leadBody = (lead: Listed, { words }: LostReasons) => ({
  ...lead,
  last: lead.last === null ? null : { way: null, outcome: null, ...lead.last },
  lost: lead.lost === null ? null : { ...lead.lost, label: words.get(lead.lost.reason) ?? lead.lost.reason },
  was_lost:
    lead.was_lost === null
      ? null
      : { label: words.get(lead.was_lost.reason) ?? lead.was_lost.reason, objection: lead.was_lost.objection },
});

async function choicesOf(c: Context<AppEnv>, { offered }: LostReasons) {
  const db = c.env.DB;
  const [cities, { leadRules, patchWear }, serviceDays] = await Promise.all([
    listCities(db),
    opsInputs(c),
    standardServiceDays(db),
  ]);
  return {
    cities: cities.map(({ name }) => name),
    lost_reasons: offered.map(({ id, label }) => ({ code: id, label })),
    tries: leadRules.tries,
    months_worn: monthsWorn(patchWear),
    service_days: serviceDays,
  };
}

/** The lead as they stand, where the caller reaches them; null for anyone who is none. */
const leadNow = async (c: Context<AppEnv>, personId: string): Promise<Listed | null> =>
  oneLead(c.env.DB, { personId, reach: reachBinding(await routeReach(c)), clock: await clockFor(c) });

/** A follow-up is for a time to come: a minute ago is now, and nobody plans one over a year off. */
const isToCome = (at: Date, now: Date): boolean =>
  at.getTime() > now.getTime() - MINUTE_MS && at.getTime() < now.getTime() + 366 * DAY_MS;

/** The field of a contact that cannot be so; null where it all can. */
async function fieldWrong(
  c: Context<AppEnv>,
  contact: z.infer<typeof ContactSchema>,
  reasons: LostReasons,
): Promise<string | null> {
  const { follow_up_at: at, city, lost, patch } = contact;
  const now = c.var.deps.now();
  if ((patch?.last_service_date ?? "") > indiaDate(now)) return "patch.last_service_date";
  if (at !== undefined && !isToCome(new Date(at), now)) return "follow_up_at";
  if (city !== undefined && !(await isCityToSay(c.env.DB, city))) return "city";
  if (lost !== undefined && !reasons.offered.some(({ id }) => id === lost.reason)) return "lost.reason";
  return lost?.try_on !== undefined && lost.try_on <= indiaDate(now) ? "lost.try_on" : null;
}

function registerReads(app: App): void {
  app.openapi(findRoute, async (c) => {
    const { cursor, text, ...asked } = c.req.valid("json");
    const page = countOf(cursor);
    if (page === null) return refuse(c, "invalid_request", ["cursor"]);
    const [reached, clock, reasons] = await Promise.all([routeReach(c), clockFor(c), leadLostReasons(c.env.DB)]);
    const filter = {
      ...{ step: asked.step, city: asked.city, source: asked.source, owner: asked.owner, patch: asked.patch },
      ...{ followUp: asked.follow_up, joinedFrom: asked.joined_from, joinedTo: asked.joined_to },
      search: text === undefined ? undefined : (searchOf(text) ?? undefined),
    };
    const [found, choices] = await Promise.all([
      listLeads(c.env.DB, { filter, reach: reachBinding(reached), page, clock }),
      choicesOf(c, reasons),
    ]);
    const { leads, counts, due, owners, more } = found;
    return c.json(
      {
        ...{ leads: leads.map((lead) => leadBody(lead, reasons)), counts, due, owners, choices },
        next_cursor: more ? cursorOf(String(page + 1)) : null,
      },
      200,
    );
  });

  app.openapi(readRoute, async (c) => {
    const { id } = c.req.valid("param");
    const lead = await leadNow(c, id);
    if (lead === null) return refuse(c, "not_found");
    const reasons = await leadLostReasons(c.env.DB);
    const [choices, team] = await Promise.all([choicesOf(c, reasons), growthEmails(c.env.DB)]);
    return c.json({ lead: leadBody(lead, reasons), choices, team }, 200);
  });
}

export function registerOpsLeads(app: App): void {
  registerReads(app);
  app.openapi(contactRoute, async (c) => {
    const { id } = c.req.valid("param");
    const contact = c.req.valid("json");
    const db = c.env.DB;
    const asked = await leadNow(c, id);
    if (asked === null) return refuse(c, "not_found");
    const reasons = await leadLostReasons(db);
    const wrong = await fieldWrong(c, contact, reasons);
    if (wrong !== null) return refuse(c, "invalid_request", [wrong]);
    const { way, outcome, note = null, follow_up_at: followUpAt, patch, city, lost } = contact;
    if (asked.no_contact && lost?.try_on !== undefined) return refuse(c, "invalid_request", ["lost.try_on"]);
    // A follow-up with one lost would be seen by nobody.
    if (asked.lost !== null && lost === undefined) return refuse(c, "superseded");
    const by = { personId: id, ...written(c) };
    const audit = { surface: "ops", actor: by.actor, requestId: by.requestId } as const;
    const next = followUpAt === undefined ? null : new Date(followUpAt);
    const worn = monthsWorn((await opsInputs(c)).patchWear);
    const said = { personId: id, worn, callsStopped: "as_before", now: by.now, audit } as const;
    const statements = [
      ...(patch === undefined ? [] : await currentPatchStatements(db, { ...said, patch })),
      ...(city === undefined ? [] : saidCityStatements(db, { ...by, city })),
      ...contactStatements(db, { ...by, way, outcome, note, followUpAt: next }),
      ...(lost === undefined ? [] : lostStatements(db, { ...by, lost: lostOf(lost) })),
      ...(patch === undefined ? [] : [welcomeStatement(db, by)]),
    ];
    const how = lost === undefined ? "call_logged" : "marked_lost";
    const saved = await clearingTasks(c, { person: id, how }, () => db.batch(statements));
    const welcome = patch === undefined ? null : welcomeWritten(saved);
    if (welcome !== null) await queueMessage(c, welcome);
    if (lost?.no_contact === true) await queueCrmContact(c, id);
    const lead = await leadNow(c, id);
    return lead === null ? refuse(c, "not_found") : c.json(leadBody(lead, reasons), 200);
  });

  app.openapi(ownerRoute, async (c) => {
    const { id } = c.req.valid("param");
    if ((await clientInReach(c, id)) === null) return refuse(c, "not_found");
    const moved = await moveLead(c.env.DB, { personId: id, email: c.req.valid("json").email, ...written(c) });
    if (moved === "not_a_lead") return refuse(c, "not_found");
    if (moved === "not_on_team") return refuse(c, "invalid_request", ["email"]);
    const lead = await leadNow(c, id);
    return lead === null ? refuse(c, "not_found") : c.json(leadBody(lead, await leadLostReasons(c.env.DB)), 200);
  });
}

const lostOf = (lost: z.infer<typeof LostSchema>) => ({
  reason: lost.reason,
  objection: lost.objection ?? null,
  tryOn: lost.try_on ?? null,
  noContact: lost.no_contact === true,
});
