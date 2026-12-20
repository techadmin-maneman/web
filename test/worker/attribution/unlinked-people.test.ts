// The foot of the campaign links' table (docs/decisions/0421-one-campaign-link-a-person.md): everyone on no link, as
// referred by a client or a partner, or neither; each person in one row alone, so that the rows add up to everyone, and
// each figure as long as the list it opens. Every name and number is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { refreshAttribution } from "../../../src/domain/attribution/attribution.ts";
import { aPerson } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { captureLogs, eraseByMobile, markDatabase, NOW, request } from "../helpers.ts";
import { enforce, listStaff, opsAs, person, type GrantCode } from "../ops/staff-fixtures.ts";

const GROWTH = "growth@maneman.test";
const CARE = "care@maneman.test";
const STALL = "6f1d6a3e-2b7c-4c1e-9d55-0b8f1f3a7c31";
const AT = NOW.toISOString();
const PEOPLE = {
  arjun: "11111111-1111-4111-8111-111111111121",
  kabir: "11111111-1111-4111-8111-111111111122",
  rohit: "11111111-1111-4111-8111-111111111123",
  dev: "11111111-1111-4111-8111-111111111124",
  nikhil: "11111111-1111-4111-8111-111111111125",
} as const;
const MOBILE = { arjun: "+919876511121", nikhil: "+919876511125" };

const as = (email: string) => opsAs(person(email));

async function came(personId: string, linkId: string | null, at: string) {
  const channel = linkId === null ? "organic_search" : "society";
  await writeRow(
    "touches",
    { via: "site", campaign_signal: linkId === null ? 0 : 1 },
    { id: crypto.randomUUID(), at, channel, link_id: linkId, person_id: personId },
  );
  await refreshAttribution(env.DB, personId, NOW);
}

const when = { first_touch_at: AT, created_at: AT, updated_at: AT };
const byClient = (friend: string) =>
  writeRow(
    "referral_attributions",
    { via: "consultation", ...when },
    { id: crypto.randomUUID(), code: "ARJUN1", referred_person_id: friend },
  );
const byPartner = (friend: string) =>
  writeRow(
    "channel_attributions",
    { via: "consultation", ...when },
    { id: crypto.randomUUID(), channel_id: "ch1", referred_person_id: friend },
  );

const tag = (id: string, method: "POST" | "DELETE") =>
  request(as(CARE), `/api/clients/${id}/link-tag`, {
    method,
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
    ...(method === "POST" ? { body: JSON.stringify({ link_id: STALL }) } : {}),
  });

interface Person {
  readonly id: string;
  readonly name: string;
  readonly mobile: string | null;
  readonly referrer?: string;
  readonly referrer_name?: string | null;
  readonly referrer_mobile?: string | null;
  readonly channel?: string | null;
}
const opened = async (which: string) =>
  (await (await request(as(GROWTH), `/api/campaign-links/${which}`)).json<{ people: Person[] }>()).people;

/** Who is in each row, once the figures are found to add up to everyone and each to be as long as its list. */
async function rowsOfTheFoot() {
  const listed = await request(as(GROWTH), "/api/campaign-links");
  const { links, people } = await listed.json<{
    links: { people: number }[];
    people: { referred: number; neither: number; everyone: number };
  }>();
  const onLinks = links.reduce((sum, link) => sum + link.people, 0);
  expect(onLinks + people.referred + people.neither).toBe(people.everyone);
  const [linked, referred, neither] = [
    await opened(`${STALL}/people`),
    await opened("people/referred"),
    await opened("people/neither"),
  ];
  expect([linked.length, referred.length, neither.length]).toEqual([onLinks, people.referred, people.neither]);
  const ids = (list: Person[]) => list.map(({ id }) => id).sort();
  const everyone = [linked, referred, neither].flatMap(ids);
  expect(new Set(everyone).size).toBe(everyone.length);
  return { linked: ids(linked), referred: ids(referred), neither: ids(neither) };
}

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await listStaff(CARE, ["customer_care:manage:national"]);
  await listStaff(GROWTH, ["growth:manage:national"]);
  await aPerson({ id: PEOPLE.arjun, name: "Arjun Mehta", mobile_e164: MOBILE.arjun });
  await aPerson({ id: PEOPLE.kabir, name: "Kabir Suri", mobile_e164: "+919876511122" });
  await aPerson({ id: PEOPLE.rohit, name: "Rohit Bedi", mobile_e164: "+919876511123" });
  await aPerson({ id: PEOPLE.dev, name: "Dev Anand", mobile_e164: "+919876511124" });
  await aPerson({ id: PEOPLE.nikhil, name: "Nikhil Rao", mobile_e164: MOBILE.nikhil });
  await writeRow(
    "campaign_links",
    { kind: "society", utm_source: "society", utm_medium: "offline", utm_campaign: "stall" },
    { id: STALL, name: "Palm Court", slug: "palm", code: "PALM23", created_by: GROWTH, created_at: AT },
  );
  await writeRow("referral_codes", { created_at: AT, updated_at: AT }, { code: "ARJUN1", person_id: PEOPLE.arjun });
  await writeRow(
    "referral_channels",
    { friend_visits: 1, valid_days: 90, commission: 0, opens: 0 },
    { id: "ch1", name: "Sharp Cuts", code: "SHARP", created_by: GROWTH, created_at: AT },
  );
});

describe("the foot of the links' table", () => {
  it("puts each person in one row, the first that fits, and adds up to everyone", async () => {
    await came(PEOPLE.kabir, STALL, "2026-09-02T06:00:00.000Z");
    await byClient(PEOPLE.kabir);
    await came(PEOPLE.rohit, null, "2026-09-03T06:00:00.000Z");
    await byClient(PEOPLE.rohit);
    await byPartner(PEOPLE.dev);
    await came(PEOPLE.nikhil, null, "2026-09-04T06:00:00.000Z");
    expect(await rowsOfTheFoot()).toEqual({
      linked: [PEOPLE.kabir],
      referred: [PEOPLE.rohit, PEOPLE.dev],
      neither: [PEOPLE.arjun, PEOPLE.nikhil],
    });
  });

  it("moves someone referred to the link they are tagged to, and back once the tag is off", async () => {
    await byPartner(PEOPLE.dev);
    const before = await rowsOfTheFoot();
    expect(before.referred).toEqual([PEOPLE.dev]);
    await tag(PEOPLE.dev, "POST");
    expect(await rowsOfTheFoot()).toMatchObject({ linked: [PEOPLE.dev], referred: [] });
    await tag(PEOPLE.dev, "DELETE");
    expect(await rowsOfTheFoot()).toEqual(before);
  });

  it("names who referred each, a client or a partner, and nobody for a client erased since", async () => {
    await byClient(PEOPLE.rohit);
    await byPartner(PEOPLE.dev);
    const who = async () =>
      (await opened("people/referred")).map((friend) => [
        friend.id,
        friend.referrer,
        friend.referrer_name,
        friend.referrer_mobile,
      ]);
    expect(await who()).toEqual(
      expect.arrayContaining([
        [PEOPLE.rohit, "client", "Arjun Mehta", null],
        [PEOPLE.dev, "partner", "Sharp Cuts", null],
      ]),
    );
    await eraseByMobile(MOBILE.arjun);
    expect(await who()).toContainEqual([PEOPLE.rohit, "client", null, null]);
  });

  it("gives a client's number only where they gave no name", async () => {
    await byClient(PEOPLE.rohit);
    await env.DB.prepare("UPDATE people SET name = '' WHERE id = ?1").bind(PEOPLE.arjun).run();
    expect(await opened("people/referred")).toMatchObject([
      { id: PEOPLE.rohit, referrer_name: "", referrer_mobile: MOBILE.arjun },
    ]);
  });

  it("never gives a partner's name for a client's, for someone both sent", async () => {
    await byClient(PEOPLE.rohit);
    await byPartner(PEOPLE.rohit);
    expect(await opened("people/referred")).toMatchObject([{ referrer: "client", referrer_name: "Arjun Mehta" }]);
    await eraseByMobile(MOBILE.arjun);
    expect(await opened("people/referred")).toMatchObject([{ referrer: "client", referrer_name: null }]);
  });

  it("names the record a referrer's was merged into, as their code stays with the one merged", async () => {
    await byClient(PEOPLE.rohit);
    await env.DB.prepare("UPDATE people SET merged_into = ?2, erased_at = ?3 WHERE id = ?1")
      .bind(PEOPLE.arjun, PEOPLE.kabir, AT)
      .run();
    expect(await opened("people/referred")).toMatchObject([{ id: PEOPLE.rohit, referrer_name: "Kabir Suri" }]);
  });

  it("gives the channel of those nobody referred, and none where nothing is recorded", async () => {
    await came(PEOPLE.nikhil, null, "2026-09-04T06:00:00.000Z");
    const channels = new Map((await opened("people/neither")).map(({ id, channel }) => [id, channel]));
    expect(channels.get(PEOPLE.nikhil)).toBe("organic_search");
    expect(channels.get(PEOPLE.arjun)).toBeNull();
  });

  it("gives the number of someone who has given no name, and neither once it is someone else's", async () => {
    await env.DB.prepare("UPDATE people SET name = '' WHERE id IN (?1, ?2)").bind(PEOPLE.kabir, PEOPLE.dev).run();
    await env.DB.prepare("UPDATE people SET mobile_e164 = 'released:' || id WHERE id = ?1").bind(PEOPLE.dev).run();
    const listed = new Map((await opened("people/neither")).map((each) => [each.id, each]));
    expect(listed.get(PEOPLE.kabir)).toMatchObject({ name: "", mobile: "+919876511122" });
    expect(listed.get(PEOPLE.dev)).toMatchObject({ name: "", mobile: null });
  });

  it("leaves out a test record, as every growth figure does, on a link or off it", async () => {
    await came(PEOPLE.kabir, STALL, "2026-09-02T06:00:00.000Z");
    await env.DB.prepare("UPDATE people SET test_record = 1 WHERE id IN (?1, ?2)").bind(PEOPLE.kabir, PEOPLE.dev).run();
    expect(await rowsOfTheFoot()).toEqual({
      linked: [],
      referred: [],
      neither: [PEOPLE.arjun, PEOPLE.rohit, PEOPLE.nikhil],
    });
  });

  it("counts nobody erased, nor anyone marked not a client, on a link or off it", async () => {
    await came(PEOPLE.kabir, STALL, "2026-09-02T06:00:00.000Z");
    await env.DB.prepare("UPDATE people SET not_client_at = ?1, not_client_by = ?2 WHERE id IN (?3, ?4)")
      .bind(AT, CARE, PEOPLE.kabir, PEOPLE.dev)
      .run();
    await eraseByMobile(MOBILE.nikhil);
    expect(await rowsOfTheFoot()).toEqual({
      linked: [],
      referred: [],
      neither: [PEOPLE.arjun, PEOPLE.rohit],
    });
  });

  it("names them only to who sees every client", async () => {
    await enforce();
    const statuses = async (email: string, codes: readonly GrantCode[]) => {
      await listStaff(email, codes);
      const asked = ["referred", "neither"].map((row) => request(as(email), `/api/campaign-links/people/${row}`));
      return (await Promise.all(asked)).map(({ status }) => status);
    };
    expect(await statuses("alone@maneman.test", ["growth:view:national"])).toEqual([403, 403]);
    expect(await statuses("care2@maneman.test", ["clients_care:view:national"])).toEqual([403, 403]);
    expect(await statuses("both@maneman.test", ["growth:view:national", "clients_care:view:national"])).toEqual([
      200, 200,
    ]);
  });
});
