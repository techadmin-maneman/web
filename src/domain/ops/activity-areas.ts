// What Activity's two lists narrow the audit log to (docs/decisions/0394-activity-by-person-area-and-action.md): the
// part of the business an entry is about, and what was done. An action of its own is sorted by its name; a call, which
// an app or the console made and no action stands beside, by its method and path.

import type { AuditAction } from "../platform/audit-actions.ts";

export const ACTIVITY_AREAS = [
  "campaigns",
  "cities",
  "clients",
  "discount_codes",
  "messages",
  "money",
  "prices",
  "referrals",
  "settings",
  "staff",
  "stock",
  "tasks",
  "technicians",
  "visits",
] as const;
export type ActivityArea = (typeof ACTIVITY_AREAS)[number];

/** What was done. A call the API refused did none of the others. */
export const ACTIVITY_KINDS = ["added", "cancelled", "changed", "deleted", "refused"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
type Done = Exclude<ActivityKind, "refused">;

/** The entries that only say a call was made, or refused: the rest are actions of their own. */
export const CALL_ACTIONS = ["ops.call", "client.call", "tech.call", "call.refused"] as const satisfies AuditAction[];
type OwnAction = Exclude<AuditAction, (typeof CALL_ACTIONS)[number]>;
type GroupOf<Action extends string> = Action extends `${infer Group}.${string}` ? Group : never;

/** Each group of actions, the word before the dot, and the area it is in. */
const GROUP_AREAS: Readonly<Record<GroupOf<OwnAction>, ActivityArea>> = {
  access: "staff",
  address: "clients",
  alert: "tasks",
  blackout: "settings",
  booking: "visits",
  campaign_link: "campaigns",
  care_leave: "staff",
  care_name: "staff",
  care_person: "clients",
  care_rota: "staff",
  channel: "referrals",
  chat: "messages",
  city: "cities",
  city_matter: "messages",
  city_price: "prices",
  city_rule: "cities",
  client: "clients",
  client_alert: "clients",
  cohort: "messages",
  consent: "clients",
  consumable: "stock",
  count_task: "stock",
  credit: "clients",
  add_on: "prices",
  custom_order: "stock",
  data: "clients",
  deletion: "clients",
  demand_event: "stock",
  discount_code: "discount_codes",
  dispatch: "visits",
  grievance: "clients",
  gst_registration: "cities",
  hair_profile: "clients",
  items: "stock",
  job_sheet: "settings",
  kit: "stock",
  kit_template: "stock",
  launch: "cities",
  lead: "clients",
  no_show: "visits",
  number_change: "clients",
  package: "prices",
  partner_payout: "referrals",
  pay_grade: "technicians",
  pay_rate: "technicians",
  payment: "money",
  person: "clients",
  photo: "clients",
  piece: "clients",
  piece_return: "stock",
  pincode: "cities",
  plan_line: "stock",
  price: "prices",
  purchase_order: "stock",
  qc_point: "stock",
  quick_reply: "messages",
  recall: "stock",
  referral: "referrals",
  remedy: "clients",
  role: "staff",
  service: "prices",
  setting: "settings",
  slot_times: "settings",
  spend: "campaigns",
  staff: "staff",
  staff_note: "clients",
  standard_cost: "prices",
  stock: "stock",
  supplier: "stock",
  supplier_claim: "stock",
  target: "settings",
  task: "tasks",
  technician: "technicians",
  technician_device: "technicians",
  tool: "stock",
  visit: "visits",
  word: "settings",
  zone: "cities",
};

/** What each word after the dot says was done; any other changed a record. */
const DONE_BY_WORD: Readonly<Partial<Record<string, Done>>> = {
  add: "added",
  ask: "added",
  attach: "added",
  book: "added",
  call: "added",
  draft: "added",
  give: "added",
  import: "added",
  leave: "added",
  make: "added",
  note: "added",
  place_add: "added",
  raise: "added",
  record: "added",
  reply: "added",
  request: "added",
  save: "added",
  schedule: "added",
  start: "added",
  token_add: "added",
  upi_record: "added",
  write: "added",
  cancel: "cancelled",
  give_back: "cancelled",
  leave_cancelled: "cancelled",
  proposal_withdrawn: "cancelled",
  withdraw: "cancelled",
  delete: "deleted",
  erase: "deleted",
  item_remove: "deleted",
  number_remove: "deleted",
  remove: "deleted",
  take_off: "deleted",
  token_remove: "deleted",
};

/**
 * Those their word says wrongly: a code taken off a visit still stands, and what was only looked at, or sent nothing, is
 * as it was. A draft of a flow is a change to it.
 */
const DONE_BY_ACTION: Readonly<Partial<Record<AuditAction, Done | null>>> = {
  "discount_code.remove": "changed",
  "data.export": null,
  "flow.draft": "changed",
  "payment.link_not_sent": null,
  "photo.view": null,
};

const isOwn = (action: AuditAction): action is OwnAction => !(CALL_ACTIONS as readonly AuditAction[]).includes(action);

/** The area an action of its own is in; null for a call. */
export function areaOfAction(action: AuditAction): ActivityArea | null {
  if (!isOwn(action)) return null;
  return GROUP_AREAS[action.slice(0, action.indexOf(".")) as GroupOf<OwnAction>];
}

/** What an action of its own did; null for a call, and for a look. */
export function doneByAction(action: AuditAction): Done | null {
  if (!isOwn(action)) return null;
  const said = DONE_BY_ACTION[action];
  if (said !== undefined) return said;
  return DONE_BY_WORD[action.slice(action.indexOf(".") + 1)] ?? "changed";
}

/** A pattern as SQLite's GLOB reads it, where * stands for anything, and what a call it matches is. */
type Rule<To> = readonly [pattern: string, is: To];

/** The area a call is in, by its path; the first that matches. */
export const CALL_AREAS: readonly Rule<ActivityArea>[] = [
  // What is about one record and filed under another's address.
  ["/api/*/discount-code*", "discount_codes"],
  ["/api/cities/*/prices*", "prices"],
  ["/api/clients/*/custom-orders*", "stock"],
  ["/api/clients/*/referral", "referrals"],
  ["/api/technicians/*/kit*", "stock"],
  ["/api/visits/*/upi-payment", "money"],
  ["/api/tech/jobs/*/payment-link*", "money"],
  ["/api/tech/jobs/*/fit-approval/check", "money"],
  // The technician app's.
  ["/api/tech/jobs*", "visits"],
  ["/api/tech/kit*", "stock"],
  ["/api/tech/*", "technicians"],
  // The console's, and the client app's.
  ["/api/access*", "staff"],
  ["/api/alerts*", "tasks"],
  ["/api/appointments*", "visits"],
  ["/api/blackouts*", "settings"],
  ["/api/bookings*", "visits"],
  ["/api/campaign-links*", "campaigns"],
  ["/api/care-team*", "staff"],
  ["/api/cities*", "cities"],
  ["/api/client-errors*", "settings"],
  ["/api/clients*", "clients"],
  ["/api/cohorts*", "messages"],
  ["/api/consumables*", "stock"],
  ["/api/conversations*", "messages"],
  ["/api/count-tasks*", "stock"],
  ["/api/custom-orders*", "stock"],
  ["/api/deletion-requests*", "clients"],
  ["/api/demand-events*", "stock"],
  ["/api/discount-codes*", "discount_codes"],
  ["/api/dispatch*", "visits"],
  ["/api/add-ons*", "prices"],
  ["/api/flows*", "settings"],
  ["/api/grievances*", "clients"],
  ["/api/gst-registrations*", "cities"],
  ["/api/hair-systems*", "stock"],
  ["/api/holds*", "visits"],
  ["/api/job-sheet*", "settings"],
  ["/api/kit-templates*", "stock"],
  ["/api/lead-groups*", "messages"],
  ["/api/leads*", "clients"],
  ["/api/leave-requests*", "technicians"],
  ["/api/message-alerts*", "messages"],
  ["/api/no-shows*", "visits"],
  ["/api/number-changes*", "clients"],
  ["/api/packages*", "prices"],
  ["/api/partner-statements*", "referrals"],
  ["/api/payment*", "money"],
  ["/api/pincode*", "cities"],
  ["/api/prices*", "prices"],
  ["/api/purchase-orders*", "stock"],
  ["/api/qc-points*", "stock"],
  ["/api/quick-replies*", "messages"],
  ["/api/recalls*", "stock"],
  ["/api/refer*", "referrals"],
  ["/api/remedies*", "clients"],
  ["/api/returned-pieces*", "stock"],
  ["/api/roles*", "staff"],
  ["/api/service-area*", "cities"],
  ["/api/service-usage*", "stock"],
  ["/api/services*", "prices"],
  ["/api/settings*", "settings"],
  ["/api/slot-times*", "settings"],
  ["/api/sos*", "technicians"],
  ["/api/spend*", "campaigns"],
  ["/api/staff*", "staff"],
  ["/api/standard-costs*", "prices"],
  ["/api/stock*", "stock"],
  ["/api/supplier*", "stock"],
  ["/api/supply-plan*", "stock"],
  ["/api/targets*", "settings"],
  ["/api/tasks*", "tasks"],
  ["/api/technician*", "technicians"],
  ["/api/tools*", "stock"],
  ["/api/visits*", "visits"],
  ["/api/words*", "settings"],
  ["/api/zones*", "cities"],
  // The rest of what a client's app calls is about the client: their profile, their phones, their concerns.
  ["/api/auth*", "clients"],
  ["/api/consents*", "clients"],
  ["/api/csp-reports*", "clients"],
  ["/api/deletion-request", "clients"],
  ["/api/me/*", "clients"],
  ["/api/number-change*", "clients"],
  ["/api/photos*", "clients"],
  ["/api/profile*", "clients"],
  ["/api/sessions*", "clients"],
];

/** What a call did, by its method and path; the first that matches. */
export const CALL_KINDS: readonly Rule<Done>[] = [
  ["POST */cancel", "cancelled"],
  ["POST */withdraw", "cancelled"],
  ["POST */let-go", "cancelled"],
  ["DELETE /api/holds/*/discount-code", "changed"],
  ["DELETE /api/visits/*/discount-code", "changed"],
  ["DELETE /api/holds/*", "cancelled"],
  ["DELETE /api/number-change", "cancelled"],
  ["DELETE /api/slot-times/*", "cancelled"],
  ["DELETE /api/cities/*/prices/*", "cancelled"],
  ["DELETE /api/cities/*/rules/*", "changed"],
  ["DELETE /api/clients/*/failure", "changed"],
  ["DELETE /api/sessions/*", "changed"],
  ["DELETE *", "deleted"],
  ["POST */discount-code/remove", "changed"],
  ["POST */delete", "deleted"],
  ["POST */release", "deleted"],
  ["POST */remove", "deleted"],
  ["POST */take-off", "deleted"],
  ["POST /api/clients/*/erasure", "deleted"],
  ["P[AU]T* *", "changed"],
  // What is sent to a record of its own adds to it.
  ["POST */alerts", "added"],
  ["POST */city-matter", "added"],
  ["POST */custom-orders", "added"],
  ["POST */from-directory", "added"],
  ["POST */grades", "added"],
  ["POST */items", "added"],
  ["POST */items/add", "added"],
  ["POST */kit/requests", "added"],
  ["POST */leave", "added"],
  ["POST */notes", "added"],
  ["POST */payouts", "added"],
  ["POST */photos", "added"],
  ["POST */places", "added"],
  ["POST */referral", "added"],
  ["POST */remedies", "added"],
  ["POST */replies", "added"],
  ["POST */service-tokens", "added"],
  ["POST */tech/sos", "added"],
  ["POST */updates", "added"],
  ["POST */upi-payment", "added"],
  ["POST /api/leads/call", "added"],
  ["POST /api/conversations/*/save", "added"],
  ["POST /api/me/problems", "added"],
  ["POST /api/refer/card", "added"],
  ["POST /api/spend/import", "added"],
  ["POST /api/tech/jobs/*/add-ons", "added"],
  ["POST /api/*/*", "changed"],
  // What is set rather than added to a list.
  ["POST /api/prices", "changed"],
  ["POST /api/service-area", "changed"],
  ["POST /api/service-usage", "changed"],
  ["POST /api/slot-times", "changed"],
  ["POST /api/standard-costs", "changed"],
  ["POST /api/targets", "changed"],
  ["POST /api/flows/*", "changed"],
  ["POST /api/words", "changed"],
  ["POST *", "added"],
];
