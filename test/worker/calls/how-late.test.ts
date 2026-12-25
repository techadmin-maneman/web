// How late a call may go, held to the engine that places it (src/domain/calls/placing-calls.ts): it rings when the words
// the console has for its longest say it may.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { serveCalls } from "../../../src/domain/calls/placing-calls.ts";
import type { Pass } from "../../../src/domain/flows/pass.ts";
import { callStep, messageStep } from "../../../src/domain/flows/step-kinds.ts";
import { toldToStop } from "../../../src/domain/messages/stop-messages.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { PROMOTION_TIMES } from "../../../src/policy/promotion-times.ts";
import { after, FLOW, limits, PERSON, run, someoneToCall, SOURCE, theCall, theStep } from "./someone-to-call.ts";
import { LINES, type Line } from "./two-providers.ts";

const passAt = (now: Date): Pass => ({
  ...{ db: env.DB, now, log: createLogger(), hours: 18, valueOf: () => null, promotionTimes: PROMOTION_TIMES },
  kinds: { message: messageStep(env.DB, { awaiting: new Set() }), call: callStep },
});

beforeEach(someoneToCall);

// Each as the console says it (apps/ops/src/flows/finds.ts), for a call due at half past eleven: calls stop at seven in
// the evening and start again at ten.
describe.each([
  ["Up to 4 hours later", { hours: 4 }, 4 * 60 - 1, 4 * 60, 0],
  ["Up to a day later", { hours: 24 }, 24 * 60 - 1, 24 * 60, 1],
  ["Up to 2 days later", { hours: 48 }, 48 * 60 - 1, 48 * 60, 1],
  ["Up to a day later, kept in days", { days: 1 }, 24 * 60 - 1, 24 * 60, 1],
  ["Up to 2 days later, kept in days", { days: 2 }, 48 * 60 - 1, 48 * 60, 1],
])("a call that may go: %s", (_says, longest, last, over, nextMorning) => {
  let line: Line;
  const minute = (at: number, calls = 40) => {
    const by = { provider: line.provider, settings: { allowlist: [] }, requestId: "calls", limits };
    const pass = () => Promise.resolve(passAt(after(at)));
    return serveCalls(env.DB, pass, [SOURCE], { ...by, budget: createCallBudget(calls) });
  };
  beforeEach(async () => {
    line = LINES[0][1]();
    const steps = FLOW.steps.map((step) => (step.kind === "call" ? { ...step, longest } : step));
    await run("UPDATE flow_versions SET definition = ?1 WHERE version = 3", JSON.stringify({ ...FLOW, steps }));
  });

  it("does not ring after that", async () => {
    // Due, and not placed, as the minute has no outside call left.
    await minute(0, 0);
    expect(await theCall()).toMatchObject({ state: "due", tries: 0 });
    await minute(over);
    expect([line.asked.length, await theStep()]).toEqual([0, { state: "done", result: "not_called" }]);
  });

  it("rings until then", async () => {
    await minute(0, 0);
    await minute(last);
    expect(line.asked).toHaveLength(1);
  });

  it("due after the day's hours, rings the next morning where it may still go", async () => {
    await minute(8 * 60);
    await minute(22.5 * 60);
    expect(line.asked).toHaveLength(nextMorning);
  });
});

describe("a call that can ring nobody any more ends then, not at its longest", () => {
  let line: Line;
  /** The minutes from half past eleven to a time that day, or the next where `days` is 1. */
  const at = (time: string, days = 0) => {
    const [hour = 0, minute = 0] = time.split(":").map(Number);
    return days * 24 * 60 + hour * 60 + minute - 11.5 * 60;
  };
  const minute = (when: number, isOn = true) =>
    serveCalls(env.DB, () => Promise.resolve(passAt(after(when))), [SOURCE], {
      ...{ provider: isOn ? line.provider : null, settings: { allowlist: [] }, requestId: "calls", limits },
      budget: createCallBudget(40),
    });
  const stepIs = (more: object) =>
    run(
      "UPDATE flow_versions SET definition = ?1 WHERE version = 3",
      JSON.stringify({
        ...FLOW,
        steps: FLOW.steps.map((step) => (step.kind === "call" ? { ...step, ...more } : step)),
      }),
    );
  const itsEnd = () => env.DB.prepare("SELECT state, result, at FROM flow_steps_done WHERE step = 'first'").first();
  const endedAt = (when: number, result = "nothing_came") => ({ state: "done", result, at: after(when).toISOString() });

  beforeEach(() => {
    line = LINES[0][1]();
  });

  // Its hours are from ten to seven.
  it.each([
    ["7 pm", at("19:00"), { hours: 4 }],
    ["11:30 pm", at("23:30"), { hours: 4 }],
    ["midnight", at("00:00", 1), { hours: 9 }],
    ["4 am", at("04:00", 1), { hours: 6 }],
  ])("at once where it is come to at %s with no hour left", async (_when, begun, longest) => {
    await stepIs({ longest });
    await minute(begun);
    await minute(begun + 1);
    expect([line.asked.length, await itsEnd()]).toEqual([0, endedAt(begun, "not_called")]);
  });

  it.each([
    ["midnight", at("00:00", 1)],
    ["4 am", at("04:00", 1)],
  ])("not where it is come to at %s and may still ring that morning", async (_when, begun) => {
    await stepIs({ longest: { hours: 11 } });
    for (const when of [begun, begun + 1, at("09:59", 1)]) await minute(when);
    expect(await theStep()).toEqual({ state: "waiting", result: null });
    await minute(at("10:00", 1));
    expect(line.asked).toHaveLength(1);
  });

  it("as its hours are over, while nobody calls", async () => {
    await stepIs({ longest: { hours: 8 } });
    for (const when of [at("16:00"), at("18:59")]) await minute(when, false);
    expect(await theStep()).toEqual({ state: "waiting", result: null });
    await minute(at("19:00"), false);
    expect(await itsEnd()).toEqual(endedAt(at("19:00"), "not_called"));
  });

  it("at nine, whatever hours its stored step has", async () => {
    await stepIs({ longest: { hours: 4 } });
    await minute(at("18:58"), false);
    await stepIs({ longest: { hours: 4 }, hours: { from: 6, to: 23 } });
    await minute(at("20:59"), false);
    expect(await theStep()).toEqual({ state: "waiting", result: null });
    await minute(at("21:00"));
    expect([line.asked.length, await itsEnd()]).toEqual([0, endedAt(at("21:00"), "not_called")]);
  });

  it.each([
    ["its hours are over", { hours: 4 }, "17:30"],
    ["its longest is", { hours: 1 }, "12:00"],
  ])("as nobody took a try, where the next would come after %s", async (_over, longest, time) => {
    await stepIs({ longest });
    await minute(at(time));
    line.ends(line.asked[0]?.reference ?? "", { result: "no_answer" });
    await minute(at(time) + 3);
    expect(await itsEnd()).toEqual(endedAt(at(time) + 3));
    expect(await theCall()).toMatchObject({ state: "ended", tries: 1, result: "no_answer" });
  });

  it("but while it rings it goes on", async () => {
    await stepIs({ longest: { hours: 8 } });
    await minute(at("18:59"));
    await minute(at("19:01"));
    expect(await theStep()).toEqual({ state: "waiting", result: null });
    line.ends(line.asked[0]?.reference ?? "", { result: "done", seconds: 60 });
    await minute(at("19:04"));
    expect(await theStep()).toEqual({ state: "done", result: "done" });
  });
});

it("was not called where a STOP came in its step's last minute", async () => {
  const by = { provider: LINES[0][1]().provider, settings: { allowlist: [] }, requestId: "calls", limits };
  const minute = (at: number, calls = 40) =>
    serveCalls(env.DB, () => Promise.resolve(passAt(after(at))), [SOURCE], { ...by, budget: createCallBudget(calls) });
  await minute(0, 0);
  await env.DB.batch(toldToStop(env.DB, { personId: PERSON, requestId: "r", now: after(1), source: "on_call" }));
  await minute(1);
  await run("UPDATE flow_steps_done SET due_at = ?1 WHERE step = 'first'", after(1.5).toISOString());
  await minute(2);
  expect(await theCall()).toMatchObject({ state: "dropped", tries: 0 });
  expect(await theStep()).toEqual({ state: "done", result: "not_called" });
});
