// How many tasks the console's navigation says wait in each section (apps/ops/src/tasks/decided.ts): every one in
// Tasks, and each group's in the section that decides it, marked where any of them is overdue.

import { describe, expect, it } from "vitest";
import type { TaskGroup, Tasks } from "../../../../../apps/ops/src/api.ts";
import { SECTIONS } from "../../../../../apps/ops/src/route.ts";
import { DECIDED_IN, waitingIn } from "../../../../../apps/ops/src/tasks/decided.ts";
import { TASK_AREAS } from "../../../../../src/policy/areas.ts";
import { ROUTE_NEEDS } from "../../../../../src/policy/console-routes.ts";
import { BUILT_IN_ROLES } from "../../../../../src/policy/roles.ts";

const NOW = new Date("2027-09-22T05:00:00.000Z");

function group(name: TaskGroup["group"], count: number, dues: readonly string[]): TaskGroup {
  return {
    group: name,
    count,
    overdue: 0,
    unowned: 0,
    mine: 0,
    closable: false,
    snoozable: true,
    tasks: dues.map((due, index) => ({
      id: `${name}-${String(index)}`,
      person: null,
      // Only the group's own count and dues are read here.
      facts: { group: name } as TaskGroup["tasks"][number]["facts"],
      detail: null,
      since: "2027-09-15T06:00:00.000Z",
      due,
      owner: null,
    })),
  };
}

const board = (groups: TaskGroup[]): Tasks => ({
  overdue: 0,
  truncated: false,
  low_stock_places: 0,
  stock_to_send: 0,
  snoozed: [],
  lapsed: 0,
  staff: [],
  groups,
});

describe("the counts beside the console’s sections", () => {
  it("counts every task in Tasks, and each group’s in the section that decides it", () => {
    const waiting = waitingIn(
      board([
        group("referral_review", 3, ["2027-09-24T06:00:00.000Z"]),
        group("erasure_request", 2, ["2027-09-25T06:00:00.000Z"]),
        group("replacement_order", 4, ["2027-09-26T06:00:00.000Z"]),
      ]),
      NOW,
    );

    expect(waiting.get("/tasks")).toEqual({ count: 9, overdue: false, of: "tasks" });
    expect(waiting.get("/referrals")).toEqual({ count: 3, overdue: false, of: "tasks" });
    expect(waiting.get("/deletion-requests")).toEqual({ count: 2, overdue: false, of: "tasks" });
    expect(waiting.has("/clients")).toBe(false);
  });

  it("adds the groups one section decides, and marks it where any task in them is overdue", () => {
    const waiting = waitingIn(
      board([
        group("untold_move", 1, ["2027-09-23T06:00:00.000Z"]),
        group("leave_conflict", 2, ["2027-09-20T06:00:00.000Z", "2027-09-24T06:00:00.000Z"]),
      ]),
      NOW,
    );

    expect(waiting.get("/dispatch")).toEqual({ count: 3, overdue: true, of: "tasks" });
    expect(waiting.get("/tasks")).toEqual({ count: 3, overdue: true, of: "tasks" });
  });

  // A disputed charge once had no count anywhere in the navigation.
  it("counts the disputed charges in No-shows, beside the cases waiting for a decision", () => {
    const waiting = waitingIn(
      board([
        group("no_show_decision", 1, ["2027-09-23T06:00:00.000Z"]),
        group("no_show_dispute", 2, ["2027-09-21T06:00:00.000Z", "2027-09-24T06:00:00.000Z"]),
      ]),
      NOW,
    );
    expect(waiting.get("/payments")).toEqual({ count: 3, overdue: true, of: "tasks" });
  });

  it("counts a due date of today as not yet overdue", () => {
    const waiting = waitingIn(board([group("grievance", 1, ["2027-09-22T12:00:00.000Z"])]), NOW);
    expect(waiting.get("/grievances")).toEqual({ count: 1, overdue: false, of: "tasks" });
  });

  it("badges Stock with what is still to send or order, not the places low, never overdue and never in Tasks", () => {
    const waiting = waitingIn({ ...board([]), low_stock_places: 2, stock_to_send: 3 }, NOW);
    expect(waiting.get("/stock")).toEqual({ count: 3, overdue: false, of: "moves" });
    expect(waiting.has("/tasks")).toBe(false);
  });

  it("counts nothing on an empty board", () => {
    expect(waitingIn(board([]), NOW).size).toBe(0);
  });

  // The page's area is the one its opening call needs (src/policy/console-routes.ts).
  it("counts a group only on a page of the area that decides it, which the board shows that group to", () => {
    for (const [group, decided] of Object.entries(DECIDED_IN)) {
      const section = SECTIONS.find((each) => each.path === decided.page);
      const need = section === undefined ? undefined : ROUTE_NEEDS[section.reads];
      const areas = typeof need === "object" ? [need.area].flat() : [];
      // The Growth role views Clients & Care, where a lead's chat is read and answered (src/policy/roles.ts).
      const held = group === "lead_chat" ? Object.keys(BUILT_IN_ROLES.growth.levels) : [];
      expect([TASK_AREAS[group as TaskGroup["group"]], ...held], group).toEqual(expect.arrayContaining(areas));
    }
  });
});
