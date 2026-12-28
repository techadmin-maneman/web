// Where each group of tasks is decided, and so how many wait in each section of the navigation.

import type { TaskGroup, Tasks } from "../api.ts";
import { daysUntil } from "../lib/due.ts";
import type { SectionPath } from "../route.ts";

type Group = TaskGroup["group"];

/**
 * Where each group's task is decided: the section, and the kind of row the
 * task's id names there. A group missing here is done from the row, or outside
 * the console (in Books), and reaches only the client's page.
 */
export const DECIDED_IN: Partial<Record<Group, { readonly page: SectionPath; readonly row: string | null }>> = {
  // The dispatch board draws a week, not a list: the link opens the task's visit there, in its own drawer.
  untold_move: { page: "/dispatch", row: null },
  move_unanswered: { page: "/dispatch", row: null },
  unanswered_chat: { page: "/messages", row: null },
  lead_chat: { page: "/messages", row: null },
  leave_conflict: { page: "/dispatch", row: null },
  // A technician's ask to move a visit: the client is called, then the visit moved there.
  reschedule_request: { page: "/dispatch", row: null },
  // One somebody was told on a call is moved, and is not.
  told_moved: { page: "/dispatch", row: null },
  // Operations' own: a visit with no technician is given one, and one left open is closed by hand, in its drawer.
  unassigned_visit: { page: "/dispatch", row: null },
  visit_not_begun: { page: "/dispatch", row: null },
  late_for_next_visit: { page: "/dispatch", row: null },
  visit_left_open: { page: "/dispatch", row: null },
  referral_review: { page: "/referrals", row: "held" },
  no_show_decision: { page: "/payments", row: "case" },
  no_show_dispute: { page: "/payments", row: "dispute" },
  number_change: { page: "/number-changes", row: "change" },
  erasure_request: { page: "/deletion-requests", row: "request" },
  grievance: { page: "/grievances", row: "grievance" },
  // A paid custom order is approved and sent from its purchase order (its row is the order, not the task).
  custom_order_to_send: { page: "/purchasing", row: "order" },
};

export interface Waiting {
  readonly count: number;
  readonly overdue: boolean;
  /** What is counted: tasks; for Messages the chats waiting on us; for Stock the transfers and orders. */
  readonly of: "tasks" | "chats" | "moves";
}

/** A group lists its longest waits first, so an overdue task in it is always among those listed. */
const hasOverdue = (group: TaskGroup, now: Date): boolean => group.tasks.some((task) => daysUntil(task.due, now) < 0);

/** How many tasks wait in each section: every one in Tasks, and each group's in the section that decides it. */
export function waitingIn(board: Tasks, now: Date): ReadonlyMap<SectionPath, Waiting> {
  const waiting = new Map<SectionPath, Waiting>();
  const add = (path: SectionPath, group: TaskGroup) => {
    const was = waiting.get(path) ?? { count: 0, overdue: false, of: "tasks" };
    waiting.set(path, { count: was.count + group.count, overdue: was.overdue || hasOverdue(group, now), of: "tasks" });
  };
  for (const group of board.groups) {
    add("/tasks", group);
    const decided = DECIDED_IN[group.group];
    if (decided !== undefined) add(decided.page, group);
  }
  // Stock's badge: what its first tab still asks to be sent or ordered, never overdue and no task.
  if (board.stock_to_send !== null && board.stock_to_send > 0)
    waiting.set("/stock", { count: board.stock_to_send, overdue: false, of: "moves" });
  return waiting;
}
