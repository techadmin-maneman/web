// How the calls made to us are found in the provider's list (src/domain/calls/calls-heard.ts), however late and however many,
// and what may change between a call being read and being written down.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { versionsInCalls } from "../../../src/domain/calls/call-agents.ts";
import { CALLS_NOT_KNOWN } from "../../../src/domain/calls/call-tasks.ts";
import { lostStatements } from "../../../src/domain/leads/lead-stages.ts";
import { toldToStop } from "../../../src/domain/messages/stop-messages.ts";
import { callsToUsLines } from "../../../src/domain/timeline/call-lines.ts";
import { captureLogs, markDatabase } from "../basics.ts";
import { aVisit } from "../fixtures/index.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { askedForPerson, lineToUs, over } from "./line-to-us.ts";
import { approve } from "./made-up-agents.ts";
import { after, NOW, MOBILE, PERSON, run } from "./someone-to-call.ts";

const DAY = 24 * 60;
let line = lineToUs();
beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await run("DELETE FROM call_agents WHERE kind_id = 'calls_to_us'");
  await run("INSERT INTO call_agents (kind_id, provider, agent_id) VALUES ('calls_to_us', 'bolna', 'agent-1')");
  line = lineToUs();
});
const all = async <Row>(sql: string) => (await env.DB.prepare(sql).all<Row>()).results;
const place = async () =>
  (await all<{ heard_to: string | null }>("SELECT heard_to FROM call_agents WHERE agent_id = 'agent-1'"))[0]?.heard_to;
const found = async () => (await all("SELECT id FROM calls_to_us")).length;
/** So many calls, evenly apart from one minute to another. */
const lists = (count: number, from: number, to: number) =>
  Array.from({ length: count }, (_, nth) => ({
    ...{ id: `${String(from)}-${String(nth)}`, mobileE164: null, at: after(from + ((to - from) * nth) / count) },
  }));

describe("the place a look got to", () => {
  it("moves by a day at most, until a week behind is caught up", async () => {
    await run("UPDATE call_agents SET heard_to = ?1 WHERE agent_id = 'agent-1'", after(-7 * DAY).toISOString());
    line.listed = lists(7, -7 * DAY + 10, 0);
    let looks = 0;
    while ((await place()) !== after(0).toISOString() && looks < 20) {
      expect(await line.looks(0)).toBe("looked");
      looks += 1;
    }
    expect([looks, await found()]).toEqual([8, 7]);
  });

  it("moves by half where a day has more calls than a look reads, and has them all by the next", async () => {
    line.listed = lists(300, -DAY + 1, 0);
    expect(await line.looks(0)).toBe("looked");
    expect(await place()).toBe(after(-DAY / 2).toISOString());
    expect(await line.looks(15)).toBe("looked");
    expect([await place(), await found()]).toEqual([after(15).toISOString(), 300]);
  });

  it("stays where a quarter of a day has more, keeps what was read, and says so after an hour", async () => {
    line.listed = lists(600, -DAY + 1, -DAY + 5 * 60);
    expect(await line.looks(0)).toBe("later");
    expect([await place(), await found()]).toEqual([null, 250]);
    expect(await line.looks(45)).toBe("later");
    expect(await line.looks(60)).toBe("failing");
  });

  it.each([
    ["its second page cannot be read", 100],
    ["the minute has one ask left", 1],
  ])("stays where %s, and the next look has all of it", async (_, asks) => {
    line.listed = lists(80, -DAY + 1, 0);
    const provider = { ...line.provider };
    line.provider.heard = (asked) => (asks > 1 && asked.page === 2 ? Promise.resolve(null) : provider.heard(asked));
    expect(await line.looks(0, asks)).toBe("later");
    expect([await place(), await found()]).toEqual([null, 50]);
    line.provider.heard = (asked) => provider.heard(asked);
    expect(await line.looks(15)).toBe("looked");
    expect([await place(), await found()]).toEqual([after(0).toISOString(), 80]);
  });

  it("stays where the first look began, until one gets through", async () => {
    line.listed = [60, 29 * 60].map((at) => ({ id: `at-${String(at)}`, mobileE164: null, at: after(at) }));
    line.isListDown = true;
    for (let at = 0; at < 30 * 60; at += 60) await line.looks(at);
    line.isListDown = false;
    for (const at of [30 * 60, 30 * 60 + 15, 30 * 60 + 30]) await line.looks(at);
    expect([await place(), await found()]).toEqual([after(30 * 60 + 30).toISOString(), 2]);
  });

  it("never goes back, where half a stretch ends before it", async () => {
    await run("UPDATE call_agents SET heard_to = ?1 WHERE agent_id = 'agent-1'", after(0).toISOString());
    line.listed = lists(300, -10, 10);
    expect(await line.looks(12)).toBe("later");
    expect(await place()).toBe(after(0).toISOString());
  });
});

it("keeps the place a later look got to while an earlier one was still reading", async () => {
  const provider = { ...line.provider };
  let isFirst = true;
  line.provider.heard = async (asked) => {
    const isEarlier = isFirst;
    isFirst = false;
    if (isEarlier) await line.looks(15);
    return provider.heard(asked);
  };
  await line.looks(0);
  expect(await place()).toBe(after(15).toISOString());
});

it("says nothing of how far the list of another agent was gone through", async () => {
  const provider = { ...line.provider };
  line.provider.heard = async (asked) => {
    await run("UPDATE call_agents SET agent_id = 'agent-2' WHERE agent_id = 'agent-1'");
    return provider.heard(asked);
  };
  await line.looks(0);
  expect(await all("SELECT agent_id, heard_to FROM call_agents")).toEqual([{ agent_id: "agent-2", heard_to: null }]);
});

it.each([
  ["them", '{"needed":"A new patch"}'],
  ["somebody_else", null],
] as const)("keeps their answers as their own only where they spoke for themselves: %s", async (spoke, answers) => {
  await insertPerson(PERSON, MOBILE, "Karan Bhatia");
  await approve("calls_to_us", { finds: [{ key: "needed", name: "What they needed", type: "words" }] });
  await run(
    "UPDATE call_agents SET kind_version = (SELECT MAX(version) FROM call_kind_versions WHERE kind_id = 'calls_to_us') WHERE agent_id = 'agent-1'",
  );
  line.calls.set("theirs", over({ from: MOBILE, spoke, answers: { needed: "A new patch" } }));
  await line.rings("theirs", MOBILE);
  await line.settles(1);
  expect(await all("SELECT answers FROM calls")).toEqual([{ answers }]);
});

it("has a call on its person's Timeline once, however often it is listed", async () => {
  await insertPerson(PERSON, MOBILE, "Karan Bhatia");
  line.listed = [{ id: "theirs", mobileE164: MOBILE, at: after(-5) }];
  line.calls.set("theirs", over({ from: MOBILE, at: after(-5) }));
  for (const at of [0, 5, 10]) {
    await line.looks(at);
    await line.settles(at + 1);
  }
  expect(await callsToUsLines(env.DB, PERSON, { now: NOW, lapseDays: 30 })).toMatchObject([
    { kind: "call_to_us", at: after(-5).toISOString() },
  ]);
});

it("dates a call found days late by the list, though its first reads fail and it is never read", async () => {
  await insertPerson(PERSON, MOBILE, "Karan Bhatia");
  line.listed = [{ id: "theirs", mobileE164: MOBILE, at: after(-3 * DAY) }];
  await run("UPDATE call_agents SET heard_to = ?1 WHERE agent_id = 'agent-1'", after(-3 * DAY - 5).toISOString());
  await line.looks(0);
  await line.settles(1);
  expect(await all("SELECT id FROM calls")).toEqual([]);
  await line.settles(DAY + 1);
  expect(await all("SELECT placed_at, result FROM calls")).toEqual([
    { placed_at: after(-3 * DAY).toISOString(), result: "failed" },
  ]);
  expect(await all(CALLS_NOT_KNOWN)).toHaveLength(1);
  // They asked us to stop after they rang.
  await env.DB.batch(toldToStop(env.DB, { personId: PERSON, source: "on_call", requestId: "r", now: after(-DAY) }));
  expect(await all(CALLS_NOT_KNOWN)).toEqual([]);
});

it("leaves the questions of the version a call went on at its agent until that call is read", async () => {
  await approve("calls_to_us", { finds: [{ key: "needed", name: "What they needed", type: "words" }] });
  await run(
    "UPDATE call_agents SET kind_version = (SELECT MAX(version) FROM call_kind_versions WHERE kind_id = 'calls_to_us') WHERE agent_id = 'agent-1'",
  );
  const asked = async () => (await versionsInCalls(env.DB, "bolna", after(2))).get("calls_to_us") ?? [];
  expect(await asked()).toEqual([]);
  line.calls.set("theirs", over({ from: MOBILE }));
  await line.rings("theirs", MOBILE);
  expect((await asked()).map(({ finds }) => finds.map(({ key }) => key))).toEqual([["needed"]]);
  await line.settles(1);
  expect(await asked()).toEqual([]);
});

describe("a time a lead asked for, where the follow-up would no longer be seen as it is written", () => {
  const actor = { kind: "staff", id: "neha@example.com" } as const;
  const lost = { reason: "price", objection: null, tryOn: null, noContact: false } as const;
  it.each([
    [
      "they were marked lost",
      () => env.DB.batch(lostStatements(env.DB, { personId: PERSON, actor, requestId: "r", now: after(2), lost })),
    ],
    [
      "a visit was booked",
      () =>
        aVisit({
          ...{ person_id: PERSON, status: "scheduled", type: "consultation" },
          window_start: "2026-10-22T05:00:00.000Z",
        }),
    ],
  ])("is Care's, once it is read again: %s", async (_, happens) => {
    await insertPerson(PERSON, MOBILE, "Karan Bhatia");
    line.calls.set("theirs", over({ from: MOBILE, result: "call_later", told: { day: "2026-10-09", time: "16:30" } }));
    await line.rings("theirs", MOBILE);
    let isDone = false;
    const slow: D1Database = Object.assign(Object.create(env.DB) as D1Database, {
      prepare: (sql: string) => env.DB.prepare(sql),
      batch: async (statements: D1PreparedStatement[]) => {
        if (!isDone) await happens();
        isDone = true;
        return env.DB.batch(statements);
      },
    });
    await line.settles(3, line.provider, slow);
    expect(await all("SELECT id FROM calls")).toEqual([]);
    await line.settles(6);
    expect(await all("SELECT at FROM lead_follow_ups")).toEqual([]);
    expect(await askedForPerson()).toMatchObject([{ person_id: PERSON, due_by: "2026-10-09T11:00:00.000Z" }]);
  });
});
