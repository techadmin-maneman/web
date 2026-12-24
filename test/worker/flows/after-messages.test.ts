// Steps ops added after a message that goes at once (src/domain/flows/after-messages.ts), through the real send: the
// message goes as it did, and whoever got it is taken on from the step after it. Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { madeSources, serveMadeFlows } from "../../../src/domain/flows/made-flows.ts";
import { passOf } from "../../../src/domain/flows/timed.ts";
import { createLogger } from "../../../src/log.ts";
import { ENGINE } from "../../../src/policy/flows.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { captureLogs, fakeDependencies, LOCAL_CONFIG, markDatabase, NOW } from "../basics.ts";
import { aConsent } from "../fixtures/index.ts";
import { log, message } from "../messages/messaging-fixtures.ts";
import { added, passAll, promotional } from "../messages/own-message-fixtures.ts";
import { insertJob, insertPerson } from "../tryon-fixtures.ts";
import { FIGURES } from "./timed-pass.ts";

const later = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);
const run = (sql: string, ...values: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();

/** The try-on's flow, in force from `from`, with a wait of two hours and a message of ops' own after its result. */
async function withStepsAfter(from: Date): Promise<void> {
  const template = await added(promotional());
  await passAll(template);
  const steps = [
    { id: "result", kind: "message", template: "tryon_result_v1", goes: "any_time", late: "any", next: "two_hours" },
    { id: "two_hours", kind: "wait", until: { after: "trigger", by: { minutes: 120 } }, next: "more" },
    { id: "more", kind: "message", template, goes: "any_time", late: "any", next: "end" },
    { id: "end", kind: "end", outcome: "done" },
  ];
  const starts = [{ event: "tryon_done", often: "every_time" }];
  await run(
    `INSERT INTO flow_versions (flow_id, version, definition, live_at, published_at, engine)
     VALUES ('tryon', 2, ?1, ?2, ?2, ?3)`,
    JSON.stringify({ starts, only_for: [], leaves: [], steps }),
    from.toISOString(),
    ENGINE,
  );
}

async function sentNow() {
  await sendMessage({ db: env.DB, config: LOCAL_CONFIG, deps: fakeDependencies(), log, messageId: "m1" });
  return message();
}
async function minuteAt(now: Date): Promise<readonly string[]> {
  const pass = passOf({ db: env.DB, now, log: createLogger(), hours: 18, figures: FIGURES });
  return (await serveMadeFlows(env.DB, () => Promise.resolve(pass), await madeSources(env.DB))).messages;
}
const runs = async () =>
  (
    await env.DB.prepare(
      "SELECT event, COALESCE(on_step, step) AS step, outcome, subject_id FROM flow_runs WHERE flow_id = 'tryon'",
    ).all()
  ).results;

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  await insertPerson("p", "+919810000001", "Arjun Mehta");
  await aConsent("p", { purpose: "whatsapp_launches" });
  await insertJob({ id: "job", state: "ready", result_key: "results/job.png" });
  await run(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_id, state, queued_at)
     VALUES ('m1', ?1, 'p', 'tryon_result', 'job', 'queued', ?1)`,
    NOW.toISOString(),
  );
});

it("sends the message as it did, then does the steps after it in their time, once", async () => {
  await withStepsAfter(later(-1));
  expect(await sentNow()).toMatchObject({ state: "sent" });
  expect(await runs()).toEqual([{ event: "tryon_done", step: "two_hours", outcome: null, subject_id: "job" }]);
  expect(await minuteAt(later(1))).toEqual([]);
  expect(await minuteAt(later(2.1))).toHaveLength(1);
  expect(await minuteAt(later(2.2))).toEqual([]);
  expect(await runs()).toMatchObject([{ outcome: "done" }]);
});

it("takes on nobody whose message was written before the steps were published", async () => {
  await withStepsAfter(later(0.5));
  expect(await sentNow()).toMatchObject({ state: "sent" });
  expect(await runs()).toEqual([]);
});

it("takes on nobody while nothing follows the message", async () => {
  expect(await sentNow()).toMatchObject({ state: "sent" });
  expect(await runs()).toEqual([]);
});
