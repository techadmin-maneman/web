// A message that goes at once and was switched off in its flow, or its whole flow off (src/domain/flows/switched-off.ts):
// it is left unsent as it comes to be sent, by the version in force alone, and what is locked goes whatever is switched.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { ENGINE } from "../../../src/policy/flows.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { captureLogs, fakeDependencies, LOCAL_CONFIG, markDatabase, NOW } from "../basics.ts";
import { log, message } from "../messages/messaging-fixtures.ts";
import { insertJob, insertPerson } from "../tryon-fixtures.ts";

const run = (sql: string, ...values: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();
const flowOff = () => run("UPDATE flows SET is_on = 0 WHERE id = 'tryon'");
/** A second version of the try-on's flow with its message off, published or a draft. */
const stepOff = (published: string | null) =>
  run(
    `INSERT INTO flow_versions (flow_id, version, definition, live_at, published_at)
     SELECT 'tryon', 2, replace(definition, '"id":"result",', '"id":"result","off":true,'), ?1, ?1
     FROM flow_versions WHERE flow_id = 'tryon' AND version = 1`,
    published,
  );

/** What becomes of the try-on's result as it is sent. */
async function sentNow() {
  await sendMessage({ db: env.DB, config: LOCAL_CONFIG, deps: fakeDependencies(), log, messageId: "m1" });
  return message();
}
const LEFT = { state: "skipped", last_error: "switched off in its flow", sent_at: null };

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  await insertPerson("p", "+919810000001", "Arjun Mehta");
  await insertJob({ id: "job", state: "ready", result_key: "results/job.png" });
  await run(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_id, state, queued_at)
     VALUES ('m1', ?1, 'p', 'tryon_result', 'job', 'queued', ?1)`,
    NOW.toISOString(),
  );
});

it("is left unsent once its step is off in the version in force", async () => {
  await stepOff(NOW.toISOString());
  expect(await sentNow()).toMatchObject(LEFT);
});

it("goes while its step is off in a draft alone", async () => {
  await stepOff(null);
  expect(await sentNow()).toMatchObject({ state: "sent" });
});

it("goes while its step is off in a version of a later release alone", async () => {
  await stepOff(NOW.toISOString());
  await run("UPDATE flow_versions SET engine = ?1 WHERE flow_id = 'tryon' AND version = 2", ENGINE + 1);
  expect(await sentNow()).toMatchObject({ state: "sent" });
});

it("is left unsent while its flow is off", async () => {
  await flowOff();
  expect(await sentNow()).toMatchObject(LEFT);
});

it("goes where it was written before its flow went off, with whoever was in it left to finish", async () => {
  await flowOff();
  await run("UPDATE flows SET takes_until = ?1 WHERE id = 'tryon'", NOW.toISOString());
  expect(await sentNow()).toMatchObject(LEFT);
  await run("UPDATE outbound_messages SET state = 'queued', last_error = NULL WHERE id = 'm1'");
  await run("UPDATE flows SET takes_until = ?1 WHERE id = 'tryon'", new Date(NOW.getTime() + 1).toISOString());
  expect(await sentNow()).toMatchObject({ state: "sent" });
});

it("goes while a flow ops made with the same message is off", async () => {
  await run(
    `INSERT INTO flows (id, name, position, is_on, locked, step_locks, made_at, begins_at)
     VALUES ('ours', 'Ours', 90, 0, 0, '{}', ?1, ?1)`,
    NOW.toISOString(),
  );
  await run(
    `INSERT INTO flow_versions (flow_id, version, definition, live_at, published_at)
     SELECT 'ours', 1, definition, ?1, ?1 FROM flow_versions WHERE flow_id = 'tryon' AND version = 1`,
    NOW.toISOString(),
  );
  expect(await sentNow()).toMatchObject({ state: "sent" });
});

it("is still told of in the client's app, as with WhatsApp off", async () => {
  await stepOff(NOW.toISOString());
  await sentNow();
  const alerts = await env.DB.prepare("SELECT kind, subject_id FROM client_app_alerts WHERE person_id = 'p'").all();
  expect(alerts.results).toEqual([{ kind: "tryon_result", subject_id: "job" }]);
});

it.each([
  ["its step is locked", `UPDATE flows SET step_locks = '{"result":"all"}' WHERE id = 'tryon'`],
  ["its flow is locked", "UPDATE flows SET locked = 1 WHERE id = 'tryon'"],
])("goes whatever is switched off where %s", async (_, lock) => {
  await run(lock);
  await flowOff();
  await stepOff(NOW.toISOString());
  expect(await sentNow()).toMatchObject({ state: "sent" });
});

it("goes where a run wrote it, whose client goes on by the version they started on", async () => {
  await run(
    `INSERT INTO flow_runs (id, flow_id, version, person_id, subject_kind, subject_id, event, counted_from, moment_at, started_at)
     VALUES ('r1', 'tryon', 1, 'p', 'tryon_job', 'job', 'tryon_done', ?1, ?1, ?1)`,
    NOW.toISOString(),
  );
  await run("UPDATE outbound_messages SET flow_run_id = 'r1', flow_step = 'result' WHERE id = 'm1'");
  await stepOff(NOW.toISOString());
  expect(await sentNow()).toMatchObject({ state: "sent" });
});
