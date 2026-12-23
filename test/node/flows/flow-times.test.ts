// When a message after a wait may go, held to the bounds each timed message has: a few hours, a day, two hours before.

import { describe, expect, it } from "vitest";
import { cameAt, cameIfBefore, hadCome, openSpan } from "../../../src/policy/flow-times.ts";
import { swappedWaits } from "../../../src/policy/flow-lengths.ts";
import { FlowDefinition, problemsOf, publishProblems, type FlowStep } from "../../../src/policy/flows.ts";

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

describe("a wait in days with a time of day", () => {
  const nextMorning = wait({ after: "visit", by: { days: 1 }, at: "10:00" });
  const onTheNinth = new Date("2027-03-09T16:00:00.000Z");
  const [before, from] = ["2027-03-10T04:29:59.999Z", "2027-03-10T04:30:00.000Z"].map((at) => new Date(at));
  if (before === undefined || from === undefined) throw new Error("two instants");
  const isOpen = (late: Parameters<typeof openSpan>[0]["late"], now: Date, moment = onTheNinth) => {
    const span = openSpan({ wait: nextMorning, late }, now, NONE);
    const at = moment.toISOString();
    return span !== null && at < span.to && (span.from === null || at >= span.from);
  };

  it("comes at that time in India, and not a moment before", () => {
    expect(cameAt(nextMorning, onTheNinth, NONE)).toEqual(from);
    for (const late of ["any", "same_day", { hours: 3 }, { days: 1 }] as const)
      expect([late, isOpen(late, before), isOpen(late, from)]).toEqual([late, false, true]);
  });

  it("is late by its day's end, or so long after that time", () => {
    const at = (time: string) => new Date(`2027-03-${time}Z`);
    expect([isOpen("same_day", at("10T18:29:59")), isOpen("same_day", at("10T18:30:00"))]).toEqual([true, false]);
    expect(isOpen("same_day", at("11T04:00:00"))).toBe(false);
    expect([isOpen({ hours: 3 }, at("10T07:29:59")), isOpen({ hours: 3 }, at("10T07:30:00"))]).toEqual([true, false]);
    expect([isOpen({ days: 1 }, at("11T04:29:59")), isOpen({ days: 1 }, at("11T04:30:00"))]).toEqual([true, false]);
  });

  it("had come for what was there only after that time", () => {
    const evening = wait({ before: "visit", by: { days: 1 }, at: "18:00" });
    const visit = new Date("2027-03-10T06:00:00.000Z");
    expect(hadCome(evening, visit, new Date("2027-03-09T12:29:59.999Z"), NONE)).toBe(false);
    expect(hadCome(evening, visit, new Date("2027-03-09T12:30:00.000Z"), NONE)).toBe(true);
  });

  it("is held against another of the same day by its time, and is for a wait in days alone", () => {
    const flowOf = (...waits: Wait["until"][]) =>
      FlowDefinition.parse({
        starts: [{ event: "visit_booked", often: "anew" }],
        only_for: [],
        leaves: [],
        falls: [],
        steps: [
          ...waits.map((until, index) => ({
            id: `w${String(index)}`,
            kind: "wait",
            until,
            next: index + 1 < waits.length ? `w${String(index + 1)}` : "end",
          })),
          { id: "end", kind: "end", outcome: "done" },
        ],
      });
    const [ten, six] = ["10:00", "18:00"].map((at) => ({ after: "visit", by: { days: 1 }, at }) as const);
    if (ten === undefined || six === undefined) throw new Error("two waits");
    expect(swappedWaits(flowOf(ten, six), NONE)).toEqual([]);
    expect(swappedWaits(flowOf(six, ten), NONE)).toEqual([{ step: "w0", before: "w1" }]);
    expect(problemsOf(flowOf(ten))).not.toContain("w0 has a time of day and waits no days");
    expect(problemsOf(flowOf({ ...ten, by: { hours: 3 } }))).toContain("w0 has a time of day and waits no days");
    expect(() => flowOf({ ...ten, at: "25:00" })).toThrow();
    // Outside 9 am to 9 pm it may not be published; one stored so is still a flow, and is held to those hours.
    const outside = (at: string) => publishProblems(flowOf({ ...ten, at }), {});
    expect(["09:00", "21:00"].flatMap(outside)).toEqual([]);
    const refused = ["w0 ends outside 09:00 to 21:00"];
    expect(["00:00", "08:59", "21:01"].map(outside)).toEqual([refused, refused, refused]);
    expect(problemsOf(flowOf({ ...ten, at: "23:00" }))).toEqual([]);
    expect(swappedWaits(flowOf({ ...ten, at: "23:00" }, { ...ten, at: "21:00" }), NONE)).toEqual([]);
  });

  it("is never run at night, whatever is stored", () => {
    const [night, late] = ["02:30", "23:00"].map((at) => wait({ after: "visit", by: { days: 1 }, at }));
    if (night === undefined || late === undefined) throw new Error("two waits");
    expect(cameAt(night, onTheNinth, NONE)).toEqual(new Date("2027-03-10T03:30:00.000Z"));
    expect(cameAt(late, onTheNinth, NONE)).toEqual(new Date("2027-03-10T15:30:00.000Z"));
    expect(cameAt(afterDays(1), onTheNinth, NONE)).toEqual(new Date("2027-03-09T18:30:00.000Z"));
    const moment = onTheNinth.toISOString();
    const hasCome = (now: string) => moment < (cameIfBefore(night, new Date(now), NONE) ?? "");
    expect([hasCome("2027-03-10T03:29:59.999Z"), hasCome("2027-03-10T03:30:00.000Z")]).toEqual([false, true]);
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
