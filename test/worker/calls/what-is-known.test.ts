// What a call is told of its person, as the agent reads it (src/domain/calls/what-is-known.ts), and what becomes of a call
// whose person changes while that is read. What may be told at all is test/node/calls/told-of-them.test.ts. Everyone and
// everything here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { whatItIsTold } from "../../../src/domain/calls/what-is-known.ts";
import { AUTO_REPLY } from "../../../src/domain/care/after-hours.ts";
import { erasePerson } from "../../../src/domain/privacy/erasure.ts";
import { toldToStop } from "../../../src/domain/messages/stop-messages.ts";
import { createLogger } from "../../../src/log.ts";
import type { Detail } from "../../../src/policy/call-kinds.ts";
import {
  aChat,
  aChatMessage,
  aHairProfile,
  aHold,
  anAddress,
  aPayment,
  aPaymentLink,
  aPerson,
  aTechnician,
  aVisit,
} from "../fixtures/index.ts";
import { merge } from "../merging/merged.ts";
import { aCallOfAKind, kindSays, onceItReads } from "./a-kind-to-call-by.ts";
import { after, MOBILE, NOW, PERSON, run, someoneToCall } from "./someone-to-call.ts";

const told = (picks: readonly Detail[], db = env.DB) =>
  whatItIsTold({ db, now: NOW, log: createLogger(), personId: PERSON, name: "Karan Bhatia", callId: "no-call" }, picks);
const STAFF = "asha.rao@example.com";
const says = (minutes: number, text: string, row: Partial<Parameters<typeof aChatMessage>[0]> = {}) =>
  aChatMessage({
    ...{ conversation_id: "chat", direction: "in", author: MOBILE, text, sent_at: after(minutes).toISOString() },
    ...row,
  });
const chatting = () => aChat({ id: "chat", person_id: PERSON, mobile_e164: MOBILE });
/** The database, where every statement that names a table fails. */
const without = (table: string): D1Database => {
  const prepare = env.DB.prepare.bind(env.DB);
  return { prepare: (sql: string) => prepare(sql.includes(table) ? "SELECT gone" : sql) } as D1Database;
};

/** A pincode of ours, its area named by ops or by nobody yet. */
const ourPincode = (area: string, namedBy = "") =>
  run(
    `INSERT INTO serviceable_pincodes (pincode, area, city, served, area_named_by) VALUES ('122018', ?1, 'Gurgaon', 1, NULLIF(?2, ''))
     ON CONFLICT (pincode) DO UPDATE SET area = ?1, city = 'Gurgaon', served = 1, area_named_by = NULLIF(?2, '')`,
    area,
    namedBy,
  );

describe("each detail", () => {
  beforeEach(someoneToCall);

  it("is in words the agent can say", async () => {
    const { id: technician } = await aTechnician({ name: "Vikram Sethi" });
    await ourPincode("Lake Side", STAFF);
    await anAddress(PERSON, { access_notes: "Gate code 4417" });
    const start = after(3 * 24 * 60).toISOString();
    await aVisit({ person_id: PERSON, technician_id: technician ?? "", window_start: start });
    await aHairProfile(PERSON, { skin_and_allergies: "Reacts to latex", remedies: '["minoxidil","transplant"]' });
    const paid = after(-9 * 24 * 60).toISOString();
    await aPayment({ person_id: PERSON, kind: "late_fee", amount: 50_000, captured_at: paid });
    const all = await told([
      "address",
      "visit_day",
      "visit_time",
      "technician_first_name",
      "hair_profile",
      "last_payment",
    ]);
    expect(all.split("\n")).toEqual([
      '- Address: "House 4417, Tower C, Sector 65, Gurgaon, 122018"',
      "- Day of their visit: Thu 8 Oct",
      expect.stringMatching(/^- Time of their visit: the technician arrives 11:30 am–/),
      "- Technician's first name: Vikram",
      expect.stringMatching(
        /^- Hair profile: .*base 8 by 10 inches; colour 1B; 20% grey; density 100%; has tried minoxidil, transplant$/,
      ),
      "- Last paid: Sat 26 Sep, for a late fee",
    ]);
  });

  it.each([
    ["starts in ten minutes", 10, "scheduled", "the technician arrives 11:40 am–12:10 pm"],
    ["started ten minutes ago, and is not begun", -10, "dispatched", "the technician arrives 11:20–11:50 am"],
    ["is an hour late", -60, "scheduled", "the technician was to arrive 10:30–11 am, and is late"],
    ["is under way", -60, "in_progress", "under way now"],
  ] as const)("tells of a visit today that %s", async (_when, minutes, status, time) => {
    const { id: technician } = await aTechnician({ name: "Vikram Sethi" });
    const window_start = after(minutes).toISOString();
    await aVisit({ person_id: PERSON, technician_id: technician ?? "", status, window_start });
    expect((await told(["visit_day", "visit_time"])).split("\n")).toEqual([
      "- Day of their visit: today, Mon 5 Oct",
      `- Time of their visit: ${time}`,
    ]);
  });

  it.each([
    ["is over", { status: "completed", window_start: after(-60).toISOString() }],
    ["was yesterday's, and never closed", { status: "scheduled", window_start: after(-24 * 60).toISOString() }],
  ] as const)("says none is booked where their visit %s", async (_when, visit) => {
    const { id: technician } = await aTechnician({ name: "Vikram Sethi" });
    await aVisit({ person_id: PERSON, technician_id: technician ?? "", ...visit });
    expect(await told(["visit_day"])).toBe("- Day of their visit: none booked");
  });

  it("gives a day of another year with its year", async () => {
    const lastYear = after(-400 * 24 * 60).toISOString();
    await aPayment({ person_id: PERSON, kind: "late_fee", amount: 50_000, captured_at: lastYear });
    await chatting();
    await says(-400 * 24 * 60, "When can you come?");
    await run(
      "INSERT INTO staff_notes (id, person_id, body, written_by, written_at) VALUES ('n', ?1, 'Prefers mornings', ?2, ?3)",
      PERSON,
      STAFF,
      lastYear,
    );
    const { id: technician } = await aTechnician({ name: "Vikram Sethi" });
    const window_start = after(100 * 24 * 60).toISOString();
    await aVisit({ person_id: PERSON, technician_id: technician ?? "", window_start });
    const all = await told(["last_payment", "chats", "staff_notes", "visit_day"]);
    expect(all.match(/Sun 31 Aug 2025/g)).toHaveLength(3);
    expect(all).toContain("Day of their visit: Wed 13 Jan 2027");
  });

  it("gives their address as they gave it, and the area as we hold it", async () => {
    await ourPincode("Lake Side", STAFF);
    const typed = { line2: "Second Lane", locality: "Sector 65", landmark: "Next to the bank" };
    await anAddress(PERSON, { ...typed, access_notes: "Ask Zyxwort at the gate" });
    expect((await told(["area", "area_served", "address"])).split("\n")).toEqual([
      "- Area: Lake Side",
      "- Whether we serve their area: yes",
      '- Address: "House 4417, Tower C, Second Lane, Sector 65, Landmark: Next to the bank, Gurgaon, 122018"',
    ]);
  });

  it.each([
    ["flat", "Flat 12, code 4417"],
    ["floor", "2, key with guard"],
    ["tower", "Tower D, 98100 00062"],
    ["line1", "4 Lotus Court, side lock 12"],
    ["line2", "someone@example.com"],
    ["locality", "Sector 65, account 4417"],
    ["landmark", "Password lotus"],
    ["city", "Gurgaon, call 98100 00062"],
  ])("leaves out the %s that holds a way in, and gives the rest", async (part, typed) => {
    const all = { flat: "zq-flat", floor: "zq-floor", tower: "zq-tower", line1: "zq-line1", line2: "zq-line2" };
    await anAddress(PERSON, {
      ...all,
      locality: "zq-locality",
      landmark: "zq-landmark",
      city: "zq-city",
      [part]: typed,
    });
    const said = await told(["address"]);
    const parts = ["flat", "floor", "tower", "line1", "line2", "locality", "landmark", "city"];
    const kept = parts.filter((each) => each !== part).map((each) => `zq-${each}`);
    expect(said.match(/zq-\w+/g)).toEqual(kept);
    expect(said).not.toMatch(/4417|98100|lock|key|@|assword/);
    expect(said).toContain("122018");
  });

  it("gives the city where we have not named the area", async () => {
    await ourPincode("Post Office 18");
    await anAddress(PERSON, { locality: "zq Nagar" });
    expect(await told(["area"])).toBe("- Area: Gurgaon");
  });

  it("knows no area of a pincode we do not hold, whatever they typed", async () => {
    await anAddress(PERSON, { pincode: "999999", locality: "zq Nagar", city: "zq City" });
    await run("UPDATE people SET said_city = 'zq Town' WHERE id = ?1", PERSON);
    expect(await told(["area", "area_served"])).toBe("- Area: not known\n- Whether we serve their area: not yet");
  });

  it.each([
    ["another city of ours", "Delhi", "- Area: Delhi\n- Whether we serve their area: not known"],
    ["elsewhere", "elsewhere", "- Area: not known\n- Whether we serve their area: not known"],
    ["the pincode's own", "Gurgaon", "- Area: Lake Side\n- Whether we serve their area: yes"],
  ])("goes by the city staff set, whatever pincode they gave: %s", async (_which, city, said) => {
    await ourPincode("Lake Side", STAFF);
    await run("INSERT INTO serviceable_pincodes (pincode, area, city, served) VALUES ('110001', 'x', 'Delhi', 1)");
    await run("UPDATE people SET pincode = '122018', said_city = ?2 WHERE id = ?1", PERSON, city);
    expect(await told(["area", "area_served"])).toBe(said);
  });

  it("says no more than the city of an old visit where the pincode they have now is none of ours", async () => {
    await ourPincode("Lake Side", STAFF);
    const { id: technician } = await aTechnician({ name: "Vikram Sethi" });
    const visit = { person_id: PERSON, technician_id: technician ?? "", status: "completed" } as const;
    await aVisit({ ...visit, service_pincode: "122018", window_start: after(-9 * 24 * 60).toISOString() });
    await anAddress(PERSON, { pincode: "999999" });
    expect(await told(["area", "area_served"])).toBe("- Area: Gurgaon\n- Whether we serve their area: not known");
  });

  it("names no technician who may still change", async () => {
    const { id: technician } = await aTechnician({ name: "Vikram Sethi" });
    const start = after(24 * 60).toISOString();
    await aVisit({ person_id: PERSON, technician_id: technician ?? "", technician_draft: 1, window_start: start });
    expect(await told(["technician_first_name"])).toBe("- Technician's first name: not known");
  });

  it("says what there is none of, apart from what is not known", async () => {
    const all = await told(["visit_day", "service_due", "amount_due", "last_payment", "bought", "address"]);
    expect(all.split("\n")).toEqual([
      "- Address: not known",
      "- Day of their visit: none booked",
      "- Next service due: not known",
      "- Amount due: nothing",
      "- Last paid: never",
      "- What they bought: nothing",
    ]);
  });

  it.each([
    ["still to come", "scheduled", 2, false, "Rs. 9,000 to be paid at their visit on Wed 7 Oct"],
    [
      "done, with nothing paid yet",
      "completed",
      -2,
      false,
      "nothing; their visit of Sat 3 Oct was paid by UPI, not yet recorded by us",
    ],
    ["done, and asked for by a link too", "completed", -2, true, "Rs. 9,000 for their visit of Sat 3 Oct"],
    ["cancelled", "cancelled", 2, false, "nothing"],
  ])("tells what a visit paid by UPI owes once: %s", async (_, status, days, linked, due) => {
    const { id: technician } = await aTechnician({ name: "Vikram Sethi" });
    const technician_id = technician ?? "";
    const window_start = after(days * 24 * 60).toISOString();
    const { id: visit } = await aVisit({ person_id: PERSON, technician_id, status, window_start });
    const appointment_id = visit ?? "";
    const owes = { amount: 900_000, amount_ex_gst: 900_000 };
    await aHold({ ...{ person_id: PERSON, technician_id, appointment_id, state: "booked", pay_at_visit: 1 }, ...owes });
    if (linked) await aPaymentLink({ appointment_id, ...owes });
    expect(await told(["amount_due"])).toBe(`- Amount due: ${due}`);
    await aPayment({ person_id: PERSON, appointment_id, kind: "visit", amount: owes.amount });
    await run("UPDATE payment_links SET paid_at = 'x'");
    expect(await told(["amount_due"])).toBe("- Amount due: nothing");
  });

  it("goes without one that cannot be read, and with the rest", async () => {
    await chatting();
    await says(-30, "When can you come?");
    expect(await told(["chats", "last_payment"], without("chat_messages"))).toBe(
      "- Last paid: never\n- Recent chat, oldest first: not known",
    );
  });
});

describe("their chat", () => {
  beforeEach(someoneToCall);
  beforeEach(chatting);

  it("goes oldest first, with no message of the machine's and no note", async () => {
    await says(-20, "We come on Sunday", { direction: "out", author: STAFF });
    await says(-30, "When can you come?");
    await says(-19, "We are closed now", { direction: "out", author: AUTO_REPLY });
    await says(-18, "Chat was closed", { direction: "note", author: "system" });
    await says(-17, "Sounds annoyed", { direction: "note", author: STAFF });
    expect((await told(["chats"])).split("\n")).toEqual([
      "- Recent chat, oldest first:",
      '  - Mon 5 Oct. They wrote: "When can you come?"',
      '  - Mon 5 Oct. We wrote: "We come on Sunday"',
    ]);
  });

  it("holds back what names a technician, one of us, or whoever invited them", async () => {
    await aTechnician({ name: "Vikram Sethi" });
    await run("INSERT INTO care_names (email, name, set_by, set_at) VALUES (?1, 'Meher', 'ops', 'x')", STAFF);
    const { id: friend } = await aPerson({ name: "Devraj Pillai" });
    await run(
      "INSERT INTO referral_codes (code, person_id, created_at, updated_at) VALUES ('DEV1', ?1, 'x', 'x')",
      friend ?? "",
    );
    await run(
      `INSERT INTO referral_attributions (id, code, referred_person_id, first_touch_at, via, created_at, updated_at)
       VALUES ('r', 'DEV1', ?1, 'x', 'consultation', 'x', 'x')`,
      PERSON,
    );
    const all = ["vikram was here", "meher called me", "devraj has one too", "all ok"];
    for (const [at, text] of all.entries()) await says(at - 50, text);
    const given = await told(["chats"]);
    expect(all.filter((text) => given.includes(text))).toEqual(["all ok"]);
  });

  it("does not go where the names it may not say cannot be read", async () => {
    await says(-30, "When can you come?");
    expect(await told(["chats", "last_payment"], without("care_names"))).toBe(
      "- Last paid: never\n- Recent chat, oldest first: not known",
    );
  });
});

describe("a call as it is claimed", () => {
  const stands = () => env.DB.prepare("SELECT state, tries, person_id FROM calls").first();
  const erased = () => {
    const files = {} as R2Bucket;
    const stores = { UPLOADS: files, RESULTS: files, CLIENT_PHOTOS: files, REFERRAL_CARDS: files, BACKUPS: files };
    return erasePerson({ env: { ...env, ...stores }, personId: PERSON, now: NOW, log: createLogger() });
  };

  it("is told what its kind picks, by the version its agent carries, and nothing else", async () => {
    const line = await aCallOfAKind({ told: ["last_payment"] });
    await anAddress(PERSON);
    await line.minute(0);
    await line.minute(1);
    expect(line.asked.map(({ about }) => about.split("\n")[0])).toEqual(["- Last paid: never"]);
  });

  it("is told by the new version on its next try", async () => {
    const line = await aCallOfAKind({ told: ["last_payment"] });
    await line.minute(0);
    await line.minute(1);
    line.ends({ result: "no_answer", seconds: 0, transcript: [] });
    await kindSays({ told: ["bought"] });
    await line.minute(5);
    await line.minute(130);
    expect(line.asked.map(({ about }) => about.split("\n")[0])).toEqual([
      "- Last paid: never",
      "- What they bought: nothing",
    ]);
  });

  it("rings nobody where they are erased while it is briefed", async () => {
    const line = await aCallOfAKind({ told: ["last_payment"] });
    await line.minute(0, onceItReads("captured_at", erased));
    await line.minute(1);
    expect(line.asked).toEqual([]);
    expect(await stands()).toBeNull();
  });

  it("rings nobody where they are erased as their visit is looked at again", async () => {
    const line = await aCallOfAKind({ told: ["visit_day"] });
    const looksAgain = onceItReads("c.kind_version IS (SELECT a.kind_version", () => {
      again.db = onceItReads("AS under_way", erased);
      return Promise.resolve();
    });
    const again = { db: looksAgain };
    await line.minute(0, {
      prepare: (sql: string) => again.db.prepare(sql),
      batch: env.DB.batch.bind(env.DB),
    } as D1Database);
    expect(line.asked).toEqual([]);
    expect(await env.DB.prepare("SELECT erased_at IS NOT NULL AS gone FROM people").first("gone")).toBe(1);
  });

  it("rings nobody where they ask us to stop while it is briefed", async () => {
    const line = await aCallOfAKind({ told: ["last_payment"] });
    const stop = { personId: PERSON, source: "on_call", requestId: "stop", now: after(0) } as const;
    const asks = () => env.DB.batch(toldToStop(env.DB, stop));
    await line.minute(0, onceItReads("captured_at", asks));
    await line.minute(1);
    expect(line.asked).toEqual([]);
  });

  it("rings nobody where their number changes while it is briefed, and the new one after", async () => {
    const line = await aCallOfAKind({ told: ["last_payment"] });
    const changes = () => run("UPDATE people SET mobile_e164 = '+919810000063' WHERE id = ?1", PERSON);
    await line.minute(0, onceItReads("captured_at", changes));
    expect(line.asked).toEqual([]);
    expect(await stands()).toMatchObject({ state: "due", tries: 0 });
  });

  /** What changes of a visit between the read of it and the call, for a kind told of it that goes ahead of none. */
  it.each([
    ["visit_day", "moves", "window_start = '2026-10-11T06:00:00.000Z'"],
    ["visit_time", "moves by an hour", "window_start = strftime('%Y-%m-%dT%H:%M:%fZ', window_start, '+60 minutes')"],
    ["technician_first_name", "has its technician taken off", "technician_draft = 1"],
    ["visit_day", "is cancelled", "status = 'cancelled'"],
    ["amount_due", "is taken out", "deleted_at = 'x'"],
  ] as const)("is told %s again where their visit %s after it was read", async (detail, _what, change) => {
    const line = await aCallOfAKind({ told: [detail, "last_payment"] });
    const { id: technician } = await aTechnician({ name: "Vikram Sethi" });
    const technician_id = technician ?? "";
    const window_start = after(3 * 24 * 60).toISOString();
    await aVisit({ id: "the-visit", person_id: PERSON, technician_id, window_start });
    const owes = { state: "booked", pay_at_visit: 1, amount: 900_000, amount_ex_gst: 900_000 };
    await aHold({ person_id: PERSON, technician_id, appointment_id: "the-visit", ...owes });
    const before = await told([detail]);
    await run("DELETE FROM flow_events");
    // Every detail has been read by the time the call is looked at again.
    const lookedAt = "c.kind_version IS (SELECT a.kind_version";
    await line.minute(
      0,
      onceItReads(lookedAt, () => run(`UPDATE appointments SET ${change}`)),
    );
    expect(line.asked).toEqual([]);
    expect(await stands()).toMatchObject({ state: "due", tries: 0 });
    await run("DELETE FROM flow_events");
    await line.minute(1);
    expect(line.asked).toHaveLength(1);
    expect(line.asked[0]?.about).toContain(await told([detail]));
    expect(await told([detail])).not.toBe(before);
  });

  it("rings nobody where the visit it is ahead of moves while it is briefed", async () => {
    const line = await aCallOfAKind({ told: ["last_payment"] });
    const { id: technician } = await aTechnician({ name: "Vikram Sethi" });
    const window_start = after(24 * 60).toISOString();
    await aVisit({ id: "the-visit", person_id: PERSON, technician_id: technician ?? "", window_start });
    await run("UPDATE flow_runs SET subject_kind = 'appointment', subject_id = 'the-visit'");
    const moves = async () => {
      await run("UPDATE flow_steps_done SET ahead_of = ?1 WHERE step = 'first'", window_start);
      await run("UPDATE appointments SET window_start = ?1 WHERE id = 'the-visit'", after(48 * 60).toISOString());
    };
    await run("DELETE FROM flow_events");
    await line.minute(0, onceItReads("captured_at", moves));
    expect(await env.DB.prepare("SELECT ahead_of FROM flow_steps_done WHERE step = 'first'").first("ahead_of")).toBe(
      window_start,
    );
    expect(line.asked).toEqual([]);
    expect(await stands()).toMatchObject({ state: "due", tries: 0 });
  });

  it("is briefed again where its kind's agent changes while it is briefed, and keeps the version it was told by", async () => {
    const line = await aCallOfAKind({ told: ["last_payment"] });
    await line.minute(
      0,
      onceItReads("captured_at", () => kindSays({ told: ["bought"] })),
    );
    expect(line.asked).toEqual([]);
    await line.minute(1);
    expect(line.asked.map(({ about }) => about.split("\n")[0])).toEqual(["- What they bought: nothing"]);
    const [kept, newest] = await Promise.all([
      env.DB.prepare("SELECT kind_version FROM calls").first("kind_version"),
      env.DB.prepare("SELECT kind_version FROM call_agents").first("kind_version"),
    ]);
    expect(kept).toBe(newest);
  });

  it("rings nobody where they are merged while it is briefed, and is the kept record's", async () => {
    const line = await aCallOfAKind({ told: ["full_name", "last_payment"] });
    const { id: kept = "" } = await aPerson({ name: "Karan B" });
    const merges = () => merge(kept, PERSON, after(0));
    await line.minute(0, onceItReads("captured_at", merges));
    expect(line.asked).toEqual([]);
    expect(await stands()).toMatchObject({ person_id: kept, tries: 0 });
  });
});
