// Where a task leads: the client's page on the tab the task is about, and the place it is decided. A task the
// dispatch board settles opens its visit's drawer there.

import { isWrittenTask } from "@rules/policy/tasks.ts";
import { indiaDate } from "@maneman/web-kit/dates";
import type { Task, TaskGroup } from "../api.ts";
import { tasks } from "../content.ts";
import { rowPath } from "@maneman/ui/target";
import { plainDay } from "@maneman/web-kit/plain-date";
import { clientPath, dispatchPath, technicianPath, type ClientTab } from "../route.ts";
import { DECIDED_IN } from "../tasks/decided.ts";
import { calledOf } from "./called.ts";
import { nameIn } from "./chat-called.ts";

type Group = TaskGroup["group"];

/** The groups about something other than the client's visits, and the tab of their page each is about. */
const CLIENT_TAB: Partial<Record<Group, ClientTab>> = {
  replacement_order: "pieces",
  made_to_order_ask: "pieces",
  fit_details_missing: "pieces",
  custom_order_to_send: "pieces",
  draft_invoice: "payments",
  payment_owed: "payments",
  payment_to_refund: "payments",
  erasure_request: "consents",
  grievance: "consents",
  heard_from_missing: "referrals",
  lead_to_contact: "follow-up",
  lead_follow_up: "follow-up",
  patch_service_due: "follow-up",
  asked_for_person: "timeline",
  told_problem: "timeline",
  call_not_known: "timeline",
};

/** Tasks opened on one kind, as Today's Needs you opens it. */
export const kindPath = (kind: string): string => `/tasks?kind=${encodeURIComponent(kind)}`;

/** The tab of the client's page a task of the group is about: Visits, unless the group is about something else. */
export const taskTabOf = (group: Group): ClientTab => CLIENT_TAB[group] ?? "visits";

/** The client's page, on the tab the task is about. */
export const taskClientPath = (group: Group, personId: string): string => clientPath(personId, taskTabOf(group));

/** The board opened on the week of the task's visit, with its drawer open; this week's board for a task with none. */
function onTheBoard(task: Task): string {
  if (task.visit === undefined) return dispatchPath({});
  return dispatchPath({ from: indiaDate(task.visit.starts_at), visit: task.visit.id });
}

/** The groups done on the client's own page. */
const DONE_ON_THEIR_PAGE: readonly Group[] = [
  "fit_details_missing",
  "lead_to_contact",
  "lead_follow_up",
  "patch_service_due",
  "asked_for_person",
  "told_problem",
  "call_not_known",
];

/** Whether the visit somebody was told is moved is one of several, so that it is found on their page. */
export const isAmongVisits = ({ facts, visit }: Task): boolean =>
  facts.group === "told_moved" && facts.has_visits && visit === undefined;

/** The section and row a task is decided on; null for a group done from its row or on the client's page. */
export function decidedAt(group: Group, task: Task): string | null {
  // A paid custom order is sent from its purchase order, on Purchasing.
  if (task.facts.group === "custom_order_to_send") return rowPath("/purchasing", "order", task.facts.purchase_order_id);
  // A claim is closed from its row; its way on is the client's chat, where Care read the photographs sent with it.
  if (task.facts.group === "fit_guarantee_claim") {
    const chat = task.facts.conversation_id;
    return chat === null ? null : rowPath("/messages", "chat", chat);
  }
  // Written from a number they have left: answered in the chat on the one they have now.
  if ("number_left" in task.facts && task.facts.number_left === true && task.person !== null)
    return clientPath(task.person.id, "messages");
  // Told a visit is moved: Care's, so not counted beside Dispatch, where it is moved. With none to move, one is booked from its row.
  if (task.facts.group === "told_moved") {
    if (task.visit !== undefined) return onTheBoard(task);
    return isAmongVisits(task) && task.person !== null ? taskClientPath(group, task.person.id) : null;
  }
  // Filled in on their hair profile, beside the stock it is then matched to; a lead's contact logged on theirs.
  if (DONE_ON_THEIR_PAGE.includes(group) && task.person !== null) return taskClientPath(group, task.person.id);
  // What a technician is missing, and a kit to issue, on their Kit tab: the task's ID is theirs.
  if (group === "items_missing" || group === "kit_to_issue") return technicianPath(task.id, "kit");
  const where = DECIDED_IN[group];
  if (where === undefined) return null;
  if (where.page === "/dispatch") return onTheBoard(task);
  return where.row === null ? where.page : rowPath(where.page, where.row, task.id);
}

/** The technician a task is about, rather than a client: their leave, or their kit; null for any other. */
export function technicianOf({ facts }: Pick<Task, "facts">): string | null {
  return facts.group === "leave_request" ||
    facts.group === "kit_request" ||
    facts.group === "items_missing" ||
    facts.group === "kit_to_issue"
    ? facts.technician
    : null;
}

/** "CU-0042": a custom order's number. */
export const customOrderNumber = (number: number): string => `CU-${String(number).padStart(4, "0")}`;

/** A paid custom order's number, which its tasks go by for a reader who may not see its client; null for any other. */
export const orderCalled = (facts: Task["facts"]): string | null =>
  facts.group === "custom_order_to_send" || facts.group === "custom_piece_to_fit"
    ? customOrderNumber(facts.order)
    : null;

/** The hair patch a task goes by for a reader who may not see its client: its label, or its name; null for any other. */
export function patchCalled(facts: Task["facts"]): string | null {
  if (facts.group === "replacement_order") return facts.piece_code;
  return facts.group === "made_to_order_ask" ? facts.name : null;
}

/** The day of a task's visit, where what it turns on holds the visit's start, else the day it has waited from. */
export const visitDayOf = (facts: Task["facts"], since: string): string =>
  plainDay(indiaDate(("starts_at" in facts ? facts.starts_at : undefined) ?? since));

/** What a task with nobody to name is called by: the day of its visit. */
export const visitCalled = (facts: Task["facts"], since: string): string => tasks.visit(visitDayOf(facts, since));

/**
 * A task's first line: the client's name, or, with no client to name, an erased client's visit, a disputed charge, a
 * custom order's number, a hair patch, or the number a chat came from.
 */
export function subjectOf(group: Group, task: Task): string {
  if (task.person !== null) return calledOf(task.person.name, task.person.mobile ?? null);
  const technician = technicianOf(task);
  if (technician !== null) return technician;
  if (group === "no_show_dispute") return tasks.disputeErased;
  if (task.facts.group === "unanswered_chat" || task.facts.group === "lead_chat")
    return nameIn({ person: null, ...task.facts });
  if (isWrittenTask(group) || group === "call_not_known") return tasks.write.noClient;
  return orderCalled(task.facts) ?? patchCalled(task.facts) ?? visitCalled(task.facts, task.since);
}
