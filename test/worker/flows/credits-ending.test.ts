// The reminders of free service visits running out as the engine sends them (src/domain/flows/credits-ending.ts): one a
// group of grants whichever names it, by the days ops set as they stand, written without consent too, held while none are
// left, once after a merge, and seen by the sender of the release before. When each goes is held in
// test/worker/referrals/credit-expiry.test.ts. Every number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { clawBack, grantCredits, passCreditsOn } from "../../../src/domain/money/credits.ts";
import { aPerson } from "../fixtures/index.ts";
import { markDatabase, NOW } from "../helpers.ts";
import { remindOfCredits } from "./timed-pass.ts";

const PERSON = "99999999-9999-4999-8999-999999999999";
/** The last instant of 21 October 2026 in India: a month's reminder on 21 September, a week's on 14 October. */
const ENDS = new Date("2026-10-21T18:29:59.999Z");
const evening = (date: string, hours = 0) => new Date(Date.parse(`${date}T12:30:00.000Z`) + hours * 3_600_000);

const run = (sql: string, ...values: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();
const grant = (sourceId: string, person = PERSON, givenAt = new Date("2026-01-05T06:30:00Z")) =>
  grantCredits(env.DB, { personId: person, visits: 1, source: "ops", sourceId, now: givenAt, expiresAt: ENDS }).run();
const outcomes = async () =>
  (await env.DB.prepare("SELECT counted_from, outcome FROM flow_runs ORDER BY counted_from").all()).results;

/** What the release before asked of the messages before it wrote one: when the client was last told of the group. */
const TOLD_BEFORE = `SELECT MAX(m.created_at) AS at FROM credit_ledger sibling JOIN outbound_messages m
  ON m.subject_id = sibling.id WHERE sibling.person_id = ?1 AND sibling.kind = 'grant' AND sibling.expires_at = ?2
    AND m.kind = 'credits_expiring'`;

beforeEach(async () => {
  await markDatabase();
  await aPerson({ id: PERSON, mobile_e164: "+919810000091" });
});

describe("the reminders that free service visits are running out", () => {
  it("go once each, a pass late too, and the run ends with the last", async () => {
    await grant("o1");
    expect(await remindOfCredits(evening("2026-09-24"))).toHaveLength(1);
    expect(await remindOfCredits(evening("2026-09-24", 1))).toEqual([]);
    expect(await remindOfCredits(evening("2026-10-16"))).toHaveLength(1);
    expect(await remindOfCredits(evening("2026-10-17"))).toEqual([]);
    expect(await outcomes()).toEqual([{ counted_from: "30:7", outcome: "done" }]);
  });

  it("are written without consent too, and say they were not sent", async () => {
    await grant("o1");
    expect(await remindOfCredits(evening("2026-09-21"))).toHaveLength(1);
    expect((await env.DB.prepare("SELECT step, result FROM flow_steps_done").all()).results).toEqual([
      { step: "first", result: "not_sent" },
    ]);
  });

  it("go once though the grant that named them is spent, or another ends that day too", async () => {
    await grant("o1");
    await remindOfCredits(evening("2026-09-21"));
    await grant("o2");
    await clawBack(env.DB, "ops", "o1", evening("2026-09-22"));
    expect(await remindOfCredits(evening("2026-09-22"))).toEqual([]);
    expect(await remindOfCredits(evening("2026-10-14"))).toHaveLength(1);
    expect(await outcomes()).toHaveLength(1);
  });

  it("are held while none are left, and go once one is given back", async () => {
    await grant("o1");
    const entry = `INSERT INTO credit_ledger (id, person_id, kind, visits, grant_id, source_kind, source_id, created_at)
      SELECT ?1, person_id, ?1, ?2, id, 'appointment', 'b1', ?3 FROM credit_ledger WHERE source_id = 'o1'`;
    await remindOfCredits(evening("2026-09-21"));
    await run(entry, "redeem", -1, NOW.toISOString());
    expect(await remindOfCredits(evening("2026-10-14"))).toEqual([]);
    await run(entry, "restore", 1, evening("2026-10-14").toISOString());
    expect(await remindOfCredits(evening("2026-10-14", 1))).toHaveLength(1);
  });

  it("go again where the first day was brought nearer after it went, and not twice once it is put back", async () => {
    await grant("o1");
    expect(await remindOfCredits(evening("2026-09-21"))).toHaveLength(1);
    expect(await remindOfCredits(evening("2026-10-01"), 18, { first: 20, last: 7 })).toHaveLength(1);
    expect(await remindOfCredits(evening("2026-10-02"))).toEqual([]);
    expect(await outcomes()).toEqual([
      { counted_from: "20:7", outcome: "superseded" },
      { counted_from: "30:7", outcome: null },
    ]);
    expect(await remindOfCredits(evening("2026-10-14"))).toHaveLength(1);
  });

  it("are one to a client merged with another whose visits end that day", async () => {
    const other = (await aPerson({ mobile_e164: "+919810000092" })).id ?? "";
    await grant("o1");
    await grant("o2", other);
    expect(await remindOfCredits(evening("2026-09-21"))).toHaveLength(2);
    await run("UPDATE people SET merged_into = ?1 WHERE id = ?2", PERSON, other);
    await run("UPDATE flow_runs SET person_id = ?1", PERSON);
    await run("UPDATE outbound_messages SET person_id = ?1", PERSON);
    await passCreditsOn(env.DB, { kept: PERSON, merged: other }).run();
    expect(await remindOfCredits(evening("2026-10-14"))).toHaveLength(1);
    expect(await remindOfCredits(evening("2026-10-14", 1))).toEqual([]);
  });

  it("are seen by the sender of the release before, and one that sender wrote is counted", async () => {
    await grant("o1");
    await remindOfCredits(evening("2026-09-21"));
    const told = env.DB.prepare(TOLD_BEFORE).bind(PERSON, ENDS.toISOString());
    expect(await told.first("at")).toBe(evening("2026-09-21").toISOString());
    await run("DELETE FROM flow_steps_done");
    await run("UPDATE outbound_messages SET flow_run_id = NULL, flow_step = NULL");
    await run("DELETE FROM flow_runs");
    expect(await remindOfCredits(evening("2026-09-22"))).toEqual([]);
    expect(await remindOfCredits(evening("2026-10-14"))).toHaveLength(1);
  });
});
