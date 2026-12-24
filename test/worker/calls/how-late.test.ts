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
import { after, FLOW, limits, PERSON, run, someoneToCall, SOURCE, theCall, theStep } from "./someone-to-call.ts";
import { LINES, type Line } from "./two-providers.ts";

const passAt = (now: Date): Pass => ({
  ...{ db: env.DB, now, log: createLogger(), hours: 18, valueOf: () => null },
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
    expect([line.asked.length, await theStep()]).toEqual([0, { state: "done", result: "nothing_came" }]);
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

it("goes by its longest where a STOP came in its step's last minute, as nobody was asked about it", async () => {
  const by = { provider: LINES[0][1]().provider, settings: { allowlist: [] }, requestId: "calls", limits };
  const minute = (at: number, calls = 40) =>
    serveCalls(env.DB, () => Promise.resolve(passAt(after(at))), [SOURCE], { ...by, budget: createCallBudget(calls) });
  await minute(0, 0);
  await env.DB.batch(toldToStop(env.DB, { personId: PERSON, requestId: "r", now: after(1), source: "on_call" }));
  await minute(1);
  await run("UPDATE flow_steps_done SET due_at = ?1 WHERE step = 'first'", after(1.5).toISOString());
  await minute(2);
  expect(await theCall()).toMatchObject({ state: "dropped", tries: 0 });
  expect(await theStep()).toEqual({ state: "done", result: "nothing_came" });
});
