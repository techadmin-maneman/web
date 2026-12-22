// When a message after a wait may go, held to the bounds each timed message has: a few hours, a day, two hours before.

import { describe, expect, it } from "vitest";
import { cameIfBefore, hadCome, openSpan } from "../../../src/policy/flow-times.ts";
import type { FlowStep } from "../../../src/policy/flows.ts";

type Wait = Extract<FlowStep, { kind: "wait" }>;
const wait = (until: Wait["until"]): Wait => ({ id: "w", kind: "wait", until, next: "m" });
const afterDays = (days: number) => wait({ after: "visit", by: { days } });
const NONE = () => null;
// 6:47 pm in India on 10 March.
const NOW = new Date("2027-03-10T13:17:00.000Z");

describe("the span a wait's moment must be in", () => {
  it("is three hours ago, not exactly, to 48 hours ago for a follow-up", () => {
    const span = openSpan({ wait: wait({ after: "visit", by: { hours: 3 } }), late: { hours: 45 } }, NOW, NONE);
    expect(span).toEqual({ from: "2027-03-08T13:17:00.000Z", to: "2027-03-10T10:17:00.000Z" });
  });

  it("is one day in India for a message that goes on its day", () => {
    const twoDaysAgo = { from: "2027-03-07T18:30:00.000Z", to: "2027-03-08T18:30:00.000Z" };
    expect(openSpan({ wait: afterDays(2), late: "same_day" }, NOW, NONE)).toEqual(twoDaysAgo);
    const tomorrow = { from: "2027-03-10T18:30:00.000Z", to: "2027-03-11T18:30:00.000Z" };
    const evening = wait({ before: "visit", by: { days: 1 } });
    expect(openSpan({ wait: evening, late: "same_day" }, NOW, NONE)).toEqual(tomorrow);
  });

  it("takes in exactly two hours from now, and not now itself", () => {
    const soon = wait({ before: "visit", by: { minutes: 120 } });
    const span = { from: "2027-03-10T13:17:00.001Z", to: "2027-03-10T15:17:00.001Z" };
    expect(openSpan({ wait: soon, late: "until_moment" }, NOW, NONE)).toEqual(span);
  });

  it("ends where the next wait has come", () => {
    const [first, last] = [30, 7].map((days) => wait({ before: "credits_end", by: { days } }));
    if (first === undefined || last === undefined) throw new Error("two waits");
    const span = openSpan({ wait: first, late: "until_next_wait", next: last }, NOW, NONE);
    expect(span).toEqual({ from: cameIfBefore(last, NOW, NONE), to: "2027-04-09T18:30:00.000Z" });
  });

  it("reads a setting as it stands, and gives none for one that names no number", () => {
    const linked = wait({ after: "visit", by: { days: { setting: "check_in_days", key: "first" } } });
    const own = openSpan({ wait: afterDays(5), late: "same_day" }, NOW, NONE);
    expect(openSpan({ wait: linked, late: "same_day" }, NOW, () => 5)).toEqual(own);
    expect(openSpan({ wait: linked, late: "same_day" }, NOW, NONE)).toBeNull();
  });
});

describe("a time that had come before what the flow is about was there", () => {
  const visit = new Date("2027-03-10T12:00:00.000Z");

  it("had not for a visit booked exactly two hours before", () => {
    const soon = wait({ before: "visit", by: { minutes: 120 } });
    expect(hadCome(soon, visit, new Date("2027-03-10T10:00:00.000Z"), NONE)).toBe(false);
    expect(hadCome(soon, visit, new Date("2027-03-10T10:00:00.001Z"), NONE)).toBe(true);
  });

  it("had on the day itself for a time in days", () => {
    const week = wait({ before: "credits_end", by: { days: 7 } });
    expect(hadCome(week, visit, new Date("2027-03-03T03:00:00.000Z"), NONE)).toBe(true);
    expect(hadCome(week, visit, new Date("2027-03-02T03:00:00.000Z"), NONE)).toBe(false);
  });
});
