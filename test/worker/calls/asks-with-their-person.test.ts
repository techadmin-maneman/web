// What Growth decided about someone's number goes with them: erased, in the copy of their data, and merged
// (docs/decisions/0447-who-may-be-called.md).

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { decideAsk } from "../../../src/domain/calls/decide-ask.ts";
import { mayRingSql } from "../../../src/domain/calls/who-may-be-called.ts";
import { readPersonData } from "../../../src/domain/privacy/data-export.ts";
import { eraseAndQueue } from "../../../src/domain/privacy/erasure.ts";
import { createLogger } from "../../../src/log.ts";
import { fakeDependencies, fakeQueue } from "../basics.ts";
import { merge } from "../merging/merged.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { after, NOW, PERSON, someoneAskedAbout } from "./someone-to-call.ts";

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

it("stands for the record kept, where the yes was for its number", async () => {
  await insertPerson(OTHER, "+919810000063", "Karan Bhatia");
  await merge(PERSON, OTHER);
  expect(await mayRing(PERSON)).toBe(1);
});
