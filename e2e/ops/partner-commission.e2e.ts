// Partner commission, under Finance (docs/decisions/0124-partner-statements.md), which no board draws. Every name and
// figure is made up.

import { readFileSync } from "node:fs";
import type { Page, Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { answer, changedBy, fails, json, type OpsReply } from "./answer.ts";
import { placeFrom } from "./head-place.ts";
import { expectRowsAlike, expectTableFits } from "./table-fits.ts";
import { askRecorded, deleting } from "../../apps/ops/src/content/common.ts";
import { partnerCommission as copy } from "../../apps/ops/src/content/partner-commission.ts";
import { rupees } from "../../packages/web-kit/money.ts";
import { yesTo } from "./question.ts";
import { spokenOn } from "./spoken.ts";

const SALON = "7b0c8e3a-4d5f-4a6b-8c7d-2e3f4a5b6c7d";
const CLINIC = "7b0c8e3a-4d5f-4a6b-8c7d-2e3f4a5b6c7e";
const ROOM = "7b0c8e3a-4d5f-4a6b-8c7d-2e3f4a5b6c7f";

type Book = OpsReply<"/api/partner-statements">;

const AUGUST: Book = {
  month: "2026-08",
  today: "2026-09-21",
  this_month: "2026-09",
  first_month: "2026-07",
  max_amount: 100000000,
  statements: [
    {
      channel_id: SALON,
      name: "Looks Salon, Sector 29",
      code: "LSK7P2QX",
      fitted: 2,
      earned: 250000,
      taken_back: 1,
      taken_back_amount: 150000,
      due: 100000,
      payout: null,
      owed: 250000,
      lines: [
        { day: "2026-08-01", kind: "fitted", commission: 150000 },
        { day: "2026-08-15", kind: "fitted", commission: 100000 },
        { day: "2026-08-20", kind: "taken_back", commission: 150000 },
      ],
    },
  ],
};

const PAID: Book = {
  ...AUGUST,
  statements: AUGUST.statements.map((each) => ({
    ...each,
    payout: { amount: 100000, paid_on: "2026-09-05", reference: "UTR0905", recorded_by: "finance@maneman.test" },
    owed: 150000,
  })),
};

async function open(page: Page, extra: Parameters<typeof answer>[1] = {}) {
  await page.clock.setFixedTime(new Date("2026-09-21T06:30:00.000Z"));
  await answer(page, { "GET /api/partner-statements": json(AUGUST), ...extra });
  await page.goto("/partner-commission");
  await expect(page.getByRole("heading", { level: 1, name: copy.title })).toBeVisible();
}

const row = (page: Page) =>
  page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Looks Salon, Sector 29" }) });

test("shows last month’s fits, what refunds took back, what is due and what is owed", async ({ page }) => {
  await open(page);
  await expect(page.getByLabel(copy.month, { exact: true })).toHaveValue("2026-08");
  // The month beside the title, ahead of the month's own choice, which names it too.
  await expect(page.getByRole("main").getByText("August 2026", { exact: true }).first()).toBeVisible();
  // As drawn: a cell also holds what stands beneath its value once another column has given way.
  await expect(row(page).getByRole("cell")).toHaveText(
    [
      "2",
      "Rs. 2,500",
      "Rs. 1,500",
      "Rs. 1,000",
      /^—\s*None$/,
      /^—\s*None$/,
      "Rs. 2,500",
      new RegExp(`^${copy.statement}\\s*${copy.record}$`),
    ],
    { useInnerText: true },
  );
});

test("records the month’s payment, saying beneath the boxes when it falls short", async ({ page }) => {
  let sent: unknown = null;
  const paying = changedBy(AUGUST, PAID);
  await open(page, {
    "GET /api/partner-statements": paying.read,
    "POST /api/partner-statements/{id}/payouts": (route: Route) => {
      sent = route.request().postDataJSON();
      return paying.write(route);
    },
  });
  await row(page)
    .getByRole("button", { name: copy.recordLabel("Looks Salon, Sector 29") })
    .click();
  await expect(page.getByLabel(copy.form.amount)).toHaveValue("1000");
  await page.getByLabel(copy.form.paidOn).fill("2026-09-05");
  await page.getByRole("textbox", { name: copy.form.reference }).fill("UTR0905");
  await page.getByLabel(copy.form.amount).fill("900");
  await expect(page.getByText(copy.check.short("Rs. 1,000"))).toBeVisible();
  await page.getByLabel(copy.form.amount).fill("1000");
  await expect(page.getByText(copy.check.short("Rs. 1,000"))).toHaveCount(0);
  expect(sent).toBeNull();
  await page.getByRole("button", { name: copy.form.add, exact: true }).click();
  await yesTo(page, askRecorded("Rs. 1,000", "to", "Looks Salon, Sector 29")).click();
  await expect(spokenOn(page)).toHaveText(copy.done.recorded);
  expect(sent).toEqual({ month: "2026-08", amount: 100000, paid_on: "2026-09-05", reference: "UTR0905" });
  await expect(row(page).getByRole("cell").nth(4)).toContainText("Rs. 1,000 · Sat 5 Sep");
  // The bank's reference in a column of its own.
  await expect(row(page).getByRole("cell", { name: "UTR0905", exact: true })).toBeVisible();
});

test("asks once with the sum, and a refusal keeps what was typed", async ({ page }) => {
  let sends = 0;
  await open(page, {
    "POST /api/partner-statements/{id}/payouts": (route: Route) => {
      sends += 1;
      return fails(400, "invalid_request", ["reference"])(route);
    },
  });
  await row(page)
    .getByRole("button", { name: copy.recordLabel("Looks Salon, Sector 29") })
    .click();
  const reference = page.getByRole("textbox", { name: copy.form.reference });
  await reference.fill("UTR0905");
  await page.getByRole("button", { name: copy.form.add, exact: true }).click();
  const yes = yesTo(page, askRecorded("Rs. 1,000", "to", "Looks Salon, Sector 29"));
  await expect(yes).toBeVisible();
  expect(sends).toBe(0);
  await yes.click();
  await expect(page.getByRole("dialog").getByText(copy.errors.reference)).toBeVisible();
  expect(sends).toBe(1);
  await expect(reference).toHaveValue("UTR0905");
  await expect(page.getByLabel(copy.form.amount)).toHaveValue("1000");
});

test("deletes a payment recorded by mistake", async ({ page }) => {
  await open(page, {
    "GET /api/partner-statements": json(PAID),
    "POST /api/partner-statements/{id}/payouts/{month}/delete": json(AUGUST),
  });
  await row(page)
    .getByRole("button", { name: copy.deletePaymentLabel("Looks Salon, Sector 29") })
    .click();
  await page.getByRole("button", { name: deleting.confirm, exact: true }).click();
  await expect(spokenOn(page)).toHaveText(copy.done.deleted);
});

test("downloads a partner’s statement, with days and amounts and no client", async ({ page }) => {
  await open(page);
  const saved = page.waitForEvent("download");
  await row(page)
    .getByRole("button", { name: copy.statementLabel("Looks Salon, Sector 29") })
    .click();
  const download = await saved;
  expect(download.suggestedFilename()).toBe("statement-LSK7P2QX-2026-08.csv");
  const text = readFileSync(await download.path(), "utf8");
  expect(text).toContain("2026-08-20,Taken back: first fit refunded,-1500.00");
  expect(text).toContain(",Due for the month,1000.00");
});

test("reads another month when one is chosen", async ({ page }) => {
  const asked: string[] = [];
  await open(page, {
    "GET /api/partner-statements": (route: Route) => {
      asked.push(new URL(route.request().url()).searchParams.get("month") ?? "");
      return json(AUGUST)(route);
    },
  });
  await page.getByLabel(copy.month, { exact: true }).selectOption({ label: "July 2026" });
  await expect.poll(() => asked).toEqual(["", "2026-07"]);
});

test("keeps a partner owed, one paid and one a refund left owing us to rows as tall, the total beneath its column", async ({
  page,
}) => {
  const [paid] = PAID.statements;
  const [owed] = AUGUST.statements;
  if (paid === undefined || owed === undefined) throw new Error("the books have no partner");
  const behind = { ...owed, channel_id: CLINIC, name: "Dr Mehra's Clinic", code: "DMC9W3HN", due: -250_000, owed: 0 };
  const room = { ...paid, channel_id: ROOM, name: "The Barber Room", code: "TBR2K6FJ", taken_back_amount: 0 };
  await open(page, { "GET /api/partner-statements": json({ ...PAID, statements: [paid, behind, room] }) });
  const table = page.getByRole("table");
  await expectRowsAlike(page, table, { to: 1024 });
  // Rs. 1,000 due to each of two, less the Rs. 2,500 the refund took back from the third.
  const total = table.locator("tfoot");
  await expect(total).toContainText(`−${rupees(50_000)}`);
  // With Paid's column gone, what was paid in all stands beneath the partner, as each payment does.
  await page.setViewportSize({ width: 768, height: 900 });
  const name = total.getByRole("rowheader");
  await expect(name.getByText(`${copy.columns.paid}: Rs. 2,000`).filter({ visible: true })).toHaveCount(1);
});

test("keeps the statements to the page on a narrow screen, what has no column beneath what has", async ({ page }) => {
  await open(page, { "GET /api/partner-statements": json(PAID) });
  await expectTableFits(page, page.getByRole("table"));
  await expect(row(page).getByText(`${copy.columns.takenBack}: Rs. 1,500`)).toBeVisible();
  await expect(row(page).getByText(`${copy.columns.fitted}: 2`)).toBeVisible();
  await expect(row(page).getByText("UTR0905").filter({ visible: true })).toHaveCount(1);
});

test("keeps the panel's title on one line on a phone, the month beneath it as it loads and after", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let come = (): void => undefined;
  const held = new Promise<void>((done) => {
    come = done;
  });
  await open(page, {
    "GET /api/partner-statements": async (route: Route) => {
      await held;
      await json(AUGUST)(route);
    },
  });
  const title = page.getByRole("heading", { name: copy.monthTitle, exact: true });
  const month = page.getByLabel(copy.month, { exact: true });
  await expect(title).toBeVisible();
  const waiting = await placeFrom(title, month);
  come();
  const file = page.getByRole("button", { name: copy.download, exact: true });
  await expect(file).toBeVisible();
  // One box to a line of words.
  expect(await title.evaluate((words) => words.getClientRects().length)).toBe(1);
  expect(await placeFrom(title, month)).toEqual(waiting);
  expect((await placeFrom(title, file)).down).toBe(waiting.down);
});
