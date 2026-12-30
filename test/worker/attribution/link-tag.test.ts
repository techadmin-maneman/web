// The one campaign link a person counts on (docs/decisions/0421-one-campaign-link-a-person.md): their first contact's,
// until ops tag them to another; the figure and the list it opens, always as long as each other; and the tag itself,
// which holds through later touches, comes off whole, and moves nobody's credit. Every name and number is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { refreshAttribution } from "../../../src/domain/attribution/attribution.ts";
import { peopleOnLink } from "../../../src/domain/growth/link-people.ts";
import { aPerson } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { captureLogs, eraseByMobile, markDatabase, NOW, request } from "../helpers.ts";
import { FIRST, KEPT, merge, MERGED, rows, SECOND, twoRecords } from "../merging/merged.ts";
import { enforce, listStaff, opsAs, person, type GrantCode } from "../ops/staff-fixtures.ts";

const GROWTH = "growth@maneman.test";
const CARE = "care@maneman.test";
const STALL = "6f1d6a3e-2b7c-4c1e-9d55-0b8f1f3a7c21";
const OFFER = "6f1d6a3e-2b7c-4c1e-9d55-0b8f1f3a7c22";
const OLD_STALL = "6f1d6a3e-2b7c-4c1e-9d55-0b8f1f3a7c23";
const KABIR = "11111111-1111-4111-8111-111111111113";
const NOBODY_YET = "11111111-1111-4111-8111-111111111114";

const aLink = (id: string, name: string, more: object = {}) =>
  writeRow(
    "campaign_links",
    { kind: "society", utm_source: "society", utm_medium: "offline", utm_campaign: "stall", ...more },
    { id, name, slug: id.slice(-6), code: id.slice(-6), created_by: GROWTH, created_at: "2026-09-01T06:00:00.000Z" },
  );

/** A touch of theirs, through a link or, with null, from a search, and their attribution brought up to date with it. */
async function came(personId: string, linkId: string | null, at: string) {
  await writeRow(
    "touches",
    {},
    {
      id: crypto.randomUUID(),
      at,
      via: "site",
      channel: linkId === null ? "organic_search" : linkId === OFFER ? "meta_ads" : "society",
      campaign_signal: linkId === null ? 0 : 1,
      link_id: linkId,
      person_id: personId,
    },
  );
  await refreshAttribution(env.DB, personId, NOW);
}

const as = (email: string) => opsAs(person(email));
const change = (email: string, method: "POST" | "DELETE", id: string, body?: object) =>
  request(as(email), `/api/clients/${id}/link-tag`, {
    method,
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const tag = (id: string, linkId: string, email = CARE) => change(email, "POST", id, { link_id: linkId });
const untag = (id: string, email = CARE) => change(email, "DELETE", id);

interface Listed {
  readonly id: string;
  readonly people: number;
  readonly deletable: boolean;
}
const links = async () => (await (await request(as(GROWTH), "/api/campaign-links")).json<{ links: Listed[] }>()).links;

/** The people each link counts, by its list, once its figure is found to say as many. */
async function counted() {
  const found: Record<string, string[]> = {};
  for (const link of await links()) {
    const listed = await request(as(GROWTH), `/api/campaign-links/${link.id}/people`);
    const { people } = await listed.json<{ people: { id: string }[] }>();
    expect(link.people).toBe(people.length);
    if (people.length > 0) found[link.id] = people.map(({ id }) => id).sort();
  }
  return found;
}
const foundUs = async (id: string) =>
  (await request(as(CARE), `/api/clients/${id}/attribution`)).json<{
    attributed_channel: string | null;
    first_touch: { channel: string } | null;
    tag: object | null;
  }>();

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await listStaff(CARE, ["customer_care:manage:national"]);
  await listStaff(GROWTH, ["growth:manage:national"]);
  await twoRecords();
  await aPerson({ id: KABIR, name: "Kabir Suri", mobile_e164: "+919876533333" });
  await aPerson({ id: NOBODY_YET, name: "Rohit Bedi", mobile_e164: "+919876544444" });
  await aLink(STALL, "Palm Court");
  await aLink(OFFER, "Diwali offer", { kind: "offer", utm_source: "meta", utm_medium: "paid_social" });
  await aLink(OLD_STALL, "Lake View", { retired_at: "2026-09-10T06:00:00.000Z", retired_by: GROWTH });
});

describe("the people a link counts", () => {
  it("has someone who came through two links on the first alone, and someone who came by neither first on none", async () => {
    await came(KEPT, STALL, "2026-09-02T06:00:00.000Z");
    await came(KEPT, OFFER, "2026-09-03T06:00:00.000Z");
    await came(KABIR, null, "2026-09-02T06:00:00.000Z");
    await came(KABIR, OFFER, "2026-09-04T06:00:00.000Z");
    expect(await counted()).toEqual({ [STALL]: [KEPT] });
  });

  it("adds up, link by link, to the number of different people on any", async () => {
    await came(KEPT, STALL, "2026-09-02T06:00:00.000Z");
    await came(KEPT, OFFER, "2026-09-03T06:00:00.000Z");
    await came(MERGED, OFFER, "2026-09-02T06:00:00.000Z");
    await came(MERGED, STALL, "2026-09-05T06:00:00.000Z");
    await came(KABIR, STALL, "2026-09-04T06:00:00.000Z");
    await tag(KABIR, OLD_STALL);
    await tag(NOBODY_YET, OFFER);
    const on = Object.values(await counted()).flat();
    expect(on).toHaveLength(4);
    expect(new Set(on).size).toBe(on.length);
    expect((await links()).reduce((sum, link) => sum + link.people, 0)).toBe(on.length);
  });

  it("counts two records made one once, on the link of whichever was tagged", async () => {
    await came(KEPT, STALL, "2026-09-02T06:00:00.000Z");
    await came(MERGED, OFFER, "2026-09-03T06:00:00.000Z");
    await tag(MERGED, OLD_STALL);
    expect(await merge()).toBe("merged");
    expect(await counted()).toEqual({ [OLD_STALL]: [KEPT] });
    expect((await foundUs(KEPT)).tag).toMatchObject({ channel: "society" });
  });

  it("keeps the kept record's own tag when both had one", async () => {
    await tag(KEPT, STALL);
    await tag(MERGED, OFFER);
    await merge();
    expect(await counted()).toEqual({ [STALL]: [KEPT] });
  });

  it("counts nobody erased, whether they came through the link or were tagged to it", async () => {
    await came(KEPT, STALL, "2026-09-02T06:00:00.000Z");
    await tag(MERGED, STALL);
    expect(await counted()).toEqual({ [STALL]: [KEPT, MERGED] });
    await eraseByMobile(FIRST);
    await eraseByMobile(SECOND);
    expect(await counted()).toEqual({});
  });

  it("lists each with their stage and the day they first reached us, the latest first", async () => {
    await came(KEPT, STALL, "2026-09-02T06:00:00.000Z");
    await came(KABIR, null, "2026-09-05T06:00:00.000Z");
    await tag(KABIR, STALL);
    const listed = await peopleOnLink(env.DB, STALL, { grace: 7, today: "2026-09-21" });
    expect(listed).toMatchObject([
      {
        id: KABIR,
        name: "Kabir Suri",
        mobile_e164: "+919876533333",
        city: null,
        stage: "lead",
        reached_at: "2026-09-05T06:00:00.000Z",
      },
      { id: KEPT, name: "Arjun Mehta", city: null, stage: "lead", reached_at: "2026-09-02T06:00:00.000Z" },
    ]);
  });

  it("is named only to who sees every client: Growth does, and a role without Clients & Care has the figure alone", async () => {
    await came(KEPT, STALL, "2026-09-02T06:00:00.000Z");
    await enforce();
    const opened = async (email: string, codes: readonly GrantCode[]) => {
      await listStaff(email, codes);
      return (await request(as(email), `/api/campaign-links/${STALL}/people`)).status;
    };
    expect(await opened("alone@maneman.test", ["growth:view:national"])).toBe(403);
    expect(await opened("both@maneman.test", ["growth:view:national", "clients_care:view:national"])).toBe(200);
    const inACity: GrantCode[] = ["growth:view:national", "clients_care:view:city:Delhi"];
    expect(await opened("delhi@maneman.test", inACity)).toBe(403);
    expect(await opened("care2@maneman.test", ["clients_care:view:national"])).toBe(403);
    expect((await request(as("alone@maneman.test"), "/api/campaign-links")).status).toBe(200);
  });
});

describe("a tag", () => {
  it("moves them from their first contact's link to the one chosen, and from that to another", async () => {
    await came(KEPT, OFFER, "2026-09-02T06:00:00.000Z");
    expect(await counted()).toEqual({ [OFFER]: [KEPT] });
    expect((await tag(KEPT, STALL)).status).toBe(204);
    expect(await counted()).toEqual({ [STALL]: [KEPT] });
    expect((await tag(KEPT, OLD_STALL)).status).toBe(204);
    expect(await counted()).toEqual({ [OLD_STALL]: [KEPT] });
  });

  it("gives them the link's channel, and holds both through a later touch and a partner's code", async () => {
    await came(KEPT, null, "2026-09-02T06:00:00.000Z");
    await tag(KEPT, STALL);
    await writeRow(
      "touches",
      {},
      {
        id: "later",
        at: "2026-09-03T06:00:00.000Z",
        via: "site",
        channel: "partner",
        code_kind: "partner",
        campaign_signal: 1,
        person_id: KEPT,
      },
    );
    await refreshAttribution(env.DB, KEPT, NOW);
    expect(await foundUs(KEPT)).toMatchObject({
      first_touch: { channel: "organic_search" },
      tag: {
        link_id: STALL,
        channel: "society",
        link_name: "Palm Court",
        by: CARE,
        at: NOW.toISOString(),
        reached_at: "2026-09-02T06:00:00.000Z",
      },
    });
    expect(await counted()).toEqual({ [STALL]: [KEPT] });
    // Taken off, they read as though never tagged: the code that came meanwhile settles their channel.
    expect((await untag(KEPT)).status).toBe(204);
    expect(await foundUs(KEPT)).toMatchObject({ attributed_channel: "partner", tag: null });
    expect(await counted()).toEqual({});
  });

  it("is made for someone we hold no touch of, who counts on the day we first had their details", async () => {
    const [{ created_at: joined } = {}] = await rows(`SELECT created_at FROM people WHERE id = '${NOBODY_YET}'`);
    await tag(NOBODY_YET, OFFER);
    expect(await foundUs(NOBODY_YET)).toMatchObject({
      attributed_channel: null,
      first_touch: null,
      tag: { link_id: OFFER, channel: "meta_ads", reached_at: joined },
    });
    await untag(NOBODY_YET);
    expect(await foundUs(NOBODY_YET)).toMatchObject({ attributed_channel: null, tag: null });
  });

  it("is on the audit log with who made it, once, and so is its taking off", async () => {
    await tag(KEPT, STALL);
    await tag(KEPT, STALL, GROWTH);
    await untag(KEPT, GROWTH);
    await untag(KEPT, GROWTH);
    const logged = await rows(
      "SELECT actor, action, subject_id, detail FROM audit_log WHERE action LIKE 'client.link_%' ORDER BY rowid",
    );
    const detail = JSON.stringify({ link_id: STALL });
    expect(logged).toEqual([
      { actor: CARE, action: "client.link_tag", subject_id: KEPT, detail },
      { actor: GROWTH, action: "client.link_untag", subject_id: KEPT, detail },
    ]);
  });

  it("leaves a partner's credit for them as it was", async () => {
    await writeRow(
      "referral_channels",
      { friend_visits: 1, valid_days: 90, commission: 0, opens: 0 },
      { id: "ch1", name: "Sharp Cuts", code: "SHARP", created_by: GROWTH, created_at: NOW.toISOString() },
    );
    await writeRow(
      "channel_attributions",
      {},
      {
        id: "ca1",
        channel_id: "ch1",
        referred_person_id: KEPT,
        via: "consultation",
        updated_at: NOW.toISOString(),
        first_touch_at: NOW.toISOString(),
        created_at: NOW.toISOString(),
      },
    );
    const credit = () => rows("SELECT * FROM channel_attributions");
    const before = await credit();
    expect(before).toHaveLength(1);
    await tag(KEPT, STALL);
    await untag(KEPT);
    await tag(KEPT, OFFER);
    expect(await credit()).toEqual(before);
  });

  it("is refused for a link that is not there, and keeps the one it is on from being deleted", async () => {
    const gone = await tag(KEPT, "6f1d6a3e-2b7c-4c1e-9d55-0b8f1f3a7c99");
    expect(gone.status).toBe(400);
    expect(await gone.json()).toMatchObject({ error: { code: "invalid_request", fields: ["link_id"] } });
    expect(await rows("SELECT 1 FROM person_attribution")).toEqual([]);
    const deletable = async () => (await links()).find((link) => link.id === STALL)?.deletable;
    expect(await deletable()).toBe(true);
    await tag(KEPT, STALL);
    expect(await deletable()).toBe(false);
    const deleting = await request(as(GROWTH), `/api/campaign-links/${STALL}`, {
      method: "DELETE",
      headers: { Origin: "https://maneman.test" },
    });
    expect(deleting.status).toBe(409);
  });

  it("takes Act in Clients & Care, or Growth's for a lead: the links to choose from, the tag and its taking off", async () => {
    await enforce();
    const tried = async (email: string, codes: readonly GrantCode[]) => {
      await listStaff(email, codes);
      const choices = await request(as(email), `/api/clients/${KEPT}/link-tag/links`);
      return [choices.status, (await tag(KEPT, STALL, email)).status, (await untag(KEPT, email)).status];
    };
    expect(await tried("viewer@maneman.test", ["clients_care:view:national"])).toEqual([403, 403, 403]);
    expect(await tried("stock@maneman.test", ["supply_chain:manage:national"])).toEqual([403, 403, 403]);
    expect(await tried("care3@maneman.test", ["clients_care:act:national"])).toEqual([200, 204, 204]);
    expect(await tried("growth3@maneman.test", ["growth:act:national"])).toEqual([200, 204, 204]);
    // Out of the caller's cities they are nobody.
    expect(await tried("delhi3@maneman.test", ["clients_care:act:city:Delhi"])).toEqual([404, 404, 404]);
  });

  it("offers staff of some cities a link of no one city, of theirs or that brought someone there, and the one it is on", async () => {
    const elsewhere = "6f1d6a3e-2b7c-4c1e-9d55-0b8f1f3a7c24";
    const brought = "6f1d6a3e-2b7c-4c1e-9d55-0b8f1f3a7c25";
    await aLink(elsewhere, "Sector 50 stall", { city: "Gurgaon" });
    await aLink(brought, "Cyber Hub stall", { city: "Gurgaon" });
    await env.DB.prepare("UPDATE campaign_links SET city = 'Delhi' WHERE id = ?1").bind(STALL).run();
    await env.DB.prepare("UPDATE people SET said_city = 'Delhi' WHERE id IN (?1, ?2)").bind(KEPT, KABIR).run();
    await came(KABIR, brought, "2026-09-02T06:00:00.000Z");
    await enforce();
    const delhi = "delhi4@maneman.test";
    await listStaff(delhi, ["clients_care:act:city:Delhi"]);
    const offered = async () => {
      const read = await request(as(delhi), `/api/clients/${KEPT}/link-tag/links`);
      return (await read.json<{ links: { id: string }[] }>()).links.map(({ id }) => id).sort();
    };
    // OLD_STALL is a society where we do not go: in no city of ours, and in none of theirs either.
    expect(await offered()).toEqual([STALL, OFFER, brought]);
    expect((await tag(KEPT, OLD_STALL, delhi)).status).toBe(400);
    expect((await tag(KEPT, STALL, delhi)).status).toBe(204);

    const refused = await tag(KEPT, elsewhere, delhi);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: { code: "invalid_request", fields: ["link_id"] } });
    expect(await foundUs(KEPT)).toMatchObject({ tag: { link_id: STALL } });

    // Tagged there by someone who reaches everywhere, they read the link they are on, and may take it off.
    expect((await tag(KEPT, elsewhere)).status).toBe(204);
    expect(await offered()).toContain(elsewhere);
    expect((await untag(KEPT, delhi)).status).toBe(204);
    expect(await offered()).not.toContain(elsewhere);

    // Their Undo puts it back, as it was this client's; nobody else's, and no link this client was never on, passes so.
    const putBack = (id: string, linkId: string) =>
      change(delhi, "POST", id, { link_id: linkId, taken_off: true }).then(({ status }) => status);
    expect([await putBack(KABIR, elsewhere), await putBack(KEPT, OLD_STALL)]).toEqual([404, 404]);
    expect(await putBack(KEPT, elsewhere)).toBe(204);
    expect(await foundUs(KEPT)).toMatchObject({ tag: { link_id: elsewhere, by: delhi } });
  });

  it("taken off is not put back once its link is deleted", async () => {
    await tag(KEPT, STALL);
    await untag(KEPT);
    await env.DB.prepare("DELETE FROM campaign_links WHERE id = ?1").bind(STALL).run();
    expect((await change(CARE, "POST", KEPT, { link_id: STALL, taken_off: true })).status).toBe(404);
    expect(await foundUs(KEPT)).toMatchObject({ tag: null });
  });

  it("offers every link, the retired ones marked", async () => {
    const offered = await (
      await request(as(CARE), `/api/clients/${KEPT}/link-tag/links`)
    ).json<{ links: { id: string; retired_at: string | null }[] }>();
    expect(offered.links.map(({ id, retired_at: retired }) => [id, retired !== null])).toEqual([
      [STALL, false],
      [OFFER, false],
      [OLD_STALL, true],
    ]);
  });
});
