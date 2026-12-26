// A number nobody has proved is not rung until Growth say so (src/domain/calls/call-asks.ts).

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { z } from "zod";
import { claimCall } from "../../../src/domain/calls/calls.ts";
import { serveCalls } from "../../../src/domain/calls/placing-calls.ts";
import { fileInbound } from "../../../src/domain/care/file-inbound.ts";
import type { Pass } from "../../../src/domain/flows/pass.ts";
import { callStep, messageStep } from "../../../src/domain/flows/step-kinds.ts";
import { toldToStop } from "../../../src/domain/messages/stop-messages.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { PROMOTION_TIMES } from "../../../src/policy/promotion-times.ts";
import { merge } from "../merging/merged.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import {
  after,
  idOfCall,
  LIMITS,
  limits,
  MOBILE,
  NOW,
  PERSON,
  proves,
  run,
  someoneNotProved,
  SOURCE,
  theCall,
  theStep,
} from "./someone-to-call.ts";
import { LINES, type Line } from "./two-providers.ts";

const OTHER = "55555555-5555-4555-8555-5555555555c3";

let line: Line;
beforeEach(async () => {
  line = LINES[0][1]();
  await someoneNotProved();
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

const asks = async () =>
  (
    await env.DB.prepare("SELECT outcome FROM call_asks ORDER BY asked_at, outcome IS NULL").all<{ outcome: string }>()
  ).results.map(({ outcome }) => outcome);
const saidYes = (at: number) =>
  run(
    "UPDATE call_asks SET outcome = 'call', ended_at = ?1, decided_by = 'neha@example.com' WHERE outcome IS NULL",
    after(at).toISOString(),
  );

it("waits for a yes, asked for once, and is placed on one", async () => {
  for (const at of [0, 1, 2]) await minute(at);
  expect(line.asked).toEqual([]);
  expect(await asks()).toEqual([null]);
  await saidYes(3);
  await minute(4);
  expect(line.asked).toHaveLength(1);
  expect(await asks()).toEqual(["call"]);
});

it("is asked about under an id the console's routes take", async () => {
  await minute(0);
  const id = await env.DB.prepare("SELECT id FROM call_asks").first<string>("id");
  expect(z.uuid().safeParse(id).success).toBe(true);
});

it("refuses a claim on a number not proved, whoever found the call due", async () => {
  await minute(0);
  const served = { pass: passAt(after(1)), sources: [SOURCE], limits: LIMITS };
  const call = { id: await idOfCall(), tries: 0 };
  expect(await claimCall(served, call, "ours")).toBeNull();
  await proves();
  expect(await claimCall(served, call, "ours")).not.toBeNull();
});

it.each([
  ["a code", () => proves()],
  [
    "a message to us",
    () => fileInbound(env.DB, { mobileE164: MOBILE, text: "Hi", providerMessageId: null, at: after(1) }),
  ],
])("goes once %s proves the number, and nothing is left to decide", async (_how, prove: () => Promise<unknown>) => {
  await minute(0);
  await prove();
  await run("UPDATE flow_events SET looked_at = ?1", after(1).toISOString());
  await minute(2);
  await minute(3);
  expect(line.asked).toHaveLength(1);
  expect(await asks()).toEqual(["proved"]);
});

it("is not called where nobody decided in time, and never as one nobody took", async () => {
  await minute(0);
  await minute(26 * 60);
  expect(await theStep()).toEqual({ state: "done", result: "not_called" });
  expect(await theCall()).toMatchObject({ state: "dropped", tries: 0 });
  expect(await asks()).toEqual(["passed"]);
  expect(line.asked).toEqual([]);
});

it.each([
  ["a yes", "due_at", () => saidYes(8 * 60)],
  ["a yes", "place_by", () => saidYes(8 * 60)],
  ["a proof", "due_at", () => proves()],
  ["a proof", "place_by", () => proves()],
])("is not called where %s comes once the day's hours are over, by its %s", async (_what, until, answers) => {
  await minute(0);
  await run(`UPDATE flow_steps_done SET ${until} = ?1`, after(8.5 * 60).toISOString());
  await answers();
  for (const past of [8 * 60 + 1, 8.5 * 60]) {
    await minute(past);
    expect(await theStep()).toEqual({ state: "done", result: "not_called" });
  }
  expect(await theCall()).toMatchObject({ state: "dropped", tries: 0 });
  expect(line.asked).toEqual([]);
});

const hoursAre = ({ opens, closes }: { readonly opens: number; readonly closes: number }) =>
  run(
    `INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('call_hours', ?1, 'neha@example.com', ?2)`,
    JSON.stringify({ opens: opens * 60, closes: closes * 60 }),
    NOW.toISOString(),
  );
const at = (day: number, time: string) => new Date(`2026-10-0${String(day)}T${time}:00+05:30`);
const minutesTo = (when: Date) => (when.getTime() - NOW.getTime()) / 60_000;

// The step calls from 10 am to 7 pm, and is asked about on the 5th at 11:30 am.
it.each([
  ["its own time, inside the hours", at(6, "11:30"), at(6, "11:30"), null],
  ["the step's hours that day", at(5, "20:30"), at(5, "19:00"), null],
  ["the step's hours the day before", at(6, "08:00"), at(5, "19:00"), null],
  ["the day before, due as the hours open", at(6, "10:00"), at(5, "19:00"), null],
  ["the hours ops set, where they close first", at(5, "20:30"), at(5, "17:00"), { opens: 9, closes: 17 }],
  ["the hours ops set, where they open later", at(6, "10:30"), at(5, "19:00"), { opens: 11, closes: 21 }],
] as const)("is asked about until the last minute it could go: %s", async (_until, due, closes, hours) => {
  if (hours !== null) await hoursAre(hours);
  await minute(0);
  await run("UPDATE flow_steps_done SET due_at = ?1", due.toISOString());
  await minute(minutesTo(closes) - 1);
  expect(await asks()).toEqual([null]);
  await minute(minutesTo(closes));
  expect(await env.DB.prepare("SELECT outcome, ended_at FROM call_asks").all()).toMatchObject({
    results: [{ outcome: "passed", ended_at: closes.toISOString() }],
  });
  const step = await env.DB.prepare("SELECT state, result, at FROM flow_steps_done WHERE step = 'first'").first();
  expect(step).toEqual({ state: "done", result: "not_called", at: closes.toISOString() });
  await minute(minutesTo(due));
  expect(await asks()).toEqual(["passed"]);
  expect(line.asked).toEqual([]);
});

it("is asked about by nobody where the hours leave it no time", async () => {
  await hoursAre({ opens: 19, closes: 21 });
  await minute(0);
  expect(await asks()).toEqual([]);
  await minute(26 * 60);
  expect(await theStep()).toEqual({ state: "done", result: "not_called" });
});

it("keeps asking of a stranger a proved record is merged into, and rings nobody", async () => {
  await minute(0);
  await insertPerson(OTHER, "+919810000063", "Karan Bhatia");
  await run(
    `INSERT INTO leads (id, person_id, created_at, source, loss_extent, request_id, number_proved_at)
     VALUES ('lead-other', ?1, ?2, 'form', 'crown', 'other', ?2)`,
    OTHER,
    NOW.toISOString(),
  );
  await merge(PERSON, OTHER);
  await run("UPDATE flow_events SET looked_at = ?1", NOW.toISOString());
  for (const at of [2, 3]) await minute(at);
  expect(line.asked).toEqual([]);
  expect(await asks()).toEqual([null]);
});

it("asks nobody about someone who asked us to stop meanwhile", async () => {
  await minute(0);
  await env.DB.batch(toldToStop(env.DB, { personId: PERSON, source: "on_call", requestId: "stop", now: after(1) }));
  await minute(2);
  expect(await asks()).toEqual(["let_go"]);
  expect(line.asked).toEqual([]);
});

it.each([
  ["before a yes", false],
  ["after one", true],
] as const)(
  "is not called, and never failed, where they are not to be called about their patch: %s",
  async (_when, yes) => {
    await minute(0);
    if (yes) await saidYes(1);
    // Told to Care, who tick it on their patch: messages may still go, so the flow goes on.
    await run(
      `INSERT INTO current_patches (id, person_id, kind, recorded_at, calls_stopped_at) VALUES ('p', ?1, 'mono', ?2, ?2)`,
      PERSON,
      after(1).toISOString(),
    );
    await minute(2);
    await minute(3);
    expect(line.asked).toEqual([]);
    expect(await theCall()).toMatchObject({ state: "dropped", tries: 0 });
    expect(await theStep()).toEqual({ state: "done", result: "not_called" });
  },
);

it("asks again for the next number, which a yes was not for", async () => {
  await minute(0);
  await saidYes(1);
  await run("UPDATE people SET mobile_e164 = '+919810000063' WHERE id = ?1", PERSON);
  await run("UPDATE flow_events SET looked_at = ?1", NOW.toISOString());
  await minute(2);
  await minute(3);
  expect(line.asked).toEqual([]);
  expect(await asks()).toEqual(["call", null]);
});

it("takes a yes back once they ask us to stop, though they agree again later", async () => {
  await minute(0);
  await saidYes(1);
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
  await minute(4);
  await minute(5);
  expect(line.asked).toEqual([]);
  expect(await asks()).toEqual(["call", null]);
});
