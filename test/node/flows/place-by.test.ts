// The last moment a call ahead of a visit may be placed (src/policy/flow-place-by.ts). The visit is on Thursday
// 24 September 2026, at three in the afternoon in India.

import { describe, expect, it } from "vitest";
import { aheadOf, cannotRing } from "../../../src/policy/flow-place-by.ts";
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
const aheadIn = (flow: FlowDefinition, id: string, since: Date | null = null) =>
  aheadOf(flow, { id, hours }, { moments: { visit: VISIT, trigger: since ?? undefined }, since }, () => null);
const lastOf = (flow: FlowDefinition, id: string, since: Date | null = null) =>
  aheadIn(flow, id, since)?.by.toISOString() ?? null;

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

  it("is the visit itself for the way of one who came once the wait's time had gone by", () => {
    const by = { before: "visit", by: { days: 1 }, if_past: "at_once" };
    const flow = flowOf([
      wait("ahead", by, "first"),
      message("first", "end"),
      wait("at_once", { after: "trigger", by: { minutes: 0 } }, "late"),
      message("late", "end"),
    ]);
    const [early, late] = [new Date("2026-09-20T06:00:00.000Z"), new Date("2026-09-23T06:00:00.000Z")];
    expect([lastOf(flow, "first", early), lastOf(flow, "late", late)]).toEqual([EVENING_BEFORE, VISIT.toISOString()]);
    expect([lastOf(flow, "late", early), lastOf(flow, "first", late)]).toEqual([null, null]);
  });

  it("is the evening before where both ways of the wait lead to it, whenever they came", () => {
    const until = { before: "visit", by: { days: 1 }, at: "18:00", if_past: "first" };
    const flow = flowOf([wait("ahead", until, "first"), message("first", "end")]);
    const [early, late] = [new Date("2026-09-20T06:00:00.000Z"), new Date("2026-09-23T16:30:00.000Z")];
    expect([lastOf(flow, "first", early), lastOf(flow, "first", late)]).toEqual([EVENING_BEFORE, EVENING_BEFORE]);
  });

  it("says which visit time a step is ahead of", () => {
    expect(aheadIn(FLOW, "first")?.visit).toEqual(VISIT);
    expect(aheadIn(FLOW, "since")).toBeNull();
  });
});

describe("a call begun now", () => {
  const at = (time: string, day = 23) => new Date(`2026-09-${String(day)}T${time}:00+05:30`);
  const ALL_DAY = { opens: 540, closes: 1260 };

  // Its own hours are from ten to seven.
  it.each([
    ["within its hours", at("18:59"), at("19:00"), at("18:59", 24), ALL_DAY, false],
    ["as its hours end, the visit the next day", at("19:00"), at("19:00"), at("19:00", 24), ALL_DAY, true],
    ["as its hours end, the visit days on", at("19:00"), at("19:00", 25), at("19:00", 24), ALL_DAY, false],
    ["before its hours that day", at("06:00"), at("19:00"), at("06:00", 24), ALL_DAY, false],
    ["before its hours, over before they come", at("06:00"), at("19:00"), at("10:00"), ALL_DAY, true],
    ["with no visit, over in the night", at("20:00"), undefined, at("23:59"), ALL_DAY, true],
    [
      "within hours that never meet those ops set",
      at("12:00"),
      at("19:00"),
      at("12:00", 24),
      { opens: 1140, closes: 1260 },
      true,
    ],
  ])("%s", (_, now, by, longest, times, isNever) => {
    expect(cannotRing({ hours }, { now, by, longest, times })).toBe(isNever);
  });
});
