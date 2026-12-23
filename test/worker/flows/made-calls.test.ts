// The calls of a flow ops made (src/domain/flows/made-flows.ts, src/domain/calls/placing-calls.ts): begun the minute they
// start it, placed once, and followed by what they said. Everyone is made up. NOW is half past eleven in India.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it, vi } from "vitest";
import { serveCalls } from "../../../src/domain/calls/placing-calls.ts";
import { fileInbound } from "../../../src/domain/care/file-inbound.ts";
import { madeSources, serveMadeFlows } from "../../../src/domain/flows/made-flows.ts";
import { passOf } from "../../../src/domain/flows/timed.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { ENGINE } from "../../../src/policy/flows.ts";
import { captureLogs, markDatabase } from "../basics.ts";
import { FLOW, MOBILE, PERSON, after, ended, idOfCall, limits, run, theStep } from "../calls/someone-to-call.ts";
import { LINES, type Line } from "../calls/two-providers.ts";
import { aConsent, aLead } from "../fixtures/index.ts";
import { askToChange, confirmChange } from "../merging/merged.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { FIGURES } from "./timed-pass.ts";

let line: Line;
const passAt = (now: Date) => passOf({ db: env.DB, now, log: createLogger(), hours: 18, figures: FIGURES });
const look = async (at: number) =>
  serveMadeFlows(env.DB, () => Promise.resolve(passAt(after(at))), await madeSources(env.DB));
const calls = async (at: number) => {
  const calling = { provider: line.provider, settings: { allowlist: [] }, requestId: "calls", limits };
  const pass = () => Promise.resolve(passAt(after(at)));
  return serveCalls(env.DB, pass, await madeSources(env.DB), { ...calling, budget: createCallBudget(40) });
};
/** A minute as the cron has it: who started the flows, then their calls. */
const minute = async (at: number) => {
  await look(at);
  return (await calls(at)).messages;
};

async function aFlow(id: string, event = "number_left"): Promise<void> {
  const at = after(-10).toISOString();
  await run(
    `INSERT INTO flows (id, name, position, is_on, locked, step_locks, begins_at, made_at)
     VALUES (?1, ?1, 90, 1, 0, '{}', ?2, ?2)`,
    id,
    at,
  );
  await run(
    "INSERT INTO flow_versions (flow_id, version, live_at, published_at, engine, definition) VALUES (?1, 1, ?2, ?2, ?3, ?4)",
    ...[id, at, ENGINE, JSON.stringify({ ...FLOW, starts: [{ event, often: "once_a_person" }] })],
  );
}

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  line = LINES[0][1]();
  await insertPerson(PERSON, MOBILE, "Karan Bhatia");
  await aConsent(PERSON);
  await aFlow("ring-new");
  await aLead(PERSON, { source: "form", created_at: after(-1).toISOString() });
});

it("rings who left a number, once, in that minute, and goes on by what they said", async () => {
  await minute(0);
  await minute(1);
  expect(line.asked).toHaveLength(1);
  line.ends(`${await idOfCall()}.1`, { result: "done", seconds: 70, note: "Wears one.", answers: { bald: true } });
  expect(await minute(3)).toHaveLength(1);
  expect(await env.DB.prepare("SELECT kind FROM outbound_messages").first("kind")).toBe("first_check_in");
  await minute(4);
  expect(await ended()).toBe("done");
  expect(line.asked).toHaveLength(1);
});

it("rings for each flow ops made, and leaves its call going, however many came after it", async () => {
  const stop = vi.spyOn(line.provider, "stop");
  await aFlow("ring-writers", "messaged_us");
  await minute(0);
  await minute(1);
  await minute(4);
  expect(line.asked).toHaveLength(1);
  expect(await env.DB.prepare("SELECT state FROM calls").first("state")).toBe("placed");
  expect(stop).not.toHaveBeenCalled();
});

it("rings them for one of two flows that begin a call at once", async () => {
  await aFlow("ring-too");
  await minute(0);
  await minute(1);
  expect(line.asked).toHaveLength(1);
});

it.each([
  [
    "wrote",
    () => fileInbound(env.DB, { mobileE164: MOBILE, text: "Don't ring", providerMessageId: null, at: after(1) }),
  ],
  ["was erased", () => run("UPDATE people SET erased_at = ?1", after(1).toISOString())],
])("does not ring one who %s before it was placed", async (_, happens) => {
  await look(0);
  expect(await theStep()).toEqual({ state: "waiting", result: null });
  await happens();
  await calls(2);
  await minute(3);
  expect(line.asked).toEqual([]);
});

it.each([
  ["before we looked", -1],
  ["once they were in the flow", 0],
])("rings the number they have by then, once, where it changed %s", async (_, looked) => {
  if (looked === 0) await look(0);
  await askToChange("change", PERSON, "+919810000063", after(1));
  await confirmChange("change", after(1));
  await minute(2);
  await minute(3);
  expect(line.asked.map(({ mobileE164 }) => mobileE164)).toEqual(["+919810000063"]);
  expect((await env.DB.prepare("SELECT id FROM flow_runs").all()).results).toHaveLength(1);
});
