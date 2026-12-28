// The minute's job for the calls made to us (src/scheduled/flow-jobs.ts), with a provider and with calls off.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { readOpsInputs } from "../../../src/domain/platform/ops-settings.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import type { CronContext } from "../../../src/scheduled/cron.ts";
import { FLOW_JOBS } from "../../../src/scheduled/flow-jobs.ts";
import { captureLogs, fakeDependencies, LOCAL_CONFIG, markDatabase } from "../basics.ts";
import { lineToUs, over } from "../calls/line-to-us.ts";
import { after, run } from "../calls/someone-to-call.ts";

const NEW = "+919810000073";
/** The number our own calls come from, as a forward shows it. */
const FROM = "+919810000099";
const DAY = 24 * 60;

let line = lineToUs();
let logs = captureLogs();
let raised: string[] = [];
let closed: string[] = [];
let asked: { readonly from: Date; readonly to: Date }[] = [];
beforeEach(async () => {
  logs = captureLogs();
  [raised, closed, asked] = [[], [], []];
  await markDatabase();
  await run("DELETE FROM call_agents WHERE kind_id = 'calls_to_us'");
  await run("INSERT INTO call_agents (kind_id, provider, agent_id) VALUES ('calls_to_us', 'bolna', 'agent-1')");
  line = lineToUs();
});

const all = async <Row>(sql: string) => (await env.DB.prepare(sql).all<Row>()).results;

/** One run so many minutes past 11:30 in the morning, and what it handed the CRM. */
async function runs(at: number, isOn = true): Promise<unknown[]> {
  const sent: { readonly body: unknown }[] = [];
  const queue = { sendBatch: (batch: Iterable<{ body: unknown }>) => Promise.resolve(void sent.push(...batch)) };
  const calling = {
    ...line.provider,
    heard: (stretch: Parameters<typeof line.provider.heard>[0]) => {
      asked.push(stretch);
      return line.provider.heard(stretch);
    },
  };
  const context = {
    env: { ...env, CRM_QUEUE: queue, MESSAGE_QUEUE: queue },
    deps: fakeDependencies({
      now: () => after(at),
      calling: isOn ? calling : null,
      alertOnce: ({ key }) => Promise.resolve(void raised.push(key)),
      resolveAlert: (...keys) => Promise.resolve(void closed.push(...keys)),
    }),
    config: {
      ...LOCAL_CONFIG,
      settings: {
        ...LOCAL_CONFIG.settings,
        calling: { apiKey: "k", fromNumber: FROM, webhookToken: null, allowlist: [] },
      },
    },
    log: createLogger(),
    inputs: () => readOpsInputs(env.DB, after(at), createLogger()),
    budget: createCallBudget(40),
  } as unknown as CronContext;
  await FLOW_JOBS.find(({ name }) => name === "flow_calls")?.run(context);
  return sent.map(({ body }) => body);
}

it("hands the CRM the lead a call made, and nothing for one that made none", async () => {
  line.calls.set("theirs", over({ from: NEW }));
  line.calls.set("hidden", over({ from: null }));
  await line.rings("theirs", NEW);
  await line.rings("hidden", null);
  const sent = await runs(1);
  const [lead] = await all<{ id: string }>("SELECT id FROM leads");
  expect(sent).toEqual([{ lead_id: lead?.id, request_id: "calls-to-us" }]);
  expect(raised).toEqual([]);
  expect(await runs(2)).toEqual([]);
});

it("tells somebody where a call shows our own number, and keeps nobody by it", async () => {
  line.calls.set("theirs", over({ from: FROM }));
  await line.rings("theirs", null);
  expect(await runs(1)).toEqual([]);
  expect(raised).toEqual(["call_from_our_number"]);
  expect(JSON.stringify(logs.lines())).not.toContain(FROM.slice(1));
});

it("goes through the provider's list every 15 minutes, and not between", async () => {
  for (const at of [0, 1, 7, 14, 15, 29, 30]) await runs(at);
  expect(asked.map(({ to }) => to)).toEqual([after(0), after(15), after(30)]);
  expect(closed).toContain("calls_to_us_not_listed");
});

it("keeps a number of ours it finds listed out of the calls being read", async () => {
  line.listed = [
    { id: "ours", mobileE164: FROM, at: after(-5) },
    { id: "theirs", mobileE164: NEW, at: after(-4) },
  ];
  await runs(0);
  expect(await all("SELECT provider_call_id AS id, mobile_e164 AS mobile FROM calls_to_us ORDER BY id")).toEqual(
    expect.arrayContaining([
      { id: "ours", mobile: null },
      { id: "theirs", mobile: NEW },
    ]),
  );
});

it("settles what it knows of where the look through the list fails", async () => {
  line.calls.set("theirs", over({ from: NEW }));
  await line.rings("theirs", NEW);
  line.provider.heard = () => Promise.reject(new Error("made to fail"));
  await expect(runs(15)).rejects.toThrow("made to fail");
  expect(await all("SELECT id FROM leads")).toHaveLength(1);
});

it("tells somebody once the list could not be gone through for an hour, and closes it once it is", async () => {
  await runs(0);
  line.isListDown = true;
  // Nobody looked for three hours: the hour is from the first look that failed.
  for (const at of [180, 195, 210, 225]) await runs(at);
  expect(raised).toEqual([]);
  await runs(240);
  expect(raised).toEqual(["calls_to_us_not_listed"]);
  closed = [];
  line.isListDown = false;
  await runs(255);
  expect(closed).toContain("calls_to_us_not_listed");
  [raised, line.isListDown] = [[], true];
  await runs(330);
  expect(raised).toEqual([]);
});

it("closes what it told of the list once calls are off, and counts the hour anew when they are back", async () => {
  await runs(0);
  line.isListDown = true;
  await runs(15);
  closed = [];
  await runs(75, false);
  expect(closed).toContain("calls_to_us_not_listed");
  await runs(90);
  expect(raised).toEqual([]);
});

it("lets go of a settled call's row after two weeks, and holds no number, with calls off too", async () => {
  line.calls.set("over", over({ from: NEW, result: "asked_for_person" }));
  await line.rings("over", NEW);
  await line.settles(1);
  await line.rings("open", "+919810000074", 2);
  await runs(DAY + 15, false);
  expect(await all("SELECT id FROM calls_to_us WHERE mobile_e164 IS NOT NULL")).toEqual([]);
  expect(await all("SELECT id FROM calls WHERE result = 'asked_for_person'")).toHaveLength(1);
  await runs(15 * DAY, false);
  expect(await all("SELECT id FROM calls_to_us")).toHaveLength(1);
  // One left to Care is what their task is of, and stays with it.
  await run("UPDATE calls_to_us SET maybe_erased = 1");
  await runs(16 * DAY, false);
  expect(await all("SELECT id FROM calls_to_us")).toHaveLength(1);
  await run("UPDATE calls_to_us SET maybe_erased = 0");
  await runs(16 * DAY, false);
  expect(await all("SELECT id FROM calls_to_us")).toEqual([]);
  expect(asked).toEqual([]);
});
