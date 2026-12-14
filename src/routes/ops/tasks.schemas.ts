// What each task on the board turns on, by its group (src/domain/ops/task-facts.ts), as GET /api/tasks answers it.

import { SHORT_REASONS } from "../../policy/consumable-shortfall.ts";
import { FINISH_ASKS } from "../../policy/finish-the-work.ts";
import { z } from "@hono/zod-openapi";
import { REQUEST_REASONS } from "../../config/kit-requests.ts";
import { BOOKING_WINDOWS } from "../../config/scheduling.ts";
import { VISIT_TYPES } from "../../config/visit-types.ts";
import { RESCHEDULE_REASONS } from "../../domain/dispatch/reschedule-requests.ts";
import { HR_LEAVE_TYPES } from "../../providers/hr/index.ts";
import { MonthSchema, PatchKindSchema } from "../../domain/field/job-event-bodies.ts";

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

const facts = <Group extends string, Shape extends z.ZodRawShape>(group: Group, shape: Shape) =>
  z.object({ group: z.literal(group), ...shape }).strict();

export const TaskFactsSchema = z
  .discriminatedUnion("group", [
    facts("unanswered_chat", { mobile: z.string() }),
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
    facts("replacement_order", { piece_code: z.string(), due_on: day }),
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
    }),
    facts("recall_call", { piece_codes: z.array(z.string()) }),
    facts("stock_at_risk", { consumable_code: z.string().nullable(), name: z.string().nullable() }),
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
    }),
    facts("consumables_short", {
      kind,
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
    }),
    facts("fit_unsigned", {
      kind,
      reason: z.string().openapi({ description: "Why the client did not sign, as the technician recorded it." }),
      technician: z.string(),
      flag: z.string().nullable().openapi({
        description: "What the client last said wasn't right before then; null where they never flagged.",
      }),
    }),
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
      amount: paise.openapi({ description: "Owed back, in paise." }),
      payment: z.string().openapi({ description: "The Razorpay payment to refund it from." }),
    }),
  ])
  .openapi("TaskFacts", { description: "What the task turns on, by its group." });
