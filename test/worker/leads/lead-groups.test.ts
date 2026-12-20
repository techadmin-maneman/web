// Growth's cohorts of the people who reached us (src/domain/leads/lead-groups.ts, ADR 0391): which one each is in, where
// each stands, who is in none, whom the days chosen count, and the days before. NOW is Monday 21 September 2026, 12 noon
// in India. Every name and number is made up.

import { beforeEach, describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import { leadGroupOf, leadsInGroup, listLeadGroups } from "../../../src/domain/leads/lead-groups.ts";
import type { Days } from "../../../src/lib/india-time.ts";
import {
  LEAD_GROUP_IDS,
  STEPS_KEPT_FROM,
  type CohortStatus,
  type LeadGroupId,
} from "../../../src/policy/lead-groups.ts";
import { aChatMessage, aConsent, aHold, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { writeRow, type RowOf } from "../fixtures/rows.ts";
import { markDatabase, NOW } from "../helpers.ts";

const EVER: Days = {};
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();

const aLead = (personId: string, row: RowOf<"leads"> = {}) =>
  writeRow(
    "leads",
    { id: crypto.randomUUID(), person_id: personId, created_at: ago(2), source: "form", request_id: "r" },
    row,
  );

/** Someone new with a lead, as `row` has it: their ID. */
async function reached(row: RowOf<"leads"> = {}, person: RowOf<"people"> = {}): Promise<string> {
  const { id = "" } = await aPerson(person);
  await aLead(id, row);
  return id;
}

/** A chat of theirs, or of nobody's, whose last message from them came `at`: its ID. */
async function wrote(personId: string | null, at: string | null, mobile = "+919800000001"): Promise<string> {
  const { id = "" } = await writeRow(
    "conversations",
    {
      id: crypto.randomUUID(),
      person_id: personId,
      mobile_e164: mobile,
      state: "open",
      opened_at: ago(3),
      last_message_at: ago(3),
      last_inbound_at: at,
      created_at: ago(3),
      updated_at: ago(3),
    },
    {},
  );
  return id;
}

const said = (conversation_id: string, row: RowOf<"chat_messages">) => aChatMessage({ conversation_id, ...row });

/** A call to them, logged, that nobody took. */
const aContact = (personId: string, at = ago(1)) =>
  writeRow(
    "lead_contacts",
    {
      id: crypto.randomUUID(),
      person_id: personId,
      way: "call",
      outcome: "no_answer",
      at,
      logged_by: "growth@maneman.test",
    },
    {},
  );

/** Their asking for a consultation. */
const anAsk = (personId: string, at: string) =>
  writeRow(
    "consultation_requests",
    {
      id: crypto.randomUUID(),
      person_id: personId,
      pincode: "122018",
      requested_date: "2026-09-25",
      requested_window: "morning",
      created_at: at,
    },
    {},
  );

const aLinkRow = (id: string, name: string): RowOf<"campaign_links"> => ({
  id,
  name,
  kind: "offer",
  utm_source: "meta",
  utm_medium: "paid",
  utm_campaign: id,
  slug: id,
  code: id,
  created_by: "growth@maneman.test",
  created_at: ago(9),
});

const listed = async (reach: string | null = null, joined = EVER, now = NOW) =>
  listLeadGroups(env.DB, { reach, joined, now });
/** How many people each cohort counts, whatever became of them. */
const counted = async (reach: string | null = null, joined = EVER) =>
  Object.fromEntries(
    (await listed(reach, joined)).groups.map((group) => [
      group.id,
      group.booked + group.contacted + group.not_contacted + group.dont_contact + group.lost,
    ]),
  );
const peopleIn = async (group: LeadGroupId, reach: string | null = null, joined = EVER) =>
  (await leadsInGroup(env.DB, group, { reach, joined })).map((lead) => lead.id);

/** The cohorts this person came to: one, or none. */
async function cohortsOf(personId: string): Promise<LeadGroupId[]> {
  const each = await Promise.all(
    LEAD_GROUP_IDS.map(async (id) => ((await peopleIn(id)).includes(personId) ? [id] : [])),
  );
  return each.flat();
}

/** Where they stand, in the one cohort they came to. */
async function statusOf(personId: string): Promise<CohortStatus | undefined> {
  const [group] = await cohortsOf(personId);
  if (group === undefined) return undefined;
  const people = await leadsInGroup(env.DB, group, { reach: null, joined: EVER });
  const { groups } = await listed();
  const status = people.find((lead) => lead.id === personId)?.status;
  // The bar counts them where the list puts them.
  if (status !== undefined) expect(groups.find(({ id }) => id === group)?.[status]).toBeGreaterThan(0);
  return status;
}

beforeEach(async () => {
  await markDatabase();
  for (const [pincode, city] of [
    ["122018", "Gurgaon"],
    ["110017", "Delhi"],
  ] as const) {
    await writeRow("serviceable_pincodes", { pincode, area: "An area", city, served: 1 }, {});
  }
});

describe("the cohort someone is in", () => {
  it.each<[string, RowOf<"leads">, LeadGroupId]>([
    ["left a number and never proved it", {}, "code"],
    ["proved it, and gave no pincode", { number_proved_at: ago(2) }, "pincode"],
    [
      "gave a pincode we serve, and never pressed Book",
      { pincode: "122018", pincode_at: ago(2), pincode_served: 1, number_proved_at: ago(2) },
      "times",
    ],
    [
      "pressed Book, and picked no time",
      { city: "Gurgaon", pincode: "122018", pincode_at: ago(2), pincode_served: 1 },
      "times",
    ],
    ["pressed Book before pincodes were kept", { city: "Gurgaon" }, "times"],
    [
      "pressed Book, then went back and gave a pincode we do not serve",
      { city: "Gurgaon", pincode: "400050", pincode_at: ago(2), pincode_served: 0, number_proved_at: ago(2) },
      "outside",
    ],
    [
      "gave a pincode we do not serve",
      { pincode: "400050", pincode_at: ago(2), pincode_served: 0, number_proved_at: ago(2) },
      "outside",
    ],
    ["joined a waitlist", { source: "waitlist" }, "outside"],
    ["tried a look", { source: "tryon" }, "look"],
    ["wrote to us", { source: "whatsapp" }, "wrote"],
    ["was met or called", { source: "phone" }, "met"],
  ])("someone who %s", async (_what, row, group) => {
    expect(await cohortsOf(await reached(row))).toEqual([group]);
  });

  it("is the furthest they got, whichever lead came last", async () => {
    const id = await reached({ city: "Gurgaon", created_at: ago(20) });
    await aLead(id, { source: "tryon", created_at: ago(1) });
    expect(await cohortsOf(id)).toEqual(["times"]);
    await aLead(id, { pincode: "400050", pincode_at: ago(1), pincode_served: 0, created_at: ago(1) });
    expect(await cohortsOf(id)).toEqual(["times"]);
  });

  it("is Wrote on WhatsApp for a chat alone, and not over what a lead shows", async () => {
    const { id = "" } = await aPerson();
    await wrote(id, ago(1));
    expect(await cohortsOf(id)).toEqual(["wrote"]);
    await aLead(id, { source: "tryon" });
    expect(await cohortsOf(id)).toEqual(["look"]);
  });

  it("is a person's own when one is asked about alone, whoever else has come", async () => {
    const [look, { id: chatted = "" }, { id: nobodys = "" }, code] = [
      await reached({ source: "tryon" }),
      await aPerson(),
      await aPerson(),
      await reached(),
    ];
    await wrote(chatted, ago(1));
    const asked = [look, chatted, nobodys, code].map((id) => leadGroupOf(env.DB, id));
    expect(await Promise.all(asked)).toEqual(["look", "wrote", null, "code"]);
  });

  it("is none for someone we wrote to who never wrote, nor for a chat with nobody of ours", async () => {
    const { id = "" } = await aPerson();
    await wrote(id, null);
    await wrote(null, ago(1), "+919800000002");
    expect(await cohortsOf(id)).toEqual([]);
    expect(Object.values(await counted())).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });
});

describe("where they stand", () => {
  /** Someone our messages reach, who left a number and stopped. */
  async function reachable(row: RowOf<"leads"> = {}): Promise<string> {
    const id = await reached(row, { contactable: 1 });
    await aConsent(id, { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1" });
    return id;
  }
  const isLost = (personId: string) =>
    writeRow(
      "person_attribution",
      { person_id: personId, lost_reason: "price", lost_at: ago(1), updated_at: ago(1) },
      {},
    );

  it("is booked with a visit, a time held or a consultation asked for, and stays in the cohort they came to", async () => {
    const visited = await reached({ city: "Gurgaon" });
    await aVisit({ person_id: visited, type: "consultation" });
    const holding = await reachable({ city: "Gurgaon" });
    const { id: technician_id = "" } = await aTechnician();
    await aHold({ person_id: holding, technician_id });
    const asking = await reached({ city: "Gurgaon" });
    await anAsk(asking, ago(1));
    for (const id of [visited, holding, asking]) {
      expect(await statusOf(id)).toBe("booked");
      expect(await cohortsOf(id)).toEqual(["times"]);
      expect(await leadGroupOf(env.DB, id)).toBeNull();
    }

    // The time they held was let go unpaid: they have not booked after all.
    await env.DB.prepare("UPDATE slot_holds SET state = 'released'").run();
    expect(await statusOf(holding)).toBe("not_contacted");
    expect(await leadGroupOf(env.DB, holding)).toBe("times");
    // Nor has someone whose visit was deleted.
    await env.DB.prepare("UPDATE appointments SET deleted_at = ?1").bind(ago(1)).run();
    expect(await statusOf(visited)).not.toBe("booked");
  });

  it("is lost once marked so, until that is taken back", async () => {
    const id = await reachable();
    await isLost(id);
    expect(await statusOf(id)).toBe("lost");
    expect(await leadGroupOf(env.DB, id)).toBeNull();
    await env.DB.prepare("UPDATE person_attribution SET lost_reason = NULL, lost_at = NULL").run();
    expect(await statusOf(id)).toBe("not_contacted");
    expect(await leadGroupOf(env.DB, id)).toBe("code");
  });

  it("is booked over lost, and lost over not to be contacted", async () => {
    const booked = await reached();
    await isLost(booked);
    await aVisit({ person_id: booked, type: "consultation" });
    expect(await statusOf(booked)).toBe("booked");
    const lost = await reached();
    await isLost(lost);
    expect(await statusOf(lost)).toBe("lost");
  });

  it("is not to be contacted where nothing reaches them, whatever was said before", async () => {
    const id = await reached();
    await aContact(id);
    expect(await statusOf(id)).toBe("dont_contact");
  });

  it("is contacted by a call logged, or a lead taken by phone", async () => {
    const called = await reachable();
    expect(await statusOf(called)).toBe("not_contacted");
    await aContact(called);
    expect(await statusOf(called)).toBe("contacted");
    expect(await statusOf(await reachable({ source: "phone" }))).toBe("contacted");
  });

  it("is contacted by a message one of us wrote, and by no automatic reply", async () => {
    const id = await reachable();
    const chat = await wrote(id, ago(1));
    await said(chat, { direction: "in", author: "client" });
    await said(chat, { direction: "out", author: "system" });
    expect(await statusOf(id)).toBe("not_contacted");
    await said(chat, { direction: "out", author: "care@maneman.in" });
    expect(await statusOf(id)).toBe("contacted");
  });

  it("is contacted by a cohort's message, and not by one stopped before any try", async () => {
    const id = await reachable();
    const send = crypto.randomUUID();
    await writeRow(
      "cohort_sends",
      { id: send, lead_group: "code", person_id: id, template: "cohort_consultation_v1", created_at: ago(1) },
      {},
    );
    expect(await statusOf(id)).toBe("contacted");
    await writeRow(
      "outbound_messages",
      {
        id: crypto.randomUUID(),
        person_id: id,
        kind: "cohort_message",
        subject_kind: "cohort_send",
        subject_id: send,
        state: "skipped",
        attempts: 0,
        created_at: ago(1),
      },
      {},
    );
    expect(await statusOf(id)).toBe("not_contacted");
  });

  it("is contacted by no cohort's message WhatsApp refused, nor is that their last contact", async () => {
    const id = await reachable();
    const send = crypto.randomUUID();
    await writeRow(
      "cohort_sends",
      { id: send, lead_group: "code", person_id: id, template: "cohort_consultation_v1", created_at: ago(1) },
      {},
    );
    const { id: message = "" } = await writeRow(
      "outbound_messages",
      {
        id: crypto.randomUUID(),
        person_id: id,
        kind: "cohort_message",
        subject_kind: "cohort_send",
        subject_id: send,
        state: "sent",
        attempts: 1,
        created_at: ago(1),
      },
      {},
    );
    const theirs = async () => (await leadsInGroup(env.DB, "code", { reach: null, joined: EVER }))[0];
    expect(await theirs()).toMatchObject({ id, status: "contacted", messaged_at: ago(1) });
    await env.DB.prepare("UPDATE outbound_messages SET state = 'failed' WHERE id = ?1").bind(message).run();
    expect(await theirs()).toMatchObject({ id, status: "not_contacted", messaged_at: null });
  });

  it("lists everyone nobody has contacted across the cohorts, each with their own", async () => {
    const code = await reachable({ created_at: ago(3) });
    const look = await reachable({ source: "tryon", created_at: ago(1) });
    await aContact(await reachable());
    expect(await leadsInGroup(env.DB, "not_contacted", { reach: null, joined: EVER })).toMatchObject([
      { id: look, lead_group: "look", status: "not_contacted" },
      { id: code, lead_group: "code", status: "not_contacted" },
    ]);
  });
});

describe("who is in none", () => {
  it("someone Care marked not a client, until they leave their number themselves", async () => {
    const { id = "" } = await aPerson({ name: "", not_client_at: ago(1), not_client_by: "care@maneman.in" });
    await wrote(id, ago(1));
    expect(await cohortsOf(id)).toEqual([]);
    expect(Object.values(await counted())).toEqual([0, 0, 0, 0, 0, 0, 0]);
    await aLead(id);
    expect(await cohortsOf(id)).toEqual(["code"]);
  });

  it("a test record, and an erased person", async () => {
    expect(await cohortsOf(await reached({}, { test_record: 1 }))).toEqual([]);
    expect(await cohortsOf(await reached({}, { erased_at: ago(1) }))).toEqual([]);
  });
});

describe("the days chosen", () => {
  const LAST_7: Days = { from: "2026-09-15", to: "2026-09-21" };
  const LAST_90: Days = { from: "2026-06-24", to: "2026-09-21" };

  it("count someone by the day they first reached us, however long ago they stopped", async () => {
    const id = await reached({ created_at: ago(60), number_proved_at: ago(45) });
    expect(await peopleIn("pincode", null, LAST_90)).toEqual([id]);
    expect(await counted(null, LAST_90)).toMatchObject({ pincode: 1 });
    expect(await peopleIn("pincode", null, LAST_7)).toEqual([]);
    expect(await counted(null, LAST_7)).toMatchObject({ pincode: 0 });

    // They came back this week: they joined 60 days ago all the same.
    await aLead(id, { number_proved_at: ago(1), created_at: ago(1) });
    expect(await peopleIn("pincode", null, LAST_7)).toEqual([]);
  });

  it("run from the first midnight in India to the last, each day included", async () => {
    const at = (created_at: string) => reached({ created_at });
    await at("2026-09-14T18:29:59.000Z");
    const first = await at("2026-09-14T18:30:00.000Z");
    const last = await at("2026-09-18T18:29:59.000Z");
    await at("2026-09-18T18:30:00.000Z");
    expect(await peopleIn("code", null, { from: "2026-09-15", to: "2026-09-18" })).toEqual([last, first]);
  });

  it("go by when we first had their details, for someone with no lead", async () => {
    const { id = "" } = await aPerson({ created_at: ago(40) });
    await wrote(id, ago(1));
    expect(await peopleIn("wrote", null, LAST_7)).toEqual([]);
    expect(await peopleIn("wrote", null, LAST_90)).toEqual([id]);
  });
});

describe("the days before", () => {
  const LAST_7: Days = { from: "2026-09-15", to: "2026-09-21" };

  it("are the same number just before, and none where an end is open", async () => {
    expect((await listed(null, LAST_7)).before).toMatchObject({
      from: "2026-09-08",
      to: "2026-09-14",
      stoodOn: "2026-09-14",
    });
    for (const open of [{}, { from: "2026-09-15" }, { to: "2026-09-21" }])
      expect((await listed(null, open)).before).toBeNull();
    // Days still to come are not counted, and there is nothing before days that are all still to come.
    expect((await listed(null, { ...LAST_7, to: "2026-09-30" })).before).toMatchObject({ from: "2026-09-08" });
    expect((await listed(null, { from: "2026-09-25", to: "2026-09-30" })).before).toBeNull();
  });

  it("count their people as they stood then, so both had as long to book", async () => {
    const bookedThen = await reached({ created_at: ago(10) });
    await aVisit({ person_id: bookedThen, type: "consultation", first_seen_at: ago(8) });
    const bookedSince = await reached({ created_at: ago(9) });
    await aVisit({ person_id: bookedSince, type: "consultation", first_seen_at: ago(2) });
    const heldSince = await reached({ created_at: ago(9) });
    const { id: technician_id = "" } = await aTechnician();
    await aHold({ person_id: heldSince, technician_id, created_at: ago(2) });
    await anAsk(await reached({ created_at: ago(9) }), ago(2));
    await reached({ created_at: ago(1) });
    expect((await listed(null, LAST_7)).before).toMatchObject({ came: 4, booked: 1 });
  });

  it("give a cohort its own only once how far people got was kept for all of them", async () => {
    const day = (offset: number) => new Date(Date.parse(`${STEPS_KEPT_FROM}T06:30:00.000Z`) + offset * 86_400_000);
    const of = (from: number, to: number): Days => ({
      from: day(from).toISOString().slice(0, 10),
      to: day(to).toISOString().slice(0, 10),
    });
    await reached({ created_at: day(0).toISOString() });
    const early = await listed(null, of(6, 12), day(12));
    expect(early.before).toMatchObject({ came: 1, booked: 0 });
    expect(early.groups.map((group) => group.before)).toEqual(LEAD_GROUP_IDS.map(() => null));

    const kept = await listed(null, of(7, 13), day(13));
    expect(Object.fromEntries(kept.groups.map((group) => [group.id, group.before]))).toMatchObject({
      code: { came: 1, booked: 0 },
      times: { came: 0, booked: 0 },
    });
  });

  it("put each person at the step they had taken by then", async () => {
    const start = Date.parse(`${STEPS_KEPT_FROM}T06:30:00.000Z`);
    const day = (offset: number) => new Date(start + offset * 86_400_000).toISOString();
    await reached({
      created_at: day(1),
      number_proved_at: day(2),
      pincode: "122018",
      pincode_at: day(10),
      pincode_served: 1,
      city: "Gurgaon",
    });
    // Someone who came back since and saw the times, and someone we wrote to who has written back since.
    const again = await reached({ created_at: day(2) });
    await aLead(again, { created_at: day(10), city: "Gurgaon" });
    const { id: answered = "" } = await aPerson({ created_at: day(2) });
    const chat = await wrote(answered, day(10));
    await said(chat, { direction: "out", sent_at: day(3) });
    await said(chat, { direction: "in", sent_at: day(10) });
    const { before, groups } = await listed(
      null,
      { from: day(7).slice(0, 10), to: day(13).slice(0, 10) },
      new Date(day(13)),
    );
    expect(before).toMatchObject({ came: 2 });
    expect(groups.filter((group) => group.before?.came === 1).map((group) => group.id)).toEqual(["pincode", "code"]);
  });
});

describe("what the page lists", () => {
  it("every cohort in its order, an empty one too", async () => {
    await reached({ city: "Gurgaon" });
    await reached({ source: "tryon" });
    const none = { booked: 0, contacted: 0, not_contacted: 0, dont_contact: 0, lost: 0, before: null };
    expect(await listed()).toEqual({
      groups: LEAD_GROUP_IDS.map((id) => ({
        ...none,
        id,
        ...(id === "times" && { dont_contact: 1 }),
        ...(id === "look" && { not_contacted: 1 }),
      })),
      before: null,
    });
  });

  it("each person by when they joined, with their place, their source, the last contact and how to reach them", async () => {
    const first = await reached(
      { city: "Gurgaon", pincode: "400050", pincode_at: ago(3), pincode_served: 0, created_at: ago(3) },
      { name: "Asha Rao", mobile_e164: "+919810000002", contactable: 1 },
    );
    const second = await reached(
      { pincode: "122018", pincode_at: ago(1), pincode_served: 0, created_at: ago(1) },
      { name: "", mobile_e164: "+919810000003" },
    );
    await aConsent(second, { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1" });
    await writeRow("person_attribution", { person_id: first, attributed_channel: "meta_ads", updated_at: ago(1) }, {});

    await writeRow("campaign_links", aLinkRow("winter", "Winter demo offer"), {});
    await env.DB.prepare(
      "UPDATE person_attribution SET tagged_link_id = 'winter', tagged_channel = 'meta_ads', tagged_by = 'g', tagged_at = ?2 WHERE person_id = ?1",
    )
      .bind(first, ago(1))
      .run();
    await aContact(first, ago(1));

    expect(await leadsInGroup(env.DB, "outside", { reach: null, joined: EVER })).toMatchObject([
      {
        id: second,
        name: "",
        mobile_e164: "+919810000003",
        status: "not_contacted",
        city: "Gurgaon",
        pincode: "122018",
        channel: "direct",
        campaign: null,
        joined_at: ago(1),
        contact: null,
        reach: "whatsapp",
      },
      {
        id: first,
        name: "Asha Rao",
        mobile_e164: "+919810000002",
        status: "contacted",
        step: "trying",
        city: null,
        pincode: "400050",
        channel: "meta_ads",
        campaign: "Winter demo offer",
        joined_at: ago(3),
        contact: JSON.stringify({ way: "call", outcome: "no_answer", at: ago(1) }),
        reach: "call",
      },
    ]);
  });

  it("gives the pincode of a waitlist joined where a lead holds none", async () => {
    const id = await reached({ source: "waitlist" });
    await writeRow(
      "waitlist_entries",
      {
        id: crypto.randomUUID(),
        pincode: "400051",
        person_id: id,
        contact_consent_at: ago(1),
        launch_alert: 1,
        created_at: ago(1),
      },
      {},
    );
    expect(await leadsInGroup(env.DB, "outside", { reach: null, joined: EVER })).toMatchObject([
      { city: null, pincode: "400051" },
    ]);
  });

  it("only the people in the caller's cities, found by the pincode they gave, else the city of their lead", async () => {
    const gurgaon = await reached({ pincode: "122018", pincode_at: ago(1), pincode_served: 1 });
    const delhi = await reached({ pincode: "110017", pincode_at: ago(1), pincode_served: 1 });
    await reached({ number_proved_at: ago(1) });
    const beforePincodes = await reached({ city: "Gurgaon", created_at: ago(3) });
    await reached({ city: "Gurgaon", pincode: "400050", pincode_at: ago(1), pincode_served: 0 });
    const reach = JSON.stringify(["Gurgaon"]);

    expect(await leadsInGroup(env.DB, "times", { reach, joined: EVER })).toMatchObject([
      { id: gurgaon, city: "Gurgaon", pincode: "122018" },
      { id: beforePincodes, city: "Gurgaon", pincode: null },
    ]);
    expect(await peopleIn("times", JSON.stringify(["Delhi"]))).toEqual([delhi]);
    expect(await counted(reach)).toMatchObject({ times: 2, outside: 0, pincode: 0 });
    expect(await counted(null)).toMatchObject({ times: 3, outside: 1, pincode: 1 });
  });
});
