// What Tasks is narrowed to (apps/ops/src/tasks/task-views.ts): every task, the person's own, nobody's or the
// overdue, each view counted over the kind and the client asked for, and a task taken here counted as theirs. A group
// that lists only its longest waiting is counted from the board's own counts, as the head counts what is open.

import { describe, expect, it } from "vitest";
import type { Task, TaskGroup, Tasks } from "../../../../../apps/ops/src/api.ts";
import {
  narrowed,
  NO_FILTER,
  ownedBy,
  viewCounts,
  without,
  type Row,
} from "../../../../../apps/ops/src/tasks/task-views.ts";

const NOW = new Date("2027-09-22T05:00:00.000Z");
const ME = "priya@maneman.in";

const task = (id: string, name: string, due: string): Task => ({
  id,
  person: { id: `p-${id}`, name, mobile: "+919812345678" },
  facts: { group: "address_to_confirm", starts_at: "2027-09-26T04:30:00.000Z" },
  detail: null,
  since: "2027-09-18T05:00:00.000Z",
  due,
  owner: null,
});

const ROWS: Row[] = [
  { group: "address_to_confirm", task: task("1", "Kunal Mehta", "2027-09-20T18:30:00.000Z"), owner: ME },
  { group: "address_to_confirm", task: task("2", "Rohit Malhotra", "2027-09-24T18:30:00.000Z"), owner: null },
  { group: "number_change", task: task("3", "Arjun Sethi", "2027-09-25T18:30:00.000Z"), owner: "anil@maneman.in" },
];

/** The board's groups the rows came from, each listing all it holds unless `counts` says it holds more. */
function groupsOf(rows: readonly Row[], counts: Partial<Record<Row["group"], Partial<TaskGroup>>> = {}): TaskGroup[] {
  const names = [...new Set(rows.map((row) => row.group))];
  return names.map((group) => {
    const theirs = rows.filter((row) => row.group === group);
    return {
      group,
      count: theirs.length,
      overdue: 0,
      unowned: 0,
      mine: 0,
      closable: false,
      snoozable: true,
      tasks: theirs.map((row) => ({ ...row.task, owner: row.owner })),
      ...counts[group],
    };
  });
}

const counted = (groups: readonly TaskGroup[], filter = NO_FILTER) => viewCounts(groups, { filter, me: ME, now: NOW });

const boardOf = (groups: TaskGroup[]): Tasks => ({
  overdue: 0,
  truncated: false,
  staff: [ME],
  low_stock_places: 0,
  stock_to_send: 0,
  snoozed: [],
  lapsed: 0,
  groups,
});

describe("Find by name or number", () => {
  it("finds a custom order by its number, whether or not its client is named", () => {
    const order = { group: "custom_order_to_send", order: 42, purchase_order: 7, purchase_order_id: "po-7" } as const;
    const facts = { ...order, approved: false };
    const asked: Row = {
      group: "custom_order_to_send",
      task: { ...task("4", "Dev Khanna", "2027-09-25T18:30:00.000Z"), facts },
      owner: null,
    };
    const hidden: Row = { ...asked, task: { ...asked.task, id: "5", person: null } };
    const found = narrowed([...ROWS, asked, hidden], { ...NO_FILTER, search: "cu-0042" }, ME, NOW);
    expect(found.map((row) => row.task.id)).toEqual(["4", "5"]);
  });
});

describe("the views of Tasks", () => {
  it("count every task, the person's own, nobody's and the overdue", () => {
    expect(counted(groupsOf(ROWS))).toEqual({ all: 3, mine: 1, nobody: 1, overdue: 1 });
  });

  it("count a group that lists only its longest waiting from the board's own counts, put right for changes here", () => {
    const [kunals, rohits] = ROWS;
    if (kunals === undefined || rohits === undefined) throw new Error("no tasks");
    const looking = { me: ME, now: NOW };
    const board = boardOf(groupsOf(ROWS, { address_to_confirm: { count: 120, overdue: 40, unowned: 70, mine: 9 } }));
    expect(counted(board.groups)).toEqual({ all: 121, mine: 9, nobody: 70, overdue: 40 });
    // Rohit's task taken here: one more of the person's own, one fewer nobody's.
    const taken = ownedBy(board, rohits, ME, looking);
    expect(counted(taken.groups)).toEqual({ all: 121, mine: 10, nobody: 69, overdue: 40 });
    // Kunal's overdue task closed here after it: one fewer open, overdue and the person's own.
    const closed = without(taken, kunals, looking);
    expect(counted(closed.groups)).toEqual({ all: 120, mine: 9, nobody: 69, overdue: 39 });
    // Closed again, as where the board was read without it since: nothing more comes off.
    expect(without(closed, kunals, looking)).toEqual(closed);
  });

  it("list the view asked for", () => {
    const names = (view: "mine" | "nobody" | "overdue") =>
      narrowed(ROWS, { ...NO_FILTER, view }, ME, NOW).map((row) => row.task.person?.name);
    expect(names("mine")).toEqual(["Kunal Mehta"]);
    expect(names("nobody")).toEqual(["Rohit Malhotra"]);
    expect(names("overdue")).toEqual(["Kunal Mehta"]);
  });

  it("count each view over the kind and the client asked for", () => {
    const asked = { ...NO_FILTER, kind: "address_to_confirm", search: "rohit" };
    expect(counted(groupsOf(ROWS), asked)).toEqual({ all: 1, mine: 0, nobody: 1, overdue: 0 });
    expect(narrowed(ROWS, { ...NO_FILTER, search: "98123" }, ME, NOW)).toHaveLength(3);
  });

  // The search finds what the Who column shows: a technician's name, or a stranger's number on an unanswered chat.
  it("finds a task by whom it is about, a technician or a number we don't know", () => {
    const kit: Row = {
      group: "kit_request",
      task: {
        ...task("4", "", "2027-09-25T18:30:00.000Z"),
        person: null,
        facts: {
          group: "kit_request",
          technician_id: "t-sameer",
          technician: "Sameer Bhatt",
          reason: null,
          note: null,
          items: [],
        },
      },
      owner: null,
    };
    const chat: Row = {
      group: "unanswered_chat",
      task: {
        ...task("5", "", "2027-09-25T18:30:00.000Z"),
        person: null,
        facts: { group: "unanswered_chat", mobile: "+919810099011", instagram: null },
      },
      owner: null,
    };
    const rows = [...ROWS, kit, chat];
    expect(narrowed(rows, { ...NO_FILTER, search: "sameer" }, ME, NOW).map((row) => row.group)).toEqual([
      "kit_request",
    ]);
    expect(narrowed(rows, { ...NO_FILTER, search: "99011" }, ME, NOW).map((row) => row.group)).toEqual([
      "unanswered_chat",
    ]);
  });

  it("has no one's own while nobody is known to be signed in", () => {
    expect(narrowed(ROWS, { ...NO_FILTER, view: "mine" }, null, NOW)).toEqual([]);
  });
});
