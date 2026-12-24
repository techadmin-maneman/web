// What Growth decided about someone's number goes with them: erased, in the copy of their data, and merged
// (docs/decisions/0446-who-may-be-called.md).

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { decideAsk } from "../../../src/domain/calls/decide-ask.ts";
import { mayRingSql } from "../../../src/domain/calls/who-may-be-called.ts";
import { signInWithSecond } from "../../../src/domain/clients/people.ts";
import { readPersonData } from "../../../src/domain/privacy/data-export.ts";
import { eraseAndQueue } from "../../../src/domain/privacy/erasure.ts";
import { createLogger } from "../../../src/log.ts";
import { fakeDependencies, fakeQueue } from "../basics.ts";
import { merge } from "../merging/merged.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { after, NOW, PERSON, run, someoneAskedAbout } from "./someone-to-call.ts";

const OTHER = "55555555-5555-4555-8555-5555555555c3";

beforeEach(async () => {
  await someoneAskedAbout();
  await decideAsk(env.DB, {
    id: "a-1",
    answer: "call",
    actor: { kind: "staff", id: "neha@example.com" },
    requestId: "yes",
    now: after(1),
  });
});

const asks = async () => (await env.DB.prepare("SELECT person_id, outcome FROM call_asks").all()).results;
const mayRing = (id: string) =>
  env.DB.prepare(`SELECT ${mayRingSql("p")} AS may FROM people p WHERE p.id = ?1`)
    .bind(id)
    .first("may");

it("is erased with them", async () => {
  const { payments, alertOnce, calling } = fakeDependencies();
  const audit = {
    surface: "ops",
    actor: { kind: "system", id: "test" },
    action: "person.erase",
    subject: { kind: "person", id: PERSON },
    requestId: null,
  } as const;
  const options = { audit, payments, alertOnce, calling, requestId: "r", now: NOW, log: createLogger() };
  expect(await eraseAndQueue({ ...env, CRM_QUEUE: fakeQueue() }, PERSON, options)).not.toBeNull();
  expect(await asks()).toEqual([]);
});

it("is in the copy of their data, without who decided", async () => {
  const held = await readPersonData(env.DB, env.BACKUPS, PERSON);
  expect(held.call_asks).toEqual([
    {
      name: expect.any(String) as string,
      asked_at: NOW.toISOString(),
      outcome: "call",
      ended_at: after(1).toISOString(),
    },
  ]);
});

it("passes to the record kept, whose own number the yes was not for", async () => {
  await insertPerson(OTHER, "+919810000063", "Karan Bhatia");
  expect(await mayRing(PERSON)).toBe(1);
  await merge(OTHER, PERSON);
  expect(await asks()).toEqual([{ person_id: OTHER, outcome: "call" }]);
  expect(await mayRing(OTHER)).toBe(0);
});

/** A code proved the number of the record `id`, kept on a lead as the site keeps it. */
async function codeProved(id: string): Promise<void> {
  await run(
    `INSERT INTO leads (id, person_id, created_at, source, loss_extent, request_id, number_proved_at)
     VALUES ('proved-' || ?1, ?1, ?2, 'form', 'crown', 'proved-' || ?1, ?2)`,
    id,
    NOW.toISOString(),
  );
}
const signsIn = (id: string, session: string) =>
  run(
    `INSERT INTO sessions (id, subject_kind, subject_id, created_at, last_seen_at, expires_at)
     VALUES (?1, 'client', ?2, ?3, ?3, '2099-01-01T00:00:00.000Z')`,
    session,
    id,
    NOW.toISOString(),
  );

it("does not take the proof of a record merged into theirs for their own number's", async () => {
  await run("DELETE FROM call_asks");
  await insertPerson(OTHER, "+919810000063", "Karan Bhatia");
  await codeProved(OTHER);
  await signsIn(OTHER, "theirs");
  expect([await mayRing(PERSON), await mayRing(OTHER)]).toEqual([0, 1]);
  await merge(PERSON, OTHER);
  expect(await mayRing(PERSON)).toBe(0);
});

it("keeps a proof that goes with the number, though a record not proved is merged into theirs", async () => {
  await run("DELETE FROM call_asks");
  await insertPerson(OTHER, "+919810000063", "Karan Bhatia");
  await signsIn(OTHER, "own");
  await merge(OTHER, PERSON);
  expect(await mayRing(OTHER)).toBe(1);
  await run("UPDATE sessions SET revoked_at = ?1", NOW.toISOString());
  expect(await mayRing(OTHER)).toBe(0);
  await run(
    "INSERT INTO conversations (id, mobile_e164, person_id, state, last_inbound_at, last_message_at, opened_at, created_at, updated_at) VALUES ('chat', '+919810000063', ?1, 'open', ?2, ?2, ?2, ?2, ?2)",
    OTHER,
    NOW.toISOString(),
  );
  expect(await mayRing(OTHER)).toBe(1);
});

it("does not take the proof of a number they gave up for the second one they sign in with", async () => {
  await run("DELETE FROM call_asks");
  await insertPerson(OTHER, "+919810000063", "Karan Bhatia");
  await codeProved(PERSON);
  await merge(PERSON, OTHER);
  await run("UPDATE people SET mobile_e164 = 'released:' || id WHERE id = ?1", PERSON);
  await env.DB.batch(signInWithSecond(env.DB, PERSON));
  expect(await env.DB.prepare("SELECT mobile_e164 FROM people WHERE id = ?1").bind(PERSON).first("mobile_e164")).toBe(
    "+919810000063",
  );
  expect(await mayRing(PERSON)).toBe(0);
});

it("stands for the record kept, where the yes was for its number", async () => {
  await insertPerson(OTHER, "+919810000063", "Karan Bhatia");
  await merge(PERSON, OTHER);
  expect(await mayRing(PERSON)).toBe(1);
});
