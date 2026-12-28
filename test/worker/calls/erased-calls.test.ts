// The calls of someone erased (src/domain/privacy/erasure.ts), the same on two providers.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eraseAndQueue } from "../../../src/domain/privacy/erasure.ts";
import { createLogger } from "../../../src/log.ts";
import type { CallingProvider } from "../../../src/providers/calling/index.ts";
import { captureLogs, fakeDependencies, fakeQueue, markDatabase, NOW } from "../basics.ts";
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

  it("keeps nothing of a call they are making to us, whichever of their numbers it is from, and leaves another's", async () => {
    const { provider } = make();
    const at = NOW.toISOString();
    const heard = (id: string, mobile: string | null) =>
      env.DB.prepare(
        "INSERT INTO calls_to_us (id, provider, provider_call_id, mobile_e164, heard_at, ask_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
      )
        .bind(id, provider.name, `theirs-${id}`, mobile, at)
        .run();
    await env.DB.prepare(
      "INSERT INTO second_numbers (mobile_e164, person_id, added_at) VALUES ('+919810000072', ?1, ?2)",
    )
      .bind(PERSON, at)
      .run();
    await heard("first", "+919810000071");
    await heard("second", "+919810000072");
    await heard("another", "+919810000073");
    await heard("hidden", null);
    await env.DB.prepare("UPDATE calls_to_us SET no_messages_at = ?1").bind(at).run();
    expect(await erase(provider)).not.toBeNull();
    const { results } = await env.DB.prepare(
      "SELECT id, mobile_e164, ask_at, settled_at, maybe_erased, no_messages_at AS said FROM calls_to_us ORDER BY id",
    ).all();
    expect(results).toEqual([
      { id: "another", mobile_e164: "+919810000073", ask_at: at, settled_at: null, maybe_erased: 0, said: at },
      { id: "first", mobile_e164: null, ask_at: null, settled_at: at, maybe_erased: 0, said: null },
      { id: "hidden", mobile_e164: null, ask_at: at, settled_at: null, maybe_erased: 1, said: at },
      { id: "second", mobile_e164: null, ask_at: null, settled_at: at, maybe_erased: 0, said: null },
    ]);
    const left = await env.DB.prepare("SELECT calls FROM erasure_follow_ups WHERE person_id = ?1")
      .bind(PERSON)
      .first("calls");
    expect((JSON.parse(String(left)) as string[]).sort()).toEqual([
      `${provider.name} theirs-first`,
      `${provider.name} theirs-second`,
    ]);
  });

  it("names to Care a call still to be read from a number they gave up, on this record or on one merged into it", async () => {
    const { provider } = make();
    const at = NOW.toISOString();
    const MERGED = "66666666-6666-4666-8666-6666666666d1";
    await insertPerson(MERGED, "+919810000074", "Rohan Mehta");
    await env.DB.prepare("UPDATE people SET merged_into = ?2, erased_at = ?3 WHERE id = ?1")
      .bind(MERGED, PERSON, at)
      .run();
    for (const [id, letGoBy] of [
      ["given-up", PERSON],
      ["of-merged", MERGED],
    ] as const)
      await env.DB.prepare(
        `INSERT INTO calls_to_us (id, provider, provider_call_id, mobile_e164, let_go_by, heard_at, ask_at, no_messages_at)
         VALUES (?1, ?2, ?1, '+919810000075', ?3, ?4, ?4, ?4)`,
      )
        .bind(id, provider.name, letGoBy, at)
        .run();
    expect(await erase(provider)).not.toBeNull();
    const left = await env.DB.prepare("SELECT calls FROM erasure_follow_ups WHERE person_id = ?1")
      .bind(PERSON)
      .first("calls");
    expect((JSON.parse(String(left)) as string[]).sort()).toEqual([
      `${provider.name} given-up`,
      `${provider.name} of-merged`,
    ]);
    const { results } = await env.DB.prepare(
      "SELECT id FROM calls_to_us WHERE settled_at IS NULL OR let_go_by IS NOT NULL OR no_messages_at IS NOT NULL",
    ).all();
    expect(results).toEqual([]);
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
