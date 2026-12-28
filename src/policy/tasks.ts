// The ops console's task queue: its groups, and how long a task may wait.
//
// There is no `tasks` table and there is not going to be one. Every group below
// is a queue the database already keeps: a consultation asked for, a held grant,
// an undecided no-show, a number change waiting for ops, an erasure asked for, a
// grievance not yet answered, a piece past its replacement date, an invoice
// still a draft. A task is those rows read at
// the moment ops look, so it cannot go stale, be closed twice or be left open
// by mistake. Closing a task means doing the thing: the row leaves the queue on
// its own.
//
// The board draws four groups (Replacement order, At-risk client, Referral
// review, Photo QA). Photo QA has no record behind it and is not built, as the
// owner ruled; queues the board does not draw do have one. What is built and
// what is not is open point 61 of docs/open-points.md.
//
// A draft invoice (docs/decisions/0067-alerts-and-silent-failures.md):
// a finished visit whose invoice is still a draft in Books, which the client
// cannot open until somebody sends it, including one held back because it does
// not total what the visit was sold for, or a credit paid for the visit
// (docs/decisions/0070-vendor-correctness.md).
//
// So is the first (docs/decisions/0069-dispatch-under-concurrency.md): a visit
// ops moved to another day or window whose client has not heard of it, having
// not agreed to WhatsApp about their visits, or the message having never gone.
// Ops call them, and say so on the dispatch board.
//
// And so is a grievance (docs/decisions/0072-ops-clients-and-queues.md): the
// client has been promised an answer within a time, as with an erasure, so it
// is counted down on this board as the other requests about their data are.
//
// So is a client's dispute of a no-show's charge: a claim for money back waits on this board until ops rule on it.
//
// So is a chat past its reply-by time (docs/decisions/0132-the-reply-clock.md): read from the Care inbox, it falls due
// by the reply clock rather than an allowance of its own, and goes once Care reply.
//
// So is a City matter (docs/decisions/0135-city-matters.md): one central Customer Care team answers every chat, and
// sends what needs the client's city to the city's operations team, who close it with what was done.
//
// So is a remedy above the limit ops set (docs/decisions/0143-remedies.md), until a Customer Care manager approves or
// declines it.
//
// So is a custom order the client has paid for (docs/decisions/0174-custom-orders.md): its purchase order waits on ops to
// approve and send it, and the piece, once it arrives, on a fit booked for the client. Each leaves as that is done.

//
// So is a job still booked on a day its technician is away: leave
// recorded after a job was assigned moves nothing (ADR 0062), so it waits for
// ops until they move it or take the leave back.
//
// So is a visit to come whose client has given no address
// (docs/decisions/0074-hand-offs-and-messages.md): a booking from the site asks
// for none, and the app tells the client "We confirm it with you before your
// visit". Ops confirm it; the task goes when the client's address is saved, and
// it falls due by the visit at the latest.
//
// So is a consultation and fit in one visit whose client was fitted and has not paid the link closing it sent
// them, or that could not be sent (docs/decisions/0105-a-consultation-and-fit-in-one-visit.md): it is paid for at
// the visit, so one unpaid after it is owed, and ops follow it up.
//
// A visit left partly done waits with the
// technician's reason until the client has another visit booked after it to
// finish what was left. A no-show is its own outcome, and its own group.
//
// At-risk client is the board's own group (docs/decisions/0086-the-next-visit-is-offered.md): a fitted
// client with nothing booked, days past the day their next service fell due
// (src/policy/next-visit.ts). First fit to book is ours: a client consulted and
// not fitted since, with nothing booked days after the consultation. Both go as
// soon as a later visit is booked, as a visit left partly done does.
//
// Two things about a task are kept (docs/decisions/0092-task-owners.md): whose it is, a member of staff ops
// name by their Access e-mail; and, for a visit left partly done alone, that ops
// closed it without a follow-up, with why. Neither is a copy of the task.

import { DAY_MS, HOUR_MS } from "../lib/durations.ts";
import { DELETION_DECIDED_WITHIN_DAYS } from "./account-deletion.ts";
import { GRIEVANCE_ANSWERED_WITHIN_DAYS } from "./grievances.ts";

/** The queues a task is read from, in the order the console lists them. */
export const TASK_GROUPS = [
  "untold_move",
  "move_unanswered",
  "reschedule_request",
  "visit_not_begun",
  "late_for_next_visit",
  "visit_left_open",
  "unassigned_visit",
  "recall_call",
  "unanswered_chat",
  "message_undelivered",
  "asked_for_person",
  "told_problem",
  "told_booked",
  "told_moved",
  "call_not_known",
  "call_this_number",
  "city_matter",
  "remedy_approval",
  "leave_conflict",
  "leave_request",
  "fit_details_missing",
  "address_to_confirm",
  "lead_to_contact",
  "lead_follow_up",
  "lead_chat",
  "consultation_request",
  "first_fit_to_book",
  "patch_ending",
  "patch_service_due",
  "heard_from_missing",
  "replacement_order",
  "made_to_order_ask",
  "custom_order_to_send",
  "custom_piece_to_fit",
  "stock_at_risk",
  "at_risk_client",
  "partial_visit",
  "consumables_short",
  "fit_unsigned",
  "fit_guarantee_claim",
  "low_rating",
  "erasure_follow_up",
  "kit_request",
  "items_missing",
  "kit_to_issue",
  "referral_review",
  "no_show_decision",
  "no_show_dispute",
  "number_change",
  "erasure_request",
  "grievance",
  "draft_invoice",
  "payment_owed",
  "upi_due",
  "payment_to_refund",
  // A task ops wrote themselves, one group for each department it can be for (docs/decisions/0302-tasks-written-by-hand.md).
  "staff_task_operations",
  "staff_task_customer_care",
  "staff_task_finance",
  "staff_task_growth",
  "staff_task_admin",
] as const;
export type TaskGroup = (typeof TASK_GROUPS)[number];

/**
 * Supply chain's groups about a client: the client is named, and linked, only to a reader who may see that client; for
 * any other they go by what the task is about, the custom order, the hair patch or the visit.
 */
export const CLIENT_KEPT_GROUPS = [
  "replacement_order",
  "made_to_order_ask",
  "custom_order_to_send",
  "custom_piece_to_fit",
  "stock_at_risk",
  "consumables_short",
] as const satisfies TaskGroup[];

/** Whether a group names its client only to a reader who may see them. */
export const keepsItsClient = (group: TaskGroup): boolean => CLIENT_KEPT_GROUPS.some((each) => each === group);

/** Whether a group is a department's tasks written by hand. */
export const isWrittenTask = (group: string): boolean => group.startsWith("staff_task_");

/**
 * Whether a group's task is due when its own row says, whatever its allowance: a call to decide on, by the call's time, and
 * someone who asked for a person, by the time they gave.
 */
export const saysWhenDue = (group: TaskGroup): boolean =>
  isWrittenTask(group) || group === "call_this_number" || group === "asked_for_person";

/** When a task snoozed now comes back: the next morning at ten, in India (docs/decisions/0303-snoozing-a-task.md). */
export const SNOOZE_UNTIL = "10:00";

/**
 * The groups that cannot be snoozed: the requests about a client's own data, whose time the law or our promise sets
 * (docs/decisions/0307-the-people-rulings.md).
 */
const UNSNOOZABLE_GROUPS: readonly TaskGroup[] = ["erasure_request", "erasure_follow_up", "grievance", "number_change"];

/** Whether a group's tasks may be snoozed. */
export const isSnoozable = (group: TaskGroup): boolean => !UNSNOOZABLE_GROUPS.includes(group);

/**
 * How many days a task may wait before it leaves the board for the lapsed list, so the board shows what can still be
 * done. A lapsed task is still there to open and close, and is counted beside the board. Ops set it in Settings.
 */
export const TASK_LAPSE_DAYS = 60;

/** Whether a task that began waiting `since` has waited past the lapse days at `now`. */
export const hasLapsed = (since: string, now: Date, lapseDays: number): boolean =>
  Date.parse(since) < now.getTime() - lapseDays * DAY_MS;

/** When a task's lapse days count from: when it began waiting, but a task written by hand from when it is due. */
export const lapsesFrom = (task: { readonly group: string; readonly since: string; readonly due: string }): string =>
  isWrittenTask(task.group) ? task.due : task.since;

/**
 * How long a task may wait before it is overdue, and the one deadline its own
 * queue counts down to as well. The board writes "2 days", "1 day", "Today"
 * and "Overdue 3" and names no group's own allowance, and the prompt states
 * none, so every group waits the same two days, with four exceptions, which ops
 * may change in Settings.
 */
export type Slas = Readonly<Record<TaskGroup, number>>;

export const TASK_SLA_HOURS: Slas = {
  // A client who does not know their visit moved will not be home for it: a call the same day.
  untold_move: 4,
  // A move to another day the client has not answered keeps them waiting on a day: a call the same day too.
  move_unanswered: 4,
  // A technician asks ops to move a visit: the client is called the same day (docs/decisions/0249-schedule-kit-and-me.md).
  reschedule_request: 4,
  // A visit its technician has not begun past its arrival window: the client is waiting, so a call within the hour
  // (docs/decisions/0277-alerts-that-come-sooner.md).
  visit_not_begun: 1,
  // A next visit an add-on on the day may make late: its client is told before they wait, so within the hour.
  late_for_next_visit: 1,
  // A visit nobody attended, or never closed, whose day has passed: the client is owed a new time the next day.
  visit_left_open: 24,
  // A visit with no technician: never later than the day before it (src/domain/ops/tasks.ts).
  unassigned_visit: 24,
  // A client wearing a recalled piece: Care calls them within the day of the recall.
  recall_call: 24,
  // Due by the reply clock (src/policy/care-hours.ts), which always comes first; a day bounds it.
  unanswered_chat: 24,
  // A message about the client's visit, money or look that WhatsApp refused: Care tell them another way within the day
  // (docs/decisions/0276-a-message-whatsapp-refuses.md).
  message_undelivered: 24,
  // Someone who asked the assistant for a person is waiting on one: called the same day.
  asked_for_person: 4,
  // Something wrong with the hair patch they wear, told to the assistant as they called us: called the same day.
  told_problem: 4,
  // Somebody who waits for what they were told on a call: called the same day.
  told_booked: 4,
  told_moved: 4,
  // Someone its call may not have reached: called within the day.
  call_not_known: 24,
  // Whether to call a number nobody has proved: decided by the call's own time, whatever this allowance (saysWhenDue).
  call_this_number: 24,
  // A client waiting on their city: within the day.
  city_matter: 24,
  // A client promised something waits on a manager: within the day.
  remedy_approval: 24,
  // A technician waits on Operations to plan around the days they asked for: within the day.
  leave_request: 24,
  // A fit paid for that no hair patch can be matched to: Care ask the client the same day, while one can still be moved
  // or ordered, and never later than the visit (docs/decisions/0408-hair-details-missing.md).
  fit_details_missing: 4,
  // These two are never later than the visit itself (src/domain/ops/tasks.ts).
  leave_conflict: 48,
  address_to_confirm: 48,
  // A new lead is called by the minutes of working hours ops set, a follow-up at its time, and a lead's message is
  // answered by the reply clock: each always comes before the day here (docs/decisions/0413-leads-for-growth.md).
  lead_to_contact: 24,
  lead_follow_up: 24,
  lead_chat: 24,
  consultation_request: 48,
  first_fit_to_book: 48,
  // A patch we did not supply, near its end: called about within the two days
  // (docs/decisions/0407-the-patch-they-wear.md).
  patch_ending: 48,
  // Its next service past due with nothing booked: called about within the two days too
  // (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md).
  patch_service_due: 48,
  // How a client heard of us, asked at their consultation: kept within two days, while they remember (ADR 0288).
  heard_from_missing: 48,
  replacement_order: 48,
  // A client told their size is made to order: ordered, and they are messaged, within the day.
  made_to_order_ask: 24,
  // A custom order the client has paid for: its purchase order approved and sent within the day.
  custom_order_to_send: 24,
  // A custom piece arrived: its fit booked within two days, while the client waits for it.
  custom_piece_to_fit: 48,
  // A fit with no hair system in reach: within the two days, and never later than the fit (ADR 0178).
  stock_at_risk: 48,
  at_risk_client: 48,
  partial_visit: 48,
  // A job that used less than its service expects, with the technician's reason: checked against the kit within the
  // two days (docs/decisions/0222-consumables-short-of-expected.md).
  consumables_short: 48,
  // A fit closed without the client's sign-off, with the technician's why: Care call the client within the two days
  // (docs/decisions/0254-client-signs-off-the-fit.md).
  fit_unsigned: 48,
  // A client's claim under the fit guarantee, as the terms promise a refit or a refund: Care call them within the two
  // days (docs/decisions/0256-fit-guarantee-setting.md).
  fit_guarantee_claim: 48,
  // A visit the client rated low: Care call them within the two days (docs/decisions/0260-ratings.md).
  low_rating: 48,
  // What an erasure leaves in the CRM, finished the same day it was erased
  // (docs/decisions/0066-erasure-all-or-nothing.md).
  erasure_follow_up: 8,
  // Items a technician asked for: sent within the day.
  kit_request: 24,
  // Items a technician did not receive, or tools they cannot find; and a kit for one who joined: within the two days
  // (docs/decisions/0378-tools-and-kits.md).
  items_missing: 48,
  kit_to_issue: 48,
  referral_review: 48,
  no_show_decision: 48,
  no_show_dispute: 48,
  number_change: 48,
  // What the client was promised: the 30 days run from the request to ops' decision (ADR 0049).
  erasure_request: DELETION_DECIDED_WITHIN_DAYS * 24,
  // The app promises an answer within 30 days at the latest (docs/open-points.md, item 51).
  grievance: GRIEVANCE_ANSWERED_WITHIN_DAYS * 24,
  draft_invoice: 48,
  payment_owed: 48,
  // A UPI payment taken at the visit, recorded the same day it reaches the account.
  upi_due: 12,
  // Money owed back to a client: refunded within the day.
  payment_to_refund: 24,
  // A task written by hand is due when its writer said, whatever this allowance (src/domain/ops/tasks.ts' dueOf).
  staff_task_operations: 48,
  staff_task_customer_care: 48,
  staff_task_finance: 48,
  staff_task_growth: 48,
  staff_task_admin: 48,
};

/**
 * When a task that started waiting at `since` falls due. The allowances ops
 * have set, or the ones above: they are ops-editable inputs
 * (docs/decisions/0061-ops-editable-inputs.md).
 */
export const dueAt = (since: Date, group: TaskGroup, sla: Slas = TASK_SLA_HOURS): Date =>
  new Date(since.getTime() + sla[group] * HOUR_MS);

/**
 * The groups ops close with a reason: a visit left partly done, whose follow-up the client may never want; an at-risk
 * client, a patch of somebody else's ending soon, a fit closed without the client's sign-off, a fit guarantee claim and a low rating, each closed with what
 * came of the call; a City matter, closed with what was done; consumables short of what a job expects, closed once
 * checked against the kit; a technician's ask to move a visit, a client's ask for a hair system
 * made to order, and a message WhatsApp refused, closed with what was done; a payment to refund, only once part of what
 * failed was sent since, with why the rest is not; and an erasure finished in the CRM, closed
 * with no words kept, since its person is erased. Every other group leaves the board only when its thing is done.
 */
export const CLOSABLE_TASK_GROUPS = [
  "erasure_follow_up",
  "partial_visit",
  "consumables_short",
  "fit_unsigned",
  "fit_guarantee_claim",
  "low_rating",
  "at_risk_client",
  "patch_ending",
  "city_matter",
  "reschedule_request",
  "made_to_order_ask",
  "message_undelivered",
  "payment_to_refund",
  "call_not_known",
] as const satisfies readonly TaskGroup[];

/** Whether one task of a group that closes by hand does: a call not confirmed only where there is nobody to call. */
export const isClosedByHand = ({
  group,
  person,
}: {
  readonly group: string;
  readonly person: object | null;
}): boolean => group !== "call_not_known" || person === null;

/** The groups closed with no words: whoever it was about is erased, or may be, so nothing would ever blank them. */
const CLOSED_WITHOUT_WORDS: readonly string[] = ["erasure_follow_up", "call_not_known"];
export const isClosedInWords = (group: string): boolean => !CLOSED_WITHOUT_WORDS.includes(group);

/**
 * The groups whose thing is a call to the client, which a call logged on their page closes
 * (docs/decisions/0434-task-exits.md). Those not closed by hand above are closed by that call alone.
 */
export const CALL_TASK_GROUPS = [
  "recall_call",
  "at_risk_client",
  "fit_unsigned",
  "low_rating",
  "message_undelivered",
  "asked_for_person",
  "told_problem",
  "told_booked",
  "told_moved",
  "call_not_known",
  "visit_not_begun",
  "late_for_next_visit",
] as const satisfies readonly TaskGroup[];

export const isClosable = (group: TaskGroup): boolean => (CLOSABLE_TASK_GROUPS as readonly TaskGroup[]).includes(group);

/**
 * How lately a member of staff must have used the console to be given a task. There is no staff table, and one who
 * has left stays in the audit log for ever; this bounds the list to the people still at work. Ours, not a business rule
 *.
 */
export const STAFF_SEEN_WITHIN_DAYS = 90;

/**
 * Who may own a task: a member of staff, named by the e-mail Access signs them in with, who has used the console in
 * the last STAFF_SEEN_WITHIN_DAYS (src/domain/ops/task-owners.ts). A typo, a service token's ID or someone long gone
 * would make the task nobody's.
 */
export const mayOwnTasks = (email: string, staff: readonly string[]): boolean => staff.includes(email.toLowerCase());

/**
 * How a task left the board, which Tasks' Done view lists: closed by hand with a
 * reason, a task written by hand marked done, or what was logged that did its thing. Lapsed: past the lapse days.
 * Erased: its client was. Other: it went with nothing logged that says why.
 */
export const TASK_EXIT_HOWS = [
  "closed",
  "done",
  "call_logged",
  "chat_replied",
  "wrote_back",
  "visit_booked",
  "visit_done",
  "marked_lost",
  "follow_up_moved",
  "payment_recorded",
  "lapsed",
  "erased",
  "other",
] as const;

export type TaskExitHow = (typeof TASK_EXIT_HOWS)[number];
