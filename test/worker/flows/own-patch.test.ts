// The nudge days after an own patch welcome as the engine sends it (src/domain/flows/own-patch.ts): held while they do
// not agree or have a visit booked and sent once neither holds, once after a merge, on the day ops set as it stands, and
// seen by the sender of the release before. When it goes is held in test/worker/messages/own-patch-messages.test.ts.
// NOW is Monday 21 September 2026, 12 noon in India. Every number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { aConsent, aPerson, aVisit } from "../fixtures/index.ts";
import { fakeDependencies, markDatabase, NOW } from "../basics.ts";
import { config, log } from "../messages/visit-messages-fixtures.ts";
import { words } from "../messages/wording-fixtures.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { opsPublish } from "./edits.ts";
import { nudgeOwnPatch } from "./timed-pass.ts";

const PERSON = "99999999-9999-4999-8999-999999999999";
const HOUR = 3_600_000;
const MSG91 = { authKey: "key", integratedNumber: "919800000000", webhookToken: null };
/** 6 pm in India so many days after the welcome, and so many hours after that. */
const evening = (days: number, hours = 0) => new Date(Date.parse("2026-09-21T12:30:00Z") + (days * 24 + hours) * HOUR);

const run = (sql: string, ...values: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();
const agrees = (granted: number, at: Date) =>
  aConsent(PERSON, {
    purpose: "whatsapp_launches",
    notice_version: "whatsapp-launches-v1",
    granted,
    created_at: at.toISOString(),
  });
const welcomed = (id: string, person: string, state = "sent") =>
  run(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
     VALUES (?1, ?2, ?3, 'own_patch_welcome', 'person', ?3, ?4, ?2)`,
    id,
    NOW.toISOString(),
    person,
    state,
  );
const wears = (person: string) =>
  run(
    "INSERT INTO current_patches (id, person_id, kind, recorded_at) VALUES (?1, ?1, 'mono', ?2)",
    person,
    NOW.toISOString(),
  );

beforeEach(async () => {
  await markDatabase();
  await aPerson({ id: PERSON, mobile_e164: "+919810000091" });
  await agrees(1, NOW);
  await wears(PERSON);
});

describe("the own patch nudge", () => {
  it("is held while they do not agree, with nothing written, and goes that evening once they do", async () => {
    await welcomed("w1", PERSON);
    await agrees(0, evening(1));
    expect(await nudgeOwnPatch(evening(3), 3, 18)).toEqual([]);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM flow_steps_done").first("n")).toBe(0);
    await agrees(1, evening(3, 0.5));
    expect(await nudgeOwnPatch(evening(3, 1), 3, 18)).toHaveLength(1);
  });

  it("goes once a service booked in between is called off", async () => {
    await welcomed("w1", PERSON);
    await aVisit({ id: "booked", person_id: PERSON, type: "service", tier: "own_patch", status: "scheduled" });
    expect(await nudgeOwnPatch(evening(3), 3, 18)).toEqual([]);
    await run("UPDATE appointments SET status = 'cancelled'");
    expect(await nudgeOwnPatch(evening(3, 1), 3, 18)).toHaveLength(1);
  });

  it("goes on the day ops set as it stands, though it was changed for an evening", async () => {
    await welcomed("w1", PERSON);
    expect(await nudgeOwnPatch(evening(3), 5, 18)).toEqual([]);
    expect(await nudgeOwnPatch(evening(4), 3, 18)).toEqual([]);
    expect(await nudgeOwnPatch(evening(5), 5, 18)).toHaveLength(1);
  });

  it.each([
    ["It is yours today.", "it fell due the day before"],
    ["It is yours.", null],
  ])("in words of ops' own, due once the hours are over, says no day the wait made untrue: %s", async (said, why) => {
    await opsPublish("own", (flow) => ({
      ...flow,
      steps: flow.steps.map((step) => {
        if (step.id !== "few_days" || step.kind !== "wait")
          return step.kind === "message" && step.late === "same_day" ? { ...step, goes: "any_time" as const } : step;
        return { ...step, until: { ...step.until, by: { days: 3 }, at: "21:00" } as typeof step.until };
      }),
    }));
    await welcomed("w1", PERSON);
    const morning = evening(4, -9);
    const [messageId = ""] = await nudgeOwnPatch(morning, 3, 18);
    const buttons = '[{"kind":"stop","label":"Stop messages"}]';
    const name = await words({ message: "own_patch_nudge_v1", category: "marketing", buttons });
    await run("UPDATE message_wording_texts SET body = body || ' ' || ?1", said);
    const deps = fakeDependencies({ now: () => morning });
    await sendMessage({ db: env.DB, config: config({ msg91: MSG91 }), deps, log, messageId });
    const sent = env.DB.prepare(
      "SELECT template_version AS words, last_error AS why FROM outbound_messages WHERE id = ?1",
    );
    expect(await sent.bind(messageId).first()).toEqual({ words: why === null ? name : null, why });
  });

  it("goes once to a client merged with another who was welcomed that day, about the one kept", async () => {
    const other = (await aPerson({ mobile_e164: "+919810000092" })).id ?? "";
    await welcomed("w1", PERSON);
    await welcomed("w2", other);
    await nudgeOwnPatch(evening(3, -1), 3, 17); // both runs begun, the other held: they wear nothing
    await run("DELETE FROM outbound_messages WHERE kind = 'own_patch_nudge'");
    await run("DELETE FROM flow_steps_done");
    await run("UPDATE flow_runs SET ended_at = NULL, outcome = NULL");
    await run("UPDATE outbound_messages SET person_id = ?1", PERSON);
    await run("UPDATE flow_runs SET person_id = ?1", PERSON);
    expect(await nudgeOwnPatch(evening(3), 3, 18)).toHaveLength(1);
    expect(await nudgeOwnPatch(evening(3, 1), 3, 18)).toEqual([]);
    const about = await env.DB.prepare("SELECT subject_id FROM outbound_messages WHERE kind = 'own_patch_nudge'").all();
    expect(about.results).toEqual([{ subject_id: PERSON }]);
  });

  it("is about the client kept where only the one merged into them was welcomed", async () => {
    const other = (await aPerson({ mobile_e164: "+919810000092" })).id ?? "";
    await welcomed("w2", other);
    expect(await nudgeOwnPatch(evening(3), 3, 18)).toEqual([]); // begun, and held: they wear nothing
    await run("UPDATE outbound_messages SET person_id = ?1", PERSON);
    await run("UPDATE flow_runs SET person_id = ?1", PERSON);
    expect(await nudgeOwnPatch(evening(3, 1), 3, 18)).toHaveLength(1);
    const about = env.DB.prepare("SELECT subject_id FROM outbound_messages WHERE kind = 'own_patch_nudge'");
    expect(await about.first("subject_id")).toBe(PERSON);
  });

  it("follows each welcome of a client merged by what came of that one", async () => {
    const other = (await aPerson({ mobile_e164: "+919810000092" })).id ?? "";
    await welcomed("w1", PERSON);
    await welcomed("w2", other, "failed");
    await run("UPDATE outbound_messages SET created_at = ?1 WHERE id = 'w2'", evening(1).toISOString());
    await run("UPDATE outbound_messages SET person_id = ?1", PERSON);
    expect(await nudgeOwnPatch(evening(4), 3, 18)).toEqual([]); // the first one's day has passed, the second failed
  });

  it("goes to one with a record of how they heard of us, and to nobody lost", async () => {
    await welcomed("w1", PERSON);
    await run(
      "INSERT INTO person_attribution (person_id, lost_reason, lost_at, updated_at) VALUES (?1, 'price', ?2, ?2)",
      PERSON,
      NOW.toISOString(),
    );
    expect(await nudgeOwnPatch(evening(3), 3, 18)).toEqual([]);
    await run("UPDATE person_attribution SET lost_reason = NULL, lost_at = NULL");
    expect(await nudgeOwnPatch(evening(3, 1), 3, 18)).toHaveLength(1);
  });

  it("goes to nobody erased, before its run begins or after", async () => {
    const begun = () => env.DB.prepare("SELECT COUNT(*) AS n FROM flow_runs").first("n");
    await welcomed("w1", PERSON);
    await run("UPDATE people SET erased_at = ?1", NOW.toISOString());
    expect(await nudgeOwnPatch(evening(3), 3, 18)).toEqual([]);
    expect(await begun()).toBe(0);
    await run("UPDATE people SET erased_at = NULL");
    await agrees(0, evening(1));
    expect(await nudgeOwnPatch(evening(3, 1), 3, 18)).toEqual([]);
    expect(await begun()).toBe(1);
    await agrees(1, evening(3, 1.5));
    await run("UPDATE people SET erased_at = ?1", NOW.toISOString());
    expect(await nudgeOwnPatch(evening(3, 2), 3, 18)).toEqual([]);
  });

  it("is not sent after a welcome still to go, or that failed", async () => {
    await welcomed("w1", PERSON, "queued");
    expect(await nudgeOwnPatch(evening(3), 3, 18)).toEqual([]);
    await run("UPDATE outbound_messages SET state = 'failed'");
    expect(await nudgeOwnPatch(evening(3, 1), 3, 18)).toEqual([]);
  });

  it("is seen by the sender of the release before, and one that sender wrote is counted", async () => {
    await welcomed("w1", PERSON);
    await nudgeOwnPatch(evening(3), 3, 18);
    const sentOnce = "SELECT COUNT(*) AS n FROM outbound_messages WHERE person_id = ?1 AND kind = 'own_patch_nudge'";
    expect(await env.DB.prepare(sentOnce).bind(PERSON).first("n")).toBe(1);
    await run("DELETE FROM flow_steps_done");
    await run("UPDATE outbound_messages SET flow_run_id = NULL, flow_step = NULL");
    await run("DELETE FROM flow_runs");
    expect(await nudgeOwnPatch(evening(3, 1), 3, 18)).toEqual([]);
  });
});
