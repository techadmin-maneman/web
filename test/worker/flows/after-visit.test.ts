// What follows a visit done as the engine sends it (src/domain/flows/after-visit.ts): a pass late and one past its day,
// check-in days in any order or changed for an evening, consent given between two cities' hours, two demos on one day,
// and the senders of the release before, which see its messages as their own. When each goes is held in
// test/worker/messages/follow-ups.test.ts and nudges.test.ts. NOW is Monday 21 September 2026, 12 noon in India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { markDatabase } from "../basics.ts";
import { aConsent, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { AFTER_FIT, REVIEW } from "../../../src/domain/flows/after-visit.ts";
import { followUp, nudge, passOf } from "./timed-pass.ts";

const PERSON = "11111111-1111-4111-8111-111111111111";
const HOUR = 3_600_000;
const HELD = { awaiting: new Set<never>(), reviewLink: "https://g.page/r/test-review/review" };
const DAYS = { first: 2, second: 21 };
/** 6 pm in India on Monday 21 September, and so many days later. */
const evening = (days = 0, hours = 0) => new Date(Date.parse("2026-09-21T12:30:00Z") + (days * 24 + hours) * HOUR);
/** 6 pm, and 8 pm in Pune. */
const PUNE_AT_8 = { national: 18, cities: new Map([["Pune", 20]]) };

const done = async (type: string, start: string, person = PERSON): Promise<string> => {
  const { id = "" } = await aVisit({
    person_id: person,
    type,
    status: "completed",
    window_start: start,
    technician_id: "t1",
  });
  return id;
};
const run = (sql: string, ...values: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();
const kinds = async () =>
  (
    await env.DB.prepare("SELECT kind FROM outbound_messages ORDER BY created_at, kind").all<{ kind: string }>()
  ).results.map(({ kind }) => kind);
const launches = (granted: number, at: string, person = PERSON) =>
  aConsent(person, { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1", granted, created_at: at });
/** Another client, who agreed to the same. */
const another = async (): Promise<string> => {
  const { id = "" } = await aPerson({ mobile_e164: "+919810000093" });
  await launches(1, "2026-09-01T06:30:00.000Z", id);
  return id;
};

beforeEach(async () => {
  await markDatabase();
  await aTechnician({ id: "t1" });
  await aPerson({ id: PERSON });
  await aConsent(PERSON);
  await launches(1, "2026-09-01T06:30:00.000Z");
});

describe("a pass that comes late", () => {
  it("still sends what follows within two days, and nothing after them", async () => {
    await done("consultation", "2026-09-19T12:30:00.000Z"); // 48 hours before the evening, to the minute
    await done("replacement", "2026-09-19T12:29:00.000Z"); // a minute more
    await followUp(evening(), { first: 5, second: 21 }, 18);
    expect(await kinds()).toEqual(["consultation_follow_up"]);
  });

  it.each([
    ["just before it", [evening(0, 2.9)], ["fit_nudge", "review_request"]],
    ["at 9 pm, and the evening after", [evening(0, 3), evening(1)], []],
    ["the evening after alone", [evening(1)], []],
  ])("sends a day's promotional message until 9 pm of that day alone: %s", async (_when, passes, sent) => {
    await done("consultation", "2026-09-19T04:30:00.000Z");
    await done("first_fit", "2026-09-14T04:30:00.000Z", await another());
    for (const at of passes) await nudge(at, 18, HELD);
    expect(await kinds()).toEqual(sent);
  });
});

describe("the check-ins", () => {
  it.each([
    [
      { first: 10, second: 21 },
      { 7: ["review_request"], 10: ["first_check_in"], 21: ["second_check_in"] },
    ],
    [
      { first: 2, second: 5 },
      { 2: ["first_check_in"], 5: ["second_check_in"], 7: ["review_request"] },
    ],
    [
      { first: 2, second: 7 },
      { 2: ["first_check_in"], 7: ["second_check_in", "review_request"] },
    ],
  ])(
    "each go on their own day, either side of the review's, in a run walked from its start: %o",
    async (days, expected) => {
      await run("DELETE FROM flow_versions WHERE flow_id = 'fit' AND version = 2");
      await done("first_fit", "2026-09-21T04:30:00.000Z");
      const sent: Record<number, string[]> = {};
      let before = 0;
      for (const day of [1, 2, 5, 7, 10, 21]) {
        await followUp(evening(day), days, 18);
        await nudge(evening(day), 18, HELD);
        const all = await kinds();
        if (all.length > before) sent[day] = all.slice(before).toSorted();
        before = all.length;
      }
      const sorted = Object.fromEntries(Object.entries(expected).map(([day, each]) => [day, each.toSorted()]));
      // The first pass comes after the care guide's two days have begun.
      expect(sent).toEqual({ 1: ["fit_aftercare"], ...sorted });
    },
  );

  it.each([
    [
      { first: 2, second: 7 },
      { 2: ["first_check_in"], 7: ["review_request", "second_check_in"] },
    ],
    // The review's day comes before the wait they stand at, and so does the second check-in's below.
    [
      { first: 10, second: 21 },
      { 10: ["first_check_in"], 21: ["second_check_in"] },
    ],
    [
      { first: 2, second: 5 },
      { 2: ["first_check_in"], 7: ["review_request"] },
    ],
  ])("go in the flow's order in a run that holds a place, one before its turn left out: %o", async (days, expected) => {
    await done("first_fit", "2026-09-21T04:30:00.000Z");
    const sent: Record<number, string[]> = {};
    let before = 0;
    for (const day of [1, 2, 5, 7, 10, 21]) {
      const given = { figures: { checkInDays: days }, held: HELD };
      for (const hour of [0, 1]) await passOf([AFTER_FIT, REVIEW], evening(day, hour), given);
      const all = await kinds();
      if (all.length > before) sent[day] = all.slice(before);
      before = all.length;
    }
    expect(sent).toEqual({ 1: ["fit_aftercare"], ...expected });
  });

  it("go on their day still where ops changed the days for an evening and put them back", async () => {
    await done("first_fit", "2026-09-19T04:30:00.000Z");
    await followUp(evening(-1), { first: 1, second: 2 }, 20);
    await followUp(evening(-1), { first: 9, second: 10 }, 18);
    expect(await kinds()).toEqual(["fit_aftercare"]);
    await followUp(evening(), DAYS, 18);
    expect(await kinds()).toEqual(["fit_aftercare", "first_check_in"]);
  });
});

describe("the nudges", () => {
  it("read consent as each city's hour comes, and wait unwritten without it until the day is over", async () => {
    await done("consultation", "2026-09-19T04:30:00.000Z");
    await run("UPDATE appointments SET service_city = 'Pune'");
    await launches(0, "2026-09-02T06:30:00.000Z");
    expect(await nudge(evening(), PUNE_AT_8, HELD)).toEqual([]);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM flow_steps_done").first("n")).toBe(0);
    await launches(1, evening(0, 1).toISOString());
    expect(await nudge(evening(0, 2), PUNE_AT_8, HELD)).toHaveLength(1);
    expect(await env.DB.prepare("SELECT result FROM flow_steps_done").first("result")).toBe("sent");

    await run("DELETE FROM outbound_messages");
    await launches(0, evening(0, 3).toISOString());
    await done("consultation", "2026-09-20T04:30:00.000Z");
    expect(await nudge(evening(1), 18, HELD)).toEqual([]);
    await launches(1, evening(1, 1).toISOString());
    expect(await nudge(evening(1, 2), 18, HELD)).toHaveLength(1);
  });

  it("go once a visit, and the review and the invite once a client, whatever two visits ask in one pass", async () => {
    const other = await another();
    await done("consultation", "2026-09-19T04:30:00.000Z");
    await done("first_fit", "2026-09-14T04:30:00.000Z", other);
    await done("first_fit", "2026-09-14T06:30:00.000Z", other);
    await nudge(evening(), 18, HELD);
    await nudge(evening(0, 1), 18, HELD);
    expect(await kinds()).toEqual(["fit_nudge", "review_request"]);
  });

  it("go for one of two demos on one day, as one a day may, and both ways to the recommendation at once", async () => {
    await done("consultation", "2026-09-19T04:30:00.000Z");
    await done("consultation", "2026-09-19T06:30:00.000Z");
    expect(await nudge(evening(), 18, HELD)).toHaveLength(1);
    expect(await nudge(evening(0, 1), 18, HELD)).toEqual([]);
    // The other's own day has passed by then.
    expect(await nudge(evening(1), 18, HELD)).toEqual([]);
    await done("consultation", "2026-09-21T04:30:00.000Z");
    await done("consultation", "2026-09-21T06:30:00.000Z");
    expect(await followUp(evening(), DAYS, 18)).toHaveLength(2);
  });

  it("are not written again for a client merged into one already asked", async () => {
    const other = (await aPerson({ mobile_e164: "+919810000092" })).id ?? "";
    await launches(1, "2026-09-01T06:30:00.000Z", other);
    await done("first_fit", "2026-09-14T04:30:00.000Z", other);
    expect(await nudge(evening(), 18, HELD)).toHaveLength(1);
    await done("first_fit", "2026-09-15T04:30:00.000Z");
    await run("UPDATE outbound_messages SET person_id = ?1", PERSON);
    expect(await nudge(evening(1), 18, HELD)).toEqual([]);
  });

  it("take twenty of a kind a pass, the earliest first, and one held back takes no place", async () => {
    for (let each = 0; each < 23; each += 1) {
      const person = (await aPerson({ mobile_e164: `+9198100001${String(each).padStart(2, "0")}` })).id ?? "";
      await launches(1, "2026-09-01T06:30:00.000Z", person);
      await done("consultation", new Date(Date.parse("2026-09-19T04:30:00Z") + each * 60_000).toISOString(), person);
    }
    await run("UPDATE appointments SET service_city = 'Pune' WHERE window_start < '2026-09-19T04:32:00.000Z'");
    expect(await nudge(evening(), PUNE_AT_8, HELD)).toHaveLength(20);
    expect(await nudge(evening(0, 1), PUNE_AT_8, HELD)).toHaveLength(1);
    expect(await nudge(evening(0, 2), PUNE_AT_8, HELD)).toHaveLength(2);
  });
});

describe("what else is on the client's record", () => {
  it.each(["status = 'cancelled'", "deleted_at = '2026-09-20T04:30:00.000Z'"])(
    "does not stop the nudge to book a fit where the fit after the demo has %s",
    async (change) => {
      await done("consultation", "2026-09-19T04:30:00.000Z");
      const fit = await done("first_fit", "2026-09-25T04:30:00.000Z");
      await run("UPDATE appointments SET status = 'scheduled' WHERE id = ?1", fit);
      expect(await nudge(evening(), 18, HELD)).toEqual([]);
      await run(`UPDATE appointments SET ${change} WHERE id = ?1`, fit);
      await nudge(evening(0, 1), 18, HELD);
      expect(await kinds()).toEqual(["fit_nudge"]);
    },
  );

  it.each(["status = 'cancelled'", "deleted_at = '2026-08-22T04:30:00.000Z'"])(
    "brings no invite after the only service done, where the one before it has %s",
    async (change) => {
      const first = await done("service", "2026-08-21T04:30:00.000Z");
      await run(`UPDATE appointments SET ${change} WHERE id = ?1`, first);
      await done("service", "2026-09-21T04:30:00.000Z");
      expect(await nudge(evening(), 18, HELD)).toEqual([]);
    },
  );

  it("brings no second invite to a client already sent one about another visit", async () => {
    await done("service", "2026-08-21T04:30:00.000Z");
    await done("service", "2026-09-21T04:30:00.000Z");
    await run(
      `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
       VALUES ('sent-before', '2026-08-01T12:30:00.000Z', ?1, 'referral_nudge', 'appointment', 'another', 'sent',
         '2026-08-01T12:30:00.000Z')`,
      PERSON,
    );
    expect(await nudge(evening(), 18, HELD)).toEqual([]);
  });
});

describe("a visit changed after its run began", () => {
  it("has nothing sent while it does not stand, and what is due once it does again", async () => {
    const id = await done("consultation", "2026-09-19T04:30:00.000Z");
    await run("UPDATE appointments SET service_city = 'Pune'");
    await nudge(evening(), PUNE_AT_8, HELD);
    await run("UPDATE appointments SET type = 'first_fit' WHERE id = ?1", id);
    expect(await nudge(evening(0, 2), PUNE_AT_8, HELD)).toEqual([]);
    await run("UPDATE appointments SET type = 'consultation' WHERE id = ?1", id);
    expect(await nudge(evening(0, 2.5), PUNE_AT_8, HELD)).toHaveLength(1);
  });

  it("has nothing sent once its client is erased", async () => {
    await done("consultation", "2026-09-19T04:30:00.000Z");
    await run("UPDATE people SET erased_at = '2026-09-20T04:30:00.000Z'");
    expect(await nudge(evening(), 18, HELD)).toEqual([]);
    expect(await kinds()).toEqual([]);
  });
});

describe("the senders of the release before", () => {
  // Both asked for a visit with no message of the kind about it; the review and the invite, for a client with none.
  const oldFinds = async (kind: string) =>
    (
      await env.DB.prepare(
        `SELECT a.id FROM appointments a WHERE a.status = 'completed'
           AND NOT EXISTS (SELECT 1 FROM outbound_messages m WHERE m.subject_id = a.id AND m.kind = ?1)
           AND (?1 NOT IN ('review_request', 'referral_nudge') OR NOT EXISTS (SELECT 1 FROM outbound_messages m
             WHERE m.person_id = a.person_id AND m.kind = ?1))`,
      )
        .bind(kind)
        .all()
    ).results.length;

  it.each([
    ["consultation", "2026-09-21T04:30:00.000Z", "consultation_follow_up"],
    ["consultation", "2026-09-19T04:30:00.000Z", "fit_nudge"],
    ["consultation", "2026-09-14T04:30:00.000Z", "fit_last_nudge"],
    ["replacement", "2026-09-21T04:30:00.000Z", "fit_aftercare"],
    ["replacement", "2026-09-19T04:30:00.000Z", "first_check_in"],
    ["first_fit", "2026-09-14T04:30:00.000Z", "review_request"],
    ["replacement", "2026-08-31T04:30:00.000Z", "second_check_in"],
  ])("find nothing left after a %s of %s: %s", async (type, start, kind) => {
    await done(type, start);
    expect(await oldFinds(kind)).toBe(1);
    await followUp(evening(), DAYS, 18);
    await nudge(evening(), 18, HELD);
    expect(await kinds()).toContain(kind);
    expect(await oldFinds(kind)).toBe(0);
  });

  it("find nothing left after the second service: the invite", async () => {
    await done("service", "2026-08-21T04:30:00.000Z");
    await done("service", "2026-09-21T04:30:00.000Z");
    await nudge(evening(), 18, HELD);
    expect(await kinds()).toEqual(["referral_nudge"]);
    expect(await oldFinds("referral_nudge")).toBe(0);
  });

  it("have what they sent counted, with no run behind it", async () => {
    const id = await done("consultation", "2026-09-19T04:30:00.000Z");
    await run(
      `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
       VALUES ('sent-before', ?1, ?2, 'fit_nudge', 'appointment', ?3, 'skipped', ?1)`,
      evening().toISOString(),
      PERSON,
      id,
    );
    expect(await nudge(evening(0, 1), 18, HELD)).toEqual([]);
  });
});
