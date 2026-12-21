// The Reddit link put right (docs/decisions/0403-the-other-ads.md): reddit-launch-offer was an unpaid post, so its
// visits and the people they brought come by Organic social, and nobody else changes. Every name and time is invented.

import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { touchChannel } from "../../../src/policy/channels.ts";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_reddit_post.sql");
const AT = "2026-12-01T08:00:00.000Z";
const LATER = "2026-12-02T08:00:00.000Z";
const POST = { utm_source: "reddit", utm_medium: "cpc", utm_campaign: "reddit-launch-offer" };

function visit(db: DatabaseSync, row: Readonly<Record<string, string | number | null>>): void {
  const all = { at: AT, via: "site", channel: "reddit_ads", campaign_signal: 1, ...row };
  const names = Object.keys(all);
  db.prepare(`INSERT INTO touches (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`).run(
    ...Object.values(all),
  );
}

function link(db: DatabaseSync, id: string, slug: string, medium: string): void {
  db.prepare(
    `INSERT INTO campaign_links (id, kind, slug, code, name, utm_source, utm_medium, utm_campaign, created_by,
       created_at) VALUES (?, 'offer', ?, ?, 'x', 'reddit', ?, ?, 'g', ?)`,
  ).run(id, slug, id, medium, slug, AT);
}

function client(db: DatabaseSync, id: string, first: string, last: string, channels: readonly [string, string]): void {
  db.prepare("INSERT INTO people (id, name, mobile_e164, created_at) VALUES (?, 'Test', ?, ?)").run(
    id,
    `+9190000000${String(db.prepare("SELECT COUNT(*) AS n FROM people").get()?.n ?? 0).padStart(2, "0")}`,
    AT,
  );
  db.prepare("UPDATE touches SET person_id = ? WHERE visitor_id = ?").run(id, id);
  db.prepare(
    `INSERT INTO person_attribution (person_id, first_touch_id, last_touch_id, attributed_channel, last_touch_channel,
       updated_at) VALUES (?, ?, ?, ?, ?, '${AT}')`,
  ).run(id, first, last, ...channels);
  db.prepare(
    `INSERT INTO conversions (event_id, event, subject_id, person_id, occurred_at, attributed_channel,
       last_touch_channel, meta_state, google_state, created_at)
     VALUES (?, 'lead_submit', ?, ?, '2026-12-03T00:00:00.000Z', ?, ?, 'sent', 'sent', '${AT}')`,
  ).run(`c-${id}`, `s-${id}`, id, ...channels);
}

const applied = (fill: (db: DatabaseSync) => void): DatabaseSync => {
  const db = databaseBefore(THIS);
  db.exec("PRAGMA foreign_keys = OFF");
  fill(db);
  apply(db, THIS);
  return db;
};

const channelsOf = (db: DatabaseSync, person: string) => ({
  client: db
    .prepare("SELECT attributed_channel, last_touch_channel FROM person_attribution WHERE person_id = ?")
    .get(person),
  event: db
    .prepare("SELECT attributed_channel, last_touch_channel, meta_state FROM conversions WHERE person_id = ?")
    .get(person),
});

describe("the Reddit link put right", () => {
  const db = applied((into) => {
    link(into, "a", "reddit-launch-offer", "cpc");
    link(into, "b", "reddit-winter-ad", "cpc");
    // One who came by the post: by the link, and again by its tags alone.
    visit(into, { ...POST, id: "1", visitor_id: "post", link_id: "a" });
    visit(into, { ...POST, id: "2", visitor_id: "post", at: LATER });
    client(into, "post", "1", "2", ["reddit_ads", "reddit_ads"]);
    // One from a real paid Reddit ad.
    visit(into, {
      utm_source: "reddit",
      utm_medium: "cpc",
      utm_campaign: "reddit-winter-ad",
      id: "3",
      visitor_id: "ad",
    });
    client(into, "ad", "3", "3", ["reddit_ads", "reddit_ads"]);
    // One who came by a Meta ad, then by the post.
    visit(into, {
      utm_source: "instagram",
      utm_medium: "paid_social",
      id: "4",
      visitor_id: "both",
      channel: "meta_ads",
    });
    visit(into, { ...POST, id: "5", visitor_id: "both", link_id: "a", at: LATER });
    client(into, "both", "4", "5", ["meta_ads", "reddit_ads"]);
    // A visit that has the link and no tags.
    visit(into, { id: "6", link_id: "a" });
    // Someone ops tagged to the link, who came another way.
    visit(into, { id: "7", visitor_id: "tagged", channel: "direct", campaign_signal: 0 });
    client(into, "tagged", "7", "7", ["direct", "direct"]);
    into
      .prepare(
        `UPDATE person_attribution SET tagged_link_id = 'a', tagged_channel = 'reddit_ads', tagged_by = 'ops@example.com', tagged_at = '${AT}' WHERE person_id = ?`,
      )
      .run("tagged");
  });

  it("counts the post's visits as Organic social, and a real Reddit ad's as Reddit Ads", () => {
    expect(db.prepare("SELECT id, channel, utm_medium FROM touches ORDER BY id").all()).toEqual([
      { id: "1", channel: "organic_social", utm_medium: "social" },
      { id: "2", channel: "organic_social", utm_medium: "social" },
      { id: "3", channel: "reddit_ads", utm_medium: "cpc" },
      { id: "4", channel: "meta_ads", utm_medium: "paid_social" },
      { id: "5", channel: "organic_social", utm_medium: "social" },
      { id: "6", channel: "organic_social", utm_medium: null },
      { id: "7", channel: "direct", utm_medium: null },
    ]);
    expect(db.prepare("SELECT id, utm_medium FROM campaign_links ORDER BY id").all()).toEqual([
      { id: "a", utm_medium: "social" },
      { id: "b", utm_medium: "cpc" },
    ]);
  });

  it("gives the post's person Organic social, as each thing they did, sent nowhere again", () => {
    expect(channelsOf(db, "post")).toEqual({
      client: { attributed_channel: "organic_social", last_touch_channel: "organic_social" },
      event: { attributed_channel: "organic_social", last_touch_channel: "organic_social", meta_state: "sent" },
    });
  });

  it("leaves a real Reddit ad's person, and one who came by an ad first, with the ad's channel", () => {
    expect(channelsOf(db, "ad")).toEqual({
      client: { attributed_channel: "reddit_ads", last_touch_channel: "reddit_ads" },
      event: { attributed_channel: "reddit_ads", last_touch_channel: "reddit_ads", meta_state: "sent" },
    });
    expect(channelsOf(db, "both")).toEqual({
      client: { attributed_channel: "meta_ads", last_touch_channel: "organic_social" },
      event: { attributed_channel: "meta_ads", last_touch_channel: "organic_social", meta_state: "sent" },
    });
  });

  it("puts someone tagged to the link under Organic social, their own channel as it was", () => {
    expect(
      db.prepare("SELECT attributed_channel, tagged_channel FROM person_attribution WHERE person_id = 'tagged'").get(),
    ).toEqual({ attributed_channel: "direct", tagged_channel: "organic_social" });
  });

  it("counts a visit by the link from now on as a post by itself, its tags being the link's", () => {
    const tags = db.prepare("SELECT utm_source, utm_medium, utm_campaign FROM campaign_links WHERE id = 'a'").get() as {
      utm_source: string;
      utm_medium: string;
      utm_campaign: string;
    };
    expect(
      touchChannel({
        utmSource: tags.utm_source,
        utmMedium: tags.utm_medium,
        utmCampaign: tags.utm_campaign,
        gclid: null,
        gbraid: null,
        wbraid: null,
        fbclid: null,
        ctwaClid: null,
        referrer: null,
        code: null,
        declared: null,
        via: "site",
      }),
    ).toBe("organic_social");
  });
});
