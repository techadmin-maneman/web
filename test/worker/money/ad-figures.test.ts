// Each ad's figures as the hourly read keeps them (ADR 0400, amended): written again whole for the range, beside the
// campaigns' entries; a failure or an empty answer after some leaves them as they were and is told apart; an ad's picture
// copied once. Every ad, campaign and figure here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { readAdSpend } from "../../../src/domain/money/ad-spend.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import type { AdDay, AdPlace, AdsFound, AdsRead, CostsRead } from "../../../src/providers/ad-spend/index.ts";
import { markDatabase, NOW } from "../helpers.ts";

const COSTS: CostsRead = { rows: [{ day: "2026-09-20", campaignId: "1", campaign: "gurgaon-search", amount: 9_000 }] };

const adDay = (adId: string, amount: number, day = "2026-09-20"): AdDay => ({
  day,
  adId,
  campaignId: "1",
  amount,
  impressions: 100,
  clicks: 5,
  linkClicks: null,
  arrived: null,
  views3s: null,
  viewsToEnd: null,
  chats: null,
});

const place = (day: string, where: AdPlace["place"]): AdPlace => ({
  day,
  adId: "71",
  place: where,
  amount: 1_000,
  impressions: 50,
  clicks: 2,
});

const FOUND: AdsFound = {
  days: [adDay("71", 6_000), adDay("72", 3_000), adDay("71", 2_000, "2026-09-19")],
  ads: [
    { adId: "71", campaignId: "1", name: "Hair that stays", adGroup: "Hair systems", pictureUrl: null },
    {
      adId: "72",
      campaignId: "1",
      name: "A new look",
      adGroup: "Hair systems",
      pictureUrl: "https://pictures.test/72",
    },
  ],
  weeks: [],
  places: { from: "2026-08-22", rows: [] },
  shares: [{ day: "2026-09-20", campaignId: "1", impressions: 200, shown: 0.5, budgetLost: 0.3, rankLost: 0.2 }],
};

let told: string[];
let closed: string[];
let copied: string[];

beforeEach(async () => {
  await markDatabase();
  told = [];
  closed = [];
  copied = [];
});

/** An hour's read of one ad account, Google's unless named, answering `ads`. */
async function hour(ads: AdsRead, platform: "google" | "meta" = "google"): Promise<void> {
  const account = { read: () => Promise.resolve(COSTS), readAds: () => Promise.resolve(ads) };
  await readAdSpend(
    env.DB,
    {
      accounts: {
        google: platform === "google" ? account : null,
        meta: platform === "meta" ? account : null,
        ga4: null,
        copyPicture: (url) => {
          copied.push(url);
          return Promise.resolve("data:image/jpeg;base64,AAAA");
        },
      },
      alertOnce: ({ key }) => {
        told.push(key);
        return Promise.resolve();
      },
      resolveAlert: (key) => {
        closed.push(key);
        return Promise.resolve();
      },
      log: createLogger(),
    },
    createCallBudget(20),
    NOW,
  );
}

const days = async (channel = "google_ads") =>
  (
    await env.DB.prepare("SELECT spent_date, ad_id, amount FROM ad_days WHERE channel = ?1 ORDER BY spent_date, ad_id")
      .bind(channel)
      .all()
  ).results;

describe("each ad's figures", () => {
  it("are kept by the day and ad, the ads named, and add up to their campaign's cost", async () => {
    await hour(FOUND);

    expect(await days()).toEqual([
      { spent_date: "2026-09-19", ad_id: "71", amount: 2_000 },
      { spent_date: "2026-09-20", ad_id: "71", amount: 6_000 },
      { spent_date: "2026-09-20", ad_id: "72", amount: 3_000 },
    ]);
    const sums = await env.DB.prepare(
      `SELECT (SELECT SUM(amount) FROM ad_days WHERE spent_date = '2026-09-20') AS ads,
         (SELECT SUM(amount) FROM spend_entries WHERE spent_date = '2026-09-20' AND removed_at IS NULL) AS campaign`,
    ).first();
    expect(sums).toEqual({ ads: 9_000, campaign: 9_000 });
    expect(
      (await env.DB.prepare("SELECT ad_id, name, ad_group, picture FROM ads ORDER BY ad_id").all()).results,
    ).toEqual([
      { ad_id: "71", name: "Hair that stays", ad_group: "Hair systems", picture: null },
      { ad_id: "72", name: "A new look", ad_group: "Hair systems", picture: "data:image/jpeg;base64,AAAA" },
    ]);
    expect(await env.DB.prepare("SELECT shown_share, budget_lost_share FROM search_share_days").all()).toMatchObject({
      results: [{ shown_share: 0.5, budget_lost_share: 0.3 }],
    });
    expect(closed).toContain("ad_figures:google");
  });

  it("are written again by the next read, a day it no longer gives gone, and a picture copied once", async () => {
    await hour(FOUND);
    await hour({ ...FOUND, days: [adDay("71", 6_500), adDay("72", 3_000)] });

    expect(await days()).toEqual([
      { spent_date: "2026-09-20", ad_id: "71", amount: 6_500 },
      { spent_date: "2026-09-20", ad_id: "72", amount: 3_000 },
    ]);
    expect(copied).toEqual(["https://pictures.test/72"]);
  });

  it("write the places again from the first day read, and keep them as they were, ops told, where the places were not read", async () => {
    const places = async () =>
      (await env.DB.prepare("SELECT spent_date, place FROM ad_places ORDER BY spent_date, place").all()).results;
    // Only Meta says where its ads ran.
    await hour(
      { ...FOUND, places: { from: "2026-09-18", rows: [place("2026-09-18", "reels"), place("2026-09-20", "reels")] } },
      "meta",
    );
    await hour({ ...FOUND, places: { from: "2026-09-20", rows: [place("2026-09-20", "feed")] } }, "meta");
    expect(await places()).toEqual([
      { spent_date: "2026-09-18", place: "reels" },
      { spent_date: "2026-09-20", place: "feed" },
    ]);

    await hour({ ...FOUND, days: [adDay("71", 6_500), adDay("72", 3_000)], places: { error: "more pages" } }, "meta");
    expect(await places()).toHaveLength(2);
    expect(await days("meta_ads")).toHaveLength(2);
    // Ops are told the places are not read, the rest of the read still kept; a good read of them puts it right.
    expect(told).toEqual(["ad_places:meta"]);
    expect(closed.filter((key) => key === "ad_places:meta")).toHaveLength(2);
    await hour(FOUND, "meta");
    expect(closed.filter((key) => key === "ad_places:meta")).toHaveLength(3);
  });

  it("stay as they were when the read fails, or answers nothing after some, and ops are told", async () => {
    await hour(FOUND);
    await hour({ error: "403 no access" });
    await hour({ ...FOUND, days: [] });

    expect(await days()).toHaveLength(3);
    expect(told).toEqual(["ad_figures:google", "ad_figures:google"]);
    expect(closed.filter((key) => key === "ad_spend:google")).toHaveLength(3);
  });
});
