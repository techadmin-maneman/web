// What Tasks is narrowed to (./TasksScreen.tsx): every task, the person's own, those nobody owns, or those overdue,
// each with how many it holds; one kind; or a client found by name or number. A task names no city, so the board
// narrows by these alone.

import type { Task, TaskGroup, Tasks } from "../api.ts";
import { daysUntil } from "../lib/due.ts";
import { orderCalled, subjectOf } from "../lib/task-links.ts";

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

/** A group's tasks as the table lists them. */
export const rowsIn = ({ group, tasks }: TaskGroup): Row[] => tasks.map((task) => ({ group, task, owner: task.owner }));

/** Who is looking, and when, as the person's own tasks and the overdue are counted. */
interface Looking {
  readonly me: string | null;
  readonly now: Date;
}

/** Whether the row is one of the view's: the person's own, nobody's, or past its due day. */
function inView(view: TaskView, { task, owner }: Pick<Row, "task" | "owner">, { me, now }: Looking): boolean {
  if (view === "mine") return me !== null && owner === me;
  if (view === "nobody") return owner === null;
  if (view === "overdue") return daysUntil(task.due, now) < 0;
  return true;
}

const countIn = (view: TaskView, tasks: readonly Task[], looking: Looking) =>
  tasks.filter((task) => inView(view, { task, owner: task.owner }, looking)).length;

/** The board with one group's tasks changed, its own counts put right by as many, as it may hold more than it lists. */
const withTasks = (
  board: Tasks,
  group: Group,
  looking: Looking,
  change: (tasks: readonly Task[]) => Task[],
): Tasks => ({
  ...board,
  groups: board.groups.map((each) => {
    if (each.group !== group) return each;
    const tasks = change(each.tasks);
    const moved = (view: TaskView) => countIn(view, tasks, looking) - countIn(view, each.tasks, looking);
    return {
      ...each,
      tasks,
      count: each.count + moved("all"),
      mine: each.mine + moved("mine"),
      unowned: each.unowned + moved("nobody"),
      overdue: each.overdue + moved("overdue"),
    };
  }),
});

/** The board once a task is taken by somebody, given to them, or handed back. */
export const ownedBy = (board: Tasks, { group, task }: OnBoard, owner: string | null, looking: Looking): Tasks =>
  withTasks(board, group, looking, (tasks) => tasks.map((each) => (each.id === task.id ? { ...each, owner } : each)));

/** The board with a task snoozed until a moment, in its place among those snoozed, the first to come back first. */
export const snoozedUntil = (
  board: Tasks,
  { group, task }: OnBoard,
  { until, by }: { readonly until: string; readonly by: string | null },
): Tasks => ({
  ...board,
  snoozed: [...awake(board, { group, task }).snoozed, { group, task, until, snoozed_by: by ?? "" }].sort((one, other) =>
    one.until.localeCompare(other.until),
  ),
});

/** The board with a task snoozed no more: it is on the list again once the board is read after the write. */
export const awake = (board: Tasks, { group, task }: OnBoard): Tasks => ({
  ...board,
  snoozed: board.snoozed.filter((each) => each.group !== group || each.task.id !== task.id),
});

/** The board once a task is closed, put off, or booked; as it was, where it was read without the task since. */
export const without = (board: Tasks, { group, task }: OnBoard, looking: Looking): Tasks =>
  withTasks(board, group, looking, (tasks) => tasks.filter((each) => each.id !== task.id));

/** Whom a task is about, as the board searches it: what its Who column shows, a client's number, and a custom order's. */
const whoOf = ({ group, task }: Pick<Row, "group" | "task">): string =>
  `${subjectOf(group, task)} ${task.person?.mobile ?? ""} ${orderCalled(task.facts) ?? ""}`;

/** The rows of the kind asked, and of the client or technician found by part of a name, or by a client's or custom order's number. */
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
  return ofKindAndClient(rows, filter).filter((row) => inView(filter.view, row, { me, now }));
}

/** A group's own counts of each view: every task waiting, not only those it lists. */
const OWN_COUNTS = { all: "count", mine: "mine", nobody: "unowned", overdue: "overdue" } as const;

/**
 * How many each view holds, as the head counts what is open: a group whose tasks are all listed counts its rows; one
 * that lists only its longest waiting takes its own count. A client's search counts the rows it finds, as nothing else
 * names a client.
 */
export function viewCounts(
  groups: readonly TaskGroup[],
  asked: Looking & { readonly filter: TaskFilter },
): Readonly<Record<TaskView, number>> {
  const { filter } = asked;
  const searched = filter.search.trim() !== "";
  const viewCount = (view: TaskView) =>
    groups
      .filter((group) => filter.kind === "" || group.group === filter.kind)
      .reduce((sum, group) => {
        if (!searched && group.tasks.length < group.count) return sum + group[OWN_COUNTS[view]];
        return sum + ofKindAndClient(rowsIn(group), filter).filter((row) => inView(view, row, asked)).length;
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
