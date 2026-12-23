// The calls of someone erased (src/domain/privacy/erasure.ts), the same on two providers.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eraseAndQueue } from "../../../src/domain/privacy/erasure.ts";
import { createLogger } from "../../../src/log.ts";
import type { CallingProvider } from "../../../src/providers/calling/index.ts";
import { captureLogs, fakeDependencies, fakeQueue, markDatabase, NOW } from "../helpers.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { LINES } from "./two-providers.ts";

const PERSON = "55555555-5555-4555-8555-5555555555c9";

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await insertPerson(PERSON, "+919810000071", "Nikhil Suri");
});

const aCall = (id: string, state: string, provider: string | null, tries = 1, theirs: string | null = `theirs-${id}`) =>
  env.DB.prepare(
    `INSERT INTO calls (id, person_id, flow_id, flow_step, flow_version, state, tries, tries_most, due_at, provider,
       provider_call_id, placed_at, result, created_at)
     VALUES (?1, ?2, 'credits', 'first', 1, ?3, ?6, 10, ?4, ?5, ?7, ?4, 'done', ?4)`,
  )
    .bind(id, PERSON, state, NOW.toISOString(), provider, tries, theirs)
    .run();

const audit = {
  surface: "ops",
  actor: { kind: "system", id: "test" },
  action: "person.erase",
  subject: { kind: "person", id: PERSON },
  requestId: null,
} as const;

const erase = (calling: CallingProvider, db = env.DB) => {
  const { payments, alertOnce } = fakeDependencies();
  const options = { audit, payments, alertOnce, calling, requestId: "r", now: NOW, log: createLogger() };
  return eraseAndQueue({ ...env, DB: db, CRM_QUEUE: fakeQueue() }, PERSON, options);
};

describe.each(LINES)("someone erased, called by %s", (_name, make) => {
  it("has each call still with the provider stopped, and no other", async () => {
    const { provider } = make();
    const stop = vi.spyOn(provider, "stop");
    await aCall("open", "placed", provider.name);
    await aCall("over", "ended", provider.name);
    await aCall("elsewhere", "placed", "another");
    expect(await erase(provider)).not.toBeNull();
    expect(stop.mock.calls).toEqual([["theirs-open"]]);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM calls").first("n")).toBe(0);
  });

  it("has a call stopped that was placed as the erasure was about to be written", async () => {
    const { provider } = make();
    const stop = vi.spyOn(provider, "stop");
    await aCall("late", "placing", provider.name);
    const db = {
      prepare: (sql: string) => env.DB.prepare(sql),
      batch: async (statements: D1PreparedStatement[]) => {
        await env.DB.prepare("UPDATE calls SET state = 'placed' WHERE id = 'late'").run();
        return env.DB.batch(statements);
      },
    } as unknown as D1Database;
    expect(await erase(provider, db)).not.toBeNull();
    expect(stop.mock.calls).toEqual([["theirs-late"]]);
  });

  it("leaves Care every call the provider was asked for, to have its own copy deleted", async () => {
    const { provider } = make();
    const last = (made: number) => Array.from({ length: made }, (_, at) => `${provider.name} most.${String(at + 1)}`);
    await aCall("once", "ended", provider.name);
    await aCall("most", "ended", provider.name, 10, null);
    await aCall("thrice", "due", provider.name, 3);
    await aCall("never", "due", null, 0, null);
    await erase(provider);
    const kept = await env.DB.prepare("SELECT calls FROM erasure_follow_ups WHERE person_id = ?1")
      .bind(PERSON)
      .first("calls");
    expect((JSON.parse(String(kept)) as string[]).sort()).toEqual(
      [
        ...last(10),
        `${provider.name} theirs-once`,
        `${provider.name} thrice.1`,
        `${provider.name} thrice.2`,
        `${provider.name} theirs-thrice`,
      ].sort(),
    );
  });
});
