// What a call they make to us does to the calls we are to make to them (docs/decisions/0470-calls-to-us.md): one of ours
// waits while they are on the line, and goes after, as theirs is no talk of the day's and says nothing of their number.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { serveCalls } from "../../../src/domain/calls/placing-calls.ts";
import { callStep, messageStep } from "../../../src/domain/flows/step-kinds.ts";
import { toldToStop } from "../../../src/domain/messages/stop-messages.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { PROMOTION_TIMES } from "../../../src/policy/promotion-times.ts";
import { after, limits, MOBILE, PERSON, run, someoneToCall, SOURCE, theCall } from "./someone-to-call.ts";
import { LINES } from "./two-providers.ts";

const SECOND = "+919810000064";
const [[, makeLine]] = LINES;
let line = makeLine();
beforeEach(async () => {
  await someoneToCall();
  line = makeLine();
});

/** One minute's work on our own calls. */
async function minute(at: number): Promise<void> {
  const now = after(at);
  const pass = {
    ...{ db: env.DB, now, log: createLogger(), hours: 18, valueOf: () => null, promotionTimes: PROMOTION_TIMES },
    kinds: { message: messageStep(env.DB, { awaiting: new Set() }), call: callStep },
  };
  const budget = createCallBudget(40);
  const calling = { provider: line.provider, settings: { allowlist: [] }, requestId: "calls", limits, budget };
  await serveCalls(env.DB, () => Promise.resolve(pass), [SOURCE], calling);
}

const theyRing = (mobile: string | null, at: number) =>
  env.DB.prepare(
    `INSERT INTO calls_to_us (id, provider, provider_call_id, mobile_e164, heard_at, ask_at)
     VALUES ('heard', 'bolna', 'theirs', ?1, ?2, ?2)`,
  )
    .bind(mobile, after(at).toISOString())
    .run();
const theirsIsOver = () => run("UPDATE calls_to_us SET settled_at = heard_at, mobile_e164 = NULL, ask_at = NULL");
const kept = (result: string, at: number) =>
  run(
    `INSERT INTO calls (id, person_id, made_to_us, state, tries, tries_most, due_at, placed_at, provider,
       provider_call_id, result, seconds, created_at, ended_at)
     VALUES ('to-us', ?1, 1, 'ended', 1, 1, ?2, ?2, 'bolna', 'theirs', ?3, 60, ?2, ?2)`,
    ...[PERSON, after(at).toISOString(), result],
  );

it.each([
  ["their own number", MOBILE],
  ["a second number of theirs", SECOND],
])("waits while they ring us from %s, and goes once that is over", async (_, mobile) => {
  await run(
    "INSERT INTO second_numbers (mobile_e164, person_id, added_at) VALUES (?1, ?2, '2026-10-01')",
    SECOND,
    PERSON,
  );
  await theyRing(mobile, 0);
  await minute(0);
  await minute(1);
  expect(line.asked).toEqual([]);
  expect(await theCall()).toMatchObject({ state: "due", tries: 0 });
  await theirsIsOver();
  await minute(2);
  expect(line.asked).toHaveLength(1);
});

it.each([
  ["somebody else rings us", "+919810000065", 0],
  ["a hidden number does", null, 0],
  ["theirs was never known to be over, an hour on", MOBILE, -61],
])("goes where %s", async (_, mobile, at) => {
  await theyRing(mobile, at);
  await minute(0);
  await minute(1);
  expect(line.asked).toHaveLength(1);
});

it.each(["done", "asked_for_person", "call_later", "wrong_number", "hung_up"])(
  "still goes the same day where their call to us came to %s",
  async (result) => {
    await kept(result, -30);
    await minute(0);
    await minute(1);
    expect(line.asked).toHaveLength(1);
  },
);

it("goes no more where they asked us on theirs not to call", async () => {
  await kept("asked_not_to_be_called", -1);
  await env.DB.batch(toldToStop(env.DB, { personId: PERSON, source: "on_call", requestId: "r", now: after(-1) }));
  await minute(0);
  await minute(1);
  expect(line.asked).toEqual([]);
});
