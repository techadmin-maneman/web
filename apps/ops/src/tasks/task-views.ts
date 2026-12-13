// What Tasks is narrowed to (./TasksScreen.tsx): every task, the person's own, those nobody owns, or those overdue,
// each with how many it holds; one kind; or a client found by name or number. A task names no city, so the board
// narrows by these alone.

import type { Task, TaskGroup, Tasks } from "../api.ts";
import { daysUntil } from "../lib/due.ts";
import { subjectOf } from "../lib/task-links.ts";

type Group = TaskGroup["group"];

export const TASK_VIEWS = ["all", "mine", "nobody", "overdue"] as const;
export type TaskView = (typeof TASK_VIEWS)[number];

export interface TaskFilter {
  readonly view: TaskView;
  readonly kind: string;
  readonly search: string;
}

export const NO_FILTER: TaskFilter = { view: "all", kind: "", search: "" };

/** A task as the table lists it: its group, and whose it is now, as taken or given here since the board was read. */
export interface Row {
  readonly group: Group;
  readonly task: Task;
  readonly owner: string | null;
}

type OnBoard = Pick<Row, "group" | "task">;

/** The board with one group's tasks changed. */
const withTasks = (board: Tasks, group: Group, change: (tasks: readonly Task[]) => Task[]): Tasks => ({
  ...board,
  groups: board.groups.map((each) => (each.group === group ? { ...each, tasks: change(each.tasks) } : each)),
});

/** The board once a task is taken by somebody, given to them, or handed back. */
export const ownedBy = (board: Tasks, { group, task }: OnBoard, owner: string | null): Tasks =>
  withTasks(board, group, (tasks) => tasks.map((each) => (each.id === task.id ? { ...each, owner } : each)));

/** The board once a task is closed, put off, or booked. */
export const without = (board: Tasks, { group, task }: OnBoard): Tasks =>
  withTasks(board, group, (tasks) => tasks.filter((each) => each.id !== task.id));

/** Whether the row is one of the view's: the person's own, nobody's, or past its due day. */
function inView(view: TaskView, row: Row, me: string | null, now: Date): boolean {
  if (view === "mine") return me !== null && row.owner === me;
  if (view === "nobody") return row.owner === null;
  if (view === "overdue") return daysUntil(row.task.due, now) < 0;
  return true;
}

/** Whom a task is about, as the board searches it: what its Who column shows, and a client's number. */
const whoOf = ({ group, task }: Pick<Row, "group" | "task">): string =>
  `${subjectOf(group, task)} ${task.person?.mobile ?? ""}`;

/** The rows of the kind asked, and of the client or technician found by part of a name, or a client's number. */
function ofKindAndClient(rows: readonly Row[], filter: TaskFilter): Row[] {
  const search = filter.search.trim().toLowerCase();
  return rows.filter(
    ({ group, task }) =>
      (filter.kind === "" || group === filter.kind) &&
      (search === "" || whoOf({ group, task }).toLowerCase().includes(search)),
  );
}

/** The rows the filter asks for. */
export function narrowed(rows: readonly Row[], filter: TaskFilter, me: string | null, now: Date): Row[] {
  return ofKindAndClient(rows, filter).filter((row) => inView(filter.view, row, me, now));
}

/** A group's own counts of each view, as the board read them: every task waiting, not only those it lists. */
const READ_COUNTS = { all: "count", mine: "mine", nobody: "unowned", overdue: "overdue" } as const;

/**
 * How many each view holds, as the head counts what is open: a group whose tasks are all listed counts its rows; one
 * that lists only its longest waiting takes the board's own count, put right for those taken, given or closed here
 * since. A client's search counts the rows it finds, as nothing else names a client.
 */
export function viewCounts(
  groups: readonly TaskGroup[],
  rows: { readonly read: readonly Row[]; readonly now: readonly Row[] },
  asked: { readonly filter: TaskFilter; readonly me: string | null; readonly now: Date },
): Readonly<Record<TaskView, number>> {
  const { filter, me, now } = asked;
  const count = (view: TaskView, list: readonly Row[], group: Group) =>
    list.filter((row) => row.group === group && inView(view, row, me, now)).length;
  const searched = filter.search.trim() !== "";
  const viewCount = (view: TaskView) =>
    groups
      .filter((group) => filter.kind === "" || group.group === filter.kind)
      .reduce((sum, group) => {
        const found = ofKindAndClient(rows.now, filter);
        if (searched || group.tasks.length >= group.count) return sum + count(view, found, group.group);
        const read = group[READ_COUNTS[view]];
        return sum + read - count(view, rows.read, group.group) + count(view, rows.now, group.group);
      }, 0);
  return { all: viewCount("all"), mine: viewCount("mine"), nobody: viewCount("nobody"), overdue: viewCount("overdue") };
}

/** Tasks opened on one kind, as Today's Needs you opens it. */
export const kindPath = (kind: string): string => `/tasks?kind=${encodeURIComponent(kind)}`;

/** What the address asks Tasks to show: a kind the board knows, or every kind. */
export function filterOf(search: string, kinds: readonly string[]): TaskFilter {
  const kind = new URLSearchParams(search).get("kind") ?? "";
  return kinds.includes(kind) ? { ...NO_FILTER, kind } : NO_FILTER;
}
