// A client's record in the console (./clients.ts): who they are, their address, visits, money, history and the invite
// they came with. Of an erased client, only what is kept: when they were erased, their visits and their money.

import { numberStanding } from "../../domain/clients/number-checked.ts";
import { reachBinding } from "../../domain/clients/places.ts";
import { NUMBER_STANDING } from "../schemas/number-checked.ts";
import { numbersBeside, standingRecord } from "../../lib/second-numbers.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { LEAD_SOURCES, leadSince } from "../../domain/clients/lead-since.ts";
import { isLead } from "../../domain/clients/leads.ts";
import { isNotAClient } from "../../domain/clients/not-a-client.ts";
import { packageOfRecord } from "../../domain/clients/client-package.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import { VISIT_TYPES } from "../../config/visit-types.ts";
import { currentAddress } from "../../domain/clients/profile.ts";
import { autoRefundsOf } from "../../domain/money/auto-refunds.ts";
import { INVOICE_STATES, LINK_STATES, paymentLinksOf, visitInvoicesOf } from "../../domain/money/client-billing.ts";
import { paymentEntries } from "../../domain/money/client-payments.ts";
import { creditBalance, creditOrigins } from "../../domain/money/credits.ts";
import { issueLogOf } from "../../domain/care/issue-log.ts";
import { clientVisitCodes } from "../../domain/money/discount-code-uses.ts";
import { partialVisitsClosed } from "../../domain/ops/task-closures.ts";
import { jobSheet, type JobSheet, type JobSheetList } from "../../domain/field/job-sheet-settings.ts";
import { lostReasonsOf } from "../../domain/visits/lost-reasons.ts";
import { clientInviteOf } from "../../domain/referrals/referrals.ts";
import { clientHistory, hairSystemInWear } from "../../domain/visits/client-history.ts";
import { CLIENT_STAGES, clientStage } from "../../domain/clients/client-stage.ts";
import { listVisits, visitOutcomes } from "../../domain/visits/client-visits.ts";
import { earlyClosesOf, VISIT_OUTCOMES } from "../../domain/visits/visit-status.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { anyClientInReach, routeReach } from "../../http/staff-access.ts";
import { EntrySchema } from "../client/payments.ts";
import { CityOfClientSchema, clientAddressOf, ClientAddressSchema, clientId } from "../schemas/clients.ts";
import { HISTORY_FIGURES, VisitSummarySchema } from "../schemas/visits.ts";
import { ClientInviteSchema } from "./client-referral.ts";
import { currentPatchOf, patchForCare } from "../../domain/clients/current-patch.ts";
import { cityOfClient } from "../../domain/clients/said-city.ts";
import { AutoRefundSchema, autoRefundOf } from "../schemas/auto-refunds.ts";
import { CurrentPatchSchema } from "../schemas/current-patch.ts";
import { CreditOriginsSchema } from "../schemas/credits.ts";
import { nextVisitFacts, type NextOffer } from "../../domain/visits/next-visit.ts";
import { opsInputs, stageDays } from "../../http/ops-inputs.ts";

const LostReasonSchema = z.object({ code: z.string(), label: z.string() }).strict();

const ClientVisitSchema = VisitSummarySchema.extend({
  lost_reason: z.union([LostReasonSchema, z.null()]).openapi({
    description: "On a closed consultation, why the client is not going ahead, in ops' words; null where none is kept.",
  }),
  not_fitted_reason: z.union([LostReasonSchema, z.null()]).openapi({
    description:
      "On a fit closed with \"Can't fit today\", why it was not fitted, in the job sheet's words; null where none " +
      "is kept (ADR 0270).",
  }),
  cannot_service: z.boolean().openapi({ description: "Whether their own patch was too worn to service (ADR 0406)." }),
  going_ahead: z.union([z.boolean(), z.null()]).openapi({
    description:
      "On a closed consultation, whether the client told the technician they are going ahead; null where not asked.",
  }),
  outcome: z
    .union([z.enum(VISIT_OUTCOMES), z.null()])
    .openapi({ description: "What the visit was closed as, a no-show being its own; null until it is closed." }),
  closed_without_follow_up: z
    .union([
      z
        .object({
          by: z.string().openapi({ description: "The Access e-mail of the member of staff who closed it." }),
          at: z.iso.datetime(),
          reason: z.union([z.string(), z.null()]).openapi({ description: "Null once the client is erased." }),
        })
        .strict(),
      z.null(),
    ])
    .openapi({
      description: "For a visit left partly done, ops closing its task without a follow-up visit; null otherwise.",
    }),
  discount_code: z
    .union([
      z
        .object({
          code: z.string(),
          amount_off: z
            .union([z.number().int(), z.null()])
            .openapi({ description: "In paise before GST; null until the visit's price is known." }),
          given_by: z.enum(["client", "technician", "ops"]),
        })
        .strict(),
      z.null(),
    ])
    .openapi({ description: "The discount code on the visit (docs/decisions/0108-discount-codes.md); else null." }),
  price_open: z.boolean().openapi({
    description: "Not yet paid for, linked or invoiced, so a discount code may still be entered on it or taken off.",
  }),
  requested_code: z.union([z.string(), z.null()]).openapi({
    description:
      "For a consultation and fit in one visit, the code the client typed on /book for it, honoured as it stood " +
      "then when entered on the visit; null for none.",
  }),
}).openapi("ClientVisit");

/**
 * The same derivation the client reads of themselves, with the replacement's
 * own day beside the month: ops order a piece against a date, and the board's
 * task queue already names one (src/domain/ops/tasks.ts).
 */
const OpsHistorySchema = z
  .object({
    ...HISTORY_FIGURES,
    replacement_due: z
      .union([z.object({ on: z.iso.date(), month: z.string(), piece_code: z.string() }).strict(), z.null()])
      .openapi({ description: "When the piece now in wear falls due; null when the client is wearing none." }),
    hair_system: z.union([z.string(), z.null()]).openapi({
      description: "The hair system they wear, as its piece's base names it, the newest fitted; null with none known.",
    }),
    issues: z
      .object({
        raised: z
          .number()
          .int()
          .openapi({ description: "Everything in their issue log: reports, concerns, disputes." }),
        open: z.number().int().openapi({ description: "Of those, how many are not yet resolved." }),
      })
      .strict(),
  })
  .strict()
  .openapi("ClientRecordHistory");

const ClientPaymentLinkSchema = z
  .object({
    id: z.uuid(),
    product: z.string().openapi({ description: "The service it pays for, by its name now." }),
    visit_date: z
      .union([z.iso.date(), z.null()])
      .openapi({ description: "India's date of the visit it pays for; null where the visit has no start." }),
    amount: z.number().int().openapi({ description: "In paise, GST included." }),
    reference: z.union([z.string(), z.null()]).openapi({
      description: "As the client reads it on Razorpay's page; null on a link made before links had one.",
    }),
    short_url: z
      .union([z.string(), z.null()])
      .openapi({ description: "The address Razorpay texted the client; null until Razorpay has made the link." }),
    sent_at: z.union([z.iso.datetime(), z.null()]),
    state: z.enum(LINK_STATES).openapi({
      description:
        "making: Razorpay has not made it yet, and it is asked again; open: sent and not paid; paid; refused: " +
        "Razorpay would not make it, so ops send one by hand; lapsed: closed unpaid.",
    }),
    paid_at: z.union([z.iso.datetime(), z.null()]),
  })
  .strict()
  .openapi("ClientPaymentLink");

const ClientInvoiceSchema = z
  .object({
    visit_id: z.uuid(),
    date: z.iso.date(),
    type: z.enum(VISIT_TYPES),
    state: z.enum(INVOICE_STATES).openapi({
      description: "to_raise: Books holds none yet; draft: Books holds it unsent; issued: sent to the client.",
    }),
    issued_at: z.union([z.iso.datetime(), z.null()]),
  })
  .strict()
  .openapi("ClientInvoice");

const RecordVisitsSchema = z
  .object({ upcoming: z.array(ClientVisitSchema), past: z.array(ClientVisitSchema) })
  .strict()
  .openapi({ description: "Upcoming soonest first; past newest first." });
/** What the client's money is on the record, kept as it is once they are erased. */
const RECORD_MONEY = {
  payments: z.array(EntrySchema).openapi({ description: "Payments and refunds as one list, newest first." }),
  payment_links: z.array(ClientPaymentLinkSchema).openapi({ description: "Every payment link, newest first." }),
  invoices: z
    .array(ClientInvoiceSchema)
    .openapi({ description: "Each finished visit sold for a price, with its invoice; the latest visit first." }),
};

const ClientRecordSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    mobile: z.string().openapi({ description: "E.164, as ops need it to call or message." }),
    second_numbers: z
      .array(z.string())
      .openapi({ description: "The other numbers they write and call from, of records merged into this one." }),
    stage: z.enum(CLIENT_STAGES).openapi({
      description: "How far along they are: a lead, consulted, fitted, or active while within their service cadence.",
    }),
    known_since: z.iso.datetime().openapi({ description: "When the person's record was first written." }),
    client_since: z
      .union([z.iso.datetime(), z.null()])
      .openapi({ description: "When they first booked; null for someone who has not." }),
    lead: z.union([z.object({ since: z.iso.datetime(), source: z.enum(LEAD_SOURCES) }).strict(), z.null()]).openapi({
      description: "When they became a lead, and by what; null once they have booked, and for one marked not a client.",
    }),
    is_lead: z.boolean().openapi({
      description: "Whether they are on Leads still: never fitted by us, and not marked not a client.",
    }),
    not_a_client: z
      .boolean()
      .openapi({ description: "Whether they only wrote to us, and Care marked them no client." }),
    ...NUMBER_STANDING,
    address: z.union([ClientAddressSchema, z.null()]).openapi({ description: "The address visits go to now." }),
    city: CityOfClientSchema,
    current_patch: z.union([CurrentPatchSchema, z.null()]).openapi({
      description:
        "The patch they wear that we did not supply (docs/decisions/0407-the-patch-they-wear.md); null once we have " +
        "fitted them, as they wear ours.",
    }),
    credits: z
      .union([
        z
          .object({ visits: z.number().int(), earliest_expiry: z.iso.datetime().nullable(), from: CreditOriginsSchema })
          .strict(),
        z.null(),
      ])
      .openapi({
        description: "Service visits left, when the soonest expires and where they came from; null with none left.",
      }),
    visits: RecordVisitsSchema,
    ...RECORD_MONEY,
    history: OpsHistorySchema,
    next_visit: z
      .union([
        z
          .object({
            type: z.enum(["first_fit", "service", "replacement"]),
            tier: z.string().nullable(),
            due_on: z.iso.date(),
          })
          .strict(),
        z.null(),
      ])
      .openapi({
        description:
          "What the client app offers them next, which Book a visit opens on: the replacement where the piece falls " +
          "due first. Null while a visit is booked, and before their consultation is done.",
      }),
    invite: z
      .union([ClientInviteSchema, z.null()])
      .openapi({ description: "The invite they came with, or ops attached; null for none." }),
    package: z
      .union([z.object({ code: z.string(), name: z.string(), chosen: z.boolean() }).strict(), z.null()])
      .openapi({
        description:
          "The package they are on: the one they booked or ops chose (chosen), else their consultation's recommendation; null for neither.",
      }),
    packages: z
      .array(z.object({ code: z.string(), name: z.string() }).strict())
      .openapi({ description: "The packages they may be put on: those sold today, and their own." }),
    auto_refunds: z
      .array(AutoRefundSchema)
      .openapi({ description: "Bookings that refunded their payment by themselves; the latest refund first." }),
    lost_reasons: z.array(LostReasonSchema).openapi({
      description: "What a closed consultation's reason may be set to, as the job sheet lists them (ADR 0149).",
    }),
  })
  .strict()
  .openapi("ClientRecord");

const ErasedClientRecordSchema = z
  .object({
    id: z.uuid(),
    erased_at: z.iso.datetime(),
    visits: RecordVisitsSchema.openapi({
      description:
        "Upcoming soonest first; past newest first. No discount code may be entered or taken off: price_open is false.",
    }),
    ...RECORD_MONEY,
  })
  .strict()
  .openapi("ErasedClientRecord", {
    description: "What is kept of a client once erased: their visits and their money. Nothing names them.",
  });
/**
 * The client's visits, each with how it closed, any closing of its task by hand, why a consultation's client is not
 * going ahead, and its discount code.
 */
async function recordVisits(db: D1Database, personId: string, now: Date, sheet: Promise<JobSheet>) {
  const visits = await listVisits(db, personId, now, { staff: true });
  const visitIds = [...visits.upcoming, ...visits.past].map((visit) => visit.id);
  const [outcomes, closings, codes, lost, early, { lostReasons, notFittedReasons }] = await Promise.all([
    visitOutcomes(db, visitIds),
    partialVisitsClosed(db, visitIds),
    clientVisitCodes(db, personId),
    lostReasonsOf(db, visitIds),
    earlyClosesOf(db, visitIds),
    sheet,
  ]);
  const wordsOf = (list: JobSheetList) =>
    new Map([...list.retired, ...list.items].map((item) => [item.id, item.label]));
  const reasonOf = (code: string | null | undefined, words: ReadonlyMap<string, string>) =>
    typeof code === "string" ? { code, label: words.get(code) ?? code } : null;
  const [lostWords, notFittedWords] = [wordsOf(lostReasons), wordsOf(notFittedReasons)];
  const withOutcome = (list: typeof visits.upcoming) =>
    list.map((visit) => ({
      ...visit,
      outcome: outcomes.get(visit.id) ?? null,
      closed_without_follow_up: closings.get(visit.id) ?? null,
      lost_reason: reasonOf(lost.lost.get(visit.id), lostWords),
      not_fitted_reason: reasonOf(early.get(visit.id)?.notFitted, notFittedWords),
      cannot_service: early.get(visit.id)?.unserviced ?? false,
      going_ahead: lost.said.get(visit.id) ?? null,
      discount_code: codes.get(visit.id)?.code ?? null,
      price_open: codes.get(visit.id)?.open ?? false,
      requested_code: codes.get(visit.id)?.requested ?? null,
    }));
  return { upcoming: withOutcome(visits.upcoming), past: withOutcome(visits.past) };
}

/** What is kept of an erased client: their visits, none of them open to a discount code any more, and their money. */
async function erasedRecord(db: D1Database, person: { id: string; erasedAt: string }, now: Date) {
  const personId = person.id;
  const [visits, payments, links, invoices] = await Promise.all([
    recordVisits(db, personId, now, jobSheet(db)),
    paymentEntries(db, personId, now),
    paymentLinksOf(db, personId, now),
    visitInvoicesOf(db, personId),
  ]);
  const closed = (list: typeof visits.upcoming) => list.map((visit) => ({ ...visit, price_open: false }));
  return {
    id: personId,
    erased_at: person.erasedAt,
    visits: { upcoming: closed(visits.upcoming), past: closed(visits.past) },
    payments,
    payment_links: links,
    invoices,
  };
}

const recordRoute = opsRoute({
  method: "get",
  path: "/api/clients/{id}",
  summary:
    "The client's record: who they are, their address, their visits, their money, their history and their invite; " +
    "of an erased client, when they were erased, their visits and their money. One merged into another is that one's",
  request: { params: clientId },
  responses: {
    200: { description: "The record", ...json(z.union([ClientRecordSchema, ErasedClientRecordSchema])) },
    400: errorResponse("invalid_request: the ID is not one"),
    404: errorResponse("not_found: no such client, or the client is outside the caller's cities"),
  },
});

const nextVisitOf = (offer: NextOffer | null) =>
  offer === null ? null : { type: offer.type, tier: offer.tier, due_on: offer.due_on };

export function registerOpsClientRecord(app: App): void {
  app.openapi(recordRoute, async (c) => {
    const db = c.env.DB;
    const id = await standingRecord(db, c.req.valid("param").id);
    const person = id === null ? null : await anyClientInReach(c, id);
    if (id === null || person === null) return refuse(c, "not_found");
    const now = c.var.deps.now();
    if (person.erased_at !== null) {
      return c.json(await erasedRecord(db, { id, erasedAt: person.erased_at }, now), 200);
    }

    const sheet = jobSheet(db);
    const next = opsInputs(c).then((inputs) => nextVisitFacts(db, id, now, inputs.nextVisitDays));
    const onPackage = packageOfRecord(db, id, indiaDate(now));
    const extras = Promise.all([
      creditOrigins(db, id, now),
      hairSystemInWear(db, id),
      issueLogOf(db, id),
      leadSince(db, id),
      isNotAClient(db, id),
      numbersBeside(db, id),
      Promise.all([currentPatchOf(db, id), opsInputs(c)]).then(([worn, set]) => patchForCare(worn, set.patchWear)),
      cityOfClient(db, id),
      isLead(db, id),
      routeReach(c).then((reached) => numberStanding(db, id, reachBinding(reached))),
    ]);
    const [address, credits, visits, stage, payments, links, invoices, history, invite, refunded] = await Promise.all([
      currentAddress(db, id),
      creditBalance(db, id, now),
      recordVisits(db, id, now, sheet),
      stageDays(c).then((days) => clientStage(db, id, days)),
      paymentEntries(db, id, now),
      paymentLinksOf(db, id, now),
      visitInvoicesOf(db, id),
      clientHistory(db, id),
      clientInviteOf(db, id),
      autoRefundsOf(db, id),
    ]);

    const [from, hairSystem, issues, lead, marked, secondNumbers, currentPatch, city, isALead, number] = await extras;
    return c.json(
      {
        id: person.id,
        name: person.name,
        mobile: person.mobile_e164,
        second_numbers: secondNumbers,
        stage,
        known_since: person.created_at,
        client_since: person.client_since,
        lead,
        is_lead: isALead,
        not_a_client: marked,
        ...number,
        address: address === null ? null : clientAddressOf(address),
        city,
        current_patch: currentPatch,
        credits: credits.visits > 0 ? { visits: credits.visits, earliest_expiry: credits.earliestExpiry, from } : null,
        visits,
        payments,
        payment_links: links,
        invoices,
        history: {
          ...history,
          hair_system: hairSystem,
          issues: { raised: issues.length, open: issues.filter((issue) => issue.state !== "resolved").length },
        },
        next_visit: nextVisitOf((await next).offer),
        invite,
        package: (await onPackage).current,
        packages: (await onPackage).choices,
        auto_refunds: refunded.map(autoRefundOf),
        lost_reasons: (await sheet).lostReasons.items.map((item) => ({ code: item.id, label: item.label })),
      },
      200,
    );
  });
}
