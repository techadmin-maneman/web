// Growth's answer about a number nobody has proved (src/domain/calls/decide-ask.ts).

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { decideAsk, type AskAnswer } from "../../../src/domain/calls/decide-ask.ts";
import { serveCalls } from "../../../src/domain/calls/placing-calls.ts";
import type { Pass } from "../../../src/domain/flows/pass.ts";
import { callStep, messageStep } from "../../../src/domain/flows/step-kinds.ts";
import { toldToStop } from "../../../src/domain/messages/stop-messages.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import {
  after,
  ended,
  limits,
  PERSON,
  proves,
  run,
  someoneNotProved,
  SOURCE,
  theCall,
  theStep,
} from "./someone-to-call.ts";
import { LINES, type Line } from "./two-providers.ts";

const [NEHA, KARAN] = ["neha@example.com", "karan@example.com"];

let line: Line;
beforeEach(async () => {
  line = LINES[0][1]();
  await someoneNotProved();
  await minute(0);
});

const passAt = (now: Date): Pass => ({
  db: env.DB,
  now,
  log: createLogger(),
  hours: 18,
  valueOf: () => null,
  kinds: { message: messageStep(env.DB, { awaiting: new Set() }), call: callStep },
});
const minute = (at: number) =>
  serveCalls(env.DB, () => Promise.resolve(passAt(after(at))), [SOURCE], {
    provider: line.provider,
    settings: { allowlist: [] },
    requestId: "calls",
    limits,
    budget: createCallBudget(40),
  });

const theAsk = async () => (await env.DB.prepare("SELECT id FROM call_asks").first<string>("id")) ?? "";
const says = async (answer: AskAnswer, by = NEHA, at = 1) =>
  decideAsk(env.DB, {
    id: await theAsk(),
    answer,
    actor: { kind: "staff", id: by },
    requestId: `by-${by}`,
    now: after(at),
  });
const audited = async () =>
  (await env.DB.prepare("SELECT action, actor FROM audit_log WHERE subject_kind = 'call_ask'").all()).results;

it("is rung on Call, by whoever said so", async () => {
  expect(await says("call")).toEqual({ outcome: "call", decidedBy: NEHA });
  await minute(2);
  expect(line.asked).toHaveLength(1);
  expect(await audited()).toEqual([{ action: "call_ask.agree", actor: NEHA }]);
});

it("is never rung on Don't call, and hears nothing that says we tried", async () => {
  expect(await says("dont_call")).toEqual({ outcome: "dont_call", decidedBy: NEHA });
  expect(await theStep()).toEqual({ state: "done", result: "not_called" });
  for (const at of [2, 3, 4]) await minute(at);
  expect(line.asked).toEqual([]);
  expect(await theCall()).toMatchObject({ state: "dropped", tries: 0 });
  expect(await ended()).toBe("left");
  expect((await env.DB.prepare("SELECT 1 FROM outbound_messages").all()).results).toEqual([]);
});

it.each([
  ["call", "dont_call"],
  ["dont_call", "call"],
] as const)(
  "keeps the first of two answers, %s before %s, and tells the second whose it was",
  async (first, second) => {
    await Promise.all([says(first), says(second, KARAN, 2)]);
    expect(await says(second, KARAN, 2)).toEqual({ outcome: first, decidedBy: NEHA });
    expect(await audited()).toHaveLength(1);
    await minute(3);
    expect(line.asked).toHaveLength(first === "call" ? 1 : 0);
  },
);

it("takes a double tap as one answer", async () => {
  const both = await Promise.all([says("call"), says("call")]);
  expect(both).toEqual(both.map(() => ({ outcome: "call", decidedBy: NEHA })));
  expect(await audited()).toHaveLength(1);
});

it.each([
  ["proved", () => proves(), 1],
  [
    "stopped",
    () => env.DB.batch(toldToStop(env.DB, { personId: PERSON, source: "on_call", requestId: "stop", now: after(1) })),
    2,
  ],
  ["passed", () => Promise.resolve(), 26 * 60],
  ["let_go", () => run("UPDATE people SET mobile_e164 = '+919810000063' WHERE id = ?1", PERSON), 1],
  ["let_go", () => run("UPDATE flow_runs SET ended_at = ?1, outcome = 'left'", after(1).toISOString()), 2],
] as const)("answers nothing once it is %s", async (outcome, happens: () => Promise<unknown>, at) => {
  await happens();
  expect(await says("call", NEHA, at)).toEqual({ outcome, decidedBy: null });
  expect(await audited()).toEqual([]);
  expect(await env.DB.prepare("SELECT 1 FROM call_asks WHERE outcome = 'call'").first()).toBeNull();
});

it("answers nobody about someone erased", async () => {
  await run("UPDATE people SET erased_at = ?1 WHERE id = ?2", after(1).toISOString(), PERSON);
  expect(await says("call", NEHA, 2)).toBeNull();
});
