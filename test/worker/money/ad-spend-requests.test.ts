// What each ad account is asked for our ads' cost, and how its answer is read (ADR 0400): Google Ads' search under the
// service account that may only read, Meta's insights under its system user's token; the whole of an answer in rupees
// and paise, or why there is none to trust; and an account switched off or with no credentials is none. Every campaign,
// number and key here is made up.

import { describe, expect, it } from "vitest";
import { createLogger } from "../../../src/log.ts";
import { createGa4Sessions } from "../../../src/providers/ad-spend/ga4.ts";
import { createGoogleAdAccount } from "../../../src/providers/ad-spend/google.ts";
import { createAdAccounts } from "../../../src/providers/ad-spend/index.ts";
import { createMetaAdAccount } from "../../../src/providers/ad-spend/meta.ts";
import { NOW, fakeFetch, json } from "../helpers.ts";

const log = createLogger();
const now = () => NOW;
const RANGE = { from: "2026-08-22", to: "2026-09-21" };

/** A key made for the test, as the service account's JSON key gives it, without its PEM lines. */
async function throwawayKey() {
  const pair = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const der = new Uint8Array((await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer);
  return btoa(String.fromCharCode(...der));
}

describe("Google Ads", () => {
  const TOKEN = "https://oauth2.googleapis.com/token";
  const ADS = "https://googleads.googleapis.com/";
  const row = (date: string, name: string, costMicros: string, currencyCode = "INR") => ({
    campaign: { resourceName: "customers/1234567890/campaigns/1", id: "1", name },
    metrics: { costMicros },
    segments: { date },
    customer: { resourceName: "customers/1234567890", currencyCode },
  });

  async function read(answer: () => Response, loginCustomerId: string | null = null) {
    const { fetch, calls } = fakeFetch({
      [TOKEN]: () => json({ access_token: "token-1", expires_in: 3600 }),
      [ADS]: answer,
    });
    const serviceAccount = { clientEmail: "reader@test.iam.gserviceaccount.com", privateKey: await throwawayKey() };
    const account = createGoogleAdAccount(
      { customerId: "1234567890", loginCustomerId, serviceAccount },
      { fetch, log, now },
    );
    return { costs: await account.read(RANGE), calls };
  }

  it("is asked each campaign's cost a day, signed in to read ads alone, and answers in paise", async () => {
    const { costs, calls } = await read(() =>
      json({
        results: [row("2026-09-20", "gurgaon-search", "12500000000"), row("2026-09-21", "gurgaon-search", "4567890")],
        fieldMask: "segments.date",
      }),
    );

    expect(costs).toEqual({
      rows: [
        { day: "2026-09-20", campaignId: "1", campaign: "gurgaon-search", amount: 1_250_000 },
        { day: "2026-09-21", campaignId: "1", campaign: "gurgaon-search", amount: 456.789 },
      ],
    });
    const [signIn, search] = calls;
    const claims = new URLSearchParams(signIn?.body ?? "").get("assertion")?.split(".")[1] ?? "";
    expect(JSON.parse(atob(claims.replaceAll("-", "+").replaceAll("_", "/")))).toMatchObject({
      iss: "reader@test.iam.gserviceaccount.com",
      scope: "https://www.googleapis.com/auth/adwords",
    });
    expect(search?.url).toBe("https://googleads.googleapis.com/v23/customers/1234567890/googleAds:search");
    expect(search?.headers.get("Authorization")).toBe("Bearer token-1");
    expect(search?.headers.has("login-customer-id")).toBe(false);
    expect(search?.body).toContain("segments.date BETWEEN '2026-08-22' AND '2026-09-21'");
  });

  it("is asked through the manager account where one is set", async () => {
    const { costs, calls } = await read(() => json({}), "9998887777");
    expect(costs).toEqual({ rows: [] });
    expect(calls[1]?.headers.get("login-customer-id")).toBe("9998887777");
  });

  it("gives its own reason where it refuses, and no part of an answer it cut short", async () => {
    const refused = {
      error: {
        code: 403,
        message: "The caller does not have permission",
        details: [{ errors: [{ message: "The user doesn't have permission to access the customer." }] }],
      },
    };
    expect((await read(() => json(refused, 403))).costs).toEqual({
      error: "403 The user doesn't have permission to access the customer.",
    });
    expect((await read(() => new Response("upstream", { status: 502 }))).costs).toEqual({ error: "502 no message" });
    const rows = [row("2026-09-20", "gurgaon-search", "1")];
    expect((await read(() => json({ results: rows, nextPageToken: "more" }))).costs).toEqual({
      error: "more than one page of costs",
    });
    expect((await read(() => json({ results: [{ campaign: {} }] }))).costs).toEqual({
      error: "an answer we cannot read",
    });
    expect((await read(() => json({ results: [row("2026-09-20", "g", "1", "USD")] }))).costs).toEqual({
      error: "the account is in USD, not rupees",
    });
  });

  it("is an error, not a throw, where there is no answer or no sign-in", async () => {
    const down = await read(() => {
      throw new TypeError("no network");
    });
    expect(down.costs).toHaveProperty("error");
    const { fetch } = fakeFetch({ [TOKEN]: () => json({ error: "invalid_grant" }, 400) });
    const serviceAccount = { clientEmail: "reader@test.iam.gserviceaccount.com", privateKey: await throwawayKey() };
    const account = createGoogleAdAccount(
      { customerId: "1234567890", loginCustomerId: null, serviceAccount },
      { fetch, log, now },
    );
    expect(await account.read(RANGE)).toHaveProperty("error");
  });
});

describe("Meta", () => {
  const row = (date: string, campaign_name: string, spend: string, account_currency = "INR") => ({
    campaign_id: "1202",
    campaign_name,
    spend,
    account_currency,
    date_start: date,
    date_stop: date,
  });

  async function read(...answers: (() => Response)[]) {
    let page = 0;
    const { fetch, calls } = fakeFetch({
      "https://graph.facebook.com/": () => (answers[page++] ?? (() => json({ data: [] })))(),
    });
    const costs = await createMetaAdAccount({ accountId: "555", token: "meta-token" }, { fetch, log }).read(RANGE);
    return { costs, calls };
  }

  it("is asked each campaign's cost a day, its token in a header, and answers in paise", async () => {
    const { costs, calls } = await read(() =>
      json({
        data: [row("2026-09-20", "gurgaon-reels", "812.4"), row("2026-09-21", "gurgaon-reels", "95")],
        paging: { cursors: { before: "a", after: "b" } },
      }),
    );

    expect(costs).toEqual({
      rows: [
        { day: "2026-09-20", campaignId: "1202", campaign: "gurgaon-reels", amount: 81_240 },
        { day: "2026-09-21", campaignId: "1202", campaign: "gurgaon-reels", amount: 9_500 },
      ],
    });
    expect(calls).toHaveLength(1);
    const url = new URL(calls[0]?.url ?? "");
    expect(url.pathname).toMatch(/^\/v[\d.]+\/act_555\/insights$/);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      level: "campaign",
      time_increment: "1",
      time_range: '{"since":"2026-08-22","until":"2026-09-21"}',
      fields: "campaign_id,campaign_name,spend,account_currency",
      filtering:
        '[{"field":"campaign.effective_status","operator":"IN",' +
        '"value":["ACTIVE","PAUSED","ARCHIVED","DELETED","IN_PROCESS","WITH_ISSUES"]}]',
      limit: "500",
    });
    expect(calls[0]?.headers.get("Authorization")).toBe("Bearer meta-token");
    expect(calls[0]?.url).not.toContain("meta-token");
  });

  it("is read to its last page, and is no answer past the pages a run allows", async () => {
    const more = { paging: { cursors: { after: "next-page" }, next: "https://graph.facebook.com/next" } };
    const first = () => json({ data: [row("2026-09-20", "gurgaon-reels", "1")], ...more });
    const { costs, calls } = await read(first, () => json({ data: [row("2026-09-21", "gurgaon-reels", "2")] }));
    expect(costs).toMatchObject({ rows: [{ day: "2026-09-20" }, { day: "2026-09-21" }] });
    expect(new URL(calls[1]?.url ?? "").searchParams.get("after")).toBe("next-page");

    expect((await read(first, first)).costs).toEqual({ error: "more than 2 pages of costs" });
  });

  it("gives its own reason where it refuses, never the token it quotes back", async () => {
    const refused = { error: { message: "Malformed access token meta-token", code: 190, type: "OAuthException" } };
    const { costs } = await read(() => json(refused, 400));
    expect(JSON.stringify(costs)).toContain("Malformed access token [token]");
    expect(JSON.stringify(costs)).not.toContain("meta-token");
    // One of Meta's own shape, and one that the words' length would have cut in two.
    const long = `${"x".repeat(285)} EAA${"b".repeat(40)}`;
    const cut = await read(() => json({ error: { message: long, code: 190 } }, 400));
    expect(JSON.stringify(cut.costs)).not.toContain("EAA");
    expect((await read(() => json({ data: [{ spend: "x" }] }))).costs).toEqual({ error: "an answer we cannot read" });
    expect((await read(() => json({ data: [row("2026-09-20", "g", "1", "USD")] }))).costs).toEqual({
      error: "the account is in USD, not rupees",
    });
  });
});

describe("which accounts are read", () => {
  it("is each with its credentials, and none where the reading is off", async () => {
    const { fetch } = fakeFetch({});
    const google = {
      customerId: "1234567890",
      loginCustomerId: null,
      serviceAccount: { clientEmail: "reader@test.iam.gserviceaccount.com", privateKey: await throwawayKey() },
    };
    const on = createAdAccounts("accounts", { google, meta: null, ga4: null }, { fetch, log, now });
    expect([on.google === null, on.meta === null, on.ga4 === null]).toEqual([false, true, true]);
    expect(createAdAccounts("none", { google, meta: null, ga4: null }, { fetch, log, now })).toMatchObject({
      google: null,
      meta: null,
      ga4: null,
    });
  });
});

describe("each ad's figures", () => {
  it("are asked of Google by ad and by search campaign, named by the first headline where the ad has no name", async () => {
    const answers = [
      {
        results: [
          {
            campaign: { id: "1" },
            adGroup: { name: "Hair systems" },
            adGroupAd: { ad: { id: "71", responsiveSearchAd: { headlines: [{ text: "Hair that stays" }] } } },
            metrics: { costMicros: "2500000000", impressions: "900", clicks: "40" },
            segments: { date: "2026-09-20" },
            customer: { currencyCode: "INR" },
          },
        ],
      },
      {
        results: [
          {
            campaign: { id: "1" },
            metrics: {
              impressions: "900",
              searchImpressionShare: 0.42,
              searchBudgetLostImpressionShare: 0.31,
              searchRankLostImpressionShare: 0.27,
            },
            segments: { date: "2026-09-20" },
          },
        ],
      },
    ];
    let page = 0;
    const { fetch, calls } = fakeFetch({
      "https://oauth2.googleapis.com/token": () => json({ access_token: "token-1", expires_in: 3600 }),
      "https://googleads.googleapis.com/": () => json(answers[page++]),
    });
    const serviceAccount = { clientEmail: "reader@test.iam.gserviceaccount.com", privateKey: await throwawayKey() };
    const account = createGoogleAdAccount(
      { customerId: "1234567890", loginCustomerId: null, serviceAccount },
      { fetch, log, now },
    );

    expect(await account.readAds(RANGE)).toEqual({
      days: [
        {
          day: "2026-09-20",
          adId: "71",
          campaignId: "1",
          amount: 250_000,
          impressions: 900,
          clicks: 40,
          linkClicks: null,
          arrived: null,
          views3s: null,
          viewsToEnd: null,
          chats: null,
        },
      ],
      ads: [{ adId: "71", campaignId: "1", name: "Hair that stays", adGroup: "Hair systems", pictureUrl: null }],
      weeks: [],
      places: { from: RANGE.from, rows: [] },
      shares: [{ day: "2026-09-20", campaignId: "1", impressions: 900, shown: 0.42, budgetLost: 0.31, rankLost: 0.27 }],
    });
    expect(calls.map((call) => call.body)).toEqual([
      expect.any(String),
      expect.stringContaining("FROM ad_group_ad"),
      expect.stringContaining("advertising_channel_type = 'SEARCH'"),
    ]);
  });

  it("are asked of Meta by ad, over the last seven days, by place, and with each ad's picture", async () => {
    const day = (ad_id: string, extra: object) => ({
      ad_id,
      ad_name: `name-${ad_id}`,
      campaign_id: "1202",
      spend: "120.5",
      impressions: "1000",
      clicks: "30",
      inline_link_clicks: "25",
      account_currency: "INR",
      date_start: "2026-09-20",
      ...extra,
    });
    const answers = [
      {
        data: [
          day("9001", {
            actions: [
              { action_type: "landing_page_view", value: "20" },
              { action_type: "video_view", value: "300" },
            ],
            video_p100_watched_actions: [{ action_type: "video_view", value: "45" }],
          }),
          day("9002", {}),
        ],
      },
      {
        data: [
          { ad_id: "9001", frequency: "4.2", quality_ranking: "BELOW_AVERAGE_20", engagement_rate_ranking: "AVERAGE" },
          { ad_id: "9002", quality_ranking: "UNKNOWN" },
        ],
      },
      {
        data: [
          {
            ad_id: "9001",
            spend: "60",
            impressions: "500",
            clicks: "10",
            platform_position: "instagram_reels",
            date_start: "2026-09-20",
          },
          {
            ad_id: "9001",
            spend: "40",
            impressions: "300",
            clicks: "8",
            platform_position: "facebook_reels",
            date_start: "2026-09-20",
          },
          {
            ad_id: "9001",
            spend: "20.5",
            impressions: "200",
            clicks: "12",
            platform_position: "marketplace",
            date_start: "2026-09-20",
          },
        ],
      },
      {
        data: [
          {
            id: "9001",
            name: "Before and after",
            campaign_id: "1202",
            adset: { name: "Gurgaon men" },
            creative: { thumbnail_url: "https://pictures.test/9001.jpg" },
          },
        ],
      },
    ];
    let page = 0;
    const { fetch, calls } = fakeFetch({ "https://graph.facebook.com/": () => json(answers[page++]) });
    const found = await createMetaAdAccount({ accountId: "555", token: "meta-token" }, { fetch, log }).readAds(RANGE);

    expect(found).toMatchObject({
      days: [
        { adId: "9001", amount: 12_050, linkClicks: 25, arrived: 20, views3s: 300, viewsToEnd: 45, chats: null },
        { adId: "9002", amount: 12_050, linkClicks: 25, arrived: 0, views3s: null, viewsToEnd: null, chats: null },
      ],
      ads: [
        {
          adId: "9001",
          name: "Before and after",
          adGroup: "Gurgaon men",
          pictureUrl: "https://pictures.test/9001.jpg",
        },
        { adId: "9002", name: "name-9002", adGroup: null, pictureUrl: null },
      ],
      weeks: [
        { adId: "9001", frequency: 4.2, quality: "below_average_20", engagement: "average", conversion: null },
        { adId: "9002", frequency: null, quality: null, engagement: null, conversion: null },
      ],
      places: {
        from: "2026-09-15",
        rows: [
          { adId: "9001", place: "reels", amount: 10_000, impressions: 800, clicks: 18 },
          { adId: "9001", place: "other", amount: 2_050, impressions: 200, clicks: 12 },
        ],
      },
    });
    const asked = calls.map((call) => new URL(call.url).searchParams);
    expect(asked.map((each) => each.get("level"))).toEqual(["ad", "ad", "ad", null]);
    expect(asked[1]?.get("time_range")).toBe(JSON.stringify({ since: "2026-09-15", until: "2026-09-21" }));
    expect(asked[2]?.get("breakdowns")).toBe("publisher_platform,platform_position");
    expect(asked[2]?.get("time_range")).toBe(JSON.stringify({ since: "2026-09-15", until: "2026-09-21" }));
    expect(calls.every((call) => call.headers.get("Authorization") === "Bearer meta-token")).toBe(true);
  });

  it("are read from Meta each list to its own pages, the rest kept where the places run past theirs", async () => {
    const more = { paging: { cursors: { after: "next-page" }, next: "https://graph.facebook.com/next" } };
    const day = {
      ad_id: "9001",
      ad_name: "a",
      campaign_id: "1202",
      spend: "10",
      account_currency: "INR",
      date_start: "2026-09-20",
    };
    const place = { ad_id: "9001", spend: "5", platform_position: "feed", date_start: "2026-09-20" };
    const ad = { id: "9001", name: "Before and after", campaign_id: "1202" };
    const metaReads = async (placePages: number) => {
      // Meta is asked only as many pages of places as their allowance: two.
      const places = Array.from({ length: Math.min(placePages, 2) }, (_, n) =>
        n === placePages - 1 ? { data: [place] } : { data: [place], ...more },
      );
      const answers = [{ data: [day], ...more }, { data: [day] }, { data: [] }, ...places, { data: [ad] }];
      let page = 0;
      const { fetch, calls } = fakeFetch({ "https://graph.facebook.com/": () => json(answers[page++]) });
      const found = await createMetaAdAccount({ accountId: "555", token: "t" }, { fetch, log }).readAds(RANGE);
      return { found, calls };
    };

    const two = await metaReads(2);
    expect(two.found).toMatchObject({
      days: [{ adId: "9001" }, { adId: "9001" }],
      places: { rows: [{ amount: 1_000 }] },
    });
    expect(two.calls).toHaveLength(6);

    const three = await metaReads(3);
    expect(three.found).toMatchObject({
      days: [{ adId: "9001" }, { adId: "9001" }],
      ads: [{ name: "Before and after" }],
      places: { error: "more pages of places than one read may take" },
    });
  });

  it("are none from Meta where an answer is in another currency", async () => {
    const { fetch } = fakeFetch({
      "https://graph.facebook.com/": () =>
        json({
          data: [
            {
              ad_id: "1",
              ad_name: "a",
              campaign_id: "2",
              spend: "1",
              account_currency: "USD",
              date_start: "2026-09-20",
            },
          ],
        }),
    });
    expect(await createMetaAdAccount({ accountId: "555", token: "t" }, { fetch, log }).readAds(RANGE)).toEqual({
      error: "the account is in USD, not rupees",
    });
  });
});

describe("GA4's visits", () => {
  const TOKEN = "https://oauth2.googleapis.com/token";
  const REPORT = "https://analyticsdata.googleapis.com/";
  const row = (date: string, source: string, medium: string, campaign: string, sessions: string, engaged: string) => ({
    dimensionValues: [{ value: date }, { value: source }, { value: medium }, { value: campaign }],
    metricValues: [{ value: sessions }, { value: engaged }],
  });

  async function read(answer: () => Response) {
    const { fetch, calls } = fakeFetch({
      [TOKEN]: () => json({ access_token: "token-1", expires_in: 3600 }),
      [REPORT]: answer,
    });
    const serviceAccount = { clientEmail: "reader@test.iam.gserviceaccount.com", privateKey: await throwawayKey() };
    const sessions = createGa4Sessions({ propertyId: "123456789", serviceAccount }, { fetch, log, now });
    return { visits: await sessions.read(RANGE), calls };
  }

  it("are asked by day, source, medium and campaign, signed in to read Analytics alone", async () => {
    const { visits, calls } = await read(() =>
      json({
        rows: [
          row("20260920", "google", "cpc", "gurgaon-search", "40", "25"),
          row("20260921", "(direct)", "(none)", "(not set)", "12", "3"),
        ],
        rowCount: 2,
      }),
    );

    expect(visits).toEqual({
      rows: [
        { day: "2026-09-20", source: "google", medium: "cpc", campaign: "gurgaon-search", sessions: 40, engaged: 25 },
        { day: "2026-09-21", source: "(direct)", medium: "(none)", campaign: "(not set)", sessions: 12, engaged: 3 },
      ],
    });
    const [signIn, report] = calls;
    const claims = new URLSearchParams(signIn?.body ?? "").get("assertion")?.split(".")[1] ?? "";
    expect(JSON.parse(atob(claims.replaceAll("-", "+").replaceAll("_", "/")))).toMatchObject({
      scope: "https://www.googleapis.com/auth/analytics.readonly",
    });
    expect(report?.url).toBe("https://analyticsdata.googleapis.com/v1beta/properties/123456789:runReport");
    expect(report?.headers.get("Authorization")).toBe("Bearer token-1");
    expect(JSON.parse(report?.body ?? "{}")).toMatchObject({
      dateRanges: [{ startDate: "2026-08-22", endDate: "2026-09-21" }],
      dimensions: [
        { name: "date" },
        { name: "sessionSource" },
        { name: "sessionMedium" },
        { name: "sessionCampaignName" },
      ],
      metrics: [{ name: "sessions" }, { name: "engagedSessions" }],
    });
  });

  it("are none to trust when GA4 refuses, or holds more rows than one page", async () => {
    const refused = await read(() =>
      json({ error: { code: 403, message: "User does not have sufficient permissions" } }, 403),
    );
    expect(refused.visits).toEqual({ error: "403 User does not have sufficient permissions" });

    const more = await read(() => json({ rows: [row("20260920", "google", "cpc", "x", "1", "1")], rowCount: 2 }));
    expect(more.visits).toEqual({ error: "more rows than one page holds" });

    const odd = await read(() => json({ rows: [row("2026-09-20", "google", "cpc", "x", "1", "1")], rowCount: 1 }));
    expect(odd.visits).toEqual({ error: "an answer we cannot read" });
  });

  it("are no rows at all on a day without visits", async () => {
    const { visits } = await read(() => json({ kind: "analyticsData#runReport" }));
    expect(visits).toEqual({ rows: [] });
  });
});
