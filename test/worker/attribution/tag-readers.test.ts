// A campaign link ops tagged a client to stands over their channel wherever the console, the warehouse and PostHog read
// it, and over nothing of what the client told us (docs/decisions/0421-one-campaign-link-a-person.md). NOW is Monday
// 21 September 2026, 12 noon in India. Every name and number is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { funnelSteps } from "../../../src/domain/analytics/funnel-steps.ts";
import { leadTables } from "../../../src/domain/analytics/leads.ts";
import { lostLeads } from "../../../src/domain/analytics/lost-leads.ts";
import { usageFacts } from "../../../src/domain/analytics/usage-facts.ts";
import { refreshAttribution } from "../../../src/domain/attribution/attribution.ts";
import { tagToLink } from "../../../src/domain/attribution/link-tag.ts";
import { leadsInGroup } from "../../../src/domain/leads/lead-groups.ts";
import { readOpsInputs } from "../../../src/domain/platform/ops-settings.ts";
import { readPersonData } from "../../../src/domain/privacy/data-export.ts";
import { aPerson, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { captureLogs, markDatabase, NOW, request } from "../helpers.ts";
import { listStaff, opsAs, person } from "../ops/staff-fixtures.ts";

const STALL = "6f1d6a3e-2b7c-4c1e-9d55-0b8f1f3a7c21";
const NEWSLETTER = "6f1d6a3e-2b7c-4c1e-9d55-0b8f1f3a7c22";
const KABIR = "11111111-1111-4111-8111-111111111113";
const WROTE = "2026-09-17T06:00:00.000Z";
const WEEK = { from: "2026-09-13T18:30:00.000Z", to: "2026-09-20T18:30:00.000Z" };

const aLink = (id: string, name: string, tags: object) =>
  writeRow(
    "campaign_links",
    { kind: "offer", ...tags },
    { id, name, slug: id.slice(-6), code: id.slice(-6), created_by: "growth@maneman.test", created_at: WROTE },
  );

/** Kabir's first touch, by a search on the site or on a call with what he said there. */
async function came(via: "site" | "call", channel: string) {
  const touch = { id: crypto.randomUUID(), at: WROTE, via, channel, campaign_signal: via === "call" ? 1 : 0 };
  await writeRow("touches", {}, { ...touch, person_id: KABIR });
  await refreshAttribution(env.DB, KABIR, NOW);
}

const tag = (linkId: string) =>
  tagToLink(env.DB, {
    personId: KABIR,
    linkId,
    reach: null,
    actor: { kind: "staff", id: "asha@maneman.test" },
    requestId: "tag",
    now: NOW,
  });

const read = async <Answer>(path: string) => (await request(opsAs(person("admin@maneman.test")), path)).json<Answer>();

const leadsFrom = async (source: string) =>
  (
    await request(opsAs(person("admin@maneman.test")), "/api/leads/find", {
      method: "POST",
      headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
      body: JSON.stringify({ source }),
    })
  ).json();

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await listStaff("admin@maneman.test", ["customer_care:manage:national", "growth:manage:national"]);
  await aPerson({ id: KABIR, name: "Kabir Suri", mobile_e164: "+919876533333" });
  await writeRow(
    "leads",
    { id: crypto.randomUUID(), request_id: "request" },
    { person_id: KABIR, created_at: WROTE, source: "form" },
  );
  await aLink(STALL, "Palm Court", {
    kind: "society",
    utm_source: "society",
    utm_medium: "offline",
    utm_campaign: "palm-court",
  });
  await aLink(NEWSLETTER, "September letter", {
    utm_source: "newsletter",
    utm_medium: "email",
    utm_campaign: "september-letter",
  });
});

describe("a tagged client's channel is the link's", () => {
  beforeEach(async () => {
    await came("site", "organic_search");
    expect(await tag(STALL)).toBe("tagged");
  });

  it("in Leads, with its campaign, and by its source there, and in Clients once they are fitted", async () => {
    expect(await leadsFrom("society")).toMatchObject({
      leads: [{ id: KABIR, channel: "society", brought_by: "Palm Court" }],
    });
    expect(await leadsFrom("organic_search")).toMatchObject({ leads: [] });
    await aVisit({ person_id: KABIR, type: "first_fit", status: "completed" });
    expect(await read("/api/clients?source=society")).toMatchObject({ clients: [{ id: KABIR }] });
    expect(await read("/api/clients?source=organic_search")).toMatchObject({ clients: [] });
  });

  it("in the cohorts of those not booked yet", async () => {
    expect(await leadsInGroup(env.DB, "code", { reach: null, joined: {} })).toMatchObject([
      { id: KABIR, channel: "society" },
    ]);
  });

  it("in why leads were lost, and the Funnel's steps", async () => {
    await env.DB.prepare("UPDATE person_attribution SET lost_reason = 'price', lost_at = ?1").bind(WROTE).run();
    expect(await lostLeads(env.DB, WEEK, { by: "first", channel: null })).toMatchObject([
      { leads: 1, sources: [{ channel: "society", leads: 1 }] },
    ]);
    const { careHours: hours } = await readOpsInputs(env.DB, NOW);
    const { byChannel } = await funnelSteps(env.DB, WEEK, { by: "first", hours });
    expect([...byChannel].filter(([, { lost }]) => lost.length > 0).map(([channel]) => channel)).toEqual(["society"]);
  });

  it("in what PostHog is told of them", async () => {
    const facts = await usageFacts(env.DB, [KABIR], await readOpsInputs(env.DB, NOW), NOW);
    expect(facts.get(KABIR)).toMatchObject({ channel: "society" });
  });

  it("in the copy of their data they may ask for, with its campaign", async () => {
    expect((await readPersonData(env.DB, env.BACKUPS, KABIR)).attribution).toMatchObject({
      attributed_channel: "organic_search",
      tagged_channel: "society",
      tagged_campaign: "palm-court",
      tagged_at: NOW.toISOString(),
    });
  });

  it("in the warehouse, with its campaign, which is listed there though no lead came by it", async () => {
    const { tables, firstTouch } = await leadTables(env.DB, new Map([[KABIR, "key"]]));
    expect(firstTouch.get("key")).toEqual({ channel: "Society activations", campaign_key: "palm-court" });
    expect(tables.find(({ table }) => table === "dim_campaign")?.rows).toMatchObject([
      { campaign_key: "palm-court", channel: "Society activations", source: "society", medium: "offline" },
    ]);
  });
});

describe("what a tagged client told us on the call that brought them", () => {
  it("stays as they said it: on their tab's answer and in the Funnel, and nobody asks again", async () => {
    await came("call", "referral");
    await writeRow(
      "conversions",
      { event_id: "e1", subject_id: "a1", meta_state: "sent", google_state: "sent", created_at: NOW.toISOString() },
      {
        person_id: KABIR,
        event: "consult_done",
        occurred_at: "2026-09-18T05:00:00.000Z",
        attributed_channel: "referral",
        last_touch_channel: "referral",
      },
    );
    expect(await tag(NEWSLETTER)).toBe("tagged");

    expect(await read(`/api/clients/${KABIR}/attribution`)).toMatchObject({
      attributed_channel: "referral",
      first_touch: { via: "call", channel: "referral" },
      tag: { link_id: NEWSLETTER, channel: "email" },
    });
    const { heard } = await read<{ heard: object[] }>("/api/growth/acquisition?period=week&starting=2026-09-14");
    expect(heard).toEqual([{ heard_from: "friend", channel: "email", clients: 1 }]);
    const { groups } = await read<{ groups: { group: string; tasks: object[] }[] }>("/api/tasks");
    expect(groups.find(({ group }) => group === "heard_from_missing")?.tasks ?? []).toEqual([]);
  });
});
