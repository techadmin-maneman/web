// Growth's cohorts of people who have not booked yet (src/domain/leads/lead-groups.ts, ADR 0391): which one each is in,
// who is in none, and what the page lists. NOW is Monday 21 September 2026, 12 noon in India. Every name and number is
// made up.

import { beforeEach, describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import { leadGroupOf, leadsInGroup, listLeadGroups } from "../../../src/domain/leads/lead-groups.ts";
import { LEAD_GROUP_DAYS, LEAD_GROUP_IDS, type LeadGroupId } from "../../../src/policy/lead-groups.ts";
import { aConsent, aHold, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { writeRow, type RowOf } from "../fixtures/rows.ts";
import { markDatabase, NOW } from "../helpers.ts";

const WINDOW = { days: LEAD_GROUP_DAYS, now: NOW };
const TODAY = "2026-09-20T18:30:00.000Z";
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

const wrote = (personId: string | null, at: string | null, mobile = "+919800000001") =>
  writeRow(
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

const listed = (reach: string | null = null) => listLeadGroups(env.DB, { ...WINDOW, reach, todayFrom: TODAY });
const peopleIn = async (group: LeadGroupId, reach: string | null = null) =>
  (await leadsInGroup(env.DB, group, { ...WINDOW, reach })).map((lead) => lead.id);

/** The cohorts this person is in: one, or none, and the same read of them alone. */
async function cohortsOf(personId: string): Promise<LeadGroupId[]> {
  const each = await Promise.all(
    LEAD_GROUP_IDS.map(async (id) => ((await peopleIn(id)).includes(personId) ? [id] : [])),
  );
  const groups = each.flat();
  expect(await leadGroupOf(env.DB, personId, WINDOW)).toBe(groups[0] ?? null);
  return groups;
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

  it("goes by when they called, not by a code for their number kept on that lead later", async () => {
    const id = await reached({ source: "phone", created_at: ago(20), number_proved_at: ago(1) });
    expect(await leadsInGroup(env.DB, "met", { ...WINDOW, reach: null })).toMatchObject([{ id, at: ago(20) }]);
  });

  it("goes by when they pressed Book, not by a sign-in's code kept on that lead later", async () => {
    const id = await reached({ city: "Gurgaon", created_at: ago(20), number_proved_at: ago(1) });
    expect(await leadsInGroup(env.DB, "times", { ...WINDOW, reach: null })).toMatchObject([{ id, at: ago(20) }]);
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

  it("is none for someone we wrote to who never wrote, nor for a chat with nobody of ours", async () => {
    const { id = "" } = await aPerson();
    await wrote(id, null);
    await wrote(null, ago(1), "+919800000002");
    expect(await cohortsOf(id)).toEqual([]);
    expect((await listed()).map((group) => group.leads)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });
});

describe("who is in none", () => {
  it("someone who has a visit, holds a time or asked for one", async () => {
    const visited = await reached({ city: "Gurgaon" });
    await aVisit({ person_id: visited, type: "consultation" });
    const holding = await reached({ city: "Gurgaon" });
    const { id: technician_id = "" } = await aTechnician();
    await aHold({ person_id: holding, technician_id });
    const asking = await reached({ city: "Gurgaon" });
    await writeRow(
      "consultation_requests",
      {
        id: crypto.randomUUID(),
        person_id: asking,
        pincode: "122018",
        requested_date: "2026-09-25",
        requested_window: "morning",
        created_at: ago(1),
      },
      {},
    );
    for (const id of [visited, holding, asking]) expect(await cohortsOf(id)).toEqual([]);

    // The time they held was let go unpaid: they have not booked after all.
    await env.DB.prepare("UPDATE slot_holds SET state = 'released'").run();
    expect(await cohortsOf(holding)).toEqual(["times"]);
  });

  it("someone lost, until that is taken back", async () => {
    const id = await reached();
    await writeRow(
      "person_attribution",
      { person_id: id, lost_reason: "price", lost_at: ago(1), updated_at: ago(1) },
      {},
    );
    expect(await cohortsOf(id)).toEqual([]);
    await env.DB.prepare("UPDATE person_attribution SET lost_reason = NULL, lost_at = NULL").run();
    expect(await cohortsOf(id)).toEqual(["code"]);
  });

  it("someone Care marked not a client, until they leave their number themselves", async () => {
    const { id = "" } = await aPerson({ name: "", not_client_at: ago(1), not_client_by: "care@maneman.in" });
    await wrote(id, ago(1));
    expect(await cohortsOf(id)).toEqual([]);
    expect((await listed()).map((group) => group.leads)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    await aLead(id);
    expect(await cohortsOf(id)).toEqual(["code"]);
  });

  it("a test record, and an erased person", async () => {
    expect(await cohortsOf(await reached({}, { test_record: 1 }))).toEqual([]);
    expect(await cohortsOf(await reached({}, { erased_at: ago(1) }))).toEqual([]);
  });

  it("someone whose lead and last message are over 30 days old", async () => {
    const old = await reached({ created_at: ago(31) });
    await wrote(old, ago(31));
    expect(await cohortsOf(old)).toEqual([]);
    const recent = await reached({ created_at: ago(29) });
    expect(await cohortsOf(recent)).toEqual(["code"]);
    expect(await leadGroupOf(env.DB, recent, { days: 28, now: NOW })).toBeNull();
  });
});

describe("what the page lists", () => {
  it("every cohort in its order, an empty one too, with who stopped today and the newest of them", async () => {
    await reached({ city: "Gurgaon", pincode_at: ago(0) });
    await reached({ city: "Gurgaon", pincode_at: ago(4), created_at: ago(5) });
    await reached({ source: "tryon" });

    expect(await listed()).toEqual([
      { id: "times", leads: 2, joined_today: 1, newest_at: ago(0) },
      ...["pincode", "code", "outside"].map((id) => ({ id, leads: 0, joined_today: 0, newest_at: null })),
      { id: "look", leads: 1, joined_today: 0, newest_at: ago(2) },
      ...["wrote", "met"].map((id) => ({ id, leads: 0, joined_today: 0, newest_at: null })),
    ]);
  });

  it("each person by when they stopped there, with their place, their channel and how to reach them", async () => {
    const first = await reached(
      { city: "Gurgaon", pincode: "400050", pincode_at: ago(3), pincode_served: 0 },
      { name: "Asha Rao", mobile_e164: "+919810000002", contactable: 1 },
    );
    const second = await reached(
      { pincode: "122018", pincode_at: ago(1), pincode_served: 0 },
      { name: "", mobile_e164: "+919810000003" },
    );
    await aConsent(second, { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1" });
    await writeRow("person_attribution", { person_id: first, attributed_channel: "meta_ads", updated_at: ago(1) }, {});

    expect(await leadsInGroup(env.DB, "outside", { ...WINDOW, reach: null })).toEqual([
      {
        id: second,
        name: "",
        mobile_e164: "+919810000003",
        city: "Gurgaon",
        pincode: "122018",
        channel: "direct",
        at: ago(1),
        reach: "whatsapp",
      },
      {
        id: first,
        name: "Asha Rao",
        mobile_e164: "+919810000002",
        city: null,
        pincode: "400050",
        channel: "meta_ads",
        at: ago(3),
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
    expect(await leadsInGroup(env.DB, "outside", { ...WINDOW, reach: null })).toMatchObject([
      { city: null, pincode: "400051" },
    ]);
  });

  it("only the people in the caller's cities, found by the pincode they gave, else the city of their lead", async () => {
    const gurgaon = await reached({ pincode: "122018", pincode_at: ago(1), pincode_served: 1 });
    const delhi = await reached({ pincode: "110017", pincode_at: ago(1), pincode_served: 1 });
    await reached({ number_proved_at: ago(1) });
    const beforePincodes = await reached({ city: "Gurgaon" });
    await reached({ city: "Gurgaon", pincode: "400050", pincode_at: ago(1), pincode_served: 0 });
    const reach = JSON.stringify(["Gurgaon"]);

    expect(await leadsInGroup(env.DB, "times", { ...WINDOW, reach })).toMatchObject([
      { id: gurgaon, city: "Gurgaon", pincode: "122018" },
      { id: beforePincodes, city: "Gurgaon", pincode: null },
    ]);
    expect(await peopleIn("times", JSON.stringify(["Delhi"]))).toEqual([delhi]);
    const counted = async (only: string | null) =>
      Object.fromEntries((await listed(only)).map((group) => [group.id, group.leads]));
    expect(await counted(reach)).toMatchObject({ times: 2, outside: 0, pincode: 0 });
    expect(await counted(null)).toMatchObject({ times: 3, outside: 1, pincode: 1 });
  });
});
