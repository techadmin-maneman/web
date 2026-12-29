// Partners in Settings (docs/decisions/0123-partner-referral-channels.md), which no board draws. Every name and
// figure is made up.

import { readFileSync } from "node:fs";
import type { Page, Route } from "@playwright/test";
import { expect, newTabLink, test } from "../support.ts";
import { answer, json, type OpsReply } from "./answer.ts";
import { HELD, REFERRERS, TASKS_READ_ON } from "./fixtures.ts";
import { expectRowsAlike, expectTableFits } from "./table-fits.ts";
import { partners as copy } from "../../apps/ops/src/content/partners.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { drawerNamed, saidSaved } from "./form-drawer.ts";
import { spokenOn } from "./spoken.ts";

const SALON = "7b0c8e3a-4d5f-4a6b-8c7d-2e3f4a5b6c7d";

const PARTNERS: OpsReply<"/api/referral-channels"> = {
  channels: [
    {
      id: SALON,
      name: "Looks Salon, Sector 29",
      code: "LSK7P2QX",
      friend_visits: 2,
      valid_days: 180,
      commission: 150000,
      paused_at: null,
      opens: 41,
      referred: 6,
      fitted: 2,
      earned: 300000,
      owed: 150000,
      discount_code: null,
    },
  ],
  limits: { max_visits: 12, min_days: 30, max_days: 1095, max_commission: 5000000 },
};

async function open(page: Page, extra: Parameters<typeof answer>[1] = {}) {
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, {
    "GET /api/referrals/held": json(HELD),
    "GET /api/referrers": json(REFERRERS),
    "GET /api/referral-channels": json(PARTNERS),
    ...extra,
  });
  await page.goto("/settings/partners");
  await expect(page.getByRole("heading", { level: 1, name: copy.title })).toBeVisible();
}

const NAME = "Looks Salon, Sector 29";

const row = (page: Page) => page.getByRole("row").filter({ has: page.getByRole("button", { name: copy.open(NAME) }) });

async function recordOf(page: Page) {
  await page.getByRole("button", { name: copy.open(NAME) }).click();
  return drawerNamed(page, NAME);
}

/** Beside the salon: one paused, with a code and a long name; one nothing has come through. */
const SEVERAL = {
  ...PARTNERS,
  channels: PARTNERS.channels.flatMap((salon) => [
    salon,
    {
      ...salon,
      id: "7b0c8e3a-4d5f-4a6b-8c7d-2e3f4a5b6c7e",
      name: "Truefitt Grooming, Saket",
      code: "TGV4M8RD",
      paused_at: "2026-09-02T05:00:00.000Z",
      discount_code: "SAKET10",
      opens: 1_284,
      earned: 11_500_000,
      owed: 2_300_000,
    },
    {
      ...salon,
      id: "7b0c8e3a-4d5f-4a6b-8c7d-2e3f4a5b6c7f",
      name: "The Barber Room",
      code: "TBR2K6FJ",
      ...{ opens: 0, referred: 0, fitted: 0, earned: 0, owed: 0 },
    },
  ]),
} satisfies OpsReply<"/api/referral-channels">;

test("keeps the partners to the page, every row as tall, and says which is paused", async ({ page }) => {
  await open(page, { "GET /api/referral-channels": json(SEVERAL) });
  const table = page.getByRole("table");
  const paused = table.getByRole("row").filter({ hasText: "Truefitt" });
  await expect(paused.getByText(copy.paused, { exact: true }).filter({ visible: true })).toHaveCount(1);
  await expectRowsAlike(page, table, { to: 1180 });
  const commission = `${copy.columns.commission}: Rs. 1,500`;
  const head = paused.getByRole("rowheader");
  await expect(head).toContainText(`${commission} · ${copy.paused}`, { useInnerText: true });
  // On a small laptop the two no longer fit a line, so each has its own.
  await expectTableFits(page, table, { to: 1024 });
  await expect(head).toContainText(`${commission} ${copy.paused}`, { useInnerText: true });
  await expect(table.locator("tfoot")).toContainText("Rs. 24,500");
  // Thousands are marked in a row as in the total.
  await expect(paused.getByText("1,284").filter({ visible: true })).toHaveCount(1);

  // A phone's rows leave most of it out, so the total stands beneath them with each column's name.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("tfoot")).toContainText("Rs. 24,500");
  // Opens, booked, fitted, earned and owed: the link, which adds up to nothing, is not named.
  await expect(page.locator("tfoot td").filter({ visible: true })).toHaveCount(5);
});

/** The terms as they stand, with the one changed. */
const TERMS = { name: NAME, friend_visits: 2, valid_days: 180, commission: 150000, discount_code: null };

test("lists each partner with its link, what its friend gets, its commission and what came through it", async ({
  page,
}) => {
  await open(page);
  // As read: how often the link was opened has a line beneath it for a narrower window.
  const friend = new RegExp(`^2\\svisits · 180\\sdays\\s+${copy.columns.discount}: —`);
  await expect(row(page).getByRole("cell")).toHaveText(
    [newTabLink("127.0.0.1:4321/r/LSK7P2QX"), "41", friend, "Rs. 1,500", "6", "2", "Rs. 3,000", "Rs. 1,500"],
    { useInnerText: true },
  );
});

test("adds a partner in rupees", async ({ page }) => {
  let sent: unknown = null;
  await open(page, {
    "POST /api/referral-channels": (route: Route) => {
      sent = route.request().postDataJSON();
      return json(PARTNERS)(route);
    },
  });
  await page.getByRole("button", { name: copy.add }).click();
  const add = page.getByRole("dialog", { name: copy.form.addTitle });
  await add.getByRole("textbox", { name: copy.form.name, exact: true }).fill("Northside Gym");
  await add.getByLabel(copy.form.friendVisits).fill("1");
  await add.getByLabel(copy.form.validDays).fill("90");
  await add.getByLabel(copy.form.commission).fill("1000");
  await add.getByRole("button", { name: copy.form.add, exact: true }).click();
  await expect(spokenOn(page)).toHaveText(copy.added);
  expect(sent).toEqual({
    name: "Northside Gym",
    friend_visits: 1,
    valid_days: 90,
    commission: 100000,
    discount_code: null,
  });
});

test("changes a partner’s commission where it reads, the other terms sent as they stand", async ({ page }) => {
  let sent: unknown = null;
  await open(page, {
    "PATCH /api/referral-channels/{id}": (route: Route) => {
      sent = route.request().postDataJSON();
      return json(PARTNERS)(route);
    },
  });
  const record = await recordOf(page);
  await record.getByRole("button", { name: `${EDITING.change} ${copy.rows.commission}` }).click();
  const commission = record.getByRole("textbox", { name: copy.rows.commission });
  await expect(commission).toHaveValue("1500");
  await commission.fill("2000");
  await commission.press("Enter");
  await expect(saidSaved(page)).toBeVisible();
  expect(sent).toEqual({ ...TERMS, commission: 200000 });
});

test("pauses a partner with one press", async ({ page }) => {
  const paused_at = "2027-09-21T06:00:00.000Z";
  const paused = { ...PARTNERS, channels: PARTNERS.channels.map((each) => ({ ...each, paused_at })) };
  let sent: unknown = null;
  await open(page, {
    "GET /api/referral-channels": (route: Route) => json(sent === null ? PARTNERS : paused)(route),
    "POST /api/referral-channels/{id}/pause": (route: Route) => {
      sent = route.request().postDataJSON();
      return json({ ...paused, undo: { from: paused_at, was: null } })(route);
    },
  });
  const record = await recordOf(page);
  await record.getByRole("button", { name: copy.pausing.label(NAME) }).click();
  await expect.poll(() => sent).toEqual({ paused: true });
  await expect(page.getByRole("status").filter({ hasText: copy.paused })).toBeVisible();
  await expect(record.getByRole("button", { name: copy.resumeLabel(NAME) })).toBeVisible();
});

test("downloads a partner’s link as a QR code to print", async ({ page }) => {
  await open(page);
  const record = await recordOf(page);
  const saved = page.waitForEvent("download");
  await record.getByRole("button", { name: copy.qrLabel(NAME) }).click();
  const download = await saved;
  expect(download.suggestedFilename()).toBe("maneman-LSK7P2QX.svg");
  expect(readFileSync(await download.path(), "utf8")).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
});

test("gives a partner’s friends a discount code, written in capitals", async ({ page }) => {
  let sent: unknown = null;
  await open(page, {
    "PATCH /api/referral-channels/{id}": (route: Route) => {
      sent = route.request().postDataJSON();
      return json(PARTNERS)(route);
    },
  });
  const record = await recordOf(page);
  await record.getByRole("button", { name: `${EDITING.change} ${copy.rows.discountCode}` }).click();
  const code = record.getByRole("textbox", { name: copy.rows.discountCode });
  await code.fill("salon2k");
  await code.press("Enter");
  await expect.poll(() => sent).toEqual({ ...TERMS, discount_code: "SALON2K" });
});
