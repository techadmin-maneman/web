// The board as GET /api/tasks answers it (./tasks.ts): its groups, each task, and what one turns on, by its group
// (src/domain/ops/task-facts.ts).

import { SHORT_REASONS } from "../../policy/consumable-shortfall.ts";
import { FINISH_ASKS } from "../../policy/finish-the-work.ts";
import { z } from "@hono/zod-openapi";
import { REQUEST_REASONS } from "../../config/kit-requests.ts";
import { BOOKING_WINDOWS } from "../../config/scheduling.ts";
import { VISIT_TYPES } from "../../config/visit-types.ts";
import { RESCHEDULE_REASONS } from "../../domain/dispatch/reschedule-requests.ts";
import { HR_LEAVE_TYPES } from "../../providers/hr/index.ts";
import { MonthSchema, PatchKindSchema } from "../../domain/field/job-event-bodies.ts";
import { READ_CAP } from "../../domain/ops/tasks.ts";
import { STAFF_SEEN_WITHIN_DAYS, TASK_GROUPS, TASK_SLA_HOURS } from "../../policy/tasks.ts";

const instant = z.iso.datetime();
const day = z.iso.date();
const paise = z.number().int();
const window = z.enum(BOOKING_WINDOWS);
const kind = z.enum(VISIT_TYPES);

/** So much of an item, in its unit, with the SKU it is bought and sent in. */
const counted = {
  name: z.string(),
  quantity: z.number(),
  unit: z.string(),
  sku: z.string(),
  sku_size: z.number(),
};

/** Where a chat waiting on us is. */
const CHAT = {
  mobile: z.string(),
  instagram: z.string().nullable().openapi({ description: "Their account's name, for a chat on Instagram." }),
  number_left: z.boolean().optional().openapi({
    description: "Whether they have left the number they wrote from: they are answered on the one they have now.",
  }),
};

/** The start of the visit a task goes by for a caller who may not see its client. */
const visitStart = instant
  .optional()
  .openapi({ description: "The visit's start; left out where an old exit has none." });

const facts = <Group extends string, Shape extends z.ZodRawShape>(group: Group, shape: Shape) =>
  z.object({ group: z.literal(group), ...shape }).strict();

/** On a task that stays though they asked so, for the stock or for what they paid. */
const askedNot = z.boolean().openapi({
  description: "They asked us not to contact them: the row says so, and nothing is booked from it.",
});

export const TaskFactsSchema = z
  .discriminatedUnion("group", [
    facts("unanswered_chat", CHAT),
    facts("lead_chat", CHAT),
    facts("lead_to_contact", { mobile: z.string() }),
    facts("lead_follow_up", {
      at: instant,
      why: z.enum(["contact", "try_again"]).openapi({
        description: "Set with the last contact, or the day a lead lost is tried again.",
      }),
      was_lost: z.string().nullable().openapi({
        description: "Why one tried again was lost, in our words; null for any other.",
      }),
      mobile: z.string(),
    }),
    facts("city_matter", { note: z.string().nullable() }),
    facts("remedy_approval", { visits: z.number().int(), reason: z.string() }),
    facts("untold_move", {
      starts_at: instant.openapi({ description: "The start the visit moved to." }),
      reason: z.enum(["no_consent", "not_sent"]),
    }),
    facts("move_unanswered", { date: day, window, ran_out: z.boolean() }),
    facts("consultation_request", {
      date: day,
      window,
      one_visit: z.boolean(),
      discount_code: z.string().nullable(),
      first_fit: z.object({ window: window.nullable() }).strict().nullable().openapi({
        description: "A first fit asked for with it, and the window wanted, null for either; null for none.",
      }),
    }),
    facts("replacement_order", { piece_code: z.string(), due_on: day, no_contact: askedNot }),
    facts("made_to_order_ask", {
      kind: z.enum(["first_fit", "replacement"]).openapi({ description: "The visit it was asked at." }),
      name: z.string().openapi({ description: "The hair system, by its package's name." }),
    }),
    facts("custom_order_to_send", {
      order: z.number().int().openapi({ description: "The custom order's number, CU-0042 as 42." }),
      purchase_order: z.number().int().openapi({ description: "Its purchase order's number." }),
      purchase_order_id: z.uuid().openapi({ description: "Its purchase order's ID, to open it on Purchasing." }),
      approved: z.boolean().openapi({ description: "Approved already: only sending it is left." }),
    }),
    facts("custom_piece_to_fit", {
      order: z.number().int().openapi({ description: "The custom order's number." }),
      piece_code: z.string().openapi({ description: "The reserved piece's label." }),
      held_at: z.string().openapi({ description: "Where the piece is held: the warehouse, a stockroom or a kit." }),
      fit: z
        .enum(["first_fit", "replacement"])
        .openapi({ description: "The visit to book to fit it: a replacement for a client fitted before." }),
      no_contact: askedNot,
    }),
    facts("recall_call", { piece_codes: z.array(z.string()) }),
    facts("stock_at_risk", {
      consumable_code: z.string().nullable(),
      name: z.string().nullable(),
      starts_at: visitStart,
    }),
    facts("referral_review", { signal: z.string().nullable().openapi({ description: "The first fraud rule met." }) }),
    facts("grievance", {}),
    facts("number_change", {}),
    facts("erasure_request", {}),
    facts("staff_task_operations", {}),
    facts("staff_task_customer_care", {}),
    facts("staff_task_finance", {}),
    facts("staff_task_growth", {}),
    facts("staff_task_admin", {}),
    facts("no_show_decision", { technician: z.string().nullable() }),
    facts("draft_invoice", { invoice_id: z.string() }),
    facts("unassigned_visit", { kind, starts_at: instant }),
    facts("visit_not_begun", { kind, starts_at: instant, technician: z.string() }),
    facts("late_for_next_visit", { kind, starts_at: instant, technician: z.string(), minutes: z.number().int() }),
    facts("visit_left_open", { status: z.string(), starts_at: instant }),
    facts("leave_conflict", { starts_at: instant, technician: z.string() }),
    facts("leave_request", {
      technician: z.string(),
      from: z.iso.date(),
      to: z.iso.date(),
      note: z.union([z.string(), z.null()]),
      leave_type: z
        .union([z.enum(HR_LEAVE_TYPES), z.null()])
        .openapi({ description: "The kind asked for; null for none." }),
    }),
    facts("address_to_confirm", { starts_at: instant }),
    facts("fit_details_missing", {
      kind: z.enum(["first_fit", "replacement"]),
      starts_at: instant,
      missing: z
        .object({ size: z.boolean(), colour: z.boolean(), density: z.boolean() })
        .strict()
        .openapi({ description: "What of their hair profile is blank, which no hair patch can be matched without." }),
    }),
    facts("heard_from_missing", { consulted_at: instant }),
    facts("reschedule_request", {
      kind,
      starts_at: instant,
      technician: z.string(),
      reason: z.enum(RESCHEDULE_REASONS),
    }),
    facts("kit_request", {
      technician_id: z.string(),
      technician: z.string(),
      reason: z.enum(REQUEST_REASONS).nullable(),
      note: z.string().nullable(),
      items: z
        .array(
          z
            .object({
              code: z.string(),
              ...counted,
              held: z.number().openapi({ description: "What their kit has left of it." }),
              in_warehouse: z.number().nullable().openapi({ description: "Null for a caller who reads no warehouse." }),
            })
            .strict(),
        )
        .openapi({ description: "What they asked for, each figure in the item's unit." }),
    }),
    facts("items_missing", {
      technician: z.string(),
      items: z
        .array(z.object({ ...counted, label: z.string().nullable() }).strict())
        .openapi({ description: "What they did not receive, and the tools, by label, they cannot find." }),
    }),
    facts("kit_to_issue", { technician: z.string() }),
    facts("partial_visit", {
      kind,
      reason_code: z.string().nullable(),
      reason: z.string().nullable().openapi({ description: "In the words ops gave it, or the job sheet's." }),
      not_fitted: z.string().nullable().openapi({
        description: "A fit closed with \"Can't fit today\", why, in the job sheet's words; null for any other close.",
      }),
      ask: z
        .enum(FINISH_ASKS)
        .nullable()
        .openapi({ description: "How the technician suggested finishing it: a time, or ops to call; null for none." }),
      no_contact: askedNot,
    }),
    facts("consumables_short", {
      kind,
      starts_at: visitStart,
      reason: z.enum(SHORT_REASONS),
      technician: z.string(),
      short: z
        .array(z.object({ name: z.string(), expected: z.number(), used: z.number() }).strict())
        .openapi({ description: "Each consumable recorded below what was expected; empty where nothing was used." }),
    }),
    facts("erasure_follow_up", {
      lead: z
        .string()
        .nullable()
        .openapi({ description: "The CRM lead the client was, as kept; null where none was." }),
      person: z.string().openapi({ description: "The person's ID, which the CRM record carries as D1 Person ID." }),
      calls: z.array(z.string()).openapi({
        description: "Their calls, each its provider's name and what the provider knows it by; empty for none.",
      }),
    }),
    facts("fit_unsigned", {
      kind,
      reason: z.string().openapi({ description: "Why the client did not sign, as the technician recorded it." }),
      technician: z.string(),
      flag: z.string().nullable().openapi({
        description: "What the client last said wasn't right before then; null where they never flagged.",
      }),
    }),
    facts("asked_for_person", {
      note: z.string().nullable().openapi({ description: "What the assistant noted of the call; null for none." }),
    }),
    facts("call_not_known", {}),
    facts("message_undelivered", {
      kind: z.string().openapi({ description: "The message's kind, as visit_cancelled or tryon_result." }),
      code: z.string().nullable().openapi({
        description: "WhatsApp's code for why it refused, as 131049 (its cap on marketing messages); null for none.",
      }),
    }),
    facts("low_rating", {
      kind,
      stars: z.number().int().openapi({ description: "The client's stars, low under ops' setting when given." }),
      technician: z.string(),
      visited_on: z.iso.date().openapi({ description: "India's day of the visit." }),
    }),
    facts("fit_guarantee_claim", {
      reference: z.string().openapi({ description: "The report that opened the claim, as MM-ISS-0032." }),
      fitted_on: day,
      sign_off: z.enum(["asked", "signed", "flagged", "declined"]).nullable(),
      conversation_id: z.string().nullable().openapi({ description: "The Care chat the photographs are read beside." }),
      photos: z.number().int(),
      references: z
        .array(z.string())
        .openapi({ description: "The claim's reports, as MM-ISS-0032, whose photographs its drawer shows." }),
    }),
    facts("at_risk_client", { last_visit_at: instant, due_on: day }),
    facts("patch_ending", {
      kind: PatchKindSchema,
      ends_month: MonthSchema.openapi({ description: "The month it ends, as 2027-03." }),
    }),
    facts("patch_service_due", { last_service_on: day, due_on: day }),
    facts("first_fit_to_book", {
      consulted_at: instant,
      fit_window: window
        .nullable()
        .openapi({ description: "The consultation's; null where a fit cannot start in it." }),
      picked: z
        .string()
        .nullable()
        .openapi({ description: "The hair system the client picked at the consultation, by its name; null for none." }),
    }),
    facts("upi_due", {
      kind,
      starts_at: instant,
      amount: paise.openapi({ description: "Paid by UPI at the visit, in paise." }),
    }),
    facts("payment_owed", {
      state: z.enum(["sent", "unsent", "refused", "closed"]),
      amount: paise,
      url: z.string().nullable().openapi({ description: "Null until Razorpay made the link." }),
      product: z.string(),
      visit_id: z.uuid().openapi({ description: "The one visit it is owed for, which a UPI payment may settle." }),
    }),
    facts("no_show_dispute", { kept: paise.nullable().openapi({ description: "What the charge kept, in paise." }) }),
    facts("payment_to_refund", {
      why: z.enum(["let_go", "refund_failed", "not_fitted"]),
      amount: paise.openapi({
        description: "Owed back, in paise: of a refund that failed, what is still to send of it.",
      }),
      payment: z.string().openapi({ description: "The Razorpay payment to refund it from." }),
      failed: z
        .object({ amount: paise, at: z.iso.datetime() })
        .strict()
        .nullable()
        .openapi({ description: "What failed, in paise, and when; null for a payment no refund failed of." }),
      sent: z.object({ amount: paise, at: z.iso.datetime() }).strict().nullable().openapi({
        description:
          "What was sent since it failed, in paise, and when last; null while nothing was, when it cannot be closed.",
      }),
    }),
  ])
  .openapi("TaskFacts", { description: "What the task turns on, by its group." });

/** The tasks each group lists, the longest waits; its count is the whole queue's. */
export const TASKS_SHOWN = 50;

// Not held to an e-mail's form: what makes an owner is having signed in, and locally Access's stand-in is ops@localhost.
export const OwnerSchema = z
  .union([z.string().trim().min(1).max(254), z.null()])
  .openapi({ description: "The Access e-mail of the member of staff it is theirs; null while it is nobody's." });

const TaskSchema = z
  .object({
    id: z.uuid().openapi({
      description:
        "The queued row's own id, so the task can be reached where it is decided; for a first fit to book, the client's.",
    }),
    person: z
      .union([
        z
          .object({
            id: z.uuid(),
            name: z.string(),
            mobile: z
              .string()
              .optional()
              .openapi({
                description:
                  "On a move the client has not heard of, and a patch ending soon, their mobile, for the call; and for " +
                  "one who has given no name, to name them by. Left out elsewhere.",
              }),
          })
          .strict(),
        z.null(),
      ])
      .openapi({
        description:
          "Null for an erased client, whose record is gone, but on a payment to refund or an erasure to finish in the CRM, which name them as Erased.",
      }),
    visit: z
      .object({ id: z.uuid(), starts_at: z.iso.datetime() })
      .strict()
      .optional()
      .openapi({
        description:
          "The visit to come the dispatch board settles the task on, so the task can open it there: a move the " +
          "client has not heard of, and a job on its technician's day off. Left out for every other group.",
      }),
    facts: TaskFactsSchema,
    detail: z.union([z.string(), z.null()]).openapi({
      description:
        "Read facts instead: detail goes once no console reads it. The one fact the group turns on: a piece's label and the day it falls due, a fraud rule, a technician, a Books invoice; " +
        'for a move the client has not heard of, the start it moved to and why ("no_consent" or ' +
        '"not_sent", as the dispatch board\'s untold says); for a consultation asked for, its day and window and, ' +
        "where a first fit was asked for with it, " +
        '"first_fit" and the window wanted ("any" for either); for an at-risk client, the last visit\'s start and ' +
        "the day the next service fell due; for a first fit to book, the consultation's start and the window the fit " +
        "is offered in, the consultation's (\"any\" where a fit cannot start in it); for a payment owed, the link's state " +
        '("sent", "unsent" or "refused"), its amount in paise, its address ("-" until Razorpay made it) and the product; ' +
        'for a payment to refund, why ("let_go", a hold let go whose refund Razorpay would not make, or ' +
        '"refund_failed"), what is owed back in paise, and the Razorpay payment.',
    }),
    since: z.iso.datetime().openapi({ description: "When it started waiting." }),
    due: z.iso.datetime().openapi({
      description: `since plus the group's allowance, which ops set; ${String(TASK_SLA_HOURS.referral_review)} hours until they do.`,
    }),
    owner: OwnerSchema,
  })
  .strict()
  .openapi("Task");

export const TasksSchema = z
  .object({
    overdue: z.number().int().openapi({ description: "How many are past their day in India, across every group." }),
    truncated: z.boolean().openapi({
      description:
        `More were waiting than one look reads (${String(READ_CAP)} a statement): each group's count is whole, but ` +
        "the overdue figures, and each group's unowned and mine, may be short.",
    }),
    staff: z.array(z.string()).openapi({
      description:
        "The members of staff a task may be given to: those who have used the console in the last " +
        `${String(STAFF_SEEN_WITHIN_DAYS)} days, by e-mail.`,
    }),
    low_stock_places: z
      .number()
      .int()
      .openapi({
        description:
          "How many places within the caller's reach, the central store and each kit, hold something at or below its " +
          "level: Stock's badge.",
      }),
    lapsed: z.number().int().openapi({
      description: "How many tasks the board leaves out for having waited past the days ops set; none when asked for.",
    }),
    snoozed: z
      .array(
        z
          .object({
            group: z.enum(TASK_GROUPS),
            task: TaskSchema,
            until: z.iso.datetime().openapi({ description: "When it comes back by itself." }),
            snoozed_by: z.string().openapi({ description: "The member of staff who snoozed it, by e-mail." }),
          })
          .strict()
          .openapi("SnoozedTask"),
      )
      .openapi({
        description: "The tasks snoozed until later, the first to come back first, which no group lists or counts.",
      }),
    groups: z.array(
      z
        .object({
          group: z.enum(TASK_GROUPS),
          count: z
            .number()
            .int()
            .openapi({ description: "How many are waiting in the group in the caller's cities, all of them." }),
          overdue: z.number().int().openapi({ description: "Of those, how many are past their day in India." }),
          unowned: z.number().int().openapi({ description: "Of those, how many nobody has taken." }),
          mine: z.number().int().openapi({ description: "Of those, how many are the caller's own." }),
          closable: z
            .boolean()
            .openapi({ description: "Ops may close a task of the group without doing its thing, with a reason." }),
          snoozable: z
            .boolean()
            .openapi({ description: "Its tasks may be snoozed: all but the requests about a client's own data." }),
          tasks: z
            .array(TaskSchema)
            .openapi({ description: `The longest wait first, at most ${String(TASKS_SHOWN)}.` }),
        })
        .strict(),
    ),
  })
  .strict()
  .openapi("Tasks", { description: "Derived at read time from the queues themselves; there is no tasks table." });
