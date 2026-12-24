// Whether a message set to go at once is kept for the day's hours (src/policy/flow-night.ts), where the engine's own
// test (test/worker/flows/made-at-night.test.ts) does not reach: each result, and each day of the visit.

import { expect, it } from "vitest";
import { CALL_RESULTS } from "../../../src/policy/calls.ts";
import { isKeptForDay } from "../../../src/policy/flow-night.ts";
import { NOTHING_CAME, type RunNow, type Settled, type Walkable } from "../../../src/policy/flow-walk.ts";
import { FlowDefinition, type FlowStep } from "../../../src/policy/flows.ts";
import { databaseThrough } from "../database/migrations.ts";

const on = (day: number, time: string) => new Date(`2026-09-${String(day)}T${time}:00+05:30`);
const SAY = {
  id: "say",
  kind: "message",
  template: "visit_reminder_v1",
  goes: "any_time",
  late: "any",
  next: "end",
} as const;
const END = { id: "end", kind: "end", outcome: "done" } as const;
const RING: FlowStep = {
  ...{ id: "ring", kind: "call", script: { en: "", hi: "" }, asks: [], tries: 1, hours_apart: 2 },
  ...{ hours: { from: 9, to: 21 }, longest: { hours: 4 }, if_none: "say", next: "say" },
};

interface Given {
  readonly now?: Date;
  readonly visit?: Date | null;
  readonly steps?: readonly FlowStep[];
}
/** Whether it is kept where the call before it came to this: at a minute past 11 pm on the 21st, unless given another time. */
function isKept(
  settled: Partial<Settled>,
  { now = on(21, "23:01"), visit = null, steps = [RING, SAY, END] }: Given = {},
): boolean {
  const flow: Walkable = { leaves: [], steps };
  const run: RunNow = {
    event: "visit_booked",
    moments: { trigger: on(21, "12:00"), ...(visit === null ? {} : { visit }) },
    since: on(21, "12:00"),
    facts: new Set(),
    done: new Map([["ring", { result: "failed", at: on(21, "23:00"), ...settled }]]),
    waiting: new Set(),
    answers: new Map(),
    sentAt: () => null,
    gone: () => false,
  };
  return isKeptForDay(flow, SAY, run, { now, valueOf: () => null });
}

it("keeps one after a call that rang nobody alone, whatever a call may come to", () => {
  const kept = [...CALL_RESULTS, NOTHING_CAME].filter((result) => isKept({ result }));
  expect(kept.toSorted()).toEqual(["failed", NOTHING_CAME].toSorted());
});

it("keeps one after no answer where the call's time ran out, not where it rang", () => {
  expect([isKept({ result: "no_answer", ranOut: true }), isKept({ result: "no_answer", ranOut: false })]).toEqual([
    true,
    false,
  ]);
});

it("keeps it from 9 pm to 9 am alone", () => {
  const times = [on(21, "20:59"), on(21, "21:00"), on(21, "21:01"), on(22, "00:00"), on(22, "08:59"), on(22, "09:00")];
  expect(times.map((now) => isKept({}, { now }))).toEqual([false, false, true, true, true, false]);
});

it("never keeps it into the day of the visit, before midnight or after it", () => {
  const visits = [on(22, "09:00"), on(22, "17:00"), on(23, "09:00")];
  expect(visits.map((visit) => isKept({}, { visit }))).toEqual([false, false, true]);
  expect(visits.map((visit) => isKept({}, { visit, now: on(22, "04:00") }))).toEqual([false, false, true]);
});

it("keeps one about a visit that is over", () => {
  expect(isKept({}, { visit: on(21, "17:00") })).toBe(true);
  expect(isKept({}, { visit: on(20, "17:00"), now: on(22, "04:00") })).toBe(true);
});

it("goes by the wait where one stands between the call and it", () => {
  const hour = { id: "hour", kind: "wait", until: { after: { step: "ring" }, by: { hours: 1 } }, next: "say" } as const;
  expect(
    isKept({}, { now: on(21, "23:59"), steps: [{ ...RING, next: "hour", if_none: "hour" }, hour, SAY, END] }),
  ).toBe(false);
});

it("touches no flow a release brought, as none has a call", () => {
  const versions = databaseThrough()
    .prepare("SELECT definition FROM flow_versions")
    .all()
    .map((row) => FlowDefinition.parse(JSON.parse(String(row.definition))));
  expect(versions.length).toBeGreaterThan(10);
  // Any step that may be let go with nothing come of it, as the engine tells a call.
  expect(versions.flatMap(({ steps }) => steps.filter((step) => step.kind === "call" || "longest" in step))).toEqual(
    [],
  );
});
