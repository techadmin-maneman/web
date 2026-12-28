// Whom a call made to us is left to where its caller, their record or their number changes, or a follow-up would not be
// seen (src/domain/calls/settling-calls.ts): read to the end, by the board's own queries and after an erasure.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { CALLS_NOT_KNOWN } from "../../../src/domain/calls/call-tasks.ts";
import { LEAD_QUEUES } from "../../../src/domain/leads/lead-tasks.ts";
import { removeSecondNumber } from "../../../src/domain/merging/second-number.ts";
import { mayBeCalledSql } from "../../../src/domain/messages/call-stops.ts";
import { eraseAndQueue } from "../../../src/domain/privacy/erasure.ts";
import { createLogger } from "../../../src/log.ts";
import { captureLogs, fakeDependencies, fakeQueue, markDatabase } from "../basics.ts";
import { aVisit } from "../fixtures/index.ts";
import { askToChange, confirmChange, merge } from "../merging/merged.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { askedForPerson, lineToUs, named, over, SILENT } from "./line-to-us.ts";
import { after, MOBILE, PERSON, run } from "./someone-to-call.ts";

const SECOND = "+919810000064";
const NEW = "+919810000073";

let line = lineToUs();
beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await insertPerson(PERSON, MOBILE, "Karan Bhatia");
  await run(
    "INSERT INTO second_numbers (mobile_e164, person_id, added_at) VALUES (?1, ?2, '2026-10-01')",
    SECOND,
    PERSON,
  );
  line = lineToUs();
});

const all = async (sql: string) => (await env.DB.prepare(sql).all()).results;
const calls = () =>
  all("SELECT person_id, made_to_us, state, result, seconds, passed, told_problem FROM calls ORDER BY rowid");
const leads = () => all("SELECT person_id FROM leads");
const tasks = async (sql: string) =>
  (await env.DB.prepare(sql).all<{ person_id: string | null; due_by: string | null }>()).results;
const intake = () => all("SELECT mobile_e164, ask_at, settled_at IS NOT NULL AS settled FROM calls_to_us");
const followUps = () => all("SELECT person_id, at FROM lead_follow_ups");
const stops = () => all("SELECT person_id FROM call_stops");
const SETTLED = [{ mobile_e164: null, ask_at: null, settled: 1 }];

/** One call from a number, over and settled. */
async function called(from: string | null, more: Parameters<typeof over>[0] = {}) {
  line.calls.set("theirs", over({ from, ...more }));
  await line.rings("theirs", from);
  return line.settles(3);
}

describe("a time to call back asked for by a lead with a visit booked", () => {
  const onTheBoard = async () => {
    const queue = LEAD_QUEUES.find(({ group }) => group === "lead_follow_up");
    const from = { newLeadsFrom: "2026-01-01", tomorrowStarts: "2026-10-20T18:30:00.000Z" };
    const { results } = await env.DB.prepare(queue?.sql ?? "")
      .bind(...(queue?.binds?.(from) ?? []))
      .all();
    return { followUps: results.length, care: await askedForPerson() };
  };

  it.each(["call_later", "done"] as const)(
    "is a task of Care's, as no follow-up of theirs is shown: %s",
    async (result) => {
      await run(
        "INSERT INTO leads (id, person_id, created_at, source, request_id) VALUES ('l-1', ?1, '2026-10-01', 'form', 'r')",
        PERSON,
      );
      await aVisit({ person_id: PERSON, type: "consultation", status: "scheduled" });
      await called(MOBILE, { result, told: { day: "2026-10-06", time: "16:30" } });
      expect(await onTheBoard()).toMatchObject({ followUps: 0, care: [{ due_by: "2026-10-06T11:00:00.000Z" }] });
    },
  );

  it("is their follow-up where none is", async () => {
    await run(
      "INSERT INTO leads (id, person_id, created_at, source, request_id) VALUES ('l-1', ?1, '2026-10-01', 'form', 'r')",
      PERSON,
    );
    await called(MOBILE, { result: "call_later", told: { day: "2026-10-06", time: "16:30" } });
    expect(await onTheBoard()).toEqual({ followUps: 1, care: [] });
  });
});

describe("a call passed to Care whom nobody took", () => {
  it.each([
    ["a new number", NEW],
    ["somebody we know", MOBILE],
  ])("leaves them a task whatever else it was read as: %s", async (_, from) => {
    await called(from, { passed: "missed", result: "done" });
    expect(await calls()).toMatchObject([{ result: "asked_for_person", passed: "missed" }]);
    expect(await askedForPerson()).toHaveLength(1);
  });

  it("leaves none where they asked us to stop on it", async () => {
    await called(MOBILE, { passed: "missed", result: "asked_not_to_be_called" });
    expect([await askedForPerson(), (await stops()).length]).toEqual([[], 1]);
  });
});

describe("a call nobody could read, of somebody who once asked us to stop", () => {
  const stopped = (at: string) =>
    run("INSERT INTO call_stops (id, person_id, source, at) VALUES ('s-1', ?1, 'told_staff', ?2)", ...[PERSON, at]);

  it("is Care's to ask about, as they have rung us since", async () => {
    await stopped("2026-10-01T06:00:00.000Z");
    await called(MOBILE, { result: "failed" });
    expect(await all(CALLS_NOT_KNOWN)).toMatchObject([{ person_id: PERSON }]);
  });

  it("is nobody's once they ask it again", async () => {
    await called(MOBILE, { result: "failed" });
    await stopped(after(30).toISOString());
    expect(await all(CALLS_NOT_KNOWN)).toEqual([]);
  });
});

it("keeps a stop said on a call whose record is merged as it is settled, on the record that stands", async () => {
  const KEPT = "66666666-6666-4666-8666-6666666666c8";
  await insertPerson(KEPT, NEW, "Karan B");
  line.calls.set("theirs", over({ from: MOBILE, result: "asked_not_to_be_called" }));
  await line.rings("theirs", MOBILE);
  let isMerged = false;
  // The merge comes in after the call's person is found, and before anything of the call is written.
  const db = new Proxy(env.DB, {
    get: (real, key: keyof D1Database) =>
      key === "batch"
        ? async (statements: D1PreparedStatement[]) => {
            if (!isMerged) expect(await merge(KEPT, PERSON, after(2))).toBe("merged");
            isMerged = true;
            return real.batch(statements);
          }
        : (real[key] as (...given: unknown[]) => unknown).bind(real),
  });
  await line.settles(3, line.provider, db);
  await line.settles(8);
  expect([await stops(), await calls()]).toMatchObject([[{ person_id: KEPT }], [{ person_id: KEPT }]]);
  expect(await all(`SELECT ${mayBeCalledSql(`'${KEPT}'`)} AS may`)).toEqual([{ may: 0 }]);
  expect(await intake()).toEqual(SETTLED);
});

describe("a call from a number they gave up before it was read", () => {
  const audit = { actor: { kind: "staff", id: "neha@example.com" }, requestId: "r" } as const;
  const LETS_GO = [
    [
      "their own, changed for another",
      MOBILE,
      async () => {
        await askToChange("n-1", PERSON, NEW, after(0));
        await confirmChange("n-1", after(1));
      },
    ],
    [
      "a second one, taken off",
      SECOND,
      () => removeSecondNumber(env.DB, { ...audit, personId: PERSON, mobileE164: SECOND, now: after(1) }),
    ],
  ] as const;
  const said = { transcript: named("Karan"), saidName: "Karan", told: { day: "2026-10-09" } } as const;

  it.each(LETS_GO)("is theirs still, and makes nobody new: %s", async (_, from, letsGo) => {
    line.calls.set("theirs", over({ from, ...said }));
    await line.rings("theirs", from);
    await letsGo();
    await line.settles(3);
    expect([await calls(), await leads(), await intake()]).toMatchObject([[{ person_id: PERSON }], [], SETTLED]);
    expect(await all("SELECT let_go_by FROM calls_to_us")).toEqual([{ let_go_by: null }]);
  });

  it.each(
    LETS_GO.flatMap((way) =>
      (["done", "asked_not_to_be_called", "hung_up"] as const).map((as) => [...way, as] as const),
    ),
  )("is theirs where they give it up while the provider is answering: %s, %4$s", async (_, from, letsGo, as) => {
    const heard =
      as === "hung_up" ? { transcript: SILENT, seconds: 3, result: "failed" as const } : { ...said, result: as };
    line.calls.set("theirs", over({ from, ...heard }));
    await line.rings("theirs", from);
    line.asRead = async () => {
      line.asRead = () => Promise.resolve();
      await letsGo();
    };
    await line.settles(3);
    expect([await calls(), await leads(), await stops()]).toEqual([[], [], []]);
    await line.settles(6);
    expect([await calls(), await leads(), await intake()]).toMatchObject([
      [{ person_id: PERSON, result: as }],
      [],
      SETTLED,
    ]);
    expect(await stops()).toEqual(as === "asked_not_to_be_called" ? [{ person_id: PERSON }] : []);
  });

  it.each(LETS_GO)(
    "makes nobody new where its number is learnt only after it, and is Care's to ask about: %s",
    async (_, from, letsGo) => {
      line.calls.set("theirs", over({ from, at: after(0), ...said }));
      await letsGo();
      line.listed = [{ id: "theirs", mobileE164: from, at: after(0) }];
      await run(
        "INSERT OR IGNORE INTO call_agents (kind_id, provider, agent_id) VALUES ('calls_to_us', 'bolna', 'agent-1')",
      );
      await line.looks(2);
      await line.settles(3);
      expect([await calls(), await leads(), await intake()]).toEqual([[], [], SETTLED]);
      expect(await tasks(CALLS_NOT_KNOWN)).toMatchObject([{ person_id: null }]);
    },
  );

  it.each(LETS_GO)("is kept nowhere once they are erased, and is named to be deleted: %s", async (_, from, letsGo) => {
    line.calls.set("theirs", over({ from, ...said }));
    await line.rings("theirs", from);
    await letsGo();
    const { payments, alertOnce } = fakeDependencies();
    const erasure = {
      audit: { ...audit, surface: "ops", action: "person.erase", subject: { kind: "person", id: PERSON } },
      ...{ payments, alertOnce, calling: null, requestId: "r", now: after(2), log: createLogger() },
    } as const;
    expect(await eraseAndQueue({ ...env, CRM_QUEUE: fakeQueue() }, PERSON, erasure)).not.toBeNull();
    await line.settles(3);
    expect([await calls(), await leads(), await followUps(), await intake()]).toEqual([[], [], [], SETTLED]);
    expect(await all("SELECT name FROM people WHERE erased_at IS NULL")).toEqual([]);
    expect(await all("SELECT calls FROM erasure_follow_ups")).toEqual([{ calls: '["bolna theirs"]' }]);
  });
});
