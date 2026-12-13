// What attribution keeps up each hour (src/domain/attribution/backfill.ts; ADR 0288): a lead from before touches given
// one from what it was saved with, and its client's attribution with it, Care's old "How they found us" becoming their
// answer; and what retention lets go: a touch's address and browser after 90 days, and a visitor no number named,
// with their touches, 13 months after their last. NOW is Monday 21 September 2026. Every name here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { letAttributionGo, touchOldLeads } from "../../../src/domain/attribution/backfill.ts";
import { createLogger } from "../../../src/log.ts";
import { captureLogs, markDatabase, NOW } from "../helpers.ts";
import { aPerson } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";

const rows = async (sql: string) => (await env.DB.prepare(sql).all()).results;

const DAY = 86_400_000;
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

beforeEach(async () => {
  await markDatabase();
});

describe("an old lead", () => {
  it("is given a touch from what it was saved with, its client the channel, and Care's answer kept", async () => {
    const { id } = await aPerson();
    await writeRow(
      "leads",
      { id: "old-lead", request_id: "r" },
      {
        person_id: id,
        created_at: "2026-08-01T06:00:00.000Z",
        utm_source: "google",
        utm_medium: "cpc",
        gclid: "Cj0KCQ_old",
        found_us: "partner",
      },
    );

    expect(await touchOldLeads(env.DB, createLogger())).toBe(1);
    expect(await rows("SELECT at, via, channel, gclid FROM touches")).toEqual([
      { at: "2026-08-01T06:00:00.000Z", via: "site", channel: "google_ads", gclid: "Cj0KCQ_old" },
    ]);
    expect(await rows("SELECT touch_id IS NOT NULL AS touched FROM leads")).toEqual([{ touched: 1 }]);
    expect(await rows("SELECT attributed_channel, heard_from, heard_from_by FROM person_attribution")).toEqual([
      { attributed_channel: "google_ads", heard_from: "salon_partner", heard_from_by: "care" },
    ]);
    expect(await touchOldLeads(env.DB, createLogger())).toBe(0);
  });
});

describe("old leads together", () => {
  it("are each given a touch but one that fails, which is logged and holds up none of the others", async () => {
    const logs = captureLogs();
    const { id } = await aPerson();
    for (const [lead, day] of [["bad", "01"] as const, ["good", "02"] as const]) {
      const seen = { person_id: id, created_at: `2026-08-${day}T06:00:00.000Z`, utm_source: "google" };
      await writeRow("leads", { id: lead, request_id: lead }, seen);
    }
    await env.DB.prepare(
      `CREATE TRIGGER bad_lead BEFORE UPDATE OF touch_id ON leads WHEN NEW.id = 'bad'
       BEGIN SELECT RAISE(ABORT, 'refused'); END`,
    ).run();

    expect(await touchOldLeads(env.DB, createLogger())).toBe(1);
    expect(await rows("SELECT id FROM leads WHERE touch_id IS NOT NULL")).toEqual([{ id: "good" }]);
    expect(logs.lines()).toContainEqual(expect.objectContaining({ event: "old_lead_untouched", lead_id: "bad" }));
    await env.DB.prepare("DROP TRIGGER bad_lead").run();
  });
});

describe("retention", () => {
  it("lets a touch's address and browser go after 90 days, an unnamed visitor after 13 months, a stranger's chat after 12", async () => {
    const { id } = await aPerson();
    await writeRow(
      "visitors",
      {},
      { id: "named", ref: "AAAAA", person_id: id, created_at: daysAgo(500), seen_at: daysAgo(500) },
    );
    await writeRow("visitors", {}, { id: "unnamed", ref: "BBBBB", created_at: daysAgo(500), seen_at: daysAgo(400) });
    await writeRow("visitors", {}, { id: "recent", ref: "CCCCC", created_at: daysAgo(30), seen_at: daysAgo(30) });
    const touch = (touchId: string, visitor: string, at: string, personId: string | null) =>
      writeRow(
        "touches",
        {},
        {
          id: touchId,
          at,
          via: "site",
          visitor_id: visitor,
          person_id: personId,
          channel: "direct",
          campaign_signal: 0,
          user_agent: "Mozilla/5.0",
          client_ip: "203.0.113.7",
        },
      );
    await touch("old-named", "named", daysAgo(100), id ?? null);
    await touch("old-unnamed", "unnamed", daysAgo(400), null);
    await touch("fresh", "recent", daysAgo(30), null);
    await writeRow(
      "touches",
      {},
      {
        id: "old-chat",
        at: daysAgo(370),
        via: "whatsapp",
        mobile_e164: "+919811112222",
        channel: "whatsapp",
        campaign_signal: 0,
      },
    );
    await writeRow(
      "touches",
      {},
      {
        id: "new-chat",
        at: daysAgo(30),
        via: "whatsapp",
        mobile_e164: "+919811113333",
        channel: "whatsapp",
        campaign_signal: 0,
      },
    );

    await letAttributionGo(env.DB, NOW);

    expect(await rows("SELECT id FROM visitors ORDER BY id")).toEqual([{ id: "named" }, { id: "recent" }]);
    expect(await rows("SELECT id, user_agent, client_ip FROM touches ORDER BY id")).toEqual([
      { id: "fresh", user_agent: "Mozilla/5.0", client_ip: "203.0.113.7" },
      { id: "new-chat", user_agent: null, client_ip: null },
      { id: "old-named", user_agent: null, client_ip: null },
    ]);
  });

  it("keeps a client's touch from a browser another's erasure left unnamed, without the browser, and runs on", async () => {
    const { id } = await aPerson();
    await writeRow("visitors", {}, { id: "shared", ref: "DDDDDDDD", created_at: daysAgo(500), seen_at: daysAgo(400) });
    await writeRow(
      "touches",
      {},
      {
        id: "theirs",
        at: daysAgo(400),
        via: "site",
        visitor_id: "shared",
        person_id: id ?? null,
        channel: "direct",
        campaign_signal: 0,
        user_agent: "Mozilla/5.0",
        client_ip: "203.0.113.7",
      },
    );

    await letAttributionGo(env.DB, NOW);

    expect(await rows("SELECT id FROM visitors")).toEqual([]);
    expect(await rows("SELECT id, visitor_id, user_agent, client_ip FROM touches")).toEqual([
      { id: "theirs", visitor_id: null, user_agent: null, client_ip: null },
    ]);
  });
});

describe("an old lead given its touch after the client's newer one", () => {
  it("becomes the first touch, and what the client did since takes the channel it gives", async () => {
    const { id } = await aPerson();
    const personId = id ?? "";
    await writeRow(
      "touches",
      {},
      { id: "since", at: NOW.toISOString(), via: "site", person_id: personId, channel: "direct", campaign_signal: 0 },
    );
    // A Meta ad clicked after the booking: not the booking's last touch.
    await writeRow(
      "touches",
      {},
      { id: "later", at: daysAgo(-1), via: "site", person_id: personId, channel: "meta_ads", campaign_signal: 1 },
    );
    await writeRow(
      "person_attribution",
      {},
      {
        person_id: personId,
        first_touch_id: "since",
        last_touch_id: "since",
        attributed_channel: "direct",
        last_touch_channel: "direct",
        updated_at: NOW.toISOString(),
      },
    );
    await writeRow(
      "conversions",
      {},
      {
        event_id: "booked-since",
        event: "consult_booked",
        subject_id: "a-visit",
        person_id: personId,
        occurred_at: NOW.toISOString(),
        attributed_channel: "direct",
        last_touch_channel: "direct",
        meta_state: "pending",
        google_state: "pending",
        created_at: NOW.toISOString(),
      },
    );
    await writeRow(
      "leads",
      { id: "old-lead", request_id: "r" },
      { person_id: personId, created_at: daysAgo(30), utm_source: "google", utm_medium: "cpc", gclid: "Cj0KCQ_old" },
    );

    expect(await touchOldLeads(env.DB, createLogger())).toBe(1);
    expect(
      await rows(
        `SELECT t.at, pa.attributed_channel FROM person_attribution pa JOIN touches t ON t.id = pa.first_touch_id`,
      ),
    ).toEqual([{ at: daysAgo(30), attributed_channel: "google_ads" }]);
    expect(await rows("SELECT attributed_channel, last_touch_channel FROM conversions")).toEqual([
      { attributed_channel: "google_ads", last_touch_channel: "google_ads" },
    ]);
  });
});
