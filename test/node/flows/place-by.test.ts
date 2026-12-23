// The last moment a call ahead of a visit may be placed (src/policy/flow-place-by.ts). The visit is on Thursday
// 24 September 2026, at three in the afternoon in India.

import { describe, expect, it } from "vitest";
import { placeBy } from "../../../src/policy/flow-place-by.ts";
import { FlowDefinition } from "../../../src/policy/flows.ts";

const VISIT = new Date("2026-09-24T09:30:00.000Z");
const EVENING_BEFORE = "2026-09-23T13:30:00.000Z";
const hours = { from: 10, to: 19 };

const wait = (id: string, until: object, next: string) => ({ id, kind: "wait", until, next });
const message = (id: string, next: string) => ({
  ...{ id, kind: "message", template: "visit_reminder_v1", goes: "any_time", late: "any" },
  next,
});
const flowOf = (steps: object[]) =>
  FlowDefinition.parse({
    ...{ starts: [{ event: "visit_booked", often: "every_time" }], only_for: [], leaves: [], falls: [] },
    steps: [...steps, { id: "end", kind: "end", outcome: "done" }],
  });
const lastOf = (flow: FlowDefinition, id: string) =>
  placeBy(flow, { id, hours }, { visit: VISIT }, () => null)?.toISOString() ?? null;

describe("the last moment a step may be placed", () => {
  const FLOW = flowOf([
    wait("evening_before", { before: "visit", by: { days: 1 } }, "first"),
    message("first", "an_hour_on"),
    wait("an_hour_on", { after: { step: "first" }, by: { hours: 1 } }, "second"),
    message("second", "two_hours_before"),
    wait("two_hours_before", { before: "visit", by: { hours: 2 } }, "soon"),
    message("soon", "day_after"),
    wait("day_after", { after: "visit", by: { days: 1 } }, "since"),
    message("since", "end"),
  ]);

  it.each([
    ["first", EVENING_BEFORE],
    ["second", EVENING_BEFORE],
    ["soon", VISIT.toISOString()],
    ["since", null],
  ])("is read for %s from the waits that lead to it", (step, last) => {
    expect(lastOf(FLOW, step)).toBe(last);
  });

  it.each([
    ["a wait in hours that comes the day before", { hours: 20 }, EVENING_BEFORE],
    ["a wait in hours that comes on the day", { hours: 14 }, VISIT.toISOString()],
    ["the day of the visit itself", { days: 0 }, VISIT.toISOString()],
    ["no wait at all", { hours: 0 }, null],
  ])("is for %s", (_, by, last) => {
    expect(lastOf(flowOf([wait("ahead", { before: "visit", by }, "first"), message("first", "end")]), "first")).toBe(
      last,
    );
  });
});
