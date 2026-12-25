// A flow's message to somebody we may have rung, with no word yet of what they said (src/domain/flows/step-kinds.ts): it
// waits until the call is read or Care have reached them, as they may have asked us to stop. All made up.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { toldToStop } from "../../../src/domain/messages/stop-messages.ts";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import { markDatabase } from "../basics.ts";
import { run } from "../calls/someone-to-call.ts";
import { aConsent, aPerson } from "../fixtures/index.ts";
import { remindOfCredits } from "./timed-pass.ts";

const PERSON = "99999999-9999-4999-8999-999999999993";
const ANOTHER = "99999999-9999-4999-8999-999999999994";
const MINUTE = 60_000;
/** The evening the first reminder is due, a month before the credits end. */
const DUE = new Date("2026-09-21T12:30:00.000Z");
const before = (minutes: number) => new Date(DUE.getTime() - minutes * MINUTE).toISOString();

interface Rung {
  readonly state: "due" | "placing" | "placed" | "ended";
  readonly result?: string;
  readonly seconds?: number;
  readonly ago?: number;
  readonly to?: string;
}
/** A call of another of their runs, as many minutes ago. */
async function aCall({ state, result, seconds, ago = 20, to = PERSON }: Rung): Promise<void> {
  const at = before(ago);
  await run(
    `INSERT INTO flow_runs (id, flow_id, version, on_version, person_id, subject_kind, subject_id, event, counted_from,
       moment_at, started_at) VALUES ('r-1', 'waitlist', 1, 1, ?1, 'person', ?1, 'number_left', ?2, ?2, ?2)`,
    to,
    at,
  );
  await run(
    `INSERT INTO calls (id, person_id, flow_run_id, flow_id, flow_step, flow_version, state, tries_most, due_at, created_at)
     VALUES ('c-1', ?1, 'r-1', 'waitlist', 'first', 1, 'due', 2, ?2, ?2)`,
    to,
    at,
  );
  if (state === "due") return;
  await env.DB.prepare(
    `UPDATE calls SET state = ?1, tries = 1, placed_at = ?2, provider = 'bolna', provider_call_id = IIF(?1 = 'placing', NULL, 'p-1'),
       ended_at = IIF(?1 = 'ended', ?2, NULL), result = ?3, seconds = ?4`,
  )
    .bind(state, at, result ?? null, seconds ?? null)
    .run();
}
const goes = async () => (await remindOfCredits(DUE)).length === 1;

beforeEach(async () => {
  await markDatabase();
  await aPerson({ id: PERSON, mobile_e164: "+919810000093" });
  await aPerson({ id: ANOTHER, mobile_e164: "+919810000094" });
  await aConsent(PERSON, { purpose: "whatsapp_visits", created_at: "2026-09-01T06:30:00.000Z" });
  const expiresAt = new Date("2026-10-21T18:29:59.999Z");
  const now = new Date("2026-01-05T12:30:00.000Z");
  await grantCredits(env.DB, { personId: PERSON, visits: 1, source: "ops", sourceId: "o1", now, expiresAt }).run();
});

it.each<readonly [string, Rung]>([
  ["its placing was never answered", { state: "placing" }],
  ["its placing was never answered, days ago", { state: "placing", ago: 6 * 24 * 60 }],
  ["it was placed and is not read yet", { state: "placed" }],
  ["it was placed and could not be read, days ago", { state: "placed", ago: 6 * 24 * 60 }],
  ["they answered and nobody can tell what they said", { state: "ended", result: "failed", seconds: 40 }],
])("waits where %s, and goes once Care have reached them", async (_what, call) => {
  await aCall(call);
  expect([await goes(), await goes()]).toEqual([false, false]);
  const isWritten = await env.DB.prepare("SELECT 1 FROM flow_steps_done WHERE kind = 'message'").first();
  expect(isWritten).toBeNull();
  await run(
    `INSERT INTO lead_contacts (id, person_id, way, outcome, logged_by, at)
     VALUES ('l-1', ?1, 'call', 'spoke', 'ops@maneman.in', ?2)`,
    PERSON,
    before(1),
  );
  expect(await goes()).toBe(true);
});

it.each<readonly [string, Rung]>([
  ["is not placed yet", { state: "due" }],
  ["was taken by nobody", { state: "ended", result: "no_answer", seconds: 0 }],
  ["did not connect", { state: "ended", result: "failed", seconds: 0 }],
  ["was read, and they said nothing of it", { state: "ended", result: "done", seconds: 40 }],
  ["was to somebody else", { state: "placing", to: ANOTHER }],
])("goes where the call %s", async (_what, call) => {
  await aCall(call);
  expect(await goes()).toBe(true);
});

it("goes once the call is read, and never where they asked us on it to stop", async () => {
  await aCall({ state: "placing" });
  expect(await goes()).toBe(false);
  await env.DB.prepare(
    "UPDATE calls SET state = 'ended', ended_at = placed_at, result = 'asked_not_to_be_called', seconds = 9",
  ).run();
  await env.DB.batch(toldToStop(env.DB, { personId: PERSON, source: "on_call", requestId: "made-up", now: DUE }));
  await remindOfCredits(DUE);
  const step = await env.DB.prepare("SELECT result FROM flow_steps_done WHERE kind = 'message'").first("result");
  expect(step).toBe("not_sent");
});
