import { describe, expect, it } from "vitest";

import type { Answers } from "../../../src/policy/calls.ts";
import { settle, type Place } from "../../../src/policy/flow-place.ts";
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

describe("a message two waits lead to", () => {
  const days = (id: string, by: number, next = "says") =>
    ({ id, kind: "wait", until: { after: "visit", by: { days: by } }, next }) as const;
  const TWO = FlowDefinition.parse({
    starts: [{ event: "demo_done", often: "once_a_subject" }],
    only_for: [],
    leaves: [],
    falls: [],
    steps: [
      { id: "own", kind: "branch", paths: [{ when: [{ fact: "own_patch" }], next: "long" }], otherwise: "short" },
      days("short", 2, "agreed"),
      { id: "agreed", kind: "branch", paths: [{ when: [{ not: AGREED }], next: "end" }], otherwise: "says" },
      days("long", 5),
      { id: "says", kind: "message", template: "t_v1", goes: "any_time", late: "same_day", next: "end" },
      { id: "end", kind: "end", outcome: "done" },
    ],
  });
  const openTo = (place: Place, day: number, facts: readonly FlowFact[]) => {
    const { step, open } = settle(
      { ...TWO, falls: [] },
      {
        ...{ event: "demo_done", moments: { visit: DEMO }, since: null, facts: new Set(facts), done: new Map() },
        ...{ waiting: new Set(), answers: new Map(), sentAt: () => null, gone: () => false },
      },
      place,
      { now: evening(day), valueOf: () => null },
    );
    return [step, open?.after ?? null];
  };

  it("goes on the day of the wait each came by", () => {
    expect(openTo(START, 2, [AGREED])).toEqual(["says", "short"]);
    expect(openTo(at("short"), 3, [AGREED])).toEqual([null, null]);
    expect(openTo(START, 2, [AGREED, "own_patch"])).toEqual(["long", null]);
    expect(openTo(at("long"), 5, [AGREED, "own_patch"])).toEqual(["says", "long"]);
  });

  it("asks no check again that may be of the other's way", () => {
    expect(openTo(at("says"), 5, ["own_patch"])).toEqual(["says", "long"]);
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
    readonly asides?: typeof LEAD.asides;
    readonly wroteAt?: Date;
    readonly enteredAt?: Date;
    readonly sentAt?: Date;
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
      asides,
      wroteAt,
      enteredAt = CAME,
      sentAt,
    } = then;
    const run: RunNow = {
      event: "number_left",
      moments: { trigger: CAME },
      since: null,
      facts: new Set(facts),
      done: new Map(Object.entries(done).map(([step, [result, when]]) => [step, { result, at: when }])),
      waiting: new Set(waiting),
      answers: new Map(answers === undefined ? [] : [["first", answers]]),
      sentAt: () => sentAt ?? null,
      gone: () => false,
      wroteAt: wroteAt ?? null,
      enteredAt,
    };
    const lead = { ...LEAD, steps, falls, asides };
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

  it("is made after a message whose own check asks whether it went, and by a check since asked again", () => {
    const steps = FlowDefinition.shape.steps.parse([
      {
        id: "ask",
        kind: "branch",
        paths: [{ when: [{ sent: ["told"], within: { days: 1 } }], next: "end" }],
        otherwise: "told",
      },
      says("told", "own"),
      { id: "own", kind: "branch", paths: [{ when: [{ fact: "own_patch" }], next: "end" }], otherwise: "ring" },
      calls("ring", "end", { if_none: "end" }),
      end("end"),
    ]);
    const told = { steps, done: { told: ["sent", CAME] }, sentAt: CAME, now: later(1) } as const;
    expect(stands(at("ring"), told)).toMatchObject({ step: "ring", open: ["ring", "ring"] });
    expect(stands(at("ring"), { ...told, facts: ["own_patch"] })).toMatchObject({ step: null, ended: "done" });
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

  describe("not made, as nobody said yes to the number", () => {
    const not = (...steps: string[]) =>
      Object.fromEntries(steps.map((step) => [step, ["not_called", later(60)] as const]));
    const day = { id: "day", kind: "wait", until: { after: { step: "first" }, by: { days: 1 } }, next: "asked" };
    const asked = {
      id: "asked",
      kind: "branch",
      paths: [{ when: [{ step: "first", result: "not_called" }], next: "write" }],
      otherwise: "tried",
    };
    const stepsOf = (...given: object[]) =>
      FlowDefinition.shape.steps.parse([calls("first", "day"), ...given, says("none", "end"), end("end")]);
    const CHECKED = stepsOf(day, asked, says("write", "tried"), says("tried", "end"));

    it("goes to a step with no check of the call before it, like anyone, and never by its way for no answer", () => {
      const then = { now: later(1600), done: not("first") };
      const goes = { open: ["tried", "day"], ended: null };
      const plain = stepsOf({ ...day, next: "tried" }, says("tried", "end"));
      const off = plain.map((step) => (step.id === "first" ? { ...step, off: true as const } : step));
      const ahead = stepsOf(
        { ...day, next: "tried" },
        says("tried", "asked"),
        { ...asked, otherwise: "end" },
        says("write", "end"),
      );
      for (const steps of [plain, off, ahead]) expect(stands(at("first"), { ...then, steps })).toMatchObject(goes);
      const patch = {
        ...asked,
        id: "patch",
        paths: [{ when: [{ fact: "own_patch" }], next: "tried" }],
        otherwise: "asked",
      };
      const oneWay = stepsOf({ ...day, next: "patch" }, patch, asked, says("write", "end"), says("tried", "end"));
      expect(stands(at("day"), { ...then, steps: oneWay, facts: ["own_patch"] })).toMatchObject(goes);
      expect(stands(at("day"), { ...then, steps: oneWay })).toMatchObject({ open: ["write", "day"], ended: null });
    });

    it("goes by a check's way that asks nothing of the call, though its other way does", () => {
      const patch = { ...asked, id: "patch", paths: [{ when: [{ fact: "own_patch" }], next: "asked" }] };
      const words = [says("write", "end"), says("tried", "end")];
      const off = { ...says("day", "from_it"), off: true };
      const fromIt = { ...day, id: "from_it", until: { after: { step: "day" }, by: { days: 1 } }, next: "patch" };
      const flows = [
        { steps: stepsOf({ ...day, next: "patch" }, patch, asked, ...words), by: "day" },
        { steps: stepsOf(off, fromIt, patch, asked, ...words), by: "from_it" },
      ];
      for (const { steps, by } of flows) {
        const then = { steps, now: later(3000), done: { ...not("first"), day: ["not_sent", later(61)] as const } };
        expect(stands(at(by), then)).toMatchObject({ open: ["tried", by], ended: null });
        expect(stands(at(by), { ...then, facts: ["own_patch"] })).toMatchObject({ open: ["write", by], ended: null });
      }
    });

    it("goes on past a wait to the check that asks it, and by that check's way from there", () => {
      expect(problemsOf(FlowDefinition.parse({ ...LEAD, falls: [], steps: CHECKED }))).toEqual([]);
      const steps = { steps: CHECKED, done: not("first") };
      expect(stands(at("first"), { ...steps, now: later(61) })).toMatchObject({ step: "day", ended: null });
      expect(stands(at("day"), { ...steps, now: later(1600) })).toMatchObject({ open: ["write", "day"] });
      const wrote = { ...steps, done: { ...not("first"), write: ["sent", later(1600)] as const } };
      expect(stands(at("write"), { ...wrote, now: later(1601) })).toMatchObject({ step: "tried", ended: null });
    });

    it("ends at a check of the call with no way for them, though the next has one", () => {
      const noAnswer = {
        ...asked,
        id: "rang",
        paths: [{ when: [{ step: "first", result: "no_answer" }], next: "tried" }],
      };
      const steps = stepsOf(
        { ...day, next: "rang" },
        { ...noAnswer, otherwise: "asked" },
        { ...asked, otherwise: "end" },
        says("write", "end"),
        says("tried", "end"),
      );
      const ends = { step: null, open: null, ended: "left" };
      expect(stands(at("day"), { steps, now: later(1600), done: not("first") })).toEqual(ends);
      expect(stands(at("first"), { now: later(61), done: not("first") })).toEqual(ends);
    });

    it("goes by a path of such a check that is theirs for another reason", () => {
      const own = { when: [{ step: "first", result: "no_answer" }, { fact: "own_patch" }], next: "write" };
      const steps = stepsOf({ ...asked, id: "day", paths: [own] }, says("write", "end"), says("tried", "end"));
      const place = { steps, now: later(61), done: not("first") };
      expect(stands(at("first"), { ...place, facts: ["own_patch"] })).toMatchObject({ step: "write", ended: null });
      expect(stands(at("first"), place)).toMatchObject({ step: null, ended: "left" });
    });

    describe("as a fall-off took them off the call before anybody rang", () => {
      const replied = (next: string) => [{ id: "reply", happens: "replied" as const, next }];
      const pause = { id: "pause", kind: "wait", until: { after: "trigger", by: { days: 2 } }, next: "tried" };
      const aside = stepsOf({ ...day, next: "tried" }, pause, says("tried", "end"));
      const now = later(3000);

      it("sends what both ways come to, and keeps them there until its hour", () => {
        const left = stands(at("first"), { steps: aside, falls: replied("pause"), wroteAt: later(1), now: later(2) });
        expect(left).toMatchObject({ step: "pause", ended: null });
        for (const place of ["pause", "tried"])
          expect(stands(at(place), { steps: aside, now, done: not("first") })).toMatchObject({
            open: ["tried", "pause"],
            ended: null,
          });
        const straight = { steps: aside, falls: replied("tried"), wroteAt: later(90), now: later(100) };
        expect(stands(at("day"), { ...straight, done: not("first") })).toMatchObject({ step: "tried", ended: null });
      });

      it("asks the checks after the call again while a message is held, as of anyone", () => {
        const heard = {
          id: "heard",
          kind: "branch",
          paths: [{ when: [{ step: "first", answer: "city", known: true }], next: "end" }],
          otherwise: "tried",
        };
        const steps = stepsOf({ ...day, next: "heard" }, heard, pause, says("tried", "end")).map((step) =>
          step.id === "first" ? { ...step, next: "heard" } : step,
        );
        const place = { steps, now, done: not("first") };
        expect(stands(at("tried"), place)).toEqual({ step: null, open: null, ended: "left" });
      });
    });

    it("has what they came by, once a way back brings them to the call", () => {
      const parked = { id: "parked", kind: "wait", until: { after: "trigger", by: { days: 30 } }, next: "end" };
      const right = { id: "right", happens: "demo_put_right", back: true } as const;
      const asides = [{ id: "lost", name: "Lost", next: "parked", falls: [right] }];
      const back = { asides, now: later(1600), done: not("first") };
      const place = at("parked", "first");
      const parkedToo = (given: typeof CHECKED) => ({ ...back, steps: [...given, ...stepsOf(parked).slice(1, 2)] });
      expect(stands(place, parkedToo(CHECKED))).toMatchObject({ open: ["write", "day"], ended: null });
      const unasked = stepsOf({ ...day, next: "tried" }, says("tried", "end"));
      expect(stands(place, parkedToo(unasked))).toMatchObject({ open: ["tried", "day"], ended: null });
    });

    it("asks the check that sent them to a message again while it is held, with no wait since the call", () => {
      const booked = { when: [{ fact: "fit_booked" }], next: "end" };
      const at_once = stepsOf(
        { ...asked, id: "day", paths: [booked, ...asked.paths] },
        says("write", "end"),
        says("tried", "end"),
      );
      const place = { steps: at_once, now: later(90), done: not("first") };
      expect(stands(at("write"), place)).toMatchObject({ open: ["write", "write"], ended: null });
      expect(stands(at("write"), { ...place, facts: ["fit_booked"] })).toMatchObject({ open: null, ended: "done" });
      const own = { ...asked, id: "own", paths: [{ when: [{ fact: "own_patch" }], next: "end" }], otherwise: "write" };
      const two = stepsOf(
        { ...asked, id: "day", paths: [{ ...asked.paths[0], next: "own" }] },
        own,
        says("write", "end"),
        says("tried", "end"),
      );
      expect(stands(at("write"), { ...place, steps: two })).toMatchObject({ open: ["write", "write"], ended: null });
      expect(stands(at("write"), { ...place, steps: two, facts: ["own_patch"] })).toMatchObject({ open: null });
    });

    it("ends at such a check whatever went before it", () => {
      const heard = {
        id: "heard",
        kind: "branch",
        paths: [{ when: [{ step: "first", result: "no_answer" }], next: "none" }],
        otherwise: "tried",
      };
      const pause = { id: "pause", kind: "wait", until: { after: "trigger", by: { days: 2 } }, next: "day" };
      const steps = stepsOf(says("day", "heard"), heard, pause, says("tried", "end"));
      const gone = { steps, now: later(3000), done: { ...not("first"), day: ["sent", later(2900)] as const } };
      for (const place of ["day", "heard"])
        expect(stands(at(place), gone)).toEqual({ step: null, open: null, ended: "left" });
      const waits = { ...pause, id: "wait", until: { after: "trigger", by: { days: 3 } }, next: "tried" };
      const slow = stepsOf(says("day", "heard"), { ...heard, otherwise: "wait" }, pause, waits, says("tried", "end"));
      expect(stands(at("day"), { ...gone, steps: slow })).toEqual({ step: null, open: null, ended: "left" });
    });

    it("waits at a check of the call until what it came to is known, for one a fall-off brings there", () => {
      const falls = [{ id: "reply", happens: "replied" as const, next: "asked" }];
      const steps = stepsOf({ ...day, next: "asked" }, asked, says("write", "end"), says("tried", "end"));
      const then = { steps, falls, wroteAt: later(1), now: later(2) };
      expect(stands(at("first"), { ...then, waiting: ["first"] })).toEqual({ step: "asked", open: null, ended: null });
      expect(stands(at("asked"), { ...then, done: not("first") })).toMatchObject({ step: "write", ended: null });
      const rung = { ...then, done: { first: ["no_answer", later(2)] as const } };
      expect(stands(at("asked"), rung)).toMatchObject({ step: "tried", ended: null });
    });

    it("changes nothing for one who was rung", () => {
      const rung = { steps: CHECKED, now: later(1600), done: { first: ["no_answer", later(60)] } } as const;
      expect(stands(at("day"), rung)).toMatchObject({ open: ["tried", "day"] });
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

    it("is left by words since they were in the flow where no message went, and not by those before", () => {
      const notSent = { ...went, falls, done: { hello: ["not_sent", CAME] }, enteredAt: later(1) } as const;
      expect(stands(at("hello"), { ...notSent, wroteAt: later(1) })).toMatchObject({ open: ["first", "at_once"] });
      expect(stands(at("hello"), { ...notSent, wroteAt: later(2) })).toMatchObject({ step: null, ended: "left" });
    });
  });

  it("goes at once where only a fall-off leads to it", () => {
    expect(stands(at("second"))).toMatchObject({ step: "second", open: ["second", "second"] });
  });
});
