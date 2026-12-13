// Our ads' cost, read from the ad accounts each hour (src/domain/money/ad-spend.ts; docs/decisions/0400-ad-spend-from-
// the-ad-accounts.md): kept once a day and campaign, put right as the account corrects it, never counted twice with a
// CSV, and told of only once an account has failed for hours. NOW is Monday 21 September 2026, 12 noon in India. Every
// campaign and figure here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { readAdSpend } from "../../../src/domain/money/ad-spend.ts";
import { importSpend } from "../../../src/domain/money/spend-import.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import type { CostsRead, DayRange } from "../../../src/providers/ad-spend/index.ts";
import { markDatabase, NOW } from "../helpers.ts";

const SEARCH = { day: "2026-09-20", campaign: "gurgaon-search-hair-systems", amount: 1_250_000 };
const BRAND = { day: "2026-09-20", campaign: "national-brand-search", amount: 300_000 };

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
async function hour(google: CostsRead | null, meta: CostsRead | null = null, now = NOW, calls = 10): Promise<void> {
  const account = (answer: CostsRead | null) =>
    answer === null
      ? null
      : {
          read: (range: DayRange) => {
            asked.push(range);
            return Promise.resolve(answer);
          },
        };
  await readAdSpend(
    env.DB,
    {
      accounts: { google: account(google), meta: account(meta) },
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
    "SELECT spent_date, channel, campaign, city, amount, source FROM spend_entries WHERE removed_at IS NULL ORDER BY campaign",
  );
const amounts = async () => (await live()).map((row) => [row.campaign, row.amount, row.source]);

describe("what our ads cost", () => {
  it("is kept a day and campaign, in the campaign's city, from 30 days back to today so far", async () => {
    await hour({ rows: [SEARCH, BRAND] }, { rows: [{ ...SEARCH, campaign: "Launch", amount: 4_567.4 }] });

    expect(asked[0]).toEqual({ from: "2026-08-22", to: "2026-09-21" });
    expect(await live()).toEqual([
      { ...entry("Launch", 4_567), channel: "meta_ads", city: null },
      { ...entry(SEARCH.campaign, 1_250_000), channel: "google_ads", city: "Gurgaon" },
      { ...entry(BRAND.campaign, 300_000), channel: "google_ads", city: null },
    ]);
    expect(closed).toEqual(["ad_spend:google", "ad_spend:meta"]);
  });

  it("is in the city its campaign's link was made for, where the name starts with none", async () => {
    await env.DB.prepare(
      `INSERT INTO campaign_links (id, kind, slug, code, name, utm_source, utm_medium, utm_campaign, city, created_by,
         created_at) VALUES ('l', 'offer', 'launch', 'ABC234', 'Launch', 'meta', 'cpc', 'launch-campaign', 'Gurgaon',
         'growth@maneman.test', '2026-09-01T00:00:00.000Z')`,
    ).run();
    await hour(null, { rows: [{ ...SEARCH, campaign: "Launch-Campaign" }] });

    expect(await live()).toMatchObject([{ campaign: "Launch-Campaign", city: "Gurgaon" }]);
  });

  it("is put right each hour: a cost corrected, a campaign renamed, two of one name together", async () => {
    await hour({ rows: [SEARCH, BRAND] });
    await hour({
      rows: [
        { ...SEARCH, amount: 1_200_000 },
        { ...BRAND, campaign: "national-brand" },
        { ...BRAND, campaign: "national-brand" },
      ],
    });

    expect(await amounts()).toEqual([
      [SEARCH.campaign, 1_200_000, "api"],
      ["national-brand", 600_000, "api"],
    ]);
    // The old name back again is the entry there was, on the figures once more.
    await hour({ rows: [BRAND] });
    expect(await amounts()).toEqual([[BRAND.campaign, 300_000, "api"]]);
    expect(await rows("SELECT COUNT(*) AS n FROM spend_entries")).toEqual([{ n: 3 }]);
  });

  it("leaves the days before its reach, and an entry staff took off, as they are", async () => {
    await hour({ rows: [SEARCH, BRAND] });
    await env.DB.prepare(
      "UPDATE spend_entries SET removed_at = '2026-09-21T06:40:00.000Z', removed_by = 'growth@maneman.test' WHERE campaign = ?1",
    )
      .bind(BRAND.campaign)
      .run();
    await hour({ rows: [SEARCH, { ...BRAND, amount: 310_000 }] });
    expect(await amounts()).toEqual([[SEARCH.campaign, 1_250_000, "api"]]);

    const later = new Date(NOW.getTime() + 40 * 86_400_000);
    await hour({ rows: [{ ...SEARCH, day: "2026-10-30" }] }, null, later);
    expect(await live()).toHaveLength(2);
  });

  it("takes the place of a CSV's same day and campaign, and a CSV after it leaves that day out", async () => {
    const csv = (amount: number, more: readonly (typeof SEARCH)[] = []) =>
      importSpend(env.DB, {
        platform: "google",
        rows: [{ ...SEARCH, amount }, ...more],
        actor: { kind: "staff", id: "growth@maneman.test" },
        requestId: "r",
        now: NOW,
      });
    expect(await csv(1_000_000)).toBe(1);
    await hour({ rows: [SEARCH] });
    expect(await amounts()).toEqual([[SEARCH.campaign, 1_250_000, "api"]]);

    expect(await csv(1_100_000)).toBe("already_imported");
    expect(await csv(1_100_000, [{ ...BRAND, day: "2026-08-01" }])).toBe(1);
    expect(await amounts()).toEqual([
      [SEARCH.campaign, 1_250_000, "api"],
      [BRAND.campaign, 300_000, "csv"],
    ]);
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
