// Our ads' cost, read from the ad accounts each hour (src/domain/money/ad-spend.ts; docs/decisions/0400-ad-spend-from-
// the-ad-accounts.md): kept once a day and campaign, put right as the account corrects it, never counted twice with a
// CSV or a typed entry, and told of only once an account has failed for hours. NOW is Monday 21 September 2026, 12 noon in India. Every
// campaign and figure here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { readAdSpend } from "../../../src/domain/money/ad-spend.ts";
import { importSpend } from "../../../src/domain/money/spend-import.ts";
import { addSpend } from "../../../src/domain/money/spend.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import type { CostsRead, DayRange } from "../../../src/providers/ad-spend/index.ts";
import { markDatabase, NOW } from "../helpers.ts";

const SEARCH = { day: "2026-09-20", campaignId: "1", campaign: "gurgaon-search-hair-systems", amount: 1_250_000 };
const BRAND = { day: "2026-09-20", campaignId: "2", campaign: "national-brand-search", amount: 300_000 };
const GROWTH = { actor: { kind: "staff", id: "growth@maneman.test" }, requestId: "r", now: NOW } as const;

let told: { key: string; after?: number | undefined }[];
let closed: string[];
let asked: DayRange[];

beforeEach(async () => {
  await markDatabase();
  told = [];
  closed = [];
  asked = [];
});

/** An hour's read: what Google's account answers, and Meta's, where it is on. */
async function hour(google: CostsRead | null, meta: CostsRead | null = null, now = NOW, calls = 16): Promise<void> {
  const account = (answer: CostsRead | null) =>
    answer === null
      ? null
      : {
          read: (range: DayRange) => {
            asked.push(range);
            return Promise.resolve(answer);
          },
          readAds: () =>
            Promise.resolve({ days: [], ads: [], weeks: [], places: { from: "2026-09-01", rows: [] }, shares: [] }),
        };
  await readAdSpend(
    env.DB,
    {
      accounts: { google: account(google), meta: account(meta), ga4: null, copyPicture: () => Promise.resolve(null) },
      alertOnce: ({ key, after }) => {
        told.push({ key, after });
        return Promise.resolve();
      },
      resolveAlert: (key) => {
        closed.push(key);
        return Promise.resolve();
      },
      log: createLogger(),
    },
    createCallBudget(calls),
    now,
  );
}

async function rows(sql: string): Promise<Record<string, unknown>[]> {
  return (await env.DB.prepare(sql).all()).results;
}

const live = () =>
  rows(
    "SELECT spent_date, channel, campaign, city, amount, source FROM spend_entries WHERE removed_at IS NULL ORDER BY campaign, rowid",
  );
const amounts = async () => (await live()).map((row) => [row.campaign, row.amount, row.source]);

/** Staff take a campaign's entries off the figures. */
const takeOff = (campaign: string) =>
  env.DB.prepare(
    `UPDATE spend_entries SET removed_at = '2026-09-21T06:40:00.000Z', removed_by = 'growth@maneman.test'
     WHERE campaign = ?1 AND removed_at IS NULL`,
  )
    .bind(campaign)
    .run();

/** A file exported from Google Ads, its rows the days and campaigns given. */
const csv = (...rows: readonly (typeof SEARCH)[]) =>
  importSpend(env.DB, {
    platform: "google",
    rows: rows.map(({ day, campaign, amount }) => ({ day, campaign, amount })),
    ...GROWTH,
  });

/** An entry typed on the Spend page, under Google Ads. */
const typed = (campaign: string | null, day = SEARCH.day) =>
  addSpend(env.DB, {
    ...GROWTH,
    spent_date: day,
    city: null,
    channel: "google_ads",
    campaign,
    amount: 500_000,
    note: null,
  });

describe("what our ads cost", () => {
  it("is kept a day and campaign, in the campaign's city, from 30 days back to today so far", async () => {
    await hour({ rows: [SEARCH, BRAND] }, { rows: [{ ...SEARCH, campaign: "Launch", amount: 4_567.4 }] });

    expect(asked[0]).toEqual({ from: "2026-08-22", to: "2026-09-21" });
    expect(await live()).toEqual([
      { ...entry("Launch", 4_567), channel: "meta_ads", city: null },
      { ...entry(SEARCH.campaign, 1_250_000), channel: "google_ads", city: "Gurgaon" },
      { ...entry(BRAND.campaign, 300_000), channel: "google_ads", city: null },
    ]);
    expect(closed).toEqual([
      "ad_spend:google",
      "ad_places:google",
      "ad_figures:google",
      "ad_spend:meta",
      "ad_places:meta",
      "ad_figures:meta",
    ]);
  });

  it("is in the city its campaign's links were all made for, where the name starts with none", async () => {
    const link = (id: string, city: string | null) =>
      env.DB.prepare(
        `INSERT INTO campaign_links (id, kind, slug, code, name, utm_source, utm_medium, utm_campaign, city, created_by,
           created_at) VALUES (?1, 'offer', ?1, ?1, 'Launch', 'meta', 'cpc', 'launch-campaign', ?2,
           'growth@maneman.test', '2026-09-01T00:00:00.000Z')`,
      )
        .bind(id, city)
        .run();
    const launch = { rows: [{ ...SEARCH, campaign: "Launch-Campaign" }] };
    await link("one", "Gurgaon");
    await link("two", "Gurgaon");
    await hour(null, launch);
    expect(await live()).toMatchObject([{ campaign: "Launch-Campaign", city: "Gurgaon" }]);

    await link("three", null);
    await hour(null, launch);
    expect(await live()).toMatchObject([{ campaign: "Launch-Campaign", city: null }]);
  });

  it("is put right each hour: a cost corrected, a campaign renamed, two of one name each with its own", async () => {
    await hour({ rows: [SEARCH, BRAND] });
    await hour({
      rows: [
        { ...SEARCH, amount: 1_200_000 },
        { ...BRAND, campaign: "national-brand" },
        { ...BRAND, campaignId: "3", campaign: "national-brand", amount: 100_000 },
      ],
    });

    expect(await amounts()).toEqual([
      [SEARCH.campaign, 1_200_000, "api"],
      ["national-brand", 300_000, "api"],
      ["national-brand", 100_000, "api"],
    ]);
    expect(await rows("SELECT COUNT(*) AS n FROM spend_entries")).toEqual([{ n: 3 }]);
  });

  it("goes with a day whose whole cost the account took back, and comes back with it", async () => {
    const before = { ...SEARCH, day: "2026-09-19", amount: 900_000 };
    await hour({ rows: [before, SEARCH] });
    await hour({ rows: [before, { ...SEARCH, amount: 0 }] });
    expect(await amounts()).toEqual([[SEARCH.campaign, 900_000, "api"]]);
    await hour({ rows: [before, SEARCH] });
    expect(await live()).toHaveLength(2);
    await hour({ rows: [{ ...SEARCH, amount: 0 }, BRAND] });
    expect(await amounts()).toEqual([[BRAND.campaign, 300_000, "api"]]);
  });

  it("stays as last read for a campaign the account no longer names, as one it deleted", async () => {
    await hour({ rows: [SEARCH, BRAND] });
    await hour({ rows: [{ ...BRAND, amount: 310_000 }] });
    expect(await amounts()).toEqual([
      [SEARCH.campaign, 1_250_000, "api"],
      [BRAND.campaign, 310_000, "api"],
    ]);
  });

  it("leaves the days before its reach, and an entry staff took off, under whatever name, as they are", async () => {
    await hour({ rows: [SEARCH, BRAND] });
    await takeOff(BRAND.campaign);
    await hour({ rows: [SEARCH, { ...BRAND, amount: 310_000 }] });
    expect(await amounts()).toEqual([[SEARCH.campaign, 1_250_000, "api"]]);
    await hour({ rows: [SEARCH, { ...BRAND, campaign: "national-brand" }] });
    expect(await amounts()).toEqual([[SEARCH.campaign, 1_250_000, "api"]]);

    const later = new Date(NOW.getTime() + 40 * 86_400_000);
    await hour({ rows: [{ ...SEARCH, day: "2026-10-30" }] }, null, later);
    expect(await live()).toHaveLength(2);
  });

  it("takes the place of a CSV's same day and campaign, and a CSV after it leaves that day out", async () => {
    const corrected = { ...SEARCH, amount: 1_100_000 };
    expect(await csv({ ...SEARCH, amount: 1_000_000 })).toBe(1);
    await hour({ rows: [SEARCH] });
    expect(await amounts()).toEqual([[SEARCH.campaign, 1_250_000, "api"]]);

    expect(await csv(corrected)).toBe("already_imported");
    expect(await csv(corrected, { ...BRAND, day: "2026-08-01" })).toBe(1);
    expect(await amounts()).toEqual([
      [SEARCH.campaign, 1_250_000, "api"],
      [BRAND.campaign, 300_000, "csv"],
    ]);
  });

  it("gives way to what staff put in its place: theirs stays on the figures, hour after hour", async () => {
    await hour({ rows: [SEARCH] });
    await takeOff(SEARCH.campaign);
    expect(await csv({ ...SEARCH, amount: 500_000 })).toBe(1);
    await hour({ rows: [SEARCH] });
    await hour({ rows: [{ ...SEARCH, amount: 1_300_000 }] });
    expect(await amounts()).toEqual([[SEARCH.campaign, 500_000, "csv"]]);

    await takeOff(SEARCH.campaign);
    expect(await typed(SEARCH.campaign)).toMatchObject({ amount: 500_000 });
    await hour({ rows: [SEARCH] });
    expect(await amounts()).toEqual([[SEARCH.campaign, 500_000, "manual"]]);
  });

  it("takes the place of the same campaign's typed entry, and leaves one typed for another cost", async () => {
    await typed(` ${SEARCH.campaign.toUpperCase()} `);
    await typed("agency fee");
    await typed(SEARCH.campaign, "2026-08-01");
    await hour({ rows: [SEARCH] });
    expect(await amounts()).toEqual([
      ["agency fee", 500_000, "manual"],
      [SEARCH.campaign, 500_000, "manual"],
      [SEARCH.campaign, 1_250_000, "api"],
    ]);
  });

  it("is refused typed again: the campaign's own name that day, or no name on a day the account is read", async () => {
    await hour({ rows: [{ ...SEARCH, day: "2026-09-10" }] });
    expect(await typed(SEARCH.campaign, "2026-09-10")).toBe("given_by_account");
    expect(await typed(null, "2026-09-10")).toBe("given_by_account");
    expect(await typed(null, "2026-09-21")).toBe("given_by_account");

    expect(await typed("agency fee", "2026-09-10")).toMatchObject({ campaign: "agency fee" });
    expect(await typed(SEARCH.campaign, "2026-09-11")).toMatchObject({ spent_date: "2026-09-11" });
    expect(await typed(null, "2026-09-09")).toMatchObject({ campaign: null });
    const partner = { spent_date: "2026-09-10", city: null, channel: "partner", campaign: null } as const;
    expect(await addSpend(env.DB, { ...GROWTH, ...partner, amount: 100, note: null })).toMatchObject({ amount: 100 });
  });
});

describe("an ad account that cannot be read", () => {
  it("leaves the figures as they were, holds up no other, and is told once it has failed for hours", async () => {
    await hour({ rows: [SEARCH] });
    await hour({ error: "403 no access" }, { rows: [{ ...SEARCH, campaign: "gurgaon-reels" }] });

    expect((await amounts()).map(([campaign]) => campaign)).toEqual(["gurgaon-reels", SEARCH.campaign]);
    expect(told).toEqual([{ key: "ad_spend:google", after: 6 }]);
  });

  it("is one that answers with no cost at all for days that had some, but not one that never spent", async () => {
    await hour({ rows: [] });
    expect(told).toEqual([]);
    await hour({ rows: [SEARCH] });
    await hour({ rows: [] });
    expect(await amounts()).toEqual([[SEARCH.campaign, 1_250_000, "api"]]);
    expect(told).toEqual([{ key: "ad_spend:google", after: 6 }]);
  });

  it("is not asked with fewer calls left in the run than its read may take", async () => {
    await hour({ rows: [SEARCH] }, { rows: [SEARCH] }, NOW, 3);
    expect(asked).toHaveLength(1);
  });
});

function entry(campaign: string, amount: number) {
  return { spent_date: "2026-09-20", campaign, amount, source: "api" };
}
