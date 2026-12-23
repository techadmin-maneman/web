// What an edit of a flow may not do (src/policy/flow-edits.ts).

import { describe, expect, it } from "vitest";
import { editProblems } from "../../../src/policy/flow-edits.ts";
import type { FlowDefinition, FlowStep, StepLocks } from "../../../src/policy/flows.ts";

const message = (id: string, next: string): Extract<FlowStep, { kind: "message" }> => ({
  id,
  kind: "message",
  template: `${id}_v1`,
  goes: "any_time",
  late: "any",
  next,
});
const wait = (id: string, days: number, next: string): FlowStep => ({
  id,
  kind: "wait",
  until: { after: "visit", by: { days } },
  next,
});
const end: FlowStep = { id: "end", kind: "end", outcome: "done" };

const flow = (steps: FlowStep[], more: Partial<FlowDefinition> = {}): FlowDefinition => ({
  starts: [{ event: "visit_booked", often: "anew" }],
  only_for: [],
  leaves: [],
  falls: [],
  steps,
  ...more,
});

const booked = message("booked", "two_days");
const nudge = message("nudge", "arrived");
const arrived = message("arrived", "end");
const was = flow([booked, wait("two_days", 2, "nudge"), nudge, arrived, end]);
const LOCKS: StepLocks = { booked: "place", arrived: "all" };

describe("an edit of a flow", () => {
  it("may change a wait, switch a message off and add a step after one locked in its place", () => {
    const steps = [
      message("booked", "day"),
      wait("day", 1, "two_days"),
      wait("two_days", 3, "nudge"),
      { ...nudge, off: true as const },
      arrived,
      end,
    ];
    // The step added stands before `arrived`, which is locked whole.
    expect(editProblems(was, flow(steps), { booked: "place" })).toEqual([]);
    expect(editProblems(was, flow(steps), LOCKS)).toEqual(["arrived is locked and moved"]);
  });

  it("may switch off a message locked in its place, and not one locked whole", () => {
    const off = (id: string) => flow(was.steps.map((step) => (step.id === id ? { ...step, off: true } : step)));
    expect(editProblems(was, off("booked"), LOCKS)).toEqual([]);
    expect(editProblems(was, off("arrived"), LOCKS)).toEqual(["arrived is locked and changed"]);
  });

  it("may not delay a message locked in its place, by its hour or by a step before it", () => {
    const later = flow([{ ...booked, goes: "from_reminder_hour" }, ...was.steps.slice(1)]);
    expect(editProblems(was, later, { booked: "place" })).toEqual(["booked is locked and changed"]);
    const delayed = flow([wait("day", 1, "booked"), ...was.steps]);
    expect(editProblems(was, delayed, { booked: "place" })).toEqual(["booked is locked and moved"]);
  });

  it("may not send a locked message another way by the branch above it, and may add to that branch's other path", () => {
    const branch = (fact: "demo" | "paid", otherwise: string): FlowStep => ({
      id: "what",
      kind: "branch",
      paths: [{ when: [{ fact }], next: "booked" }],
      otherwise,
    });
    const told = message("booked", "end");
    const branched = flow([branch("demo", "nudge"), told, message("nudge", "end"), end]);
    const locks: StepLocks = { booked: "place" };
    const asked = flow([branch("paid", "nudge"), ...branched.steps.slice(1)]);
    expect(editProblems(branched, asked, locks)).toEqual(["booked is locked and moved"]);
    const day: FlowStep = { id: "day", kind: "wait", until: { after: "trigger", by: { days: 1 } }, next: "nudge" };
    const added = flow([branch("demo", "day"), day, ...branched.steps.slice(1)]);
    expect(editProblems(branched, added, locks)).toEqual([]);
  });

  it("may not leave a message with no wait before it, where it had one", () => {
    const without = flow([message("booked", "nudge"), nudge, arrived, end]);
    expect(editProblems(was, without, {})).toEqual(["nudge has no wait before it", "arrived has no wait before it"]);
    const other = flow([message("booked", "day"), wait("day", 1, "nudge"), nudge, arrived, end]);
    expect(editProblems(was, other, {})).toEqual([]);
  });

  it("may not have a wait count from what only those another event started have", () => {
    const starts: FlowDefinition["starts"] = [
      { event: "own_patch_marked", often: "anew" },
      { event: "own_patch_service_done", often: "anew" },
    ];
    const what: FlowStep = {
      id: "what",
      kind: "branch",
      paths: [{ when: [{ event: "own_patch_service_done" }], next: "hours" }],
      otherwise: "welcome",
    };
    const days = (until: Extract<FlowStep, { kind: "wait" }>["until"]): FlowStep[] => [
      what,
      message("welcome", "days"),
      { id: "days", kind: "wait", until, next: "nudge" },
      message("nudge", "end"),
      wait("hours", 1, "care"),
      message("care", "end"),
      end,
    ];
    const own = flow(days({ after: { step: "welcome" }, by: { days: 2 } }), { starts });
    expect(editProblems(own, flow(days({ after: "trigger", by: { days: 2 } }), { starts }), {})).toEqual([]);
    expect(editProblems(own, flow(days({ after: "visit", by: { days: 2 } }), { starts }), {})).toEqual([
      "days counts from what not everyone there has",
    ]);
  });

  it("may not take a locked step out", () => {
    const without = flow([booked, wait("two_days", 2, "nudge"), message("nudge", "end"), end]);
    expect(editProblems(was, without, LOCKS)).toEqual(["arrived is locked and missing"]);
  });

  it("may not add a message, nor give one another text", () => {
    const added = flow([...was.steps.slice(0, 3), message("arrived", "more"), message("more", "end"), end]);
    expect(editProblems(was, added, {})).toEqual(["more has words the flow did not have"]);
    const other = flow([{ ...booked, template: "other_v1" }, ...was.steps.slice(1)]);
    expect(editProblems(was, other, {})).toEqual(["booked has words the flow did not have"]);
  });

  it("may not change what starts it, nor whom it is for", () => {
    const more = { starts: [{ event: "visit_moved", often: "anew" }], only_for: ["demo"] } as const;
    const changed = flow(was.steps, { starts: [...more.starts], only_for: [...more.only_for] });
    expect(editProblems(was, changed, {})).toEqual([
      "its starts may not be changed",
      "its only_for may not be changed",
    ]);
  });

  it("may change nothing while its locks cannot be read, and reads the same fields in any order as one", () => {
    expect(editProblems(was, was, null)).toEqual(["its locks cannot be read"]);
    const turned = was.steps.map((step) => Object.fromEntries(Object.entries(step).toReversed()) as FlowStep);
    expect(editProblems(was, flow(turned), LOCKS)).toEqual([]);
  });
});
