// What has come to stand between a call made to us and its late reading, and does not give way to it
// (src/domain/calls/settling-calls.ts): each thing that is kept, beside the like of it that is not.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { recordTouch, NOTHING_CARRIED, NO_CODES, resolveCodes } from "../../../src/domain/attribution/touches.ts";
import { CALLS_NOT_KNOWN } from "../../../src/domain/calls/call-tasks.ts";
import { lostStatements } from "../../../src/domain/leads/lead-stages.ts";
import { captureLogs, markDatabase } from "../basics.ts";
import { aHold, aLead, aTechnician, aVisit } from "../fixtures/index.ts";
import { merge } from "../merging/merged.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { askedForPerson, lineToUs, named, over } from "./line-to-us.ts";
import { after, MOBILE, PERSON, run } from "./someone-to-call.ts";

const SECOND = "+919810000064";
const NEW = "+919810000073";
const SINCE = "66666666-6666-4666-8666-6666666666d1";
const OTHER = "66666666-6666-4666-8666-6666666666d2";
const ANOTHER = "66666666-6666-4666-8666-6666666666d3";

let line = lineToUs();
beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await insertPerson(PERSON, MOBILE, "Karan Bhatia");
  line = lineToUs();
});
const all = async (sql: string) => (await env.DB.prepare(sql).all()).results;
const at = (minute: number) => after(minute).toISOString();
/** When a call that began at a minute ended. */
const ended = (minute: number) => new Date(after(minute).getTime() + 40_000).toISOString();
/** Somebody on record only since a minute. */
async function knownSince(id: string, mobile: string, name: string, minute: number) {
  await insertPerson(id, mobile, name);
  await run("UPDATE people SET created_at = ?2 WHERE id = ?1", id, at(minute));
}
/** A call that began at the first minute, read at 10. */
async function calledBefore(from: string, more: Parameters<typeof over>[0] = {}) {
  line.calls.set("theirs", over({ from, ...more }));
  await line.rings("theirs", from);
  return line.settles(10);
}

describe("a stop said on it, by what they did after", () => {
  const books = async (more: Partial<Parameters<typeof aHold>[0]>) => {
    const technician = await aTechnician();
    const visit = await aVisit({ person_id: PERSON, status: "completed", type: "consultation" });
    await aHold({
      ...{ person_id: PERSON, technician_id: String(technician.id), state: "booked", booked_from: "app" },
      ...{ confirmed_at: at(2), appointment_id: String(visit.id), ...more },
    });
    return String(visit.id);
  };
  it.each([
    ["proved their number", () => aLead(PERSON, { number_proved_at: at(2) }), 1],
    ["booked a visit in the app", () => books({}), 1],
    ["did so before the call", () => books({ confirmed_at: at(-2) }), 0],
    ["booked one that was let go", () => books({ state: "released" }), 0],
    ["had staff book one", () => books({ booked_from: "ops" }), 0],
    [
      "moved one",
      async () => {
        const moved = await aVisit({ person_id: PERSON, status: "completed", type: "consultation" });
        await books({ moves_appointment_id: String(moved.id) });
      },
      0,
    ],
  ])("where they %s", async (_, happens, contactable) => {
    await run("UPDATE people SET contactable = 1 WHERE id = ?1", PERSON);
    await happens();
    await calledBefore(MOBILE, { result: "asked_not_to_be_called" });
    expect(await all("SELECT contactable FROM people")).toEqual([{ contactable }]);
    expect(await all("SELECT at FROM call_stops")).toEqual([{ at: ended(0) }]);
  });
});

it("leaves a follow-up staff set at the very moment it ended, and the time they asked for is Care's", async () => {
  await run(
    "INSERT INTO lead_follow_ups (person_id, at, why, set_by, set_at) VALUES (?1, '2026-10-12T05:00:00.000Z', 'contact', 'neha', ?2)",
    ...[PERSON, ended(0)],
  );
  await calledBefore(MOBILE, { result: "call_later", told: { day: "2026-10-09", time: "16:30" } });
  expect(await all("SELECT at, set_by FROM lead_follow_ups")).toEqual([
    { at: "2026-10-12T05:00:00.000Z", set_by: "neha" },
  ]);
  expect(await askedForPerson()).toMatchObject([{ person_id: PERSON, due_by: "2026-10-09T11:00:00.000Z" }]);
});

it("makes no lead of somebody on record since who is marked not a client", async () => {
  await knownSince(SINCE, NEW, "", 2);
  await run("UPDATE people SET not_client_at = ?2 WHERE id = ?1", SINCE, at(3));
  await calledBefore(NEW);
  expect(await all("SELECT id FROM leads")).toEqual([]);
  expect(await all("SELECT person_id FROM calls")).toEqual([{ person_id: SINCE }]);
});

it("leaves a name they typed since, though a later call gave another", async () => {
  await knownSince(SINCE, NEW, "Rohit Sethi", 2);
  await run("UPDATE people SET name_unproved = 1 WHERE id = ?1", SINCE);
  line.calls.set("later", over({ from: NEW, transcript: named("Rahul"), saidName: "Rahul" }));
  await line.rings("later", NEW, 5);
  await line.settles(7);
  await calledBefore(NEW, { transcript: named("Rohan"), saidName: "Rohan" });
  expect(await all(`SELECT name FROM people WHERE id <> '${PERSON}'`)).toEqual([{ name: "Rohit Sethi" }]);
});

it.each([
  ["before the call", -5, "google_ads"],
  ["after it", 1, "phone"],
])("says how they first came to us, where they first came %s", async (_, minute, channel) => {
  await knownSince(SINCE, NEW, "Rohit Sethi", 2);
  await recordTouch(env.DB, {
    ...{ at: after(minute), via: "site", visitorId: null, personId: SINCE, mobileE164: null, declared: null },
    carried: { ...NOTHING_CARRIED, utm_source: "google", utm_medium: "cpc", gclid: "made-up" },
    ...{ resolved: await resolveCodes(env.DB, NO_CODES), adConsent: null, userAgent: null, clientIp: null },
  });
  await calledBefore(NEW);
  expect(
    await all(`SELECT t.channel FROM person_attribution a JOIN touches t ON t.id = a.first_touch_id
      WHERE a.person_id = '${SINCE}'`),
  ).toEqual([{ channel }]);
});

it("is kept by a number the list gave only later, though nobody can read it for a day", async () => {
  await line.rings("theirs", null);
  await line.settles(1);
  await line.rings("theirs", MOBILE, 5);
  await line.settles(24 * 60 + 5);
  expect(await all("SELECT person_id, result FROM calls")).toEqual([{ person_id: PERSON, result: "failed" }]);
});

describe("somebody else's record, let go of since", () => {
  it("makes a lead as ever where two others were only merged", async () => {
    await insertPerson(OTHER, "+919810000091", "Dev Malhotra");
    await insertPerson(ANOTHER, "+919810000092", "Dev M");
    expect(await merge(OTHER, ANOTHER, after(2))).toBe("merged");
    line.calls.set("theirs", over({ from: NEW, at: after(0) }));
    await line.rings("theirs", null);
    await line.settles(3);
    expect(await all("SELECT id FROM leads")).toHaveLength(1);
    expect(await all(CALLS_NOT_KNOWN)).toEqual([]);
  });

  it("keeps on its own record a call from a number they gave up, though another was erased and theirs merged", async () => {
    await run(
      "INSERT INTO second_numbers (mobile_e164, person_id, added_at) VALUES (?1, ?2, '2026-10-01')",
      ...[SECOND, PERSON],
    );
    await insertPerson(OTHER, NEW, "Karan B");
    await insertPerson(ANOTHER, "+919810000092", "Dev M");
    await run("UPDATE people SET erased_at = ?2, mobile_e164 = 'erased-1' WHERE id = ?1", ANOTHER, at(1));
    await line.rings("theirs", SECOND);
    await run("UPDATE calls_to_us SET let_go_by = ?1", PERSON);
    await run("DELETE FROM second_numbers");
    expect(await merge(OTHER, PERSON, after(2))).toBe("merged");
    line.calls.set("theirs", over({ from: SECOND, at: after(0) }));
    await line.settles(3);
    expect(await all("SELECT person_id FROM calls")).toEqual([{ person_id: OTHER }]);
  });
});

it("leaves a name proved since, though it is the one a later call gave", async () => {
  line.calls.set("later", over({ from: NEW, transcript: named("Rahul"), saidName: "Rahul" }));
  await line.rings("later", NEW, 5);
  await line.settles(7);
  await run("UPDATE people SET name_unproved = 0 WHERE mobile_e164 = ?1", NEW);
  await calledBefore(NEW, { transcript: named("Rohan"), saidName: "Rohan" });
  expect(await all(`SELECT name FROM people WHERE id <> '${PERSON}'`)).toEqual([{ name: "Rahul" }]);
});

it("gives no name to a record whose number was only said on the call", async () => {
  await run("UPDATE people SET name = '' WHERE id = ?1", PERSON);
  const said = { transcript: named("Rahul"), saidName: "Rahul", told: { number: MOBILE } };
  line.calls.set("theirs", over({ from: null, ...said }));
  await line.rings("theirs", null);
  await line.settles(3);
  expect(await all("SELECT name FROM people")).toEqual([{ name: "" }]);
  expect(await askedForPerson()).toMatchObject([{ person_id: PERSON }]);
});

it.each([
  ["asked us to stop", "asked_not_to_be_called", "price"],
  ["asked how it is fitted", "done", null],
] as const)("leaves lost, or not, one lost before the call who %s", async (_, result, reason) => {
  await aLead(PERSON);
  await run(
    "INSERT INTO person_attribution (person_id, lost_reason, lost_at, updated_at) VALUES (?1, 'price', ?2, ?2)",
    ...[PERSON, at(-60)],
  );
  await calledBefore(MOBILE, { result });
  expect(await all("SELECT lost_reason FROM person_attribution")).toEqual([{ lost_reason: reason }]);
});

it("leaves lost one staff marked so again since, though they first did before the call", async () => {
  const lost = { reason: "price", objection: null, tryOn: null, noContact: false };
  const actor = { kind: "staff", id: "neha@example.com" } as const;
  await aLead(PERSON);
  for (const minute of [-60, 2])
    await env.DB.batch(lostStatements(env.DB, { personId: PERSON, actor, requestId: "r", now: after(minute), lost }));
  await calledBefore(MOBILE, { result: "call_later", told: { day: "2026-10-09", time: "16:30" } });
  expect(await all("SELECT lost_reason FROM person_attribution")).toEqual([{ lost_reason: "price" }]);
  expect(await all("SELECT at FROM lead_follow_ups")).toEqual([]);
  expect(await askedForPerson()).toMatchObject([{ person_id: PERSON, due_by: "2026-10-09T11:00:00.000Z" }]);
});
