// Who acts on an alert (src/domain/platform/alerts.ts) on the Tasks board's "Needs a hand", which alerts' work ops may send
// again from there, and how often the chat is told again of one still open. An alert's kind is its key up to the
// first colon: "crm_lead:<leadId>" is a crm_lead.

import type { Department, Level } from "./access.ts";
import { isOneOf } from "../lib/one-of.ts";

export const alertKind = (key: string): string => key.split(":", 1)[0] ?? key;

/** What the alert is about, after its kind: the lead's ID in "crm_lead:<leadId>". */
export const alertSubject = (key: string): string => key.slice(alertKind(key).length + 1);

/** A WhatsApp message that failed for good. */
export const messageFailedKey = (messageId: string): string => `message_failed:${messageId}`;
/**
 * A WhatsApp template whose rows are missing or broken, so the code's text goes in its place; one alert for them all
 * where none is there or none can be read.
 */
export const templateRowsKey = (template: string | null): string => `template_rows:${template ?? "all"}`;
/** A lead the CRM sync gave up on. */
export const crmLeadKey = (leadId: string): string => `crm_lead:${leadId}`;
/** An erased person whose CRM record the sync gave up blanking. */
export const crmErasureKey = (personId: string): string => `crm_erasure:${personId}`;
/** A deletion request near the end of the days it must be decided in. */
export const deletionWaitingKey = (requestId: string): string => `deletion_waiting:${requestId}`;
/** What a kind's calls came to in a week, told to the team that reviews them. */
export const callWeekKey = (team: "growth" | "care", kind: string, week: string): string =>
  `call_week_${team}:${kind}:${week}`;
/** The webhooks a provider posts to us, each refused at our door when its signature or token does not match. */
export type Webhook = "razorpay" | "msg91" | "evolution" | "frappe" | "calls" | "whatsapp_forms";
/** Deliveries refused in a row before ops are told: one can be a stray post, three are the secret. */
export const WEBHOOK_REFUSED_AFTER = 3;
export const webhookRefusedKey = (hook: Webhook): string => `webhook_refused:${hook}`;
/** Razorpay Checkout failing to load in the client app, so no client can pay. */
export const CHECKOUT_FAILING_KEY = "checkout_failing";
/** Clients whose Checkout did not load within a quarter of an hour before ops are told: one is a client's own signal. */
export const CHECKOUT_FAILING_AFTER = 3;
/** Cloudflare Images failing on the photographs sent in WhatsApp's try-on form, so nobody there gets a look. */
export const LOOK_PHOTOS_FAILING_KEY = "look_photos_failing";
/** Photographs it failed on in a row before we are told: one can be a spoilt file, three are Images. */
export const LOOK_PHOTOS_FAILING_AFTER = 3;
/** A Razorpay event that keeps failing to apply, from its second try. */
export const razorpayEventFailingKey = (eventId: string): string => `razorpay_event_failing:${eventId}`;
/** No try-on can run: YouCam refuses the key, or is out of units. */
export const TRYON_PAUSED_KEYS = { key: "tryon_paused:key", credits: "tryon_paused:credits" } as const;

/**
 * The alerts a person must act on within the hour, which go to the urgent space as well: money taken that nothing
 * books or gives back, and a stop to every sign-in, every job or every try-on.
 */
const URGENT_KINDS = [
  "sos",
  "sos_safe",
  "razorpay_payment_unheard",
  "razorpay_refund_unheard",
  "razorpay_catch_up_not_booked",
  "unbooked_hold",
  "second_capture",
  "paid_off_its_order",
  "fit_paid_off_order",
  "fit_refund",
  "add_on_refund",
  "payment_refund",
  "custom_order_refund",
  "refund_failed",
  "hold_refund_failed",
  "cancel_refund_failed",
  "no_show_refund_failed",
  "login_codes_failing",
  "whatsapp_bridge",
  "cron_run_cut_short",
  "tryon_paused",
  "webhook_refused",
  "razorpay_event_failing",
  "checkout_failing",
  "visit_not_begun",
];

/** Readings of the WhatsApp bridge closed in a row before it counts as down: one can be it reconnecting by itself. */
export const BRIDGE_CLOSED_READINGS = 2;
/** Reads of Instagram that fell short in a row, one a minute, before ops hear: Meta is often back within a few. */
export const INSTAGRAM_UNREAD_READINGS = 10;

/** Whether an alert goes to the urgent space too. */
export const isUrgent = (key: string): boolean => URGENT_KINDS.includes(alertKind(key));

/** About the client themselves: their messages, contact and notes. */
export const CUSTOMER_CARE_KINDS = [
  "message_failed",
  "messages_refused",
  "messages_unsent",
  "crm_lead",
  "crm_erasure",
  "crm_contact_update",
  "contact_sync",
  "deletion_waiting",
  "books_erasure",
  "crm_contact_erasure",
  "call_week_care",
];

const FINANCE_KINDS = [
  "cancel_refund_failed",
  "no_show_refund_failed",
  "refund_waiting",
  "no_show_credit_not_back",
  "credit_visit_without_credit",
  "hold_link_without_order",
  "payment_link",
  "payment_link_failed",
  "invoice_draft",
  "invoice_undecided",
  "invoice_unpriced",
  "invoice_untaxed",
  "invoice_refused",
  "invoice_failed",
  "books_item",
  "books_unapplied",
  "books_no_client",
  "books_refund_no_client",
  "books_customer_refused",
  "books_customer_failed",
  "books_customer_update_refused",
  "books_customer_update_failed",
  "books_payment_refused",
  "books_payment_failed",
  "books_apply_refused",
  "books_apply_failed",
  "books_refund_refused",
  "books_refund_failed",
  "books_kept_refused",
  "books_kept_failed",
  // A receipt's bill and a claim's credit: Supply chain's in the areas (src/policy/areas.ts).
  "books_bill_refused",
  "books_bill_failed",
  "books_credit_refused",
  "books_credit_failed",
  "razorpay_refund_unheard",
  "razorpay_payment_unheard",
  "razorpay_catch_up_not_booked",
  "hold_refund_failed",
  "refund_failed",
  "second_capture",
  "paid_off_its_order",
  "fit_paid_off_order",
  "fit_refund",
  "add_on_refund",
  "payment_refund",
  "custom_order_refund",
  "razorpay_event_failing",
  "payout_fee",
];

const OPERATIONS_KINDS = [
  "visit_not_begun",
  "fit_unpaid",
  "booked_unassigned",
  "city_uncovered",
  "fully_booked",
  "low_stock",
  "fit_without_piece",
  "fit_undone",
  "sos",
  "sos_safe",
  "photos_unavailable",
  "stock_expiring",
  "transfer_overdue",
  "technician_code_refused",
  "hair_profile_from_older",
  "unbooked_hold",
  "replaced_after_begun",
  // A drive Google's traffic leaves too little room for, fixed as it stands at the evening's lock.
  "leg_short",
  // A city's drafts on a day not re-planned this hour, for ops to look over on Dispatch.
  "replan_failed",
  // A draft its technician's day no longer has room for, which the re-plan could give to nobody else.
  "draft_stranded",
];

/** About what calls and campaigns say. */
const GROWTH_KINDS = [
  "library_not_made",
  "library_file_missing",
  "call_agent_not_updated",
  "call_agent_found",
  "call_week_growth",
];

const DEPARTMENT_OF_KIND: ReadonlyMap<string, Department> = new Map([
  ...CUSTOMER_CARE_KINDS.map((kind) => [kind, "customer_care"] as const),
  ...FINANCE_KINDS.map((kind) => [kind, "finance"] as const),
  ...OPERATIONS_KINDS.map((kind) => [kind, "operations"] as const),
  ...GROWTH_KINDS.map((kind) => [kind, "growth"] as const),
]);

/**
 * The department whose people see the alert and act on it. Any kind not listed is about the system itself (a cron
 * job, the WhatsApp bridge, Cloudflare's allowances), which is Admin's.
 */
export const alertDepartment = (kind: string): Department => DEPARTMENT_OF_KIND.get(kind) ?? "admin";

/** Nobody can sign in, or a client has paid and has no visit or no refund: the chat hears of these more often. */
const RETOLD_EVERY_6_HOURS = [
  "whatsapp_bridge",
  "login_codes_failing",
  "unbooked_hold",
  "cancel_refund_failed",
  "no_show_refund_failed",
  "razorpay_refund_unheard",
  "razorpay_catch_up_not_booked",
  "hold_refund_failed",
  "refund_failed",
];

/** How long an open alert goes untold before its next sighting tells the chat again. */
export const retellAfterHours = (kind: string): number => (RETOLD_EVERY_6_HOURS.includes(kind) ? 6 : 24);

/**
 * The level marking an alert done asks. Done on a CRM erasure records the person erased there, and erasures are
 * Manage; any other alert only closes.
 */
export const markDoneLevel = (kind: string): Level => (kind === "crm_erasure" ? "manage" : "act");

/** The kinds whose work can be sent again: the message, the lead to the CRM, or the erasure there. */
const SENT_AGAIN_KINDS = ["message_failed", "crm_lead", "crm_erasure"] as const;
export type SentAgainKind = (typeof SENT_AGAIN_KINDS)[number];

export const maySendAgain = (kind: string): kind is SentAgainKind => isOneOf(SENT_AGAIN_KINDS, kind);
