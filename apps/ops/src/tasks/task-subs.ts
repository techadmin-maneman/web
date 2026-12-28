// A task's second line: the one fact its group turns on, in ops' words, from the facts the API gives each task by its
// group. The table is keyed by every group the API names, so the console builds only once each has its line.

import { clockOf, fullDate, indiaDate, shortMonth } from "@maneman/web-kit/dates";
import { dayTime, plainDate, plainDay } from "@maneman/web-kit/plain-date";
import { dotted } from "@maneman/web-kit/kept-whole";
import { inSkus } from "@maneman/web-kit/figures";
import { rupees } from "@maneman/web-kit/money";
import type { Task } from "../api.ts";
import { dispatch, referrals, tasks } from "../content.ts";
import { untoldMoveOf } from "./untold-move.ts";
import { care } from "../content/care.ts";
import { messageKindName } from "../lib/message-kind.ts";
import { customOrderNumber } from "../lib/task-links.ts";
import { timeline } from "../content/timeline.ts";
import { channelNamed } from "@rules/policy/channels.ts";

type Facts = Task["facts"];
type Group = Facts["group"];
type Sub<G extends Group> = (facts: Extract<Facts, { group: G }>, task: Task, now: Date) => string | undefined;

const copy = tasks.subs;

/** "PO-0042", as Purchasing writes it; its words load only with it. */
const purchaseOrderNumber = (number: number) => `PO-${String(number).padStart(4, "0")}`;

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** The reason a fit closed with "Can't fit today" (NO_PIECE in src/policy/in-job-steps.ts). */
const NO_PIECE = "no_piece";

/** The fraud rules, as the Referrals design letters them: a held grant is the same grant on both screens. */
const SIGNALS: Readonly<Record<string, string>> = referrals.queue.signals;

/** A window's name, as the dispatch board writes it, for the window a first fit is wanted in; null for either. */
const fitWindow = (window: keyof typeof dispatch.windows | null): string | null =>
  window === null ? null : dispatch.windows[window];

/** Whole weeks from one instant to another. */
const weeksBetween = (from: string, to: Date): number => Math.floor((to.getTime() - Date.parse(from)) / WEEK_MS);

/** "New lead, First call": the flow, and which of its calls. */
const callStep = (facts: Extract<Facts, { group: "call_this_number" }>): string =>
  timeline.call.step(facts.flow_name, facts.nth);

/** A day and the time on it: "Wed 23 Sep, 9:00 am". */
const dayAndTime = (instant: string) => dayTime(instant);

/** A consultation asked for: its day and window, then the one visit and its code, or the first fit asked with it. */
const consultationAsked: Sub<"consultation_request"> = (facts) => {
  const asked = copy.consultation_request(plainDate(facts.date), dispatch.windows[facts.window]);
  if (facts.one_visit) {
    return `${asked} ${copy.withOneVisit}${facts.discount_code === null ? "" : copy.withCode(facts.discount_code)}`;
  }
  return facts.first_fit === null ? asked : `${asked} ${copy.withFirstFit(fitWindow(facts.first_fit.window))}`;
};

/** Care's words for why a remedy was given, or none for a reason this build has no words for. */
const reasonOf = (reason: string): string | null =>
  Object.hasOwn(care.remedy.reasons, reason) ? care.remedy.reasons[reason as keyof typeof care.remedy.reasons] : null;

/** A row's line, and last on it that the client asked us not to contact them, where the task stays all the same. */
const saying = (facts: { readonly no_contact: boolean }, line: string): string =>
  facts.no_contact ? `${line} · ${copy.askedNot}` : line;

/** A kind whose name says it all. */
const nameAlone = () => undefined;

/** What the assistant noted of a call: sentences, where a line under a task ends with no full stop. */
const saidOnCall = ({ note }: { readonly note: string | null }): string | null => note?.replace(/\.$/, "") ?? null;

const SUBS: { readonly [G in Group]: Sub<G> } = {
  unanswered_chat: (_, task) => copy.unanswered_chat(dayAndTime(task.since)),
  lead_chat: (_, task) => copy.unanswered_chat(dayAndTime(task.since)),
  lead_to_contact: (_, task) => copy.lead_to_contact(dayAndTime(task.since)),
  lead_follow_up: (facts) =>
    facts.why === "try_again"
      ? copy.lead_follow_up(plainDay(indiaDate(facts.at)), { wasLost: facts.was_lost })
      : copy.lead_follow_up(dayAndTime(facts.at), null),
  city_matter: (facts) => (facts.note === null ? tasks.unknown : copy.city_matter(facts.note)),
  // The visits and why Care gave them, as the approver decides from the drawer.
  remedy_approval: (facts) => copy.remedy_approval(facts.visits, reasonOf(facts.reason)),
  untold_move: (facts) => untoldMoveOf(facts),
  move_unanswered: (facts) => {
    const when = `${plainDay(facts.date)}, ${dispatch.windows[facts.window].toLowerCase()}`;
    return facts.ran_out ? copy.move_unanswered.ranOut(when) : copy.move_unanswered.open(when);
  },
  consultation_request: consultationAsked,
  // The piece's label, unless the task goes by it, and the day it falls due; the order goes in by the task's own day.
  replacement_order: (facts, task) =>
    saying(
      facts,
      copy.replacement_order(
        task.person === null ? null : facts.piece_code,
        plainDate(indiaDate(task.due)),
        plainDate(facts.due_on),
      ),
    ),
  recall_call: (facts) => copy.recall_call(facts.piece_codes.join(" ")),
  // The hair system to order in the client's size, unless the task goes by it, and the visit it is for.
  made_to_order_ask: (facts, task) =>
    copy.made_to_order_ask(task.person === null ? null : facts.name, dispatch.typeNames[facts.kind]),
  // A paid custom order's number, unless the task goes by it, and its purchase order's, and whether only sending it is left.
  custom_order_to_send: (facts, task) =>
    copy.custom_order_to_send(
      task.person === null ? null : customOrderNumber(facts.order),
      purchaseOrderNumber(facts.purchase_order),
      facts.approved,
    ),
  // The arrived piece's order, and where it is held, so ops know whether it must go to a kit first.
  custom_piece_to_fit: (facts, task) =>
    saying(
      facts,
      copy.custom_piece_to_fit(task.person === null ? null : customOrderNumber(facts.order), facts.held_at),
    ),
  stock_at_risk: (facts) => copy.stock_at_risk(facts.name ?? facts.consumable_code ?? ""),
  referral_review: (facts) => SIGNALS[facts.signal ?? ""] ?? copy.unknown,
  grievance: nameAlone,
  number_change: () => copy.number_change,
  erasure_request: nameAlone,
  no_show_decision: (facts) => (facts.technician === null ? copy.unknown : copy.no_show_decision(facts.technician)),
  draft_invoice: (_, task) => copy.draft_invoice(plainDay(indiaDate(task.since))),
  unassigned_visit: (facts) => copy.unassigned_visit(dispatch.typeNames[facts.kind], dayAndTime(facts.starts_at)),
  // The visit and its start, and whose job.
  visit_not_begun: (facts) =>
    copy.visit_not_begun(`${dispatch.typeNames[facts.kind]} ${clockOf(facts.starts_at)}`, facts.technician),
  late_for_next_visit: (facts) =>
    copy.late_for_next_visit(
      `${dispatch.typeNames[facts.kind]} ${clockOf(facts.starts_at)}`,
      facts.technician,
      facts.minutes,
    ),
  visit_left_open: (facts) =>
    copy.visit_left_open(plainDay(indiaDate(facts.starts_at)), facts.status === "in_progress"),
  leave_conflict: (facts) => copy.leave_conflict(dayAndTime(facts.starts_at), facts.technician),
  reschedule_request: (facts) =>
    copy.reschedule_request(dayAndTime(facts.starts_at), copy.rescheduleReasons[facts.reason], facts.technician),
  kit_request: (facts) =>
    copy.items(facts.items.map((item) => ({ name: item.name, amount: inSkus(item.quantity, item) }))),
  // A tool by its label.
  items_missing: (facts) =>
    copy.items(facts.items.map((item) => ({ name: item.name, amount: item.label ?? inSkus(item.quantity, item) }))),
  kit_to_issue: nameAlone,
  leave_request: (facts) =>
    copy.leave_request(
      facts.from === facts.to ? plainDay(facts.from) : tasks.leave.days(facts.from, facts.to),
      facts.note,
    ),
  address_to_confirm: (facts) => copy.address_to_confirm(dayAndTime(facts.starts_at)),
  fit_details_missing: ({ kind, starts_at: start, missing }) =>
    copy.fit_details_missing(
      dispatch.typeNames[kind],
      dayAndTime(start),
      (["size", "colour", "density"] as const).filter((each) => missing[each]),
    ),
  heard_from_missing: (facts) => copy.heard_from_missing(plainDay(indiaDate(facts.consulted_at))),
  // The technician's reason in the job sheet's words, the day they closed the visit, and how they suggest it is finished,
  // or that the client asked us not to contact them.
  partial_visit: (facts, task) => {
    const notFitted = facts.not_fitted === null ? copy.noPiece : copy.notFitted(facts.not_fitted);
    const reason = facts.reason_code === NO_PIECE ? notFitted : (facts.reason ?? copy.noReason);
    const suggested = facts.ask === null ? null : copy.finishAsks[facts.ask];
    return copy.partial_visit(reason, plainDay(indiaDate(task.since)), facts.no_contact ? copy.askedNot : suggested);
  },
  // Anything the client flagged first, why they did not sign, and whose job.
  fit_unsigned: (facts) => copy.fit_unsigned(facts.reason, facts.technician, facts.flag),
  // The CRM lead to delete, and the person's ID to find it by where the lead is missing or stale.
  erasure_follow_up: (facts) => copy.erasure_follow_up(facts.lead, facts.person, facts.calls),
  asked_for_person: (facts) => saidOnCall(facts) ?? (facts.to_us ? copy.call_to_us : copy.asked_for_person),
  told_problem: (facts) => saidOnCall(facts) ?? copy.call_to_us,
  told_booked: (facts) => copy.told_booked(dayAndTime(facts.to), facts.taken, facts.no_calls),
  told_moved: ({ kind, still, to, no_calls: noCalls }) =>
    copy.told_moved(
      kind === null ? null : dispatch.typeNames[kind],
      still === null ? null : dayAndTime(still),
      dayAndTime(to),
      noCalls,
    ),
  call_not_known: (facts) => (facts.to_us ? copy.call_to_us : copy.call_not_known),
  call_this_number: (facts) => dotted(callStep(facts), copy.call_this_number(channelNamed(facts.channel))),
  // Which message, and WhatsApp's code for why it refused.
  message_undelivered: (facts) => copy.message_undelivered(messageKindName(facts.kind), facts.code),
  // The stars, the visit and its day, and whose job.
  low_rating: (facts) =>
    copy.low_rating(facts.stars, `${dispatch.typeNames[facts.kind]} ${plainDay(facts.visited_on)}`, facts.technician),
  // The report's reference, when the fit was done, where its sign-off stood, and the photographs sent.
  fit_guarantee_claim: (facts) =>
    copy.fit_guarantee_claim(
      facts.reference,
      fullDate(facts.fitted_on),
      copy.signOffs[facts.sign_off ?? "none"],
      facts.photos,
    ),
  // Why, whose job, and each consumable short of what was expected.
  consumables_short: (facts) =>
    copy.consumables_short(
      copy.shortReasons[facts.reason],
      facts.technician,
      facts.short.length === 0
        ? copy.nothingUsed
        : facts.short.map((each) => copy.shortLine(each.name, each.used, each.expected)).join(", "),
    ),
  at_risk_client: (facts, _, now) =>
    copy.at_risk_client(weeksBetween(facts.last_visit_at, now), plainDay(facts.due_on)),
  patch_ending: (facts) => copy.patch_ending(facts.kind, shortMonth(facts.ends_month)),
  patch_service_due: (facts) => copy.patch_service_due(plainDay(facts.last_service_on), plainDay(facts.due_on)),
  first_fit_to_book: (facts) =>
    copy.first_fit_to_book(plainDay(indiaDate(facts.consulted_at)), fitWindow(facts.fit_window), facts.picked),
  payment_owed: (facts) => copy.payment_owed(facts.product, rupees(facts.amount), facts.state),
  upi_due: (facts) => copy.upi_due(dispatch.typeNames[facts.kind], dayAndTime(facts.starts_at), rupees(facts.amount)),
  // What the charge kept, or, where it kept no money, the credit it spent.
  no_show_dispute: (facts) =>
    copy.no_show_dispute(facts.kept !== null && facts.kept > 0 ? rupees(facts.kept) : copy.disputedCredit),
  // What is owed back, the Razorpay payment to refund it from, and why.
  payment_to_refund: (facts) =>
    facts.sent !== null && facts.failed !== null
      ? copy.refundLeft(rupees(facts.amount), rupees(facts.failed.amount), facts.payment)
      : copy.payment_to_refund(rupees(facts.amount), facts.payment, facts.why),
  // What needs doing, as it was written.
  staff_task_operations: (_, task) => task.detail ?? tasks.unknown,
  staff_task_customer_care: (_, task) => task.detail ?? tasks.unknown,
  staff_task_finance: (_, task) => task.detail ?? tasks.unknown,
  staff_task_growth: (_, task) => task.detail ?? tasks.unknown,
  staff_task_admin: (_, task) => task.detail ?? tasks.unknown,
};

/** A task's line where whom it is about shares it, as on a phone: a call's has no room for its flow. */
export const besideWhomOf = (task: Task, now: Date): string | undefined =>
  task.facts.group === "call_this_number" ? copy.call_this_number(channelNamed(task.facts.channel)) : subOf(task, now);

/** A task's line at the head of its drawer: a call's says which it is, as the rest is beneath. */
export const headSubOf = (task: Task, now: Date): string | undefined =>
  task.facts.group === "call_this_number" ? callStep(task.facts) : subOf(task, now);

/** The second line of a task, where its kind has one. */
export const subOf = (task: Task, now: Date): string | undefined =>
  (SUBS[task.facts.group] as (facts: Facts, task: Task, now: Date) => string | undefined)(task.facts, task, now);

/** Beneath the title of a form over the task: whom it is about, and what is not sent of a failed refund or the task. */
export const formSubOf = ({ facts }: Task, subject: string): string =>
  tasks.formSub(
    subject,
    facts.group === "payment_to_refund" && facts.failed !== null
      ? tasks.notSent(rupees(facts.amount))
      : tasks.groups[facts.group],
  );
