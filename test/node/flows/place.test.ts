import { describe, expect, it } from "vitest";

import { settle, type Place } from "../../../src/policy/flow-place.ts";
import type { FlowFact, RunNow } from "../../../src/policy/flow-walk.ts";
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
