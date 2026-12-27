// Growth · Funnel (ADR 0288): for a week or a month, each channel's steps to fitted, why leads were lost, the cohorts'
// revenue after their first fit (only to who sees money), what clients told ops, and the dashboards beyond it. What was
// spent and what it brought is on Marketing, never here too.

import type { Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, json, type OpsReply } from "./answer.ts";
import { funnel as copy } from "../../apps/ops/src/content/funnel.ts";
import { roundRupees, rupees } from "../../packages/web-kit/money.ts";
import { channelNamed } from "../../src/policy/channels.ts";
import { expectTableFits } from "./table-fits.ts";
import { trackHolds } from "../tracks.ts";

const NO_STEPS = { fitted: 0, no_shows: 0, leads_fitted: 0, first_reply_minutes: null, tiers: [], lost: [] };
const NONE = {
  spend: 0,
  leads: 0,
  consults_booked: 0,
  consults_done: 0,
  first_fits: 0,
  first_fit_revenue: 0,
  revenue: 0,
  steps: NO_STEPS,
};
const GOOGLE_STEPS = {
  fitted: 2,
  no_shows: 1,
  leads_fitted: 1,
  first_reply_minutes: 7,
  tiers: [
    { tier: "standard", clients: 1 },
    { tier: "premium", clients: 1 },
  ],
  lost: [{ reason: "The price", clients: 2 }],
};

const FIGURES = {
  period: "week",
  from: "2026-09-14",
  to: "2026-09-20",
  by: "first",
  money: true,
  rows: [
    {
      channel: "google_ads",
      spend: 5_000_000,
      leads: 6,
      consults_booked: 4,
      consults_done: 3,
      first_fits: 2,
      first_fit_revenue: 6_000_000,
      revenue: 6_900_000,
      steps: GOOGLE_STEPS,
    },
    { channel: "referral", ...NONE, leads: 4, consults_booked: 2, consults_done: 1, revenue: 450_000 },
    { channel: "society", ...NONE, spend: 1_200_000 },
  ],
  totals: {
    spend: 6_200_000,
    leads: 10,
    consults_booked: 6,
    consults_done: 4,
    first_fits: 2,
    first_fit_revenue: 6_000_000,
    revenue: 7_350_000,
    steps: GOOGLE_STEPS,
  },
  cohorts: [{ channel: "google_ads", clients: 2, d30: 6_000_000, d90: 6_000_000, d180: 6_000_000 }],
  cohort_complete: { d30: false, d90: false, d180: false },
  heard: [
    { heard_from: "google", channel: "google_ads", clients: 2 },
    { heard_from: "not_asked", channel: "referral", clients: 1 },
  ],
  tryons: 40,
  lost: [
    {
      reason: "The price",
      leads: 3,
      sources: [
        { channel: "google_ads", leads: 2 },
        { channel: "referral", leads: 1 },
      ],
      cities: [
        { city: "Gurgaon", leads: 2 },
        { city: null, leads: 1 },
      ],
    },
  ],
} satisfies OpsReply<"/api/growth/acquisition">;

test("shows the steps to fitted, why leads were lost, cohorts, what clients said, and the dashboards", async ({
  page,
}) => {
  const asked: string[] = [];
  await answer(page, {
    "GET /api/growth/acquisition": (route: Route) => {
      const query = new URL(route.request().url()).searchParams;
      asked.push(`${query.get("period") ?? ""} ${query.get("by") ?? ""}`);
      return json(FIGURES)(route);
    },
  });
  await page.goto("/funnel");
  await expect(page.getByRole("heading", { level: 1, name: copy.title })).toBeVisible();

  // No spend, nor what it brought: those stand on Marketing alone.
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([
    copy.toFitted.title,
    copy.lost.title,
    copy.cohorts.title,
    copy.heard.title,
    copy.dashboards.title,
  ]);
  const toFitted = page.getByRole("region", { name: copy.toFitted.title, exact: true });
  await expect(toFitted.getByRole("rowheader")).toHaveText([
    ...FIGURES.rows.map((row) => channelNamed(row.channel)),
    copy.channels.total,
  ]);
  await expect(page.getByRole("region", { name: copy.cohorts.title })).toContainText(
    copy.cohorts.soFar(rupees(6_000_000)),
  );
  await expect(page.getByRole("region", { name: copy.heard.title })).toContainText(copy.heard.notAsked);
  const dashboards = page.getByRole("region", { name: copy.dashboards.title });
  await expect(dashboards.getByRole("link", { name: copy.dashboards.links[0]?.name ?? "" })).toHaveAttribute(
    "href",
    copy.dashboards.links[0]?.href ?? "",
  );
  expect(await axeViolations(page)).toEqual([]);

  await page.getByRole("radiogroup", { name: copy.period }).getByRole("radio", { name: copy.periods.month }).click();
  await page.getByRole("combobox", { name: copy.by }).selectOption({ label: copy.bys.last });
  await expect.poll(() => asked).toEqual(["week first", "month first", "month last"]);
});

test("keeps the steps to fitted to the page on a narrow screen, each cost beneath its count", async ({ page }) => {
  await answer(page, { "GET /api/growth/acquisition": json(FIGURES) });
  await page.goto("/funnel");
  const toFitted = page.getByRole("region", { name: copy.toFitted.title, exact: true });
  await expectTableFits(page, toFitted.getByRole("table"), { to: 768 });
  const google = toFitted.getByRole("row").filter({ hasText: channelNamed("google_ads") });
  // Rs. 50,000 over the one new client fitted, with no column of its own here.
  await expect(google.getByText(copy.channels.each(roundRupees(5_000_000))).filter({ visible: true })).toHaveCount(1);
});

test("shows no revenue after the first fit to someone who may not see money", async ({ page }) => {
  const { first_fit_revenue: _fit, revenue: _revenue, ...totals } = FIGURES.totals;
  const rows = FIGURES.rows.map(({ first_fit_revenue: _rowFit, revenue: _rowRevenue, ...row }) => row);
  const { cohorts: _cohorts, ...rest } = FIGURES;
  await answer(page, { "GET /api/growth/acquisition": json({ ...rest, money: false, rows, totals }) });
  await page.goto("/funnel");
  await expect(page.getByRole("region", { name: copy.toFitted.title, exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: copy.heard.title })).toBeVisible();
  await expect(page.getByRole("region", { name: copy.cohorts.title })).toHaveCount(0);
});

test("holds its two periods' words at every width and text size", async ({ page }) => {
  await answer(page, { "GET /api/growth/acquisition": json(FIGURES) });
  await page.goto("/funnel");
  await trackHolds(page.getByRole("radiogroup", { name: copy.period }), "the funnel");
});
