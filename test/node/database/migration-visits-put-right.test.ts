// The visits put right (docs/decisions/0399-one-tap-on-an-ad-one-landing.md): the shapes production held on 13 December
// 2026, each read by the rules as they now stand, and every other visit left as it was.

import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { touchChannel } from "../../../src/policy/channels.ts";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_visits_put_right.sql");
const AT = "2026-12-11T08:46:30.000Z";
const LATER = "2026-12-11T08:46:53.000Z";

/** A visit: only what the test names is set. */
function visit(db: DatabaseSync, row: Readonly<Record<string, string | number | null>>): void {
  const all = { at: AT, via: "site", channel: "direct", campaign_signal: 1, ...row };
  const names = Object.keys(all);
  db.prepare(`INSERT INTO touches (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`).run(
    ...Object.values(all),
  );
}

function client(db: DatabaseSync, id: string, first: string, last: string, channels: readonly [string, string]): void {
  db.prepare("INSERT INTO people (id, name, mobile_e164, created_at) VALUES (?, 'Test', '+919000000001', ?)").run(
    id,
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
     VALUES (?, 'lead_submit', ?, ?, '2026-12-12T00:00:00.000Z', ?, ?, 'sent', 'sent', '${AT}')`,
  ).run(`c-${id}`, `s-${id}`, id, ...channels);
}

function applied(fill: (db: DatabaseSync) => void): DatabaseSync {
  const db = databaseBefore(THIS);
  db.exec("PRAGMA foreign_keys = OFF");
  fill(db);
  apply(db, THIS);
  return db;
}

const touches = (db: DatabaseSync) =>
  db.prepare("SELECT id, channel, campaign_signal, utm_campaign FROM touches ORDER BY id").all();
const channelsOf = (db: DatabaseSync) => ({
  client: db.prepare("SELECT last_touch_id, attributed_channel, last_touch_channel FROM person_attribution").get(),
  event: db.prepare("SELECT attributed_channel, last_touch_channel FROM conversions").get(),
});

describe("the visits put right", () => {
  it("gives a client who came by Google's app to Google's search, as each thing they did", () => {
    const db = applied((into) => {
      const referrer = "android-app://com.google.android.googlequicksearchbox/";
      visit(into, { id: "a", visitor_id: "p", referrer, channel: "referral_site", campaign_signal: 0 });
      visit(into, { id: "b", referrer: "android-app://com.google.android.gm/", channel: "referral_site" });
      client(into, "p", "a", "a", ["referral_site", "referral_site"]);
    });
    expect(touches(db)).toMatchObject([{ channel: "organic_search" }, { channel: "referral_site" }]);
    expect(channelsOf(db)).toEqual({
      client: { last_touch_id: "a", attributed_channel: "organic_search", last_touch_channel: "organic_search" },
      event: { attributed_channel: "organic_search", last_touch_channel: "organic_search" },
    });
  });

  it("reads each page before as the rule now does: an Android app, Reddit, Threads, a site's phone address", () => {
    const pages = [
      ...["com.google.android.googlequicksearchbox", "com.google.android.youtube", "com.facebook.katana"],
      ...["com.instagram.android", "com.instagram.barcelona", "com.linkedin.android", "com.reddit.frontpage"],
      ...["com.twitter.android", "com.whatsapp", "com.google.android.gm"],
    ].map((app) => `android-app://${app}/`);
    const hosts = [
      ...["www.reddit.com", "reddit.com", "m.reddit.com", "out.reddit.com", "www.threads.com", "threads.com"],
      ...["l.threads.com", "www.threads.net", "threads.net", "l.threads.net", "in.linkedin.com", "mobile.twitter.com"],
      ...["search.yahoo.com", "news.example.com", "notreddit.com"],
    ].map((host) => `https://${host}/`);
    const referrers = [...pages, ...hosts, "https://www.reddit.com", "https://www.reddit.com/r/bald?x=//y"];
    const db = applied((into) => {
      for (const referrer of referrers) {
        visit(into, { id: referrer, referrer, channel: "referral_site", campaign_signal: 0 });
      }
    });
    const none = { code: null, declared: null, gclid: null, gbraid: null, wbraid: null, fbclid: null, ctwaClid: null };
    const byRule = (referrer: string) =>
      touchChannel({ ...none, utmSource: null, utmMedium: null, utmCampaign: null, via: "site", referrer });
    const kept = db.prepare("SELECT referrer, channel FROM touches").all();
    expect(Object.fromEntries(kept.map((row) => [row.referrer, row.channel]))).toEqual(
      Object.fromEntries(referrers.map((referrer) => [referrer, byRule(referrer)])),
    );
  });

  it("takes back what a page with an ad's copied tags had credited to it, from another ad's client", () => {
    const tags = { utm_source: "meta", utm_medium: "paid", utm_content: "reel", channel: "meta_ads" };
    const db = applied((into) => {
      visit(into, { ...tags, id: "a", visitor_id: "p", at: "2026-12-10T00:00:00.000Z", fbclid: "IwAR" });
      visit(into, { id: "b", visitor_id: "p", gclid: "g", channel: "google_ads" });
      visit(into, { ...tags, id: "c", visitor_id: "p", at: LATER });
      client(into, "p", "a", "c", ["meta_ads", "meta_ads"]);
    });
    expect(channelsOf(db)).toEqual({
      client: { last_touch_id: "b", attributed_channel: "meta_ads", last_touch_channel: "google_ads" },
      event: { attributed_channel: "meta_ads", last_touch_channel: "google_ads" },
    });
  });

  it("gives back the last touch that a link tapped in Meta's apps had taken", () => {
    const db = applied((into) => {
      visit(into, { id: "a", visitor_id: "p", channel: "organic_search", campaign_signal: 0 });
      visit(into, { id: "b", visitor_id: "p", at: LATER, fbclid: "IwAR", channel: "organic_social" });
      client(into, "p", "a", "b", ["organic_search", "organic_social"]);
    });
    expect(channelsOf(db)).toEqual({
      client: { last_touch_id: "a", attributed_channel: "organic_search", last_touch_channel: "organic_search" },
      event: { attributed_channel: "organic_search", last_touch_channel: "organic_search" },
    });
  });

  it("lets go of an ad's tags copied onto later pages, and keeps another ad's and another visitor's", () => {
    const ad = { utm_source: "meta", utm_term: "1202", channel: "meta_ads" };
    const copied = { ...ad, at: LATER, utm_medium: "paid", utm_campaign: "gurgaon-meta-launch" };
    const db = applied((into) => {
      visit(into, {
        ...ad,
        id: "a",
        visitor_id: "p",
        fbclid: "IwAR",
        utm_campaign: "launch",
        utm_content: "static v1",
      });
      visit(into, { ...copied, id: "b", visitor_id: "p", utm_content: "static+v1" });
      visit(into, { ...copied, id: "c", visitor_id: "p", utm_content: "reel" });
      visit(into, { ...copied, id: "d", visitor_id: "q", utm_content: "static v1" });
      client(into, "p", "a", "b", ["meta_ads", "meta_ads"]);
    });
    expect(touches(db).map((row) => [row.id, row.campaign_signal])).toEqual([
      ["a", 1],
      ["b", 0],
      ["c", 1],
      ["d", 1],
    ]);
  });

  it("brings a link's tags to a visit that kept its code and lost them", () => {
    const db = applied((into) => {
      into.exec(`INSERT INTO campaign_links (id, kind, slug, code, name, utm_source, utm_medium, utm_campaign,
          created_by, created_at) VALUES ('l', 'offer', 'launch', 'ABC234', 'Launch', 'meta', 'cpc', 'launch', 'g', '${AT}')`);
      visit(into, { id: "a", link_id: "l" });
      visit(into, { id: "b", link_id: "l", utm_source: "newsletter", utm_campaign: "diwali" });
    });
    expect(touches(db)).toMatchObject([
      { id: "a", channel: "meta_ads", utm_campaign: "launch" },
      { id: "b", channel: "direct", utm_campaign: "diwali" },
    ]);
  });

  it("gives an ad's visit to its seller's channel, an e-mail's to E-mail, and the client each brought", () => {
    const db = applied((into) => {
      const tagged = (id: string, utm_source: string, utm_medium: string, channel = "direct") => {
        visit(into, { id, utm_source, utm_medium, channel });
      };
      visit(into, { id: "a", visitor_id: "p", utm_source: "chatgpt", utm_medium: "cpc" });
      client(into, "p", "a", "a", ["direct", "direct"]);
      tagged("b", "Reddit", "CPC", "organic_social");
      tagged("c", "bing", "cpc", "organic_search");
      tagged("d", "youtube", "cpc", "organic_social");
      tagged("e", "newsletter", "email");
      tagged("f", "reddit", "social", "organic_social");
      tagged("g", "chatgpt", "cpc", "referral");
      tagged("h", "", "cpc");
    });
    expect(touches(db).map((row) => row.channel)).toEqual([
      "chatgpt_ads",
      "reddit_ads",
      "other_ads",
      "google_ads",
      "email",
      "organic_social",
      "referral",
      "direct",
    ]);
    expect(channelsOf(db)).toEqual({
      client: { last_touch_id: "a", attributed_channel: "chatgpt_ads", last_touch_channel: "chatgpt_ads" },
      event: { attributed_channel: "chatgpt_ads", last_touch_channel: "chatgpt_ads" },
    });
  });

  it("leaves a client whose code settled their channel with it", () => {
    const db = applied((into) => {
      visit(into, { id: "a", visitor_id: "p", utm_source: "chatgpt", utm_medium: "cpc" });
      client(into, "p", "a", "a", ["society", "direct"]);
    });
    expect(channelsOf(db)).toEqual({
      client: { last_touch_id: "a", attributed_channel: "society", last_touch_channel: "chatgpt_ads" },
      event: { attributed_channel: "society", last_touch_channel: "chatgpt_ads" },
    });
  });

  it("puts Reddit on the link its ad opens, and on the visits it brought, and on no other link", () => {
    const db = applied((into) => {
      const link = (id: string, slug: string) => {
        into.exec(`INSERT INTO campaign_links (id, kind, slug, code, name, utm_source, utm_medium, utm_campaign,
          created_by, created_at) VALUES ('${id}', 'offer', '${slug}', '${id}', 'x', 'partner', 'cpc', '${slug}', 'g', '${AT}')`);
      };
      link("a", "reddit-launch-offer");
      link("b", "salon-offer");
      const ad = { utm_source: "partner", utm_medium: "cpc" };
      visit(into, { ...ad, id: "1", visitor_id: "p", link_id: "a", utm_campaign: "reddit-launch-offer" });
      visit(into, { ...ad, id: "2", utm_campaign: "reddit-launch-offer", channel: "referral_site" });
      visit(into, { ...ad, id: "3", link_id: "b", utm_campaign: "salon-offer" });
      visit(into, { id: "4", link_id: "a" });
      client(into, "p", "1", "1", ["direct", "direct"]);
    });
    expect(touches(db).map((row) => row.channel)).toEqual(["reddit_ads", "reddit_ads", "other_ads", "reddit_ads"]);
    expect(channelsOf(db).event).toEqual({ attributed_channel: "reddit_ads", last_touch_channel: "reddit_ads" });
    expect(db.prepare("SELECT id, utm_source FROM campaign_links ORDER BY id").all()).toEqual([
      { id: "a", utm_source: "reddit" },
      { id: "b", utm_source: "partner" },
    ]);
  });
});
