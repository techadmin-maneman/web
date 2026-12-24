// Whether a message set to go at once is kept for the day's hours (src/policy/flow-night.ts), where the engine's own
// test (test/worker/flows/made-at-night.test.ts) does not reach: what was done before the wait, and several waits.

import { expect, it } from "vitest";
import { isKeptForDay } from "../../../src/policy/flow-night.ts";
import type { RunNow, Walkable } from "../../../src/policy/flow-walk.ts";
import { FlowDefinition, type FlowStep } from "../../../src/policy/flows.ts";
import { databaseThrough } from "../database/migrations.ts";

const at = (time: string) => new Date(`2026-09-21T${time}:00+05:30`);
const message = (id: string, next: string) =>
  ({ id, kind: "message", template: "visit_reminder_v1", goes: "any_time", late: "any", next }) as const;
const wait = (id: string, until: Extract<FlowStep, { kind: "wait" }>["until"], next = "say") =>
  ({ id, kind: "wait", until, next }) as const;
const EVE = { before: "visit", by: { days: 1 }, at: "21:00" } as const;
const END = { id: "end", kind: "end", outcome: "done" } as const;

const run = (done: Readonly<Record<string, string>> = {}): RunNow => ({
  event: "visit_booked",
  moments: { trigger: at("12:00"), visit: new Date("2026-09-22T17:00:00+05:30") },
  since: at("12:00"),
  facts: new Set(),
  done: new Map(Object.entries(done).map(([step, time]) => [step, { result: "sent", at: at(time) }])),
  waiting: new Set(),
  answers: new Map(),
  sentAt: () => null,
  gone: () => false,
});
const isKept = (steps: readonly FlowStep[], now: string, given = run(), after = "eve") => {
  const flow: Walkable = { leaves: [], steps };
  return isKeptForDay(flow, { step: message("say", "then"), after }, given, { now: at(now), valueOf: () => null });
};
const STEPS = [message("first", "eve"), wait("eve", EVE), message("say", "then"), message("then", "end"), END];

it("keeps one whose wait was reached after its time, by when the step before it was done", () => {
  expect([isKept(STEPS, "21:06", run({ first: "21:05" })), isKept(STEPS, "21:06", run({ first: "20:00" }))]).toEqual([
    true,
    false,
  ]);
});

it("does not take a step after the wait for one before it", () => {
  expect(isKept(STEPS, "21:06", run({ first: "20:00", then: "21:05" }))).toBe(false);
});

it("keeps one that several waits lead to, though a wait in hours came last", () => {
  const steps = [
    wait("eve", { ...EVE, at: "10:00" }),
    wait("hours", { after: "trigger", by: { hours: 11 } }),
    message("say", "then"),
    END,
  ];
  expect(isKept(steps, "23:01", run(), "hours")).toBe(true);
  expect(isKept(steps.slice(1), "23:01", run(), "hours")).toBe(false);
});

it("leaves one after a wait in days with no time of day as it was", () => {
  expect(isKept([wait("eve", { before: "visit", by: { days: 1 } }), message("say", "then"), END], "23:01")).toBe(false);
});

it("touches no flow a release brought: none has a wait with a time of day", () => {
  const versions = databaseThrough()
    .prepare("SELECT definition FROM flow_versions")
    .all()
    .map((row) => FlowDefinition.parse(JSON.parse(String(row.definition))));
  expect(versions.length).toBeGreaterThan(10);
  const untils = versions.flatMap(({ steps }) => steps.flatMap((step) => (step.kind === "wait" ? [step.until] : [])));
  expect(untils.filter((until) => "at" in until)).toEqual([]);
});

it("leaves one a call's result led to", () => {
  expect(isKept([wait("eve", { ...EVE, at: "10:00" }), message("say", "then"), END], "23:01", run(), "say")).toBe(
    false,
  );
});
