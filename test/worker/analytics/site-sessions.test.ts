// The site's visits as the hourly read keeps them from GA4 (ADR 0425): written again whole for the range; a failure or
// an empty answer after some leaves them as they were and is told of; no property set reads nothing. Every source,
// campaign and count here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { readSiteSessions } from "../../../src/domain/analytics/site-sessions.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import type { SessionsRead, SiteSessions } from "../../../src/providers/ad-spend/index.ts";
import { markDatabase, NOW } from "../helpers.ts";

const visit = (day: string, source: string, sessions: number) => ({
  day,
  source,
  medium: "cpc",
  campaign: "gurgaon-search",
  sessions,
  engaged: Math.floor(sessions / 2),
});

let told: string[];
let closed: string[];
let asked: number;

beforeEach(async () => {
  await markDatabase();
  told = [];
  closed = [];
  asked = 0;
});

async function hour(answer: SessionsRead | null, calls = 20): Promise<void> {
  const sessions: SiteSessions | null =
    answer === null
      ? null
      : {
          read: () => {
            asked += 1;
            return Promise.resolve(answer);
          },
        };
  await readSiteSessions(
    env.DB,
    {
      sessions,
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
    createCallBudget(calls),
    NOW,
  );
}

const kept = async () =>
  (
    await env.DB.prepare(
      "SELECT session_date, source, sessions, engaged_sessions FROM site_session_days ORDER BY session_date, source",
    ).all()
  ).results;

describe("the site's visits from GA4", () => {
  it("are kept by the day, source, medium and campaign, and written again whole each hour", async () => {
    await hour({ rows: [visit("2026-09-19", "google", 30), visit("2026-09-20", "facebook", 12)] });
    await hour({ rows: [visit("2026-09-20", "google", 41)] });

    expect(await kept()).toEqual([
      { session_date: "2026-09-20", source: "google", sessions: 41, engaged_sessions: 20 },
    ]);
    expect(closed).toEqual(["site_sessions:ga4", "site_sessions:ga4"]);
    expect(told).toEqual([]);
  });

  it("stay as they were when GA4 fails, or answers with nothing for days that had some, and are told of", async () => {
    await hour({ rows: [visit("2026-09-20", "google", 30)] });
    await hour({ error: "403 no access" });
    await hour({ rows: [] });

    expect(await kept()).toEqual([
      { session_date: "2026-09-20", source: "google", sessions: 30, engaged_sessions: 15 },
    ]);
    expect(told).toEqual(["site_sessions:ga4", "site_sessions:ga4"]);
  });

  it("are not read with no property set, or with no calls left in the hour", async () => {
    await hour(null);
    await hour({ rows: [visit("2026-09-20", "google", 30)] }, 1);

    expect(asked).toBe(0);
    expect(await kept()).toEqual([]);
  });
});
