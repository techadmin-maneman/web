// What of a flow is open for one run, as the facts and the settings stand.

import { describe, expect, it } from "vitest";
import { walk, type RunNow } from "../../../src/policy/flow-walk.ts";
import { FlowDefinition } from "../../../src/policy/flows.ts";

const check = (id: string, days: number, next: string) => [
  { id: `wait_${id}`, kind: "wait", until: { after: "visit", by: { days } }, next: id },
  { id, kind: "message", template: "t_v1", goes: "from_reminder_hour", late: "same_day", next },
];
/** A message on each of two days, in the order given. */
const twoChecks = (first: number, second: number) =>
  FlowDefinition.parse({
    starts: [{ event: "fit_done", often: "once_a_subject" }],
    only_for: [],
    leaves: [],
    steps: [
      ...check("one", first, "wait_two"),
      ...check("two", second, "end"),
      { id: "end", kind: "end", outcome: "done" },
    ],
  });
const RUN: RunNow = {
  event: "fit_done",
  moments: { visit: new Date("2027-03-03T06:00:00.000Z") },
  since: null,
  facts: new Set(),
  done: new Map(),
  sentAt: () => null,
};
const at = (day: string) => ({ now: new Date(`2027-03-${day}T13:17:00.000Z`), valueOf: () => null });
const openOn = (flow: FlowDefinition, day: string, run = RUN) =>
  walk(flow, run, at(day)).open.map(({ step }) => step.id);
const SENT = { result: "sent", at: new Date("2027-03-05T13:17:00.000Z") };

describe("a walk", () => {
  it("opens each message on its own day, and none the day after", () => {
    const flow = twoChecks(2, 7);
    expect(["04", "05", "06", "10", "11"].map((day) => openOn(flow, day))).toEqual([[], ["one"], [], ["two"], []]);
  });

  it("opens both on their own days where the settings put the second first, or both on one", () => {
    expect([openOn(twoChecks(7, 2), "05"), openOn(twoChecks(7, 2), "10")]).toEqual([["two"], ["one"]]);
    expect(openOn(twoChecks(2, 2), "05")).toEqual(["one", "two"]);
  });

  it("does a step once, and ends with its last message settled", () => {
    const one = { ...RUN, done: new Map([["one", SENT]]) };
    expect(walk(twoChecks(2, 7), one, at("05"))).toEqual({ open: [], standsAt: "wait_two", ended: null });
    const both = {
      ...RUN,
      done: new Map([
        ["one", SENT],
        ["two", SENT],
      ]),
    };
    expect(walk(twoChecks(2, 7), both, at("10"))).toEqual({ open: [], standsAt: null, ended: "done" });
  });
});
