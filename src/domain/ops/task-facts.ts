// What each task turns on, by its group, as the board reads it (./tasks.ts): each queue's statement writes its facts
// as one JSON object, and the board answers them typed, so the console reads fields rather than words by position.

import type { ShortReason } from "../../policy/consumable-shortfall.ts";
import type { ChannelCode } from "../../policy/channels.ts";
import type { PatchKind } from "../../config/patch-kinds.ts";
import type { FinishAsk } from "../../policy/finish-the-work.ts";
import type { RequestReason } from "../../config/kit-requests.ts";
import { LEADS_OWN_REASONS } from "../../policy/leads.ts";
import { LOST_REASONS, NOT_FITTED_REASONS, PARTIAL_REASONS } from "../../config/job-sheet.ts";
import type { BookingWindow } from "../../config/scheduling.ts";
import type { VisitType } from "../../config/visit-types.ts";
import type { RescheduleReason } from "../dispatch/reschedule-requests.ts";
import { offeredWindow } from "../../policy/next-visit.ts";
import type { TaskGroup } from "../../policy/tasks.ts";
import type { SlotSchedule } from "../booking/slot-times.ts";
import type { HrLeaveType } from "../../providers/hr/index.ts";
import type { WhyNotTold } from "../../lib/asked-not.ts";

/** A visit's start, an instant. */
type Instant = string;
/** A day, as YYYY-MM-DD. */
type Day = string;

/** So much of an item, in its unit, with the SKU it is bought and sent in. */
interface CountedItem {
  readonly name: string;
  readonly quantity: number;
  readonly unit: string;
  readonly sku: string;
  readonly sku_size: number;
}

/** Where a chat waiting on us is answered. */
interface ChatFacts {
  readonly mobile: string;
  readonly instagram: string | null;
  /** Whether its client has left the number it was on; missing from a task that went before this was kept. */
  readonly number_left?: boolean | undefined;
}

export type TaskFacts =
  | ({ readonly group: "unanswered_chat" } & ChatFacts)
  | ({ readonly group: "lead_chat" } & ChatFacts)
  | { readonly group: "lead_to_contact"; readonly mobile: string }
  | {
      readonly group: "lead_follow_up";
      readonly at: Instant;
      /** Set with a contact, or the day a lead lost is tried again. */
      readonly why: "contact" | "try_again";
      /** Why one tried again was lost, in our words; null for any other. */
      readonly was_lost: string | null;
      readonly mobile: string;
    }
  | { readonly group: "city_matter"; readonly note: string | null }
  | { readonly group: "remedy_approval"; readonly visits: number; readonly reason: string }
  | ({
      readonly group: "untold_move";
      readonly starts_at: Instant;
      readonly reason: "no_consent" | "not_sent";
    } & WhyNotTold)
  | { readonly group: "move_unanswered"; readonly date: Day; readonly window: BookingWindow; readonly ran_out: boolean }
  | {
      readonly group: "consultation_request";
      readonly date: Day;
      readonly window: BookingWindow;
      readonly one_visit: boolean;
      readonly discount_code: string | null;
      /** A first fit asked for with it, and the window it was wanted in, null for either; null for none. */
      readonly first_fit: { readonly window: BookingWindow | null } | null;
    }
  | {
      readonly group: "replacement_order";
      readonly piece_code: string;
      readonly due_on: Day;
      /** They asked us not to contact them: it is ordered, and nothing is booked from it. */
      readonly no_contact: boolean;
    }
  | { readonly group: "made_to_order_ask"; readonly kind: "first_fit" | "replacement"; readonly name: string }
  | {
      readonly group: "custom_order_to_send";
      /** The custom order's number, and its purchase order's, with that order's ID to open it by. */
      readonly order: number;
      readonly purchase_order: number;
      readonly purchase_order_id: string;
      /** Approved already, so only sending it to the supplier is left. */
      readonly approved: boolean;
    }
  | {
      readonly group: "custom_piece_to_fit";
      readonly order: number;
      readonly piece_code: string;
      readonly held_at: string;
      readonly fit: "first_fit" | "replacement";
      /** They asked us not to contact them since: nothing is booked from it. */
      readonly no_contact: boolean;
    }
  | { readonly group: "recall_call"; readonly piece_codes: string[] }
  | {
      readonly group: "stock_at_risk";
      readonly consumable_code: string | null;
      readonly name: string | null;
      /** The visit's start; none on an exit kept without it. */
      readonly starts_at?: Instant;
    }
  | { readonly group: "referral_review"; readonly signal: string | null }
  | { readonly group: "grievance" }
  | { readonly group: "number_change" }
  | { readonly group: "erasure_request" }
  | { readonly group: "staff_task_operations" }
  | { readonly group: "staff_task_customer_care" }
  | { readonly group: "staff_task_finance" }
  | { readonly group: "staff_task_growth" }
  | { readonly group: "staff_task_admin" }
  | { readonly group: "no_show_decision"; readonly technician: string | null }
  | { readonly group: "draft_invoice"; readonly invoice_id: string }
  | { readonly group: "unassigned_visit"; readonly kind: VisitType; readonly starts_at: Instant }
  | {
      readonly group: "visit_not_begun";
      readonly kind: VisitType;
      readonly starts_at: Instant;
      readonly technician: string;
    }
  | {
      readonly group: "late_for_next_visit";
      readonly kind: VisitType;
      readonly starts_at: Instant;
      readonly technician: string;
      readonly minutes: number;
    }
  | { readonly group: "visit_left_open"; readonly status: string; readonly starts_at: Instant }
  | { readonly group: "leave_conflict"; readonly starts_at: Instant; readonly technician: string }
  | {
      readonly group: "leave_request";
      readonly technician: string;
      readonly from: Day;
      readonly to: Day;
      readonly note: string | null;
      /** The kind asked for; null for an ask from before kinds. */
      readonly leave_type: HrLeaveType | null;
    }
  | { readonly group: "address_to_confirm"; readonly starts_at: Instant }
  | {
      readonly group: "fit_details_missing";
      readonly kind: "first_fit" | "replacement";
      readonly starts_at: Instant;
      /** What of their hair profile is blank. */
      readonly missing: { readonly size: boolean; readonly colour: boolean; readonly density: boolean };
    }
  | { readonly group: "heard_from_missing"; readonly consulted_at: Instant }
  | {
      readonly group: "reschedule_request";
      readonly kind: VisitType;
      readonly starts_at: Instant;
      readonly technician: string;
      readonly reason: RescheduleReason;
    }
  | {
      readonly group: "kit_request";
      readonly technician_id: string;
      readonly technician: string;
      /** Null for a request from before technicians said why. */
      readonly reason: RequestReason | null;
      readonly note: string | null;
      /** What they asked for, what their kit has left of it, and what the warehouse holds, each in its unit. */
      readonly items: (CountedItem & {
        readonly code: string;
        readonly held: number;
        /** Null for a caller whose cities the warehouse is not in. */
        readonly in_warehouse: number | null;
      })[];
    }
  | {
      readonly group: "items_missing";
      readonly technician: string;
      /** A tool by its label. */
      readonly items: (CountedItem & { readonly label: string | null })[];
    }
  | { readonly group: "kit_to_issue"; readonly technician: string }
  | {
      readonly group: "partial_visit";
      readonly kind: VisitType;
      /** The technician's reason, or why ops closed it; null for neither. */
      readonly reason_code: string | null;
      /** The reason in the words ops gave it, or the job sheet's. */
      readonly reason: string | null;
      /** A fit closed with "Can't fit today", why, in the job sheet's words; null for any other close (ADR 0270). */
      readonly not_fitted: string | null;
      /** How the technician suggested finishing it (docs/decisions/0246-closed-and-sent-back.md); null for none. */
      readonly ask: FinishAsk | null;
      /** They asked us not to contact them since: nothing is booked from it. */
      readonly no_contact: boolean;
    }
  | {
      readonly group: "consumables_short";
      readonly kind: VisitType;
      /** The visit's start; none on an exit kept without it. */
      readonly starts_at?: Instant;
      readonly reason: ShortReason;
      readonly technician: string;
      /** Each consumable recorded below what was expected; empty where nothing was used. */
      readonly short: { name: string; expected: number; used: number }[];
    }
  | {
      readonly group: "erasure_follow_up";
      /** The CRM lead the client was, as kept; null where none was kept. */
      readonly lead: string | null;
      /** The person's ID, which the CRM record carries as D1 Person ID whatever its lead. */
      readonly person: string;
      /** Their calls, each its provider's name and what the provider knows it by; empty where there were none. */
      readonly calls: string[];
    }
  | {
      readonly group: "fit_unsigned";
      readonly kind: VisitType;
      /** Why the client did not sign, as the technician recorded it. */
      readonly reason: string;
      readonly technician: string;
      /** What the client last said wasn't right before then, in their words; null where they never flagged. */
      readonly flag: string | null;
    }
  | {
      readonly group: "asked_for_person" | "told_problem";
      /** What the last call about it came to, in the provider's words; null where it gave none. */
      readonly note: string | null;
      /** Whether they called us. */
      readonly to_us: boolean;
    }
  | {
      readonly group: "told_booked";
      /** The start they were told WhatsApp will confirm. */
      readonly to: string;
      /** Whether the time went as they said yes. */
      readonly taken: boolean;
      /** Whether they have asked not to be called. */
      readonly no_calls: boolean;
    }
  | {
      readonly group: "told_moved";
      readonly to: string;
      /** The visit it was, where that is known, and its start; its kind may be known of one since gone. */
      readonly visit_id: string | null;
      readonly still: string | null;
      readonly kind: VisitType | null;
      /** Whether they have a visit to come. */
      readonly has_visits: boolean;
      readonly no_calls: boolean;
    }
  | {
      readonly group: "call_not_known";
      /** Whether they called us. */
      readonly to_us: boolean;
    }
  | {
      readonly group: "call_this_number";
      /** The flow the call is of, and which of its calls it is, from 1. */
      readonly flow: string;
      readonly flow_name: string;
      readonly step: string;
      readonly nth: number;
      readonly channel: ChannelCode;
    }
  | {
      readonly group: "message_undelivered";
      /** The message's kind, as its outbox row keeps it. */
      readonly kind: string;
      /** WhatsApp's code for why it refused, as 131049; null where the report gave none. */
      readonly code: string | null;
    }
  | {
      readonly group: "patch_ending";
      readonly kind: PatchKind;
      /** The month it ends, "2027-03". */
      readonly ends_month: string;
    }
  | {
      readonly group: "patch_service_due";
      /** India's day another place last serviced it, and the day its next service fell due. */
      readonly last_service_on: Day;
      readonly due_on: Day;
    }
  | {
      readonly group: "low_rating";
      readonly kind: VisitType;
      /** The client's stars, low under ops' setting when given. */
      readonly stars: number;
      readonly technician: string;
      /** India's day of the visit. */
      readonly visited_on: Day;
    }
  | {
      readonly group: "fit_guarantee_claim";
      /** The report that opened the claim, as MM-ISS-0032. */
      readonly reference: string;
      /** India's day the claimed first fit was done. */
      readonly fitted_on: Day;
      /** The fit's sign-off, as it stands; null where none was asked. */
      readonly sign_off: "asked" | "signed" | "flagged" | "declined" | null;
      /** The client's Care chat, which the claim's photographs are read beside. */
      readonly conversation_id: string | null;
      /** How many photographs the claim's reports carry. */
      readonly photos: number;
      /** The claim's reports, as MM-ISS-0032, whose photographs its drawer shows. */
      readonly references: string[];
    }
  | { readonly group: "at_risk_client"; readonly last_visit_at: Instant; readonly due_on: Day }
  | {
      readonly group: "first_fit_to_book";
      readonly consulted_at: Instant;
      /** The window the fit is offered in, the consultation's; null where a fit cannot start in it. */
      readonly fit_window: BookingWindow | null;
      /** The hair system the client picked at the consultation, by its name; null where none was. */
      readonly picked: string | null;
    }
  | {
      readonly group: "upi_due";
      readonly kind: VisitType;
      readonly starts_at: Instant;
      /** In paise. */
      readonly amount: number;
    }
  | {
      readonly group: "payment_owed";
      readonly state: "sent" | "unsent" | "refused" | "closed";
      /** In paise. */
      readonly amount: number;
      readonly url: string | null;
      readonly visit_id: string;
      readonly product: string;
    }
  | { readonly group: "no_show_dispute"; readonly kept: number | null }
  | {
      readonly group: "payment_to_refund";
      readonly why: "let_go" | "refund_failed" | "not_fitted";
      /** In paise: for a refund that failed, what is still to send of it. */
      readonly amount: number;
      readonly payment: string;
      /** What failed, and when; null for a payment none failed of. */
      readonly failed: { readonly amount: number; readonly at: Instant } | null;
      /** What was sent since it failed, and when last; null while nothing was. */
      readonly sent: { readonly amount: number; readonly at: Instant } | null;
    };

/** A queue's row as the facts are read from it: its group, and the JSON object its statement wrote. */
interface FactsRow {
  readonly group: TaskGroup;
  readonly facts: string | null;
}

/** A lead's lost reason by its code, where ops saved no words of their own for it. */
const LOST_WORDS = new Map<unknown, string>(
  [...LOST_REASONS, ...LEADS_OWN_REASONS].map(({ id, label }) => [id, label]),
);

/**
 * The task's facts. What a statement cannot know is added here: the reason a partial visit's technician gave, or a lead
 * tried again was lost for, in the job sheet's words where ops saved none of their own, and the window a first fit to
 * book is offered in.
 */
export function factsOf(row: FactsRow, schedule: SlotSchedule): TaskFacts {
  const written: Record<string, unknown> = { ...(JSON.parse(row.facts ?? "{}") as object), group: row.group };
  if (row.group === "partial_visit") {
    const code = typeof written.reason_code === "string" ? written.reason_code : null;
    const label = PARTIAL_REASONS.find((each) => each.id === code)?.label ?? code;
    const notFitted = typeof written.not_fitted === "string" ? written.not_fitted : null;
    const notFittedLabel = NOT_FITTED_REASONS.find((each) => each.id === notFitted)?.label ?? notFitted;
    return { ...written, reason: written.reason ?? label, not_fitted: notFittedLabel } as TaskFacts;
  }
  if (row.group === "lead_follow_up")
    return { ...written, was_lost: LOST_WORDS.get(written.was_lost) ?? written.was_lost } as TaskFacts;
  if (row.group === "first_fit_to_book" && typeof written.consulted_at === "string") {
    const window = offeredWindow("first_fit", schedule.at(written.consulted_at).window);
    return { ...written, fit_window: window ?? null } as TaskFacts;
  }
  return written as TaskFacts;
}
