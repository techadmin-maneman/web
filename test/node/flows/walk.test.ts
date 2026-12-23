// What of a flow is open for one run, as the facts and the settings stand: the walk's own rules on small flows, then
// each flow the migrations bring whose messages wait for a time, message by message.

import { describe, expect, it } from "vitest";
import { NOTHING_CAME, walk, type FlowFact, type RunNow, type Walkable } from "../../../src/policy/flow-walk.ts";
import type { ValueOf } from "../../../src/policy/flow-times.ts";
import { FlowDefinition } from "../../../src/policy/flows.ts";
import { databaseThrough } from "../database/migrations.ts";

/** An instant in India: a day of March 2027, and a time. */
const india = (day: number, time = "18:47"): Date =>
  new Date(`2027-03-${String(day).padStart(2, "0")}T${time}:00.000+05:30`);
const VISIT = india(3, "11:30");
const SENT = { result: "sent", at: india(5) };
const done = (...steps: string[]) => new Map(steps.map((step) => [step, SENT]));

const RUN: RunNow = {
  event: "fit_done",
  moments: { visit: VISIT },
  since: null,
  facts: new Set(),
  done: new Map(),
  waiting: new Set(),
  answers: new Map(),
  sentAt: () => null,
  gone: () => false,
};
const SETTINGS: Readonly<Record<string, number>> = {
  "check_in_days.first": 2,
  "check_in_days.second": 21,
  "credit_reminder_days.first": 30,
  "credit_reminder_days.last": 7,
  "booking_days.reminder_before_due": 7,
  "booking_days.at_risk_after_due": 7,
  own_patch_nudge_days: 4,
};
const valuesOf =
  (settings: Readonly<Record<string, number>>): ValueOf =>
  ({ setting, key }) =>
    settings[key === undefined ? setting : `${setting}.${key}`] ?? null;
const clock = (now: Date, settings = SETTINGS) => ({ now, valueOf: valuesOf(settings) });
const openIn = (flow: Walkable, now: Date, run: RunNow = RUN, settings = SETTINGS) =>
  walk(flow, run, clock(now, settings)).open.map(({ step }) => step.id);

const check = (id: string, days: number, next: string) => [
  { id: `wait_${id}`, kind: "wait", until: { after: "visit", by: { days } }, next: id },
  { id, kind: "message", template: "t_v1", goes: "from_reminder_hour", late: "same_day", next },
];
/** A message on each of two days, in the order given. */
const twoChecks = (first: number, second: number) =>
  FlowDefinition.parse({
    starts: [{ event: "fit_done", often: "once_a_subject" }],
    only_for: [],
    leaves: ["visit_cancelled"],
    steps: [
      ...check("one", first, "wait_two"),
      ...check("two", second, "end"),
      { id: "end", kind: "end", outcome: "done" },
    ],
  });

describe("a walk", () => {
  it("opens each message on its own day, and none the day after", () => {
    const flow = twoChecks(2, 7);
    expect([4, 5, 6, 10, 11].map((day) => openIn(flow, india(day)))).toEqual([[], ["one"], [], ["two"], []]);
  });

  it("opens both on their own days where the settings put the second first, or both on one", () => {
    expect([openIn(twoChecks(7, 2), india(5)), openIn(twoChecks(7, 2), india(10))]).toEqual([["two"], ["one"]]);
    expect(openIn(twoChecks(2, 2), india(5))).toEqual(["one", "two"]);
  });

  it("does a step once, and ends with its last message settled", () => {
    const one = { ...RUN, done: done("one") };
    expect(walk(twoChecks(2, 7), one, clock(india(5)))).toEqual({
      open: [],
      gone: [],
      standsAt: "wait_two",
      ended: null,
    });
    const both = { ...RUN, done: done("one", "two") };
    expect(walk(twoChecks(2, 7), both, clock(india(10)))).toEqual({
      open: [],
      gone: [],
      standsAt: null,
      ended: "done",
    });
  });

  it("tells of a message that went outside the run, and never opens it", () => {
    const asked: [string, Date][] = [];
    const run: RunNow = { ...RUN, gone: (step, came) => asked.push([step, came]) > 0 && step === "one" };
    expect(walk(twoChecks(2, 7), run, clock(india(5)))).toMatchObject({
      open: [],
      gone: ["one"],
      standsAt: "wait_two",
    });
    expect(asked).toEqual([
      ["one", india(5, "00:00")],
      ["two", india(10, "00:00")],
    ]);
  });

  it("is left for good once what it says ends it is true", () => {
    const run: RunNow = { ...RUN, facts: new Set<FlowFact>(["visit_cancelled"]) };
    expect(walk(twoChecks(2, 7), run, clock(india(5)))).toEqual({ open: [], gone: [], standsAt: null, ended: "left" });
  });

  it("passes a message switched off, and ends without it", () => {
    const flow = twoChecks(2, 7);
    const off = {
      ...flow,
      steps: flow.steps.map((step) => (step.id === "two" ? { ...step, off: true as const } : step)),
    };
    expect(openIn(off, india(10))).toEqual([]);
    expect(walk(off, { ...RUN, done: done("one") }, clock(india(10))).ended).toBe("done");
  });
});

describe("a step of a kind no release has, which waits for what comes of it", () => {
  const flow: Walkable = {
    leaves: [],
    steps: [
      { id: "wait", kind: "wait", until: { after: "visit", by: { hours: 3 } }, next: "ask" },
      { id: "ask", kind: "pigeon", longest: { hours: 2 }, if_none: "sorry", next: "which" },
      {
        id: "which",
        kind: "branch",
        paths: [{ when: [{ step: "ask", result: "yes" }], next: "thanks" }],
        otherwise: "end",
      },
      { id: "thanks", kind: "message", late: { hours: 1 }, next: "end" },
      { id: "sorry", kind: "message", late: "same_day", next: "later" },
      { id: "later", kind: "wait", until: { after: { step: "ask" }, by: { days: 2 } }, next: "again" },
      { id: "again", kind: "message", late: "same_day", next: "end" },
      { id: "end", kind: "end", outcome: "done" },
    ],
  };
  const answered = (result: string, at = india(3, "15:00")): RunNow => ({
    ...RUN,
    done: new Map([["ask", { result, at }]]),
  });

  it("is begun once its wait has come, and nothing after it is open until its result is in", () => {
    expect(openIn(flow, india(3, "14:00"))).toEqual([]);
    expect(openIn(flow, india(3, "14:31"))).toEqual(["ask"]);
    const begun: RunNow = { ...RUN, waiting: new Set(["ask"]) };
    expect(walk(flow, begun, clock(india(9)))).toEqual({ open: [], gone: [], standsAt: "wait", ended: null });
  });

  it("lets what follows go from when it answered, and only as late as that says", () => {
    expect(walk(flow, answered("yes"), clock(india(3, "15:01"))).open).toMatchObject([
      { step: { id: "thanks" }, after: "ask" },
    ]);
    expect(openIn(flow, india(3, "16:01"), answered("yes"))).toEqual([]);
    expect(walk(flow, answered("no"), clock(india(3, "15:01")))).toMatchObject({ open: [], ended: "done" });
  });

  it("goes on by its other way where nothing came, and counts later waits from it", () => {
    expect(openIn(flow, india(3, "15:01"), answered(NOTHING_CAME))).toEqual(["sorry"]);
    expect(openIn(flow, india(5), answered(NOTHING_CAME))).toEqual(["again"]);
  });

  it("is judged from what started the run where no wait comes before it", () => {
    const first: Walkable = { leaves: [], steps: flow.steps.slice(1) };
    expect(openIn(first, india(3, "11:31"), { ...RUN, moments: { trigger: VISIT } })).toEqual(["ask"]);
    expect(openIn(first, india(3, "11:31"))).toEqual([]);
  });
});

const db = databaseThrough();
/** A flow as its row has it. */
function seeded(id: string): FlowDefinition {
  const row = db.prepare("SELECT definition FROM flow_versions WHERE flow_id = ? AND version = 1").get(id);
  return FlowDefinition.parse(JSON.parse(String(row?.definition)));
}
const facing = (event: RunNow["event"], moments: RunNow["moments"], ...facts: FlowFact[]): RunNow => ({
  ...RUN,
  event,
  moments,
  facts: new Set(facts),
});

describe("the visit day's flow", () => {
  const day = seeded("day");
  const visit = facing("visit_booked", { visit: VISIT }, "demo");
  const since = (at: Date) => ({ ...visit, since: at });

  it("reminds on the day before alone, with the text the visit calls for", () => {
    expect([1, 2, 3].map((each) => openIn(day, india(each), facing("visit_booked", { visit: VISIT })))).toEqual([
      [],
      ["reminder"],
      [],
    ]);
    expect(openIn(day, india(2), facing("visit_booked", { visit: VISIT }, "questions_left"))).toEqual([
      "reminder_questions",
    ]);
    const own = facing("visit_moved", { visit: VISIT }, "questions_left", "own_patch_service");
    expect(openIn(day, india(2), own)).toEqual(["own_patch_reminder"]);
  });

  it("holds the reminder on a day one went, whichever text it had, and not the day after", () => {
    const reminded = (at: Date): RunNow => ({
      ...visit,
      sentAt: (step) => (step === "reminder_questions" ? at : null),
    });
    expect(openIn(day, india(2), reminded(india(2, "18:01")))).toEqual([]);
    expect(openIn(day, india(2), reminded(india(1, "18:01")))).toEqual(["reminder"]);
  });

  it("reminds of a demo from two hours before it until it begins, and of no other visit", () => {
    const booked = since(india(1));
    const times = ["09:29", "09:30", "11:29", "11:30"].map((time) => openIn(day, india(3, time), booked));
    expect(times).toEqual([[], ["soon"], ["soon"], []]);
    expect(openIn(day, india(3, "10:00"), { ...booked, facts: new Set() })).toEqual([]);
  });

  it("does not remind of a demo booked within those two hours, and does of one booked as they begin", () => {
    expect(openIn(day, india(3, "10:00"), since(india(3, "09:31")))).toEqual([]);
    expect(openIn(day, india(3, "10:00"), since(india(3, "09:30")))).toEqual(["soon"]);
  });

  it("holds the second reminder of a demo for four hours", () => {
    const told = (at: string): RunNow => ({
      ...since(india(1)),
      sentAt: (step) => (step === "soon" ? india(3, at) : null),
    });
    expect(openIn(day, india(3, "10:00"), told("06:00"))).toEqual([]);
    expect(openIn(day, india(3, "10:00"), told("05:59"))).toEqual(["soon"]);
  });

  it("is left once the visit is cancelled", () => {
    expect(walk(day, facing("visit_booked", { visit: VISIT }, "visit_cancelled"), clock(india(2))).ended).toBe("left");
  });
});

describe("what follows a visit", () => {
  const after = facing("demo_done", { visit: VISIT });

  it("writes after a demo a few hours on for two days, then on day 2 and day 7, whatever they agreed to", () => {
    const flow = seeded("after");
    expect(openIn(flow, india(3, "14:30"), after)).toEqual([]);
    expect(openIn(flow, india(3, "14:31"), after)).toEqual(["follow_up"]);
    expect(openIn(flow, india(5, "11:30"), after)).toEqual(["follow_up", "nudge"]);
    expect(openIn(flow, india(5, "11:31"), after)).toEqual(["nudge"]);
    expect([6, 9, 10, 11].map((day) => openIn(flow, india(day), after))).toEqual([[], [], ["last_nudge"], []]);
  });

  it("holds each message after a demo by its own facts", () => {
    const flow = seeded("after");
    const on = (...facts: FlowFact[]) =>
      openIn(flow, india(5, "11:00"), facing("demo_done", { visit: VISIT }, ...facts));
    expect(on("demo_lost")).toEqual([]);
    // A fit booked since and called off: nothing about the recommendation, and the nudge goes.
    expect(on("fit_was_booked")).toEqual(["nudge"]);
    expect(on("fit_was_booked", "fit_booked")).toEqual([]);
    expect([on("on_order"), on("own_patch_welcomed")]).toEqual([["follow_up"], ["follow_up"]]);
  });

  it("writes after a fit its guide, both check-ins, and the review once a client", () => {
    const fit = seeded("fit");
    expect([3, 5, 10, 24, 25].map((day) => openIn(fit, india(day), RUN))).toEqual([
      ["aftercare"],
      ["first_check_in"],
      ["review"],
      ["second_check_in"],
      [],
    ]);
    for (const fact of ["replacement", "review_asked"] as const) {
      expect(openIn(fit, india(10), facing("fit_done", { visit: VISIT }, fact))).toEqual([]);
    }
  });

  it.each([
    [10, 21],
    [2, 5],
    [2, 7],
  ])("keeps the check-ins to days %i and %i, either side of the review", (first, second) => {
    const settings = { ...SETTINGS, "check_in_days.first": first, "check_in_days.second": second };
    const on = (days: number) => openIn(seeded("fit"), india(3 + days), RUN, settings);
    expect(on(first)).toContain("first_check_in");
    expect(on(second)).toContain("second_check_in");
    expect(on(7)).toContain("review");
  });

  it("invites a friend a few hours after a service", () => {
    const run = facing("service_done", { visit: VISIT });
    expect(openIn(seeded("service"), india(3), run)).toEqual(["invite"]);
    expect(openIn(seeded("service"), india(5, "11:31"), run)).toEqual([]);
  });
});

describe("the flow of their own hair patch", () => {
  const own = seeded("own");
  const welcomed = (result: string, ...facts: FlowFact[]): RunNow => ({
    ...facing("own_patch_marked", {}, ...facts),
    done: new Map([["welcome", { result, at: india(1, "09:00") }]]),
  });
  const nudged = (run: RunNow, now: Date) => walk(own, run, clock(now), "welcome");

  it("nudges on its day after the welcome went, asking for real what they agreed to", () => {
    const run = welcomed("sent", "own_patch", "agreed_to_launches");
    expect([4, 5, 6].map((day) => nudged(run, india(day)).open.map(({ step }) => step.id))).toEqual([
      [],
      ["nudge"],
      [],
    ]);
    expect(nudged(welcomed("sent", "own_patch"), india(5)).open).toEqual([]);
    expect(nudged(welcomed("sent", "agreed_to_launches"), india(5)).open).toEqual([]);
  });

  it("does not ask again what came before the welcome", () => {
    const booked = welcomed("sent", "own_patch", "agreed_to_launches", "own_service_booked_or_done");
    expect(nudged(booked, india(5)).open).toMatchObject([{ step: { id: "nudge" } }]);
  });

  it("sends nothing and stays open where the welcome did not go, or is not known to have gone", () => {
    expect(nudged(welcomed("not_sent", "own_patch", "agreed_to_launches"), india(5))).toMatchObject({
      open: [],
      ended: null,
    });
    const queued = facing("own_patch_marked", {}, "own_patch", "agreed_to_launches");
    expect(nudged(queued, india(5))).toEqual({ open: [], gone: [], standsAt: "few_days", ended: null });
  });

  it("sends the care guide after our first service of it", () => {
    expect(openIn(own, india(3), facing("own_patch_service_done", { visit: VISIT }))).toEqual(["care"]);
  });
});

describe("the next service's flow", () => {
  const next = seeded("next");
  const due = (...facts: FlowFact[]) => facing("service_due", { service_due: india(15, "00:00") }, ...facts);

  it("reminds once, from its days before the due day until they are at risk", () => {
    const days = [7, 8, 15, 21, 22].map((day) => openIn(next, india(day), due()));
    expect(days).toEqual([[], ["due_reminder"], ["due_reminder"], ["due_reminder"], []]);
    expect(openIn(next, india(16), due("service_overdue"))).toEqual(["overdue_reminder"]);
    expect(openIn(next, india(15), due("booked_since"))).toEqual([]);
  });

  it("ends only once its last wait has come, by whether anything is booked then", () => {
    const ended = (day: number, ...facts: FlowFact[]) =>
      walk(next, { ...due(...facts), done: done("due_reminder") }, clock(india(day))).ended;
    expect([ended(15), ended(22), ended(22, "booked_since")]).toEqual([null, "care_task", "done"]);
  });
});

describe("the flow of credits running out", () => {
  const credits = seeded("credits");
  const END = india(31, "23:59");
  const ending = (given: Date, sentAt?: Date): RunNow => ({
    ...facing("credits_ending", { credits_end: END }),
    since: given,
    gone: (_, came) => sentAt !== undefined && sentAt >= came,
  });
  const FEBRUARY = new Date("2027-02-01T06:30:00.000Z");
  const settings = { ...SETTINGS, "credit_reminder_days.first": 20 };
  const on = (day: number, run: RunNow) => openIn(credits, india(day), run, settings);

  it("reminds from the first day until the last, then from the last until they end", () => {
    const days = [10, 11, 23, 24, 31].map((day) => on(day, ending(FEBRUARY)));
    expect(days).toEqual([[], ["first"], ["first"], ["last"], ["last"]]);
    expect(openIn(credits, new Date(END), ending(FEBRUARY), settings)).toEqual([]);
  });

  it("counts a reminder that went on a step's day or since as that step's", () => {
    expect(on(12, ending(FEBRUARY, india(11)))).toEqual([]);
    expect(on(24, ending(FEBRUARY, india(23)))).toEqual(["last"]);
    expect(walk(credits, ending(FEBRUARY, india(24)), clock(india(24), settings))).toMatchObject({
      gone: ["first", "last"],
      ended: "done",
    });
  });

  it("passes a reminder whose day had come as the visits were given", () => {
    expect([on(12, ending(india(11, "09:00"))), on(24, ending(india(11, "09:00")))]).toEqual([[], ["last"]]);
    expect(on(25, ending(india(24, "09:00")))).toEqual([]);
  });

  it("holds both once none of the visits is left, and lets them go once one is given back", () => {
    const used: RunNow = { ...ending(FEBRUARY), facts: new Set<FlowFact>(["credits_used"]) };
    expect([on(24, used), on(24, ending(FEBRUARY))]).toEqual([[], ["last"]]);
  });
});
