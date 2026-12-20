// The site's visits as GA4 counts them (docs/decisions/0426-the-marketing-page.md): one runReport of the Data API by
// day, source, medium and campaign, signed in as the service account that reads Google Ads' costs, a Viewer of the
// Analytics account alone. The property keeps India's time, so its days are ours. A page holds 100,000 rows, more than
// 30 days of ours can come to.

import { z } from "zod";
import type { AdSpendSettings } from "../../config/ad-spend.ts";
import { googleSignIn } from "../google-service-account.ts";
import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "../vendor-fetch.ts";
import type { DayRange, SessionsRead, SiteSessions } from "./index.ts";

const TIMEOUT_MS = 15_000;
const SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
const VENDOR = "ga4-data";
const PAGE_ROWS = 100_000;

const value = z.object({ value: z.string() });

const ReportSchema = z.object({
  rows: z
    .array(
      z.object({
        dimensionValues: z.tuple([value, value, value, value]),
        metricValues: z.tuple([value, value]),
      }),
    )
    .default([]),
  rowCount: z.number().int().nonnegative().default(0),
});

const count = z.coerce.number().int().nonnegative();

/** GA4's "20261220" as "2026-12-20". */
const dayOf = (compact: string) => `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;

function refusalOf(body: unknown, status: number): string {
  const words = (body as { error?: { message?: unknown } } | null)?.error?.message;
  return `${String(status)} ${typeof words === "string" ? words : "no message"}`.slice(0, 300);
}

function sessionsOf(body: unknown): SessionsRead {
  const report = ReportSchema.safeParse(body);
  if (!report.success) return { error: "an answer we cannot read" };
  const { rows, rowCount } = report.data;
  if (rowCount > rows.length) return { error: "more rows than one page holds" };
  const read = [];
  for (const row of rows) {
    const [date, source, medium, campaign] = row.dimensionValues.map((each) => each.value);
    const sessions = count.safeParse(row.metricValues[0].value);
    const engaged = count.safeParse(row.metricValues[1].value);
    if (!/^\d{8}$/.test(date ?? "") || !sessions.success || !engaged.success) {
      return { error: "an answer we cannot read" };
    }
    read.push({
      day: dayOf(date ?? ""),
      source: source ?? "",
      medium: medium ?? "",
      campaign: campaign ?? "",
      sessions: sessions.data,
      engaged: engaged.data,
    });
  }
  return { rows: read };
}

export function createGa4Sessions(
  settings: NonNullable<AdSpendSettings["ga4"]>,
  deps: VendorFetchDependencies & { readonly now: () => Date },
): SiteSessions {
  const signIn = googleSignIn(settings.serviceAccount, deps, VENDOR, SCOPE);
  return {
    async read(range: DayRange) {
      const signedIn = await signIn.bearer();
      if (typeof signedIn !== "string") return { error: signedIn.error };
      const answer = await vendorFetch(
        deps,
        { vendor: VENDOR, step: "daily_sessions", timeoutMs: TIMEOUT_MS },
        `https://analyticsdata.googleapis.com/v1beta/properties/${settings.propertyId}:runReport`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${signedIn}` },
          body: JSON.stringify({
            dateRanges: [{ startDate: range.from, endDate: range.to }],
            dimensions: [
              { name: "date" },
              { name: "sessionSource" },
              { name: "sessionMedium" },
              { name: "sessionCampaignName" },
            ],
            metrics: [{ name: "sessions" }, { name: "engagedSessions" }],
            limit: PAGE_ROWS,
          }),
        },
      );
      if (answer instanceof VendorUnreachable) return { error: answer.message };
      const body: unknown = await answer.json().catch(() => null);
      if (answer.status === 401) signIn.forget();
      return answer.ok ? sessionsOf(body) : { error: refusalOf(body, answer.status) };
    },
  };
}
