// One task of every kind Tasks lists, about whoever and whose with the longest names, overdue and still to come by turns.
// Every name, number and date is made up; all are read at 10:30 am in India on 22 September 2027 (TASKS_READ_ON).

import type { OpsReply } from "../answer.ts";
import { PLAIN } from "../tasks-fixtures.ts";

type Board = OpsReply<"/api/tasks">;
type Group = Board["groups"][number];
type Task = Group["tasks"][number];
type Facts = Task["facts"];
/** What each kind turns on: one with none here does not typecheck. */
type OfEach = { readonly [Kind in Facts["group"]]: Omit<Extract<Facts, { group: Kind }>, "group"> };

export const LONGEST = "Raghunandan Krishnamurthy";
const OWNER = "raghunandan.krishnamurthy@maneman.test";
const VISIT = { kind: "consultation", starts_at: "2027-09-29T09:30:00.000Z" } as const;
const ITEM = { name: "Protein treatment", quantity: 3, unit: "sachet", sku: "TRT-004", sku_size: 1 };
const DAY = "2027-09-29";
const AT = VISIT.starts_at;
const technician = LONGEST;

const FACTS: OfEach = {
  untold_move: { starts_at: AT, reason: "no_consent" },
  move_unanswered: { date: DAY, window: "afternoon", ran_out: true },
  reschedule_request: { ...VISIT, technician, reason: "running_late" },
  visit_not_begun: { ...VISIT, technician },
  late_for_next_visit: { ...VISIT, technician, minutes: 45 },
  visit_left_open: { status: "in_progress", starts_at: AT },
  unassigned_visit: VISIT,
  recall_call: { piece_codes: ["MM-STD-4417-K", "MM-STD-4418-K"] },
  unanswered_chat: { mobile: "+919000004471", instagram: null },
  message_undelivered: { kind: "visit_cancelled", code: "131049" },
  asked_for_person: { note: "Wants to talk about a replacement before the wedding.", to_us: false },
  told_problem: { note: "The front edge lifts since the gym.", to_us: true },
  told_booked: { to: AT, taken: true, no_calls: true },
  told_moved: { to: AT, visit_id: null, still: null, kind: "replacement", has_visits: true, no_calls: true },
  call_not_known: { to_us: false },
  call_this_number: { flow: "new_lead", flow_name: "New lead", step: "second_call", nth: 2, channel: "google_ads" },
  erasure_follow_up: {
    lead: "4410000000000471",
    person: "11000000-0000-4000-8000-000000000471",
    calls: ["bolna 11000000-0000-4000-8000-000000000472"],
  },
  city_matter: { note: "The stockroom’s key is missing" },
  remedy_approval: { visits: 2, reason: "late" },
  leave_conflict: { starts_at: AT, technician },
  leave_request: { technician, from: DAY, to: "2027-10-02", note: "A wedding in Vishakhapatnam", leave_type: "casual" },
  address_to_confirm: { starts_at: AT },
  fit_details_missing: { kind: "replacement", starts_at: AT, missing: { size: true, colour: true, density: true } },
  lead_to_contact: { mobile: "+919000004471" },
  lead_follow_up: { at: AT, why: "try_again", was_lost: "Too expensive", mobile: "+919000004471" },
  lead_chat: { mobile: "+919000004471", instagram: "raghunandan.krishnamurthy" },
  consultation_request: {
    ...{ date: DAY, window: "afternoon", one_visit: true, discount_code: "WEDDINGSEASON", first_fit: null },
  },
  first_fit_to_book: { consulted_at: AT, fit_window: "afternoon", picked: "Mane Man Signature" },
  patch_ending: { kind: "french_lace", ends_month: "2027-10" },
  patch_service_due: { last_service_on: "2027-08-20", due_on: DAY },
  heard_from_missing: { consulted_at: AT },
  replacement_order: { piece_code: "MM-STD-4417-K", due_on: DAY, no_contact: true },
  made_to_order_ask: { kind: "replacement", name: "Mane Man Signature" },
  custom_order_to_send: {
    ...{ order: 42, purchase_order: 42, purchase_order_id: "12000000-0000-4000-8000-000000000042", approved: true },
  },
  custom_piece_to_fit: {
    ...{ order: 42, piece_code: "MM-CUS-0042-K", held_at: "Gurgaon stockroom", fit: "replacement", no_contact: true },
  },
  stock_at_risk: { consumable_code: "TRT-004", name: "Protein treatment", starts_at: AT },
  at_risk_client: { last_visit_at: "2027-05-20T09:30:00.000Z", due_on: "2027-06-20" },
  partial_visit: {
    ...{ kind: "replacement", reason_code: "other", reason: "The client had to leave", not_fitted: null },
    ...{ ask: "tomorrow_morning", no_contact: false },
  },
  consumables_short: {
    ...{ ...VISIT, reason: "client_supplies", technician },
    short: [{ name: "Protein treatment", expected: 3, used: 1 }],
  },
  fit_unsigned: { kind: "replacement", reason: "Phone switched off", technician, flag: "The hairline" },
  fit_guarantee_claim: {
    ...{ reference: "MM-ISS-0032", fitted_on: "2027-09-01", sign_off: "declined", conversation_id: null, photos: 4 },
    references: ["MM-ISS-0032"],
  },
  low_rating: { kind: "replacement", stars: 2, technician, visited_on: "2027-09-10" },
  kit_request: {
    ...{ technician_id: "t1", technician, reason: "spilled_or_broken", note: null },
    items: [{ code: "treatment", ...ITEM, held: 0, in_warehouse: 40 }],
  },
  items_missing: { technician, items: [{ ...ITEM, label: "T-0042" }] },
  kit_to_issue: { technician },
  referral_review: { signal: "shared_address" },
  no_show_decision: { technician },
  no_show_dispute: { kept: 200000 },
  number_change: {},
  erasure_request: {},
  grievance: {},
  draft_invoice: { invoice_id: "4410000000000042" },
  payment_owed: {
    ...{ state: "refused", amount: 4500000, url: null, product: "Mane Man Signature" },
    visit_id: "13000000-0000-4000-8000-000000000042",
  },
  upi_due: { kind: "replacement", starts_at: AT, amount: 4500000 },
  payment_to_refund: { why: "refund_failed", amount: 4500000, payment: "pay_Qa1b2c3d4e5f6g", failed: null, sent: null },
  staff_task_operations: {},
  staff_task_customer_care: {},
  staff_task_finance: {},
  staff_task_growth: {},
  staff_task_admin: {},
};

/** About a technician or a thing, so their rows go by that and name no client. */
const NOBODYS = new Set<string>(["leave_request", "kit_request", "items_missing", "kit_to_issue", "stock_at_risk"]);

const groups = Object.entries(FACTS).map(([group, facts], nth): Group => {
  const id = `98000000-0000-4000-8000-${String(nth).padStart(12, "0")}`;
  const task = {
    ...{ id, person: NOBODYS.has(group) ? null : { id, name: LONGEST }, facts: { group, ...facts } },
    ...{ detail: null, since: "2027-09-08T06:30:00.000Z", owner: nth % 3 === 2 ? null : OWNER },
    due: nth % 2 === 0 ? "2027-09-10T06:30:00.000Z" : "2028-04-20T06:30:00.000Z",
  };
  return { group, count: 1, ...PLAIN, tasks: [task] } as Group;
});

/** The board of them all, whoever is signed in among those a task may be given to. */
export const EVERY_KIND: Board = {
  ...{ overdue: groups.length, truncated: false, low_stock_places: 0, stock_to_send: 0, snoozed: [], lapsed: 0 },
  ...{ staff: [OWNER, "ops@localhost"], groups },
};
