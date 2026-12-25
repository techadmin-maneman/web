// A message set to go until the visit starts is held to the visit itself, whatever the wait before it counts from: one
// after a wait from the start, or from an earlier message, goes while the visit is ahead and not once it has begun.

import { describe, expect, it } from "vitest";
import { latesOf } from "../../../apps/ops/src/flows/flow-edit.ts";
import { publishFaults } from "../../../src/policy/flow-checks.ts";
import { settle } from "../../../src/policy/flow-place.ts";
import { walk, type RunNow } from "../../../src/policy/flow-walk.ts";
import { FlowDefinition, type FLOW_EVENTS, type FlowStep } from "../../../src/policy/flows.ts";

type Event = (typeof FLOW_EVENTS)[number];
type Until = Extract<FlowStep, { kind: "wait" }>["until"];

const START = new Date("2027-03-10T05:00:00.000Z");
const later = (hours: number) => new Date(START.getTime() + hours * 3_600_000);

const message = (id: string, next: string): FlowStep => ({
  ...{ id, kind: "message", template: `${id}_v1`, goes: "any_time", late: "any", next },
});
const flowOf = (until: Until, ...events: Event[]) =>
  FlowDefinition.parse({
    ...{ starts: events.map((event) => ({ event, often: "every_time" })), only_for: [], leaves: [], falls: [] },
    steps: [
      { id: "eve", kind: "wait", until: { before: "visit", by: { days: 3 } }, next: "first" },
      message("first", "pause"),
      { id: "pause", kind: "wait", until, next: "told" },
      { ...message("told", "end"), late: "until_moment" },
      { id: "end", kind: "end", outcome: "done" },
    ],
  });

/** Someone whose first message went two hours in, looked at five hours in. */
const runWith = (visit: Date | null): RunNow => ({
  ...{ event: "visit_booked", since: START, enteredAt: START, wroteAt: null, facts: new Set() },
  moments: { trigger: START, ...(visit === null ? {} : { visit }) },
  done: new Map([["first", { result: "sent", at: later(2) }]]),
  ...{ waiting: new Set(), answers: new Map(), sentAt: () => null, gone: () => false },
});
const NOW = { now: later(5), valueOf: () => null };

const WAITS: readonly (readonly [string, Until])[] = [
  ["from what started the flow", { after: "trigger", by: { hours: 4 } }],
  ["from the message before it", { after: { step: "first" }, by: { hours: 1 } }],
  ["back from the visit", { before: "visit", by: { hours: 48 } }],
];

describe.each(WAITS)("a message that may go until the visit starts, after a wait %s", (_, until) => {
  const flow = flowOf(until, "visit_booked");
  const placed = { ...flow, falls: [], made: true as const };

  it.each([
    ["goes while the visit is ahead", 30, "told"],
    ["does not go as the visit starts", 5, null],
    ["does not go once it has started", 4, null],
  ])("%s", (_name, hours, goes) => {
    const reached = settle(placed, runWith(later(hours)), { step: "told", left: null }, NOW);
    expect({ goes: reached.open?.step.id ?? null, isOver: reached.ended !== null }).toEqual({
      ...{ goes, isOver: goes === null },
    });
  });

  it("is judged the same in a flow walked from its start", () => {
    const open = (hours: number) => walk(flow, runWith(later(hours)), NOW).open.map(({ step }) => step.id);
    expect(open(30)).toContain("told");
    expect(open(4)).not.toContain("told");
  });
});

describe("a message that may go until the visit starts, come to by a way out before any wait", () => {
  it("goes as they come to it, and not once the visit has started", () => {
    const flow = FlowDefinition.parse({
      ...{ starts: [{ event: "visit_booked", often: "every_time" }], only_for: [], leaves: [] },
      falls: [{ id: "out", happens: "replied", next: "told" }],
      steps: [
        { id: "week", kind: "wait", until: { after: "trigger", by: { days: 7 } }, next: "end" },
        { ...message("told", "end"), late: "until_moment" },
        { id: "end", kind: "end", outcome: "done" },
      ],
    });
    const reached = (hours: number) => {
      const run = { ...runWith(later(hours)), done: new Map(), wroteAt: later(4) };
      return settle({ ...flow, falls: flow.falls ?? [], made: true }, run, { step: "week", left: null }, NOW);
    };
    expect(reached(30).open?.step.id).toBe("told");
    expect(reached(4)).toMatchObject({ open: null, ended: "done" });
  });
});

describe("where not everyone who comes to a message has a visit", () => {
  const PAUSE: Until = { after: "trigger", by: { hours: 4 } };
  const faults = (flow: FlowDefinition) =>
    publishFaults(flow, {
      ...{ locks: {}, made: true, valueOf: () => null, approved: new Set(["first_v1", "told_v1"]), was: null },
      ...{
        launches: new Set(),
        standings: new Map(),
        callsToApprove: new Set(),
        callsOn: true,
        kinds: new Map(),
        times: new Map(),
      },
    });
  const told = { check: "day", step: "told" };

  it("how late it may go is not offered as until the visit starts", () => {
    expect(latesOf(flowOf(PAUSE, "visit_booked"), "told", true)).toContain("until_moment");
    expect(latesOf(flowOf(PAUSE, "visit_booked", "number_left"), "told", true)).not.toContain("until_moment");
  });

  it("and one set so is refused at publishing, unless it is off", () => {
    expect(faults(flowOf(PAUSE, "visit_booked"))).toEqual([]);
    const both = flowOf(PAUSE, "visit_booked", "number_left");
    expect(faults(both)).toContainEqual(told);
    const steps = both.steps.map((step) => (step.id === "told" ? { ...step, off: true } : step));
    expect(faults(FlowDefinition.parse({ ...both, steps }))).not.toContainEqual(told);
  });
});
