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
import { PROMOTION_TIMES } from "../../../src/policy/promotion-times.ts";
import {
  after,
  anotherFlowAsks,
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
import { insertPerson } from "../tryon-fixtures.ts";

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
  promotionTimes: PROMOTION_TIMES,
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

const theAsk = async () =>
  (await env.DB.prepare("SELECT id FROM call_asks WHERE id <> 'a-2'").first<string>("id")) ?? "";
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
  expect(await ended()).toBe("done");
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

it("answers nothing once the day's hours for calls are over, though its own time is not", async () => {
  await run("UPDATE flow_steps_done SET due_at = ?1", after(8.5 * 60).toISOString());
  expect(await says("call", NEHA, 7.5 * 60)).toEqual({ outcome: "passed", decidedBy: null });
  expect(await audited()).toEqual([]);
});

const theOther = () => env.DB.prepare("SELECT outcome, decided_by FROM call_asks WHERE id = 'a-2'").first();
const STILL_OPEN = { outcome: null, decided_by: null };

it("is one yes for their number, whichever flows ask about it", async () => {
  await anotherFlowAsks();
  await says("call");
  expect(await theOther()).toEqual({ outcome: "call", decided_by: NEHA });
});

it("is a no for its own call alone", async () => {
  await anotherFlowAsks();
  await says("dont_call");
  expect(await theOther()).toEqual(STILL_OPEN);
});

it("is no yes for somebody else's number", async () => {
  const other = "55555555-5555-4555-8555-5555555555c3";
  await insertPerson(other, "+919810000064", "Dev Anand");
  await anotherFlowAsks(other);
  await says("call");
  expect(await theOther()).toEqual(STILL_OPEN);
});

it.each([
  ["about a number they left", "UPDATE call_asks SET number_left_at = '2026-10-05T06:00:30.000Z' WHERE id = 'a-2'"],
  [
    "whose flow ended",
    "UPDATE flow_runs SET ended_at = '2026-10-05T06:00:30.000Z', outcome = 'left' WHERE id = 'run-2'",
  ],
  ["whose time passed", "UPDATE flow_steps_done SET due_at = '2026-10-05T06:00:30.000Z' WHERE run_id = 'run-2'"],
])("leaves another flow's ask %s as it was", async (_, happens) => {
  await anotherFlowAsks();
  await run(happens);
  await says("call");
  expect(await theOther()).toEqual(STILL_OPEN);
});

/** They asked us to stop, then said we may call again: no yes from before stands. */
const stopsThenAgrees = async () => {
  await run(
    "INSERT INTO call_stops (id, person_id, source, at) VALUES ('s', ?1, 'told_staff', ?2)",
    PERSON,
    after(2).toISOString(),
  );
  await run(
    `INSERT INTO consents (id, person_id, purpose, granted, notice_version, source, created_at)
     VALUES ('c', ?1, 'contact', 1, 'v1', 'whatsapp_booking', ?2)`,
    PERSON,
    after(3).toISOString(),
  );
};

it("changes no answer already given, though the call waits for another since", async () => {
  await says("call");
  await stopsThenAgrees();
  expect(await says("dont_call", KARAN, 4)).toEqual({ outcome: "call", decidedBy: NEHA });
  expect(await theStep()).toMatchObject({ state: "waiting" });
  expect(await audited()).toHaveLength(1);
});

it("leaves another flow's ask as it ended, whatever is said of this one", async () => {
  await anotherFlowAsks();
  await run("UPDATE call_asks SET outcome = 'let_go', ended_at = ?1 WHERE id = 'a-2'", after(0).toISOString());
  await says("call");
  expect(await theOther()).toEqual({ outcome: "let_go", decided_by: null });
});

it("answers nobody about someone erased", async () => {
  await run("UPDATE people SET erased_at = ?1 WHERE id = ?2", after(1).toISOString(), PERSON);
  expect(await says("call", NEHA, 2)).toBeNull();
});
