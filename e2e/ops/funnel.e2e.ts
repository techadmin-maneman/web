// Growth · Funnel (ADR 0288): for a week or a month, try-on to fit, each channel's spend and what it brought with what
// each step cost, the cohorts' revenue after their first fit, what clients told ops, and the dashboards beyond it.

import type { Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, json, type OpsReply } from "./answer.ts";
import { funnel as copy } from "../../apps/ops/src/content/funnel.ts";
import { roundRupees, rupees } from "../../packages/web-kit/money.ts";
import { channelNamed } from "../../src/policy/channels.ts";
import { expectTableFits, expectTotals } from "./table-fits.ts";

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

// Beside the steps: the period's spend with each first fit's cost, its return, and the first fits' revenue told from
// every payment's (ADR 0393).
test("sets the period's spend, its return and both revenues beside the steps", async ({ page }) => {
  await answer(page, { "GET /api/growth/acquisition": json(FIGURES) });
  await page.goto("/funnel");
  // A figure's tile: its name with its value, as "Spend" also names a tab and a column of the channels' table.
  const tile = (label: string, value: string) =>
    page.getByText(label, { exact: true }).locator("..").filter({ hasText: value });
  const { spend, first_fits: fits, first_fit_revenue: fitRevenue, revenue } = FIGURES.totals;
  const words = copy.figures;
  await expect(
    tile(words.spend, rupees(spend)).filter({ hasText: words.perFit(roundRupees(spend / fits)) }),
  ).toBeVisible();
  await expect(tile(words.roas, copy.roas(fitRevenue, spend)).filter({ hasText: words.roasOf })).toBeVisible();
  await expect(tile(words.fitRevenue, rupees(fitRevenue)).filter({ hasText: words.fitRevenueOf })).toBeVisible();
  await expect(tile(words.revenue, rupees(revenue)).filter({ hasText: words.revenueOf })).toBeVisible();
});

// Beside the bars, a figure past ten lakh ran out of its tile; beneath them each has the room.
for (const [size, times] of [
  ["thousands", 1],
  ["lakhs", 100],
] as const) {
  test(`keeps each figure in its tile and the channels to the page, the amounts in ${size}`, async ({ page }) => {
    const up = <Figures extends object>(figures: Figures): Figures =>
      Object.fromEntries(
        Object.entries(figures).map(([name, value]) => [
          name,
          /spend|revenue/.test(name) && typeof value === "number" ? value * times : value,
        ]),
      ) as Figures;
    const large = { ...FIGURES, rows: FIGURES.rows.map(up), totals: up(FIGURES.totals) };
    await answer(page, { "GET /api/growth/acquisition": json(large) });
    await page.goto("/funnel");
    const table = page.getByRole("region", { name: copy.channels.title, exact: true }).getByRole("table");
    await expectTableFits(page, table, { to: 1024 });
    const revenue = page.getByText(rupees(large.totals.revenue), { exact: true }).first();
    for (const width of [1920, 1440, 1366, 1280, 1180, 1024, 390, 360]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(revenue).toBeVisible();
      const past = await revenue.evaluate((figure) => {
        const tiles = [...(figure.parentElement?.parentElement?.children ?? [])];
        const edge = (tile: Element) =>
          tile.getBoundingClientRect().right - parseFloat(getComputedStyle(tile).paddingRight);
        return tiles.flatMap((tile) =>
          [...tile.children].filter((each) => {
            const words = document.createRange();
            words.selectNodeContents(each);
            return words.getBoundingClientRect().right > edge(tile) + 1;
          }),
        ).length;
      });
      expect(past, `figures past their tile at ${String(width)} px`).toBe(0);
    }
  });
}

// A wide figure beside a narrow one: the bars compare only where they start and end together.
test("starts and ends every bar at the same place, however long its figure", async ({ page }) => {
  await answer(page, { "GET /api/growth/acquisition": json({ ...FIGURES, tryons: 1_234_567 }) });
  await page.goto("/funnel");
  const bars = page.getByRole("figure", { name: copy.steps.title }).locator("svg");
  await expect(bars.first()).toBeVisible();
  const places = await bars.evaluateAll((all) =>
    all.map((bar) => {
      const { left, right } = bar.getBoundingClientRect();
      return `${left.toFixed(0)}–${right.toFixed(0)}`;
    }),
  );
  expect(places.length).toBeGreaterThan(1);
  expect(new Set(places).size).toBe(1);
});

test("shows try-on to fit, each channel's spend and what it brought, cohorts, what clients said, and the dashboards", async ({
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

  const steps = page.getByRole("region", { name: copy.steps.title });
  await expect(steps.getByRole("listitem")).toHaveText([
    `${copy.steps.tryons}40`,
    `${copy.steps.leads}10`,
    `${copy.steps.booked}6`,
    `${copy.steps.consulted}4`,
    `${copy.steps.fitted}2`,
  ]);
  const channels = page.getByRole("region", { name: copy.channels.title });
  await expect(channels.getByRole("rowheader")).toHaveText([
    ...FIGURES.rows.map((row) => channelNamed(row.channel)),
    copy.channels.total,
  ]);
  await expectTotals(page, channels.getByRole("table"), [
    copy.channels.total,
    "Rs. 62,000",
    "10",
    "Rs. 6,200",
    "6",
    "4",
    "Rs. 15,500",
    "2",
    "Rs. 31,000",
    "Rs. 60,000",
    "Rs. 73,500",
    copy.roas(6_000_000, 6_200_000),
  ]);
  await expect(channels.getByRole("row", { name: new RegExp(`^${channelNamed("google_ads")}`) })).toContainText(
    copy.roas(6_000_000, 5_000_000),
  );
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

test("keeps the channels and the steps to fitted to the page on a narrow screen, each cost beneath its count", async ({
  page,
}) => {
  await answer(page, { "GET /api/growth/acquisition": json(FIGURES) });
  await page.goto("/funnel");
  const channels = page.getByRole("region", { name: copy.channels.title, exact: true });
  await expectTableFits(page, channels.getByRole("table"), { to: 768 });
  const google = channels.getByRole("row").filter({ hasText: channelNamed("google_ads") });
  // Rs. 50,000 over 6 new clients, with no column of its own here.
  await expect(google.getByText(copy.channels.each(roundRupees(833_333))).filter({ visible: true })).toHaveCount(1);
  await expectTableFits(page, page.getByRole("region", { name: copy.toFitted.title, exact: true }).getByRole("table"), {
    to: 768,
  });
});
