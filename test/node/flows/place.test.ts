import { describe, expect, it } from "vitest";

import type { Answers } from "../../../src/policy/calls.ts";
import { momentsAhead, settle, type Place } from "../../../src/policy/flow-place.ts";
import { NOTHING_CAME, type FlowFact, type RunNow } from "../../../src/policy/flow-walk.ts";
import { FlowDefinition, problemsOf } from "../../../src/policy/flows.ts";
import { databaseThrough } from "../database/migrations.ts";

/** A demo at 11 am in India on 3 March; the days after it are counted from there. */
const DEMO = new Date("2026-03-03T05:30:00.000Z");
const evening = (days: number) => new Date(Date.UTC(2026, 2, 3 + days, 12, 45));

const row = databaseThrough()
  .prepare("SELECT definition FROM flow_versions WHERE flow_id = 'after' AND version = 2")
  .get();
const AFTER = FlowDefinition.parse(JSON.parse(String(row?.definition)));
const flow = { ...AFTER, falls: AFTER.falls ?? [] };

const START: Place = { step: null, left: null };
const at = (step: string, left: string | null = null): Place => ({ step, left });
function look(place: Place, now: Date, facts: readonly FlowFact[] = ["agreed_to_launches"], done: string[] = []) {
  const run: RunNow = {
    event: "demo_done",
    moments: { visit: DEMO },
    since: null,
    facts: new Set(facts),
    done: new Map(done.map((step) => [step, { result: "sent", at: now }])),
    waiting: new Set(),
    answers: new Map(),
    sentAt: () => null,
    gone: () => false,
  };
  const { step, left, open, ended } = settle(flow, run, place, { now, valueOf: () => null });
  return { step, left, open: open?.step.id ?? null, ended };
}
const AGREED = "agreed_to_launches";

describe("a run at a place", () => {
  it("is a version that can be walked", () => {
    expect(problemsOf(AFTER)).toEqual([]);
  });

  it("waits, then stands at its message, and goes on once that has gone", () => {
    expect(look(START, evening(1), [AGREED, "fit_was_booked"])).toEqual({
      step: "two_days",
      left: null,
      open: null,
      ended: null,
    });
    expect(look(at("two_days"), evening(2))).toMatchObject({ step: "nudge", open: "nudge" });
    expect(look(at("nudge"), evening(2), [AGREED], ["nudge"])).toMatchObject({ step: "week", open: null });
  });

  it("books, then cancels the same evening: on the booked path, back at the check, and nudged once", () => {
    const booked = look(at("nudge"), evening(2), [AGREED, "fit_booked"]);
    expect(booked).toMatchObject({ step: "week_booked", open: null });
    expect(look(at("week_booked"), evening(2))).toMatchObject({ step: "nudge", open: "nudge" });
    expect(look(at("week_booked"), evening(2), [AGREED], ["nudge"])).toMatchObject({ step: "week", open: null });
  });

  it("asks the check afresh, so one who now wears their own patch is not nudged", () => {
    expect(look(at("week_booked"), evening(2), [AGREED, "own_patch"])).toMatchObject({ step: "week_own", open: null });
  });

  it("asks the check again for one who waits at its message, though no fall-off says so", () => {
    expect(look(at("nudge"), evening(2), [])).toMatchObject({ step: "week_none", open: null });
    expect(look(at("nudge"), evening(2))).toMatchObject({ step: "nudge", open: "nudge" });
  });

  it("does nothing for a change told twice, late, or that no longer stands", () => {
    const facts = [AGREED, "fit_booked"] as const;
    expect(look(at("week_booked"), evening(2), facts)).toMatchObject({ step: "week_booked", open: null });
    expect(look(at("two_days"), evening(1), facts)).toMatchObject({ step: "two_days", open: null });
  });

  it("passes a message whose day is over, and the waits that have come", () => {
    expect(look(at("week_booked"), evening(4))).toMatchObject({ step: "week", open: null });
    expect(look(START, evening(7))).toMatchObject({ step: "last_nudge", open: "last_nudge" });
  });

  it("nudges one who agrees the same evening, and waits for one who has not", () => {
    expect(look(at("two_days"), evening(2), [])).toMatchObject({ step: "week_none", open: null });
    expect(look(at("week_none"), evening(2))).toMatchObject({ step: "nudge", open: "nudge" });
  });

  it("waits on Lost from any step, and goes back where they were once put right, the check asked again", () => {
    expect(look(at("nudge"), evening(2), [AGREED, "demo_lost"])).toMatchObject({ step: "lost_wait", left: "nudge" });
    expect(look(at("lost_wait", "nudge"), evening(2))).toEqual({
      step: "nudge",
      left: null,
      open: "nudge",
      ended: null,
    });
    const bookedMeanwhile = look(at("lost_wait", "nudge"), evening(2), [AGREED, "fit_booked"]);
    expect(bookedMeanwhile).toMatchObject({ step: "week_booked", open: null });
    expect(look(at("lost_wait", "two_days"), evening(1))).toMatchObject({ step: "two_days", left: null });
  });

  it("keeps the step left when told of the loss again, and ends once the last message's day is over", () => {
    const lost = [AGREED, "demo_lost"] as const;
    expect(look(at("lost_wait", "nudge"), evening(3), lost)).toMatchObject({ step: "lost_wait", left: "nudge" });
    expect(look(at("lost_wait", "nudge"), evening(8), lost)).toMatchObject({ step: null, ended: "done" });
  });
});

describe("a call at a place", () => {
  const end = (id: string) => ({ id, kind: "end", outcome: "done" });
  const says = (id: string, next: string, late: string | object = "any") => ({
    id,
    kind: "message",
    template: "t_v1",
    goes: "any_time",
    late,
    next,
  });
  const calls = (id: string, next: string, more: object = {}) => ({
    id,
    kind: "call",
    script: { en: "Hello", hi: "" },
    asks: [{ key: "city", name: "Their city", type: "one_of", options: ["Pune", "Agra"] }],
    tries: 2,
    hours_apart: 1,
    hours: { from: 10, to: 19 },
    longest: { days: 1 },
    if_none: "none",
    next,
    ...more,
  });
  const LEAD = FlowDefinition.parse({
    starts: [{ event: "number_left", often: "once_a_person" }],
    only_for: [],
    leaves: [],
    falls: [{ id: "lost", happens: "demo_lost", next: "end" }],
    steps: [
      { id: "own", kind: "branch", paths: [{ when: [{ fact: "own_patch" }], next: "end" }], otherwise: "first" },
      calls("first", "spoke"),
      {
        id: "spoke",
        kind: "branch",
        paths: [
          { when: [{ step: "first", answer: "city", is: "Pune" }], next: "pune" },
          { when: [{ step: "first", answer: "city", known: true }], next: "elsewhere" },
        ],
        otherwise: "second",
      },
      says("pune", "end", { hours: 1 }),
      says("elsewhere", "end"),
      calls("second", "after"),
      says("after", "end", { hours: 1 }),
      says("none", "end"),
      end("end"),
    ],
  });
  const CAME = new Date("2026-03-03T06:00:00.000Z");
  const later = (minutes: number) => new Date(CAME.getTime() + minutes * 60_000);
  interface Then {
    readonly now?: Date;
    readonly facts?: readonly FlowFact[];
    readonly done?: Readonly<Record<string, readonly [string, Date]>>;
    readonly waiting?: readonly string[];
    readonly answers?: Answers;
    readonly steps?: typeof LEAD.steps;
    readonly falls?: typeof LEAD.falls;
    readonly wroteAt?: Date;
  }
  function stands(place: Place, then: Then = {}) {
    const {
      now = CAME,
      facts = [],
      done = {},
      waiting = [],
      answers,
      steps = LEAD.steps,
      falls = LEAD.falls ?? [],
      wroteAt,
    } = then;
    const run: RunNow = {
      event: "number_left",
      moments: { trigger: CAME },
      since: null,
      facts: new Set(facts),
      done: new Map(Object.entries(done).map(([step, [result, when]]) => [step, { result, at: when }])),
      waiting: new Set(waiting),
      answers: new Map(answers === undefined ? [] : [["first", answers]]),
      sentAt: () => null,
      gone: () => false,
      wroteAt: wroteAt ?? null,
    };
    const lead = { ...LEAD, steps, falls };
    const { step, open, ended } = settle(lead, run, place, { now, valueOf: () => null });
    return { step, open: open === null ? null : [open.step.id, open.after], ended };
  }
  const SPOKE = { first: ["done", CAME] } as const;

  it("goes at once with no wait before it, and is waited for once begun", () => {
    expect(problemsOf(LEAD)).toEqual([]);
    expect(stands(START)).toEqual({ step: "first", open: ["first", "first"], ended: null });
    expect(stands(at("first"), { waiting: ["first"], now: later(600) })).toMatchObject({ step: "first", open: null });
  });

  it("asks the check before it again while it has not begun, and is left by a fall-off", () => {
    expect(stands(at("first"), { facts: ["own_patch"] })).toMatchObject({ step: null, ended: "done" });
    const lost = stands(at("first"), { facts: ["demo_lost"], waiting: ["first"] });
    expect(lost).toMatchObject({ step: null, ended: "left" });
  });

  it("goes on by what was found out, and by the way for the rest where it was not", () => {
    const heard = (answers?: Answers) => stands(at("first"), { done: SPOKE, answers });
    expect(heard({ city: "Pune" })).toMatchObject({ step: "pune", open: ["pune", "pune"] });
    expect(heard({ city: "Agra" })).toMatchObject({ step: "elsewhere" });
    expect(heard({})).toMatchObject({ step: "second", open: ["second", "second"] });
    expect(heard()).toMatchObject({ step: "second" });
  });

  it("asks what was found out again for one who stood at a message, and judges its lateness from the result", () => {
    const stood = (now: Date, city = "Pune") => stands(at("pune"), { now, done: SPOKE, answers: { city } });
    expect(stood(later(59))).toMatchObject({ step: "pune" });
    expect(stood(later(61))).toMatchObject({ step: null, ended: "done" });
    expect(stood(later(59), "Agra")).toMatchObject({ step: "elsewhere" });
  });

  it("judges what follows two calls by the later one", () => {
    const both = { ...SPOKE, second: ["done", later(300)] } as const;
    expect(stands(at("second"), { now: later(310), done: both })).toMatchObject({
      step: "after",
      open: ["after", "after"],
    });
    expect(stands(at("after"), { now: later(361), done: both })).toMatchObject({ step: null, ended: "done" });
  });

  it("goes by its other way where nothing came in its longest", () => {
    const none = { first: [NOTHING_CAME, later(1440)] } as const;
    expect(stands(at("first"), { now: later(1441), done: none })).toMatchObject({
      step: "none",
      open: ["none", "none"],
    });
  });

  it("is passed by where it is off", () => {
    const steps = LEAD.steps.map((step) => (step.id === "first" ? { ...step, off: true as const } : step));
    expect(stands(START, { steps })).toMatchObject({ step: "none", open: ["none", "none"] });
  });

  describe("after a message", () => {
    const { steps } = FlowDefinition.parse({
      ...LEAD,
      steps: [
        { id: "at_once", kind: "wait", until: { after: "trigger", by: { minutes: 0 } }, next: "hello" },
        says("hello", "answered"),
        {
          id: "answered",
          kind: "branch",
          paths: [{ when: [{ step: "hello", result: "replied" }], next: "end" }],
          otherwise: "first",
        },
        calls("first", "end"),
        says("none", "end"),
        end("end"),
      ],
    });
    const falls = [{ id: "reply", happens: "replied" as const, next: "end" }];
    const went = { done: { hello: ["sent", CAME] }, steps } as const;

    it("is not made to one who replied, and is to one who wrote before it or never", () => {
      expect(stands(at("hello"), { ...went, wroteAt: later(1) })).toMatchObject({ step: null, ended: "done" });
      for (const wroteAt of [undefined, later(-1), CAME])
        expect(stands(at("hello"), { ...went, wroteAt })).toMatchObject({ open: ["first", "at_once"] });
    });

    it("is left by a reply while it waits to be placed, and not by words from before the message", () => {
      const waits = { ...went, falls, waiting: ["first"] };
      expect(stands(at("first"), { ...waits, wroteAt: later(1) })).toMatchObject({ step: null, ended: "left" });
      expect(stands(at("first"), { ...waits, wroteAt: later(-1) })).toMatchObject({ step: "first", ended: null });
    });

    it("takes no reply to a message that did not go", () => {
      const notSent = { ...went, falls, done: { hello: ["not_sent", CAME] }, wroteAt: later(1) } as const;
      expect(stands(at("hello"), notSent)).toMatchObject({ open: ["first", "at_once"] });
    });
  });

  it("goes at once where only a fall-off leads to it", () => {
    expect(stands(at("second"))).toMatchObject({ step: "second", open: ["second", "second"] });
  });
});

describe("the moment a step comes ahead of", () => {
  const wait = (id: string, until: object, next: string) => ({ id, kind: "wait", until, next });
  const message = (id: string, next: string) => ({
    ...{ id, kind: "message", template: "visit_reminder_v1", goes: "any_time", late: "any" },
    next,
  });
  const { steps } = FlowDefinition.parse({
    ...{ starts: [{ event: "visit_booked", often: "every_time" }], only_for: [], leaves: [], falls: [] },
    steps: [
      wait("evening_before", { before: "visit", by: { days: 1 } }, "first"),
      message("first", "an_hour_on"),
      wait("an_hour_on", { after: { step: "first" }, by: { hours: 1 } }, "second"),
      message("second", "two_hours_before"),
      wait("two_hours_before", { before: "visit", by: { hours: 2 } }, "soon"),
      message("soon", "day_after"),
      wait("day_after", { after: "visit", by: { days: 1 } }, "since"),
      message("since", "end"),
      { id: "end", kind: "end", outcome: "done" },
    ],
  });

  it.each([
    ["first", ["visit"]],
    ["second", ["visit"]],
    ["soon", []],
    ["since", []],
  ])("is read for %s from the waits in days that lead to it", (step, moments) => {
    expect(momentsAhead({ steps, falls: [] }, step)).toEqual(moments);
  });
});

describe("what a version with fall-offs may hold", () => {
  const problems = (change: object) => problemsOf(FlowDefinition.parse({ ...AFTER, ...change }));

  it("refuses one that leads nowhere, is there twice, or goes back from no path", () => {
    expect(problems({ falls: [{ id: "lost", happens: "demo_lost", next: "gone" }] })).toContain(
      "the fall-off lost leads nowhere",
    );
    expect(problems({ falls: [...flow.falls, ...flow.falls] })).toContain("two fall-offs have one ID");
    expect(problems({ falls: [{ id: "lost", happens: "demo_lost", back: true }] })).toContain(
      "lost goes back, from no path",
    );
  });

  it("refuses what no path shows, and fall-offs in a version that holds no place", () => {
    expect(problems({ leaves: ["demo_lost"] })).toContain("it holds a place, and leaves by a fact and no fall-off");
    const steps = AFTER.steps.map((step) =>
      step.id === "nudge" ? { ...step, unless: [{ fact: "demo_lost" }] } : step,
    );
    expect(problems({ steps })).toContain("nudge is held back by a condition no path shows");
    expect(problems({ falls: undefined })).toContain("it has fall-offs, and does not say it holds a place");
  });
});
